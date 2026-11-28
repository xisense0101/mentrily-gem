import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Injectable,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PlanVideoSessionSchema, type WorkspaceRole } from '@mentrily/contracts';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { z } from 'zod';
import { Public, type RequestPrincipal } from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';
import {
  ALL_MEMBER_ROLES,
  assertPrincipalScope,
  MANAGER_WORKSPACE_ROLES,
  STAFF_AND_HR_ROLES,
  verifyWorkspaceAccess,
} from '../../common/tenant-access.js';
import { parseWithBadRequest } from '../../common/zod-body.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROOM_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,96}$/;
const BREAKOUT_MARKER = '--breakout-';
const STRIPE_TOLERANCE_SECONDS = 300;

function resolveParentRoomId(roomId: string): string | null {
  const idx = roomId.indexOf(BREAKOUT_MARKER);
  if (idx <= 0) return null;
  const suffix = roomId.slice(idx + BREAKOUT_MARKER.length);
  if (!suffix || !/^[a-z0-9-]+$/.test(suffix)) return null;
  return roomId.slice(0, idx);
}

const CartLineItemSchema = z.object({
  courseId: z.string().uuid(),
  vendorConnectAccountId: z.string().min(3),
  unitAmountCents: z.number().int().positive(),
  quantity: z.number().int().positive().default(1),
});

const SplitCheckoutSchema = z.object({
  transferGroup: z.string().min(3).max(80),
  platformFeeBps: z.number().int().min(0).max(5000).default(1500),
  items: z.array(CartLineItemSchema).min(1).max(25),
});

const CheckoutMarketplaceSchema = z.object({
  courseIds: z.array(z.string().uuid()).min(1).max(25),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
  confirmSandbox: z.boolean().optional(),
  platformFeeBps: z.number().int().min(0).max(5000).default(1500),
});

const MintLiveRoomTokenSchema = z.object({
  organizationId: z.string().uuid(),
  mode: z.enum(['hr_interview', 'cohort_breakout', 'webinar_10k']).optional(),
  participantName: z.string().trim().min(1).max(120).optional(),
});

const ConnectOnboardSchema = z.object({
  organizationId: z.string().uuid(),
  email: z.string().email().optional(),
  country: z.string().trim().length(2).toUpperCase().default('US'),
  workspaceSlug: z.string().trim().min(1).max(80).optional(),
  refreshUrl: z.string().url().optional(),
  returnUrl: z.string().url().optional(),
});

function normalizeHeader(value?: string | string[]): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function getAppOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL ?? process.env.SITE_URL ?? 'http://localhost:3000';
  return raw.split(',')[0]?.trim().replace(/\/+$/, '') || 'http://localhost:3000';
}

function getLivekitConfig() {
  const livekitUrl = process.env.LIVEKIT_URL?.trim() || 'wss://livekit.local.mentrily.dev';
  const apiKey = process.env.LIVEKIT_API_KEY?.trim() || '';
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim() || '';
  return {
    livekitUrl,
    livekitConfigured: Boolean(apiKey && apiSecret && livekitUrl.startsWith('wss://')),
  };
}

function getLivekitRoomService(): RoomServiceClient | null {
  const url = process.env.LIVEKIT_URL?.trim();
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!url || !apiKey || !apiSecret) return null;
  if (!url.startsWith('wss://') && !url.startsWith('ws://') && !url.startsWith('https://') && !url.startsWith('http://')) {
    return null;
  }
  const httpUrl = url.replace(/^wss:\/\//, 'https://').replace(/^ws:\/\//, 'http://');
  return new RoomServiceClient(httpUrl, apiKey, apiSecret);
}

@Injectable()
export class CommerceService {
  protected getAdminClient() {
    return getSupabaseAdminClient();
  }

  /**
   * Computes Stripe Connect Separate Charges & Transfers allocations across multiple course vendors.
   * Uses exact integer cent rounding so multi-vendor marketplace carts never drift by 1 cent.
   */
  calculateMarketplaceTransfers(rawInput: unknown) {
    const input = parseWithBadRequest(SplitCheckoutSchema, rawInput);
    const transfersByVendor = new Map<
      string,
      { vendorAccountId: string; grossCents: number; platformFeeCents: number; netTransferCents: number }
    >();

    let totalChargeCents = 0;
    let totalPlatformFeeCents = 0;

    for (const item of input.items) {
      const lineGross = item.unitAmountCents * item.quantity;
      const fee = Math.round((lineGross * input.platformFeeBps) / 10_000);
      const net = lineGross - fee;
      totalChargeCents += lineGross;
      totalPlatformFeeCents += fee;

      const existing = transfersByVendor.get(item.vendorConnectAccountId);
      if (existing) {
        existing.grossCents += lineGross;
        existing.platformFeeCents += fee;
        existing.netTransferCents += net;
      } else {
        transfersByVendor.set(item.vendorConnectAccountId, {
          vendorAccountId: item.vendorConnectAccountId,
          grossCents: lineGross,
          platformFeeCents: fee,
          netTransferCents: net,
        });
      }
    }

    return {
      billingPattern: 'stripe_connect_separate_charges_and_transfers',
      transferGroup: input.transferGroup,
      totalChargeCents,
      totalPlatformFeeCents,
      transfers: Array.from(transfersByVendor.values()),
    };
  }

  /** Authoritative multi-course marketplace checkout backed by Supabase courses & Stripe Connect / dev sandbox. */
  async checkoutMarketplace(rawInput: unknown, buyerUserId: string) {
    const input = parseWithBadRequest(CheckoutMarketplaceSchema, rawInput);
    if (!UUID_PATTERN.test(buyerUserId)) {
      throw new UnauthorizedException('Sign in with a verified account to complete checkout.');
    }

    const admin = this.getAdminClient();
    if (!admin) {
      throw new ServiceUnavailableException('Supabase admin client is not configured for checkout.');
    }

    const uniqueCourseIds = Array.from(new Set(input.courseIds));
    const { data: courses, error: coursesError } = await admin
      .from('courses')
      .select('id, organization_id, title, status, visibility, price_cents, currency')
      .in('id', uniqueCourseIds);

    if (coursesError) {
      throw new ServiceUnavailableException('Failed to verify marketplace course catalog.');
    }

    const courseById = new Map<string, Record<string, unknown>>();
    for (const row of courses ?? []) {
      if (row && typeof row === 'object' && typeof (row as Record<string, unknown>).id === 'string') {
        courseById.set((row as Record<string, unknown>).id as string, row as Record<string, unknown>);
      }
    }

    const validatedCourses: Array<{
      id: string;
      organizationId: string;
      title: string;
      priceCents: number;
      currency: string;
    }> = [];

    for (const courseId of uniqueCourseIds) {
      const row = courseById.get(courseId);
      if (!row) {
        throw new BadRequestException(`Course ${courseId} was not found.`);
      }
      if (row.status !== 'published' || row.visibility !== 'marketplace') {
        throw new BadRequestException(`Course "${String(row.title ?? courseId)}" is not published to the marketplace.`);
      }
      const priceCents = Number(row.price_cents ?? 0);
      if (!Number.isInteger(priceCents) || priceCents < 0) {
        throw new BadRequestException(`Course "${String(row.title ?? courseId)}" has an invalid price.`);
      }
      validatedCourses.push({
        id: courseId,
        organizationId: String(row.organization_id),
        title: String(row.title ?? 'Mentrily Course'),
        priceCents,
        currency: typeof row.currency === 'string' && row.currency.length === 3 ? row.currency.toLowerCase() : 'usd',
      });
    }

    const sellerOrgIds = Array.from(new Set(validatedCourses.map((c) => c.organizationId)));
    const { data: connectRows } = await admin
      .from('external_integrations')
      .select('organization_id, external_ref, config, status')
      .in('organization_id', sellerOrgIds)
      .eq('provider', 'stripe_connect')
      .eq('status', 'connected');

    const connectByOrg = new Map<string, string>();
    for (const row of connectRows ?? []) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const orgId = typeof r.organization_id === 'string' ? r.organization_id : null;
      const config = r.config && typeof r.config === 'object' ? (r.config as Record<string, unknown>) : null;
      const accountId =
        typeof r.external_ref === 'string' && r.external_ref.trim()
          ? r.external_ref.trim()
          : typeof config?.accountId === 'string' && config.accountId.trim()
            ? config.accountId.trim()
            : null;
      if (orgId && accountId) {
        connectByOrg.set(orgId, accountId);
      }
    }

    const orderId = randomUUID();
    const transferGroup = `order_${orderId.replace(/-/g, '').slice(0, 20)}`;
    const primaryCurrency = validatedCourses[0]?.currency ?? 'usd';
    let totalCents = 0;
    let totalPlatformFeeCents = 0;

    const itemRows: Array<{
      order_id: string;
      course_id: string;
      seller_organization_id: string;
      unit_amount_cents: number;
      platform_fee_cents: number;
      vendor_net_cents: number;
    }> = [];

    const transferBySeller = new Map<string, number>();

    for (const course of validatedCourses) {
      const feeCents = Math.round((course.priceCents * input.platformFeeBps) / 10_000);
      const netCents = course.priceCents - feeCents;
      totalCents += course.priceCents;
      totalPlatformFeeCents += feeCents;

      itemRows.push({
        order_id: orderId,
        course_id: course.id,
        seller_organization_id: course.organizationId,
        unit_amount_cents: course.priceCents,
        platform_fee_cents: feeCents,
        vendor_net_cents: netCents,
      });

      transferBySeller.set(course.organizationId, (transferBySeller.get(course.organizationId) ?? 0) + netCents);
    }

    const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim();
    const isFreeOrder = totalCents === 0;
    const isSandboxOrder = !isFreeOrder && !stripeSecretKey;

    if (isSandboxOrder && process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('STRIPE_SECRET_KEY is not configured.');
    }
    if (isSandboxOrder && input.confirmSandbox === false) {
      throw new BadRequestException('Sandbox checkout confirmation required when Stripe is unconfigured.');
    }

    const immediatePaid = isFreeOrder || isSandboxOrder;
    const nowIso = new Date().toISOString();

    const { error: orderInsertError } = await admin.from('marketplace_orders').insert({
      id: orderId,
      buyer_user_id: buyerUserId,
      status: immediatePaid ? 'paid' : 'pending',
      currency: primaryCurrency,
      total_cents: totalCents,
      platform_fee_cents: totalPlatformFeeCents,
      transfer_group: transferGroup,
      ...(immediatePaid ? { paid_at: nowIso } : {}),
    });

    if (orderInsertError) {
      throw new ServiceUnavailableException(`Failed to record marketplace order: ${orderInsertError.message}`);
    }

    const { error: itemsInsertError } = await admin.from('marketplace_order_items').insert(itemRows);
    if (itemsInsertError) {
      throw new ServiceUnavailableException(`Failed to record marketplace order items: ${itemsInsertError.message}`);
    }

    const transferRows = Array.from(transferBySeller.entries()).map(([sellerOrgId, amountCents]) => ({
      order_id: orderId,
      seller_organization_id: sellerOrgId,
      stripe_account_id: connectByOrg.get(sellerOrgId) ?? null,
      amount_cents: amountCents,
      status: isSandboxOrder ? 'simulated' : isFreeOrder ? 'transferred' : 'pending',
    }));

    if (transferRows.length > 0) {
      const { error: transferInsertError } = await admin.from('vendor_payout_transfers').insert(transferRows);
      if (transferInsertError) {
        throw new ServiceUnavailableException(`Failed to record vendor payout transfers: ${transferInsertError.message}`);
      }
    }

    if (immediatePaid) {
      await this.grantCourseEnrollments(admin, buyerUserId, uniqueCourseIds);
      return {
        mode: isFreeOrder ? ('free' as const) : ('sandbox' as const),
        status: 'paid' as const,
        orderId,
        checkoutUrl: null,
        totalCents,
        platformFeeCents: totalPlatformFeeCents,
        transferGroup,
        enrolledCourseIds: uniqueCourseIds,
      };
    }

    const appOrigin = getAppOrigin();
    const successUrl = input.successUrl ?? `${appOrigin}/marketplace?checkout=success&orderId=${orderId}`;
    const cancelUrl = input.cancelUrl ?? `${appOrigin}/marketplace?checkout=cancelled&orderId=${orderId}`;

    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('success_url', successUrl);
    form.set('cancel_url', cancelUrl);
    form.set('client_reference_id', orderId);
    form.set('payment_intent_data[transfer_group]', transferGroup);
    form.set('metadata[order_id]', orderId);
    form.set('metadata[buyer_user_id]', buyerUserId);
    form.set('metadata[course_ids]', uniqueCourseIds.join(','));

    validatedCourses.forEach((course, index) => {
      form.set(`line_items[${index}][price_data][currency]`, course.currency);
      form.set(`line_items[${index}][price_data][unit_amount]`, String(course.priceCents));
      form.set(`line_items[${index}][price_data][product_data][name]`, course.title);
      form.set(`line_items[${index}][quantity]`, '1');
    });

    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });

    if (!stripeRes.ok) {
      const errText = await stripeRes.text();
      await admin.from('marketplace_orders').update({ status: 'failed' }).eq('id', orderId);
      throw new BadGatewayException(`Stripe Checkout Session creation failed (${stripeRes.status}): ${errText.slice(0, 200)}`);
    }

    const stripeSession = (await stripeRes.json()) as { id?: string; url?: string | null };
    if (!stripeSession.id || !stripeSession.url) {
      await admin.from('marketplace_orders').update({ status: 'failed' }).eq('id', orderId);
      throw new BadGatewayException('Stripe returned an incomplete Checkout Session.');
    }

    await admin
      .from('marketplace_orders')
      .update({ stripe_session_id: stripeSession.id })
      .eq('id', orderId);

    return {
      mode: 'stripe' as const,
      status: 'pending' as const,
      orderId,
      stripeSessionId: stripeSession.id,
      checkoutUrl: stripeSession.url,
      totalCents,
      platformFeeCents: totalPlatformFeeCents,
      transferGroup,
    };
  }

  /** Verifies Stripe `stripe-signature` header using HMAC-SHA256 over `${timestamp}.${rawBody}`. */
  verifyStripeSignature(rawBody: Buffer, signatureHeader: string, secretOverride?: string): boolean {
    const secret = (secretOverride ?? process.env.STRIPE_WEBHOOK_SECRET)?.trim();
    if (!secret || !signatureHeader || rawBody.length === 0) {
      return false;
    }

    const parts = signatureHeader.split(',').map((part) => part.trim());
    let timestamp: string | null = null;
    const v1Signatures: string[] = [];

    for (const part of parts) {
      const eqIdx = part.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = part.slice(0, eqIdx).trim();
      const val = part.slice(eqIdx + 1).trim();
      if (key === 't') timestamp = val;
      if (key === 'v1' && /^[0-9a-f]{64}$/i.test(val)) {
        v1Signatures.push(val.toLowerCase());
      }
    }

    if (!timestamp || !/^\d+$/.test(timestamp) || v1Signatures.length === 0) {
      return false;
    }

    const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
    if (ageSeconds > STRIPE_TOLERANCE_SECONDS) {
      return false;
    }

    const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
    const expectedHex = createHmac('sha256', secret).update(signedPayload).digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'utf8');

    return v1Signatures.some((sig) => {
      const actualBuf = Buffer.from(sig, 'utf8');
      return expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);
    });
  }

  /** Handles Stripe checkout completion webhooks, marking orders paid and enrolling the buyer. */
  async handleStripeWebhook(rawBody: Buffer | undefined, signatureHeader: string, parsedBody?: unknown) {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (webhookSecret) {
      if (!rawBody || !this.verifyStripeSignature(rawBody, signatureHeader, webhookSecret)) {
        throw new UnauthorizedException('Invalid Stripe webhook signature.');
      }
    } else if (process.env.NODE_ENV === 'production') {
      throw new UnauthorizedException('STRIPE_WEBHOOK_SECRET is not configured.');
    }

    let event: Record<string, unknown>;
    if (rawBody && rawBody.length > 0) {
      try {
        event = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
      } catch {
        throw new BadRequestException('Invalid webhook JSON payload.');
      }
    } else if (parsedBody && typeof parsedBody === 'object') {
      event = parsedBody as Record<string, unknown>;
    } else {
      throw new BadRequestException('Webhook payload is required.');
    }

    const eventType = typeof event.type === 'string' ? event.type : '';
    if (eventType !== 'checkout.session.completed' && eventType !== 'checkout.session.async_payment_succeeded') {
      return { received: true, ignored: true, type: eventType };
    }

    const dataObj =
      event.data && typeof event.data === 'object'
        ? ((event.data as Record<string, unknown>).object as Record<string, unknown> | undefined)
        : undefined;

    if (!dataObj) {
      throw new BadRequestException('Stripe checkout session object missing.');
    }

    if (dataObj.payment_status === 'unpaid') {
      return { received: true, paid: false, type: eventType };
    }

    const admin = this.getAdminClient();
    if (!admin) {
      return { received: true, persisted: false, type: eventType };
    }

    const stripeSessionId = typeof dataObj.id === 'string' ? dataObj.id : null;
    const metadata =
      dataObj.metadata && typeof dataObj.metadata === 'object'
        ? (dataObj.metadata as Record<string, unknown>)
        : null;
    const orderIdCandidate =
      (typeof metadata?.order_id === 'string' ? metadata.order_id : null) ??
      (typeof dataObj.client_reference_id === 'string' ? dataObj.client_reference_id : null);

    let orderRow: Record<string, unknown> | null = null;
    if (orderIdCandidate && UUID_PATTERN.test(orderIdCandidate)) {
      const { data } = await admin
        .from('marketplace_orders')
        .select('id, buyer_user_id, status, stripe_session_id, currency, transfer_group')
        .eq('id', orderIdCandidate)
        .maybeSingle();
      orderRow = (data as Record<string, unknown> | null) ?? null;
    }
    if (!orderRow && stripeSessionId) {
      const { data } = await admin
        .from('marketplace_orders')
        .select('id, buyer_user_id, status, stripe_session_id, currency, transfer_group')
        .eq('stripe_session_id', stripeSessionId)
        .maybeSingle();
      orderRow = (data as Record<string, unknown> | null) ?? null;
    }

    if (!orderRow || typeof orderRow.id !== 'string' || typeof orderRow.buyer_user_id !== 'string') {
      return { received: true, matchedOrder: false, type: eventType };
    }

    const orderId = orderRow.id;
    const buyerUserId = orderRow.buyer_user_id;
    const orderCurrency =
      typeof orderRow.currency === 'string' && orderRow.currency.length === 3
        ? orderRow.currency.toLowerCase()
        : 'usd';
    const transferGroup =
      (typeof orderRow.transfer_group === 'string' && orderRow.transfer_group.trim()) ||
      `order_${orderId.replace(/-/g, '').slice(0, 20)}`;
    const paymentIntentId = typeof dataObj.payment_intent === 'string' ? dataObj.payment_intent : null;

    await admin
      .from('marketplace_orders')
      .update({
        status: 'paid',
        paid_at: new Date().toISOString(),
        ...(stripeSessionId ? { stripe_session_id: stripeSessionId } : {}),
        ...(paymentIntentId ? { stripe_payment_intent_id: paymentIntentId } : {}),
      })
      .eq('id', orderId);

    const { data: orderItems } = await admin
      .from('marketplace_order_items')
      .select('course_id')
      .eq('order_id', orderId);

    const courseIds = Array.isArray(orderItems)
      ? orderItems
          .map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>).course_id : null))
          .filter((id): id is string => typeof id === 'string' && UUID_PATTERN.test(id))
      : [];

    if (courseIds.length > 0) {
      await this.grantCourseEnrollments(admin, buyerUserId, courseIds);
    }

    const transfers = await this.executeOrderVendorTransfers(admin, orderId, orderCurrency, transferGroup);

    return {
      received: true,
      paid: true,
      orderId,
      enrolledCourseIds: courseIds,
      ...(transfers.length > 0 ? { transfers } : {}),
    };
  }

  /** Executes Stripe Connect Express transfers for eligible vendor payout rows without failing buyer enrollment. */
  private async executeOrderVendorTransfers(
    admin: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
    orderId: string,
    currency: string,
    transferGroup: string,
  ) {
    const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeSecretKey) return [];

    const transfersTable = admin.from('vendor_payout_transfers') as unknown as {
      select?: (cols: string) => {
        eq: (col: string, val: string) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
      };
      update?: (patch: Record<string, unknown>) => {
        eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
      };
    };

    if (typeof transfersTable?.select !== 'function') {
      return [];
    }

    const { data: transferRows, error } = await transfersTable
      .select('id, seller_organization_id, stripe_account_id, amount_cents, status, stripe_transfer_id')
      .eq('order_id', orderId);

    if (error || !Array.isArray(transferRows) || transferRows.length === 0) {
      return [];
    }

    const results: Array<{
      id: string | null;
      sellerOrganizationId: string;
      stripeAccountId: string;
      amountCents: number;
      stripeTransferId: string | null;
      status: 'transferred' | 'failed';
    }> = [];

    for (const rawRow of transferRows) {
      if (!rawRow || typeof rawRow !== 'object') continue;
      const row = rawRow as Record<string, unknown>;
      const transferId = typeof row.id === 'string' ? row.id : null;
      const sellerOrgId = typeof row.seller_organization_id === 'string' ? row.seller_organization_id : '';
      const stripeAccountId = typeof row.stripe_account_id === 'string' ? row.stripe_account_id.trim() : '';
      const amountCents = Number(row.amount_cents ?? 0);
      const currentStatus = typeof row.status === 'string' ? row.status : 'pending';

      if (!stripeAccountId || !Number.isInteger(amountCents) || amountCents <= 0 || currentStatus === 'transferred') {
        continue;
      }

      const form = new URLSearchParams();
      form.set('amount', String(amountCents));
      form.set('currency', currency);
      form.set('destination', stripeAccountId);
      form.set('transfer_group', transferGroup);
      form.set('metadata[order_id]', orderId);
      if (sellerOrgId) {
        form.set('metadata[seller_organization_id]', sellerOrgId);
      }

      let stripeTransferId: string | null = null;
      let nextStatus: 'transferred' | 'failed' = 'failed';

      try {
        const res = await fetch('https://api.stripe.com/v1/transfers', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${stripeSecretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            ...(transferId ? { 'Idempotency-Key': `transfer_${orderId}_${transferId}` } : {}),
          },
          body: form.toString(),
        });
        if (res.ok) {
          const json = (await res.json()) as { id?: string };
          if (typeof json.id === 'string' && json.id.trim()) {
            stripeTransferId = json.id.trim();
            nextStatus = 'transferred';
          }
        }
      } catch {
        nextStatus = 'failed';
      }

      if (transferId && typeof transfersTable.update === 'function') {
        await transfersTable
          .update(
            nextStatus === 'transferred'
              ? { stripe_transfer_id: stripeTransferId, status: 'transferred' }
              : { status: 'failed' },
          )
          .eq('id', transferId);
      }

      results.push({
        id: transferId,
        sellerOrganizationId: sellerOrgId,
        stripeAccountId,
        amountCents,
        stripeTransferId,
        status: nextStatus,
      });
    }

    return results;
  }

  /** Creates a Stripe Connect Express onboarding link or records a non-prod sandbox account. */
  async onboardStripeConnect(rawInput: unknown) {
    const input = parseWithBadRequest(ConnectOnboardSchema, rawInput);
    const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim();
    const admin = this.getAdminClient();

    let existingAccountId: string | null = null;
    if (admin) {
      const integrationsTable = admin.from('external_integrations') as unknown as {
        select?: (cols: string) => {
          eq: (c: string, v: string) => {
            eq: (c: string, v: string) => {
              maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: unknown }>;
            };
          };
        };
      };
      if (typeof integrationsTable?.select === 'function') {
        try {
          const { data } = await integrationsTable
            .select('external_ref, config')
            .eq('organization_id', input.organizationId)
            .eq('provider', 'stripe_connect')
            .maybeSingle();
          if (data) {
            const cfg = data.config && typeof data.config === 'object' ? (data.config as Record<string, unknown>) : null;
            existingAccountId =
              (typeof data.external_ref === 'string' && data.external_ref.trim()) ||
              (typeof cfg?.accountId === 'string' && cfg.accountId.trim()) ||
              null;
          }
        } catch {
          // Ignore optional lookup errors on partial mocks
        }
      }
    }

    if (!stripeSecretKey) {
      if (process.env.NODE_ENV === 'production') {
        throw new ServiceUnavailableException('STRIPE_SECRET_KEY is not configured.');
      }
      const accountId =
        existingAccountId && existingAccountId.startsWith('acct_')
          ? existingAccountId
          : `acct_sandbox_${input.organizationId.replace(/-/g, '').slice(0, 14)}`;

      if (admin) {
        const { error } = await admin.from('external_integrations').upsert(
          {
            organization_id: input.organizationId,
            provider: 'stripe_connect',
            external_ref: accountId,
            config: { accountId, mode: 'sandbox', country: input.country },
            status: 'connected',
          },
          { onConflict: 'organization_id,provider' },
        );
        if (error) {
          throw new ServiceUnavailableException(`Failed to save Stripe Connect sandbox account: ${error.message}`);
        }
      }

      return {
        accountId,
        onboardingUrl: null as string | null,
        mode: 'sandbox' as const,
        persisted: Boolean(admin),
      };
    }

    let accountId =
      existingAccountId && existingAccountId.startsWith('acct_') && !existingAccountId.startsWith('acct_sandbox_')
        ? existingAccountId
        : null;

    if (!accountId) {
      const acctForm = new URLSearchParams();
      acctForm.set('type', 'express');
      acctForm.set('country', input.country);
      acctForm.set('capabilities[transfers][requested]', 'true');
      acctForm.set('capabilities[card_payments][requested]', 'true');
      acctForm.set('metadata[organization_id]', input.organizationId);
      if (input.email) {
        acctForm.set('email', input.email);
      }

      const acctRes = await fetch('https://api.stripe.com/v1/accounts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeSecretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: acctForm.toString(),
      });
      if (!acctRes.ok) {
        const errText = await acctRes.text();
        throw new BadGatewayException(`Stripe Connect account creation failed (${acctRes.status}): ${errText.slice(0, 200)}`);
      }
      const acctJson = (await acctRes.json()) as { id?: string };
      if (!acctJson.id) {
        throw new BadGatewayException('Stripe returned an incomplete Connect Express account.');
      }
      accountId = acctJson.id;
    }

    const appOrigin = getAppOrigin();
    const basePath = input.workspaceSlug ? `/w/${encodeURIComponent(input.workspaceSlug)}/admin` : '/marketplace';
    const refreshUrl = input.refreshUrl ?? `${appOrigin}${basePath}?connect=refresh`;
    const returnUrl = input.returnUrl ?? `${appOrigin}${basePath}?connect=return`;

    const linkForm = new URLSearchParams();
    linkForm.set('account', accountId);
    linkForm.set('refresh_url', refreshUrl);
    linkForm.set('return_url', returnUrl);
    linkForm.set('type', 'account_onboarding');

    const linkRes = await fetch('https://api.stripe.com/v1/account_links', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: linkForm.toString(),
    });
    if (!linkRes.ok) {
      const errText = await linkRes.text();
      throw new BadGatewayException(`Stripe Connect account link failed (${linkRes.status}): ${errText.slice(0, 200)}`);
    }
    const linkJson = (await linkRes.json()) as { url?: string };
    if (!linkJson.url) {
      throw new BadGatewayException('Stripe returned an incomplete Connect onboarding link.');
    }

    if (admin) {
      const { error } = await admin.from('external_integrations').upsert(
        {
          organization_id: input.organizationId,
          provider: 'stripe_connect',
          external_ref: accountId,
          config: { accountId, mode: 'stripe', onboardingUrl: linkJson.url, country: input.country },
          status: 'connected',
        },
        { onConflict: 'organization_id,provider' },
      );
      if (error) {
        throw new ServiceUnavailableException(`Failed to save Stripe Connect account: ${error.message}`);
      }
    }

    return {
      accountId,
      onboardingUrl: linkJson.url,
      mode: 'stripe' as const,
      persisted: Boolean(admin),
    };
  }

  /** Lists authenticated buyer marketplace orders and line items. */
  async listBuyerOrders(buyerUserId: string) {
    if (!buyerUserId) {
      throw new UnauthorizedException('Authentication required');
    }
    const admin = this.getAdminClient();
    if (!admin || !UUID_PATTERN.test(buyerUserId)) {
      return { persisted: false, orders: [] as Array<Record<string, unknown>> };
    }

    const { data: orderRows, error: ordersError } = await admin
      .from('marketplace_orders')
      .select(
        'id, buyer_user_id, status, currency, total_cents, platform_fee_cents, stripe_session_id, transfer_group, created_at, paid_at',
      )
      .eq('buyer_user_id', buyerUserId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (ordersError) {
      throw new ServiceUnavailableException(`Failed to load marketplace orders: ${ordersError.message}`);
    }

    const rows = Array.isArray(orderRows) ? orderRows : [];
    if (rows.length === 0) {
      return { persisted: true, orders: [] as Array<Record<string, unknown>> };
    }

    const orderIds = rows
      .map((row) => (row && typeof row === 'object' ? (row as Record<string, unknown>).id : null))
      .filter((id): id is string => typeof id === 'string');

    const { data: itemRows } = await admin
      .from('marketplace_order_items')
      .select('id, order_id, course_id, seller_organization_id, unit_amount_cents, platform_fee_cents, vendor_net_cents')
      .in('order_id', orderIds);

    const items = Array.isArray(itemRows) ? itemRows : [];
    const courseIds = Array.from(
      new Set(
        items
          .map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>).course_id : null))
          .filter((id): id is string => typeof id === 'string' && UUID_PATTERN.test(id)),
      ),
    );

    const courseTitleById = new Map<string, string>();
    if (courseIds.length > 0) {
      try {
        const coursesTable = admin.from('courses') as unknown as {
          select?: (cols: string) => {
            in: (col: string, vals: string[]) => Promise<{ data: unknown[] | null }>;
          };
        };
        if (typeof coursesTable?.select === 'function') {
          const { data: courseRows } = await coursesTable.select('id, title').in('id', courseIds);
          for (const course of courseRows ?? []) {
            if (course && typeof course === 'object') {
              const c = course as Record<string, unknown>;
              if (typeof c.id === 'string' && typeof c.title === 'string') {
                courseTitleById.set(c.id, c.title);
              }
            }
          }
        }
      } catch {
        // Course titles are optional enrichment on receipts
      }
    }

    const itemsByOrder = new Map<string, Array<Record<string, unknown>>>();
    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const oid = typeof item.order_id === 'string' ? item.order_id : '';
      if (!oid) continue;
      const courseId = String(item.course_id ?? '');
      const mapped = {
        id: String(item.id ?? ''),
        courseId,
        courseTitle: courseTitleById.get(courseId) ?? null,
        sellerOrganizationId: String(item.seller_organization_id ?? ''),
        unitAmountCents: Number(item.unit_amount_cents ?? 0),
        platformFeeCents: Number(item.platform_fee_cents ?? 0),
        vendorNetCents: Number(item.vendor_net_cents ?? 0),
      };
      const bucket = itemsByOrder.get(oid);
      if (bucket) {
        bucket.push(mapped);
      } else {
        itemsByOrder.set(oid, [mapped]);
      }
    }

    return {
      persisted: true,
      orders: rows.map((rawOrder) => {
        const order = rawOrder as Record<string, unknown>;
        const id = String(order.id ?? '');
        return {
          id,
          status: String(order.status ?? 'pending'),
          currency: String(order.currency ?? 'usd'),
          totalCents: Number(order.total_cents ?? 0),
          platformFeeCents: Number(order.platform_fee_cents ?? 0),
          transferGroup: String(order.transfer_group ?? ''),
          stripeSessionId: order.stripe_session_id ? String(order.stripe_session_id) : null,
          createdAt: String(order.created_at ?? ''),
          paidAt: order.paid_at ? String(order.paid_at) : null,
          items: itemsByOrder.get(id) ?? [],
        };
      }),
    };
  }

  /** Lists seller payout transfer ledger rows and Connect status for an organization. */
  async listOrganizationPayouts(organizationId: string) {
    if (!UUID_PATTERN.test(organizationId)) {
      throw new BadRequestException('Invalid organizationId');
    }

    const admin = this.getAdminClient();
    if (!admin) {
      return {
        organizationId,
        persisted: false,
        connectAccount: null as { accountId: string; status: string; mode: string } | null,
        summary: {
          totalTransferredCents: 0,
          totalSimulatedCents: 0,
          totalPendingCents: 0,
          totalFailedCents: 0,
        },
        payouts: [] as Array<Record<string, unknown>>,
      };
    }

    const { data: payoutRows, error } = await admin
      .from('vendor_payout_transfers')
      .select('id, order_id, seller_organization_id, stripe_account_id, amount_cents, stripe_transfer_id, status, created_at')
      .eq('seller_organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      throw new ServiceUnavailableException(`Failed to load organization payouts: ${error.message}`);
    }

    let connectAccount: { accountId: string; status: string; mode: string } | null = null;
    try {
      const integrationsTable = admin.from('external_integrations') as unknown as {
        select?: (cols: string) => {
          eq: (c: string, v: string) => {
            eq: (c: string, v: string) => {
              maybeSingle: () => Promise<{ data: Record<string, unknown> | null }>;
            };
          };
        };
      };
      if (typeof integrationsTable?.select === 'function') {
        const { data } = await integrationsTable
          .select('external_ref, config, status')
          .eq('organization_id', organizationId)
          .eq('provider', 'stripe_connect')
          .maybeSingle();
        if (data) {
          const cfg = data.config && typeof data.config === 'object' ? (data.config as Record<string, unknown>) : null;
          const accountId =
            (typeof data.external_ref === 'string' && data.external_ref.trim()) ||
            (typeof cfg?.accountId === 'string' && cfg.accountId.trim()) ||
            null;
          if (accountId) {
            connectAccount = {
              accountId,
              status: String(data.status ?? 'connected'),
              mode: typeof cfg?.mode === 'string' ? cfg.mode : accountId.startsWith('acct_sandbox_') ? 'sandbox' : 'stripe',
            };
          }
        }
      }
    } catch {
      // Optional enrichment
    }

    let totalTransferredCents = 0;
    let totalSimulatedCents = 0;
    let totalPendingCents = 0;
    let totalFailedCents = 0;

    const payouts = (Array.isArray(payoutRows) ? payoutRows : []).map((rawRow) => {
      const row = rawRow as Record<string, unknown>;
      const amountCents = Number(row.amount_cents ?? 0);
      const status = String(row.status ?? 'pending');
      if (status === 'transferred') totalTransferredCents += amountCents;
      else if (status === 'simulated') totalSimulatedCents += amountCents;
      else if (status === 'failed') totalFailedCents += amountCents;
      else totalPendingCents += amountCents;

      return {
        id: String(row.id ?? ''),
        orderId: String(row.order_id ?? ''),
        sellerOrganizationId: String(row.seller_organization_id ?? organizationId),
        stripeAccountId: row.stripe_account_id ? String(row.stripe_account_id) : null,
        amountCents,
        stripeTransferId: row.stripe_transfer_id ? String(row.stripe_transfer_id) : null,
        status,
        createdAt: String(row.created_at ?? ''),
      };
    });

    return {
      organizationId,
      persisted: true,
      connectAccount,
      summary: {
        totalTransferredCents,
        totalSimulatedCents,
        totalPendingCents,
        totalFailedCents,
      },
      payouts,
    };
  }

  private async grantCourseEnrollments(
    admin: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
    userId: string,
    courseIds: string[],
  ) {
    if (courseIds.length === 0) return;
    const rows = courseIds.map((courseId) => ({
      course_id: courseId,
      user_id: userId,
      source: 'marketplace_purchase',
    }));
    const { error } = await admin.from('course_enrollments').upsert(rows, { onConflict: 'course_id,user_id' });
    if (error) {
      throw new ServiceUnavailableException(`Failed to upsert course enrollments: ${error.message}`);
    }
  }

  /** Builds coordinated LiveKit WebRTC stage + Mux LL-HLS RTMP broadcast topology for webinars & HR panels. */
  planVideoSession(mode: 'hr_interview' | 'cohort_breakout' | 'webinar_10k', roomId: string) {
    if (mode === 'webinar_10k') {
      return {
        mode,
        stageEngine: 'livekit_webrtc',
        broadcastEngine: 'mux_ll_hls_dvr',
        egressTarget: `rtmp://live.mux.com/app/${roomId}`,
        chatLayer: 'ably_or_stream_chat',
        liveToVod: true,
      };
    }
    if (mode === 'cohort_breakout') {
      return {
        mode,
        stageEngine: process.env.CLOUDFLARE_REALTIME_APP_ID ? 'cloudflare_realtimekit' : 'livekit_webrtc',
        breakoutRoomsSupported: true,
      };
    }
    return {
      mode,
      stageEngine: 'livekit_webrtc',
      collaboration: ['monaco_yjs', 'excalidraw_mit', 'onlinecompiler_sandbox'],
      recordingEgress: 'room_composite_to_r2',
    };
  }

  /** Ensures a LiveKit Cloud room (including breakout sub-rooms) exists when credentials are configured. */
  async ensureLivekitRoom(roomId: string, mode: 'hr_interview' | 'cohort_breakout' | 'webinar_10k') {
    if (!ROOM_ID_PATTERN.test(roomId)) {
      throw new BadRequestException('Invalid roomId');
    }
    const client = getLivekitRoomService();
    if (!client) {
      return { provisioned: false, providerRoomId: null as string | null };
    }
    const parentRoomId = resolveParentRoomId(roomId);
    try {
      const room = await client.createRoom({
        name: roomId,
        emptyTimeout: 300,
        maxParticipants: mode === 'webinar_10k' ? 500 : 50,
        metadata: JSON.stringify({
          mode,
          ...(parentRoomId ? { parentRoomId, isBreakout: true } : {}),
        }),
      });
      return { provisioned: true, providerRoomId: room.sid || room.name || roomId };
    } catch (err) {
      console.warn('[commerce] LiveKit createRoom fallback:', err instanceof Error ? err.message : String(err));
      return { provisioned: false, providerRoomId: null as string | null };
    }
  }

  /** Lists active LiveKit Cloud participants in a room when credentials are configured. */
  async listLivekitParticipants(roomId: string) {
    if (!ROOM_ID_PATTERN.test(roomId)) {
      throw new BadRequestException('Invalid roomId');
    }
    const client = getLivekitRoomService();
    if (!client) {
      return { livekitConfigured: false, participants: [] as Array<{ identity: string; name: string; state: number }> };
    }
    try {
      const list = await client.listParticipants(roomId);
      return {
        livekitConfigured: true,
        participants: list.map((p) => ({
          identity: p.identity,
          name: p.name || p.identity,
          state: p.state,
        })),
      };
    } catch {
      return { livekitConfigured: true, participants: [] as Array<{ identity: string; name: string; state: number }> };
    }
  }

  /** Persists planned video topologies into live_video_sessions when Supabase admin client + valid UUID actor exist. */
  async persistVideoSession(input: {
    organizationId: string;
    roomId: string;
    title: string;
    mode: 'hr_interview' | 'cohort_breakout' | 'webinar_10k';
    stageEngine: string;
    broadcastEngine?: string;
    providerRoomId?: string | null;
    createdBy: string;
  }) {
    const admin = this.getAdminClient();
    if (!admin || !UUID_PATTERN.test(input.organizationId) || !UUID_PATTERN.test(input.createdBy)) {
      return { persisted: false, session: null as Record<string, unknown> | null };
    }

    const { data, error } = await admin
      .from('live_video_sessions')
      .upsert(
        {
          organization_id: input.organizationId,
          room_id: input.roomId,
          title: input.title,
          mode: input.mode,
          stage_engine: input.stageEngine === 'cloudflare_realtimekit' ? 'cloudflare_realtimekit' : 'livekit_webrtc',
          broadcast_engine: input.broadcastEngine === 'mux_ll_hls_dvr' ? 'mux_ll_hls_dvr' : 'none',
          ...(input.providerRoomId ? { provider_room_id: input.providerRoomId } : {}),
          created_by: input.createdBy,
        },
        { onConflict: 'organization_id,room_id' },
      )
      .select('id, organization_id, room_id, title, mode, stage_engine, broadcast_engine, course_id, provider_room_id, playback_url, status, created_at')
      .single();

    if (error) {
      console.warn('[commerce] Failed to persist live_video_sessions row:', error.message);
      return { persisted: false, session: null as Record<string, unknown> | null };
    }
    return { persisted: true, session: (data as Record<string, unknown>) ?? null };
  }

  /** Lists persisted live video sessions scoped strictly by organizationId. */
  async listVideoSessions(organizationId: string) {
    const admin = this.getAdminClient();
    if (!admin) {
      return { persisted: false, sessions: [] as Array<Record<string, unknown>> };
    }
    const { data, error } = await admin
      .from('live_video_sessions')
      .select('id, organization_id, room_id, title, mode, stage_engine, broadcast_engine, course_id, provider_room_id, playback_url, status, created_at')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      console.warn('[commerce] Failed to read live_video_sessions:', error.message);
      return { persisted: true, sessions: [] as Array<Record<string, unknown>> };
    }
    return { persisted: true, sessions: data ?? [] };
  }

  /** Reads one persisted live video session scoped strictly by organizationId + roomId. */
  async getVideoSession(organizationId: string, roomId: string) {
    if (!UUID_PATTERN.test(organizationId)) {
      throw new BadRequestException('Invalid organizationId');
    }
    if (!ROOM_ID_PATTERN.test(roomId)) {
      throw new BadRequestException('Invalid roomId');
    }
    const livekit = getLivekitConfig();
    const admin = this.getAdminClient();
    if (!admin) {
      return {
        persisted: false,
        found: false,
        session: null as Record<string, unknown> | null,
        ...livekit,
      };
    }

    const { data, error } = await admin
      .from('live_video_sessions')
      .select('id, organization_id, room_id, title, mode, stage_engine, broadcast_engine, course_id, provider_room_id, playback_url, status, created_at')
      .eq('organization_id', organizationId)
      .eq('room_id', roomId)
      .maybeSingle();

    if (error) {
      console.warn('[commerce] Failed to read live_video_sessions detail:', error.message);
      return {
        persisted: true,
        found: false,
        session: null as Record<string, unknown> | null,
        ...livekit,
      };
    }

    return {
      persisted: true,
      found: Boolean(data),
      session: (data as Record<string, unknown> | null) ?? null,
      ...livekit,
    };
  }

  private async resolveEffectiveWorkspaceRole(
    principal: RequestPrincipal | undefined,
    organizationId: string,
  ): Promise<WorkspaceRole> {
    if (!principal) return 'member';
    if (principal.role === 'admin' || principal.isDevPreview) {
      return 'instructor';
    }
    if (principal.orgId === organizationId && principal.workspaceRole) {
      return principal.workspaceRole as WorkspaceRole;
    }
    const tokenOrgMatch = principal.mentrilyOrgs?.find((item) => item.org_id === organizationId);
    if (tokenOrgMatch?.role) {
      return tokenOrgMatch.role as WorkspaceRole;
    }
    const admin = this.getAdminClient();
    if (admin && UUID_PATTERN.test(principal.sub)) {
      const { data } = await admin
        .from('organization_memberships')
        .select('role')
        .eq('organization_id', organizationId)
        .eq('user_id', principal.sub)
        .maybeSingle();
      if (typeof data?.role === 'string') {
        return data.role as WorkspaceRole;
      }
    }
    return 'member';
  }

  /** Mints a signed HS256 LiveKit / room participant JWT with role-scoped publish/subscribe grants. */
  async mintLiveRoomToken(
    roomId: string,
    rawInput: unknown,
    principal?: RequestPrincipal,
    ttlSeconds = 3600,
  ) {
    if (!ROOM_ID_PATTERN.test(roomId)) {
      throw new BadRequestException('Invalid roomId');
    }
    const input = parseWithBadRequest(MintLiveRoomTokenSchema, rawInput);
    const secret = process.env.LIVEKIT_API_SECRET?.trim() || process.env.PROCTORING_JWT_SECRET?.trim();
    if (!secret && process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('LIVEKIT_API_SECRET or PROCTORING_JWT_SECRET must be set in production');
    }
    const resolvedSecret = secret || 'dev-proctoring-secret-change-me';

    const parentRoomId = resolveParentRoomId(roomId);
    const admin = this.getAdminClient();
    let mode: 'hr_interview' | 'cohort_breakout' | 'webinar_10k' =
      input.mode ?? (parentRoomId ? 'cohort_breakout' : 'hr_interview');
    if (admin) {
      const { data: sessionRow } = await admin
        .from('live_video_sessions')
        .select('mode')
        .eq('organization_id', input.organizationId)
        .eq('room_id', roomId)
        .maybeSingle();
      if (
        sessionRow?.mode === 'hr_interview' ||
        sessionRow?.mode === 'cohort_breakout' ||
        sessionRow?.mode === 'webinar_10k'
      ) {
        mode = sessionRow.mode;
      } else if (parentRoomId) {
        const { data: parentRow } = await admin
          .from('live_video_sessions')
          .select('mode')
          .eq('organization_id', input.organizationId)
          .eq('room_id', parentRoomId)
          .maybeSingle();
        if (
          parentRow?.mode === 'hr_interview' ||
          parentRow?.mode === 'cohort_breakout' ||
          parentRow?.mode === 'webinar_10k'
        ) {
          mode = parentRow.mode;
        }
      }
    }

    if (parentRoomId) {
      await this.ensureLivekitRoom(roomId, mode);
    }

    const role = await this.resolveEffectiveWorkspaceRole(principal, input.organizationId);
    const isStaffOrHr = (STAFF_AND_HR_ROLES as readonly string[]).includes(role);
    const canPublish = mode === 'webinar_10k' ? isStaffOrHr : true;
    const canSubscribe = true;
    const canPublishData = true;

    const sub = principal?.sub ?? 'anonymous-dev';
    const participantMetadata = JSON.stringify({
      organizationId: input.organizationId,
      role,
      mode,
      ...(parentRoomId ? { parentRoomId } : {}),
    });
    const videoGrants = {
      roomJoin: true,
      room: roomId,
      canPublish,
      canSubscribe,
      canPublishData,
      ...(isStaffOrHr ? { roomAdmin: true } : {}),
    };

    const apiKey = process.env.LIVEKIT_API_KEY?.trim();
    const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
    let token: string;

    if (apiKey && apiSecret) {
      const at = new AccessToken(apiKey, apiSecret, {
        identity: sub,
        name: input.participantName ?? sub,
        ttl: ttlSeconds,
        metadata: participantMetadata,
      });
      at.addGrant(videoGrants);
      token = await at.toJwt();
    } else {
      const nowSec = Math.floor(Date.now() / 1000);
      const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(
        JSON.stringify({
          iss: 'mentrily-livekit-dev',
          sub,
          name: input.participantName ?? sub,
          nbf: nowSec,
          exp: nowSec + ttlSeconds,
          video: videoGrants,
          metadata: participantMetadata,
        }),
      ).toString('base64url');
      const sig = createHmac('sha256', resolvedSecret).update(`${header}.${payload}`).digest('base64url');
      token = `${header}.${payload}.${sig}`;
    }

    return {
      token,
      roomId,
      ...(parentRoomId ? { parentRoomId } : {}),
      organizationId: input.organizationId,
      mode,
      role,
      grants: videoGrants,
      expiresInSeconds: ttlSeconds,
      ...getLivekitConfig(),
    };
  }
}

@ApiTags('Commerce & Video')
@Controller('v1/commerce')
export class CommerceController {
  constructor(@Inject(CommerceService) private readonly service: CommerceService) {}

  @Public()
  @Post('marketplace/quote-split')
  @ApiOperation({ summary: 'Compute multi-vendor Stripe Connect transfer_group splits' })
  quoteSplit(@Body() body: unknown) {
    return this.service.calculateMarketplaceTransfers(body);
  }

  @Post('marketplace/checkout')
  @ApiOperation({ summary: 'Create authoritative Stripe Checkout Session or confirmed dev-sandbox purchase' })
  async checkoutMarketplace(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    if (!req?.principal?.sub) {
      throw new UnauthorizedException('Authentication required');
    }
    assertPrincipalScope(req.principal, 'courses:write');
    return this.service.checkoutMarketplace(body, req.principal.sub);
  }

  @Public()
  @Post('webhooks/stripe')
  @HttpCode(200)
  @ApiOperation({ summary: 'Verify Stripe webhook signature and fulfill marketplace course purchases' })
  async handleStripeWebhook(
    @Req() req: { rawBody?: Buffer },
    @Headers('stripe-signature') signature?: string | string[],
    @Body() body?: unknown,
  ) {
    return this.service.handleStripeWebhook(req.rawBody, normalizeHeader(signature), body);
  }

  @Post('connect/onboard')
  @ApiOperation({ summary: 'Create Stripe Connect Express onboarding URL or non-prod sandbox account' })
  async onboardConnect(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(ConnectOnboardSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, MANAGER_WORKSPACE_ROLES, 'courses:write');
    }
    return this.service.onboardStripeConnect(parsed);
  }

  @Get('orders')
  @ApiOperation({ summary: 'List authenticated buyer marketplace orders and purchased course items' })
  async listOrders(@Req() req?: { principal?: RequestPrincipal }) {
    if (!req?.principal?.sub) {
      throw new UnauthorizedException('Authentication required');
    }
    assertPrincipalScope(req.principal, 'courses:read');
    return this.service.listBuyerOrders(req.principal.sub);
  }

  @Get('payouts/:organizationId')
  @ApiOperation({ summary: 'List seller Stripe Connect payout transfers for an organization' })
  async listPayouts(
    @Param('organizationId') organizationId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validOrgId = parseWithBadRequest(z.string().uuid(), organizationId);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, validOrgId, MANAGER_WORKSPACE_ROLES, 'analytics:read');
    }
    return this.service.listOrganizationPayouts(validOrgId);
  }

  @Public()
  @Get('video/presets')
  @ApiOperation({ summary: 'List pre-configured HR Interview, Breakout, and 10k Mux Webinar modes' })
  videoPresets() {
    return {
      presets: [
        this.service.planVideoSession('hr_interview', 'acme-staff-swe-panel'),
        this.service.planVideoSession('cohort_breakout', 'university-alpha-lab-1'),
        this.service.planVideoSession('webinar_10k', 'zero-trust-launch-keynote'),
      ],
    };
  }

  @Get('video/sessions/:organizationId')
  @ApiOperation({ summary: 'List persisted LiveKit / Mux live video sessions for an authorized workspace' })
  async listVideoSessions(@Param('organizationId') organizationId: string, @Req() req?: { principal?: RequestPrincipal }) {
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, organizationId, STAFF_AND_HR_ROLES, 'courses:read');
    }
    return this.service.listVideoSessions(organizationId);
  }

  @Get('video/sessions/:organizationId/:roomId')
  @ApiOperation({ summary: 'Read a persisted LiveKit / Mux live video session for an authorized workspace member' })
  async getVideoSession(
    @Param('organizationId') organizationId: string,
    @Param('roomId') roomId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, organizationId, ALL_MEMBER_ROLES, 'courses:read');
    }
    return this.service.getVideoSession(organizationId, roomId);
  }

  @Get('video/sessions/:organizationId/:roomId/participants')
  @ApiOperation({ summary: 'List active LiveKit Cloud participants in a workspace live room' })
  async listRoomParticipants(
    @Param('organizationId') organizationId: string,
    @Param('roomId') roomId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, organizationId, ALL_MEMBER_ROLES, 'courses:read');
    }
    return this.service.listLivekitParticipants(roomId);
  }

  @Post('video/sessions/:roomId/token')
  @ApiOperation({ summary: 'Mint a signed role-scoped LiveKit participant token for a workspace live room' })
  async mintRoomToken(
    @Param('roomId') roomId: string,
    @Body() body: unknown,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const parsed = parseWithBadRequest(MintLiveRoomTokenSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, ALL_MEMBER_ROLES, 'courses:write');
    }
    return this.service.mintLiveRoomToken(roomId, parsed, req?.principal);
  }

  @Post('video/plan')
  @ApiOperation({ summary: 'Provision LiveKit WebRTC / Cloudflare RealtimeKit / Mux LL-HLS session topology' })
  async planVideo(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(PlanVideoSessionSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    }
    const plan = this.service.planVideoSession(parsed.mode, parsed.roomId);
    const livekitProvisioned =
      plan.stageEngine === 'livekit_webrtc'
        ? await this.service.ensureLivekitRoom(parsed.roomId, parsed.mode)
        : { provisioned: false, providerRoomId: null };
    let persisted = false;
    let session: Record<string, unknown> | null = null;
    if (req?.principal?.sub) {
      const saved = await this.service.persistVideoSession({
        organizationId: parsed.organizationId,
        roomId: parsed.roomId,
        title: parsed.title,
        mode: parsed.mode,
        stageEngine: plan.stageEngine,
        broadcastEngine: 'broadcastEngine' in plan ? plan.broadcastEngine : 'none',
        providerRoomId: livekitProvisioned.providerRoomId,
        createdBy: req.principal.sub,
      });
      persisted = saved.persisted;
      session = saved.session;
    }
    return {
      organizationId: parsed.organizationId,
      title: parsed.title,
      roomId: parsed.roomId,
      ...plan,
      ...getLivekitConfig(),
      livekitRoomProvisioned: livekitProvisioned.provisioned,
      providerRoomId: livekitProvisioned.providerRoomId,
      persisted,
      session,
    };
  }
}
