import { createHmac } from 'node:crypto';
import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommerceController, CommerceService } from './commerce.service.js';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const BUYER_ID = '33333333-3333-4333-8333-333333333333';
const ORDER_ID = '44444444-4444-4444-8444-444444444444';
const COURSE_A = '55555555-5555-4555-8555-555555555555';
const TRANSFER_A = '66666666-6666-4666-8666-666666666666';
const TRANSFER_B = '77777777-7777-4777-8777-777777777777';

function createCommerceMockAdmin(options: {
  orderRow?: Record<string, unknown> | null;
  orders?: Array<Record<string, unknown>>;
  orderItems?: Array<Record<string, unknown>>;
  courses?: Array<Record<string, unknown>>;
  transfers?: Array<Record<string, unknown>>;
  connectIntegration?: Record<string, unknown> | null;
}) {
  const updatedOrders: unknown[] = [];
  const updatedTransfers: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const upsertedEnrollments: unknown[] = [];
  const upsertedIntegrations: unknown[] = [];

  const from = vi.fn((table: string) => {
    if (table === 'marketplace_orders') {
      const chain = {
        select: vi.fn(),
        eq: vi.fn(),
        order: vi.fn(),
        limit: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({ data: options.orderRow ?? null, error: null }),
        update: vi.fn((patch: unknown) => {
          updatedOrders.push(patch);
          return { eq: vi.fn().mockResolvedValue({ error: null }) };
        }),
      };
      chain.select.mockReturnValue(chain);
      chain.eq.mockReturnValue(chain);
      chain.order.mockReturnValue(chain);
      chain.limit.mockResolvedValue({ data: options.orders ?? [], error: null });
      return chain;
    }

    if (table === 'marketplace_order_items') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ data: options.orderItems ?? [], error: null }),
          in: vi.fn().mockResolvedValue({ data: options.orderItems ?? [], error: null }),
        }),
      };
    }

    if (table === 'courses') {
      return {
        select: vi.fn().mockReturnValue({
          in: vi.fn().mockResolvedValue({ data: options.courses ?? [], error: null }),
        }),
      };
    }

    if (table === 'vendor_payout_transfers') {
      const chain = {
        select: vi.fn(),
        eq: vi.fn(),
        order: vi.fn(),
        limit: vi.fn(),
        update: vi.fn((patch: Record<string, unknown>) => ({
          eq: vi.fn(async (_col: string, val: string) => {
            updatedTransfers.push({ id: val, patch });
            return { error: null };
          }),
        })),
        then: (resolve: (val: unknown) => unknown) =>
          Promise.resolve({ data: options.transfers ?? [], error: null }).then(resolve),
      };
      chain.select.mockReturnValue(chain);
      chain.eq.mockReturnValue(chain);
      chain.order.mockReturnValue(chain);
      chain.limit.mockResolvedValue({ data: options.transfers ?? [], error: null });
      return chain;
    }

    if (table === 'course_enrollments') {
      return {
        upsert: vi.fn(async (rows: unknown) => {
          upsertedEnrollments.push(rows);
          return { error: null };
        }),
      };
    }

    if (table === 'external_integrations') {
      const chain = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({ data: options.connectIntegration ?? null, error: null }),
        upsert: vi.fn(async (row: unknown) => {
          upsertedIntegrations.push(row);
          return { error: null };
        }),
      };
      chain.select.mockReturnValue(chain);
      chain.eq.mockReturnValue(chain);
      return chain;
    }

    return {};
  });

  return {
    admin: { from },
    updatedOrders,
    updatedTransfers,
    upsertedEnrollments,
    upsertedIntegrations,
  };
}

describe('Workstream F3 — Stripe Connect Transfers, Onboarding, Orders & Payouts', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
  });

  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
  });

  it('executes Stripe Connect transfers on webhook and marks failures without rolling back enrollment', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_f3';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_f3';

    const service = new CommerceService();
    const mock = createCommerceMockAdmin({
      orderRow: {
        id: ORDER_ID,
        buyer_user_id: BUYER_ID,
        status: 'pending',
        stripe_session_id: 'cs_f3_1',
        currency: 'usd',
        transfer_group: 'order_f3_group',
      },
      orderItems: [{ course_id: COURSE_A }],
      transfers: [
        {
          id: TRANSFER_A,
          seller_organization_id: ORG_A,
          stripe_account_id: 'acct_vendor_ok',
          amount_cents: 8500,
          status: 'pending',
          stripe_transfer_id: null,
        },
        {
          id: TRANSFER_B,
          seller_organization_id: ORG_B,
          stripe_account_id: 'acct_vendor_fail',
          amount_cents: 4250,
          status: 'pending',
          stripe_transfer_id: null,
        },
      ],
    });
    vi.spyOn(service as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(mock.admin);

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'tr_live_123' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'insufficient funds' } }), { status: 400 }));

    const payload = JSON.stringify({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_f3_1',
          payment_status: 'paid',
          payment_intent: 'pi_f3_1',
          metadata: { order_id: ORDER_ID },
        },
      },
    });
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', 'whsec_test_f3').update(`${ts}.${payload}`).digest('hex');

    const result = await service.handleStripeWebhook(Buffer.from(payload, 'utf8'), `t=${ts},v1=${sig}`);

    expect(result).toMatchObject({
      received: true,
      paid: true,
      orderId: ORDER_ID,
      enrolledCourseIds: [COURSE_A],
    });
    expect(mock.upsertedEnrollments[0]).toEqual([
      { course_id: COURSE_A, user_id: BUYER_ID, source: 'marketplace_purchase' },
    ]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      'https://api.stripe.com/v1/transfers',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('transfer_group=order_f3_group'),
      }),
    );
    expect(mock.updatedTransfers).toEqual([
      { id: TRANSFER_A, patch: { stripe_transfer_id: 'tr_live_123', status: 'transferred' } },
      { id: TRANSFER_B, patch: { status: 'failed' } },
    ]);
  });

  it('onboards Stripe Connect Express (sandbox & live) with MANAGER_WORKSPACE_ROLES + courses:write RBAC', async () => {
    const service = new CommerceService();
    const mock = createCommerceMockAdmin({});
    vi.spyOn(service as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(mock.admin);
    const controller = new CommerceController(service);

    const instructorPrincipal = { sub: BUYER_ID, role: 'authenticated', orgId: ORG_A, workspaceRole: 'instructor' };
    const adminPrincipal = { sub: BUYER_ID, role: 'authenticated', orgId: ORG_A, workspaceRole: 'partner_admin' };
    const readKey = { sub: 'k1', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['analytics:read'] };

    await expect(
      controller.onboardConnect({ organizationId: ORG_A }, { principal: instructorPrincipal }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.onboardConnect({ organizationId: ORG_A }, { principal: readKey }),
    ).rejects.toThrow(ForbiddenException);

    const sandboxRes = await controller.onboardConnect(
      { organizationId: ORG_A, workspaceSlug: 'mit-cs' },
      { principal: adminPrincipal },
    );
    expect(sandboxRes).toMatchObject({
      mode: 'sandbox',
      onboardingUrl: null,
      persisted: true,
    });
    expect(sandboxRes.accountId).toMatch(/^acct_sandbox_/);
    expect(mock.upsertedIntegrations[0]).toMatchObject({
      organization_id: ORG_A,
      provider: 'stripe_connect',
      external_ref: sandboxRes.accountId,
      status: 'connected',
    });

    process.env.STRIPE_SECRET_KEY = 'sk_test_f3';
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'acct_express_999' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ url: 'https://connect.stripe.com/setup/e/acct_express_999' }), { status: 200 }),
      );

    const liveRes = await controller.onboardConnect(
      { organizationId: ORG_A, workspaceSlug: 'mit-cs' },
      { principal: adminPrincipal },
    );
    expect(liveRes).toEqual({
      accountId: 'acct_express_999',
      onboardingUrl: 'https://connect.stripe.com/setup/e/acct_express_999',
      mode: 'stripe',
      persisted: true,
    });
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      'https://api.stripe.com/v1/accounts',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      'https://api.stripe.com/v1/account_links',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('lists authenticated buyer orders + items and enforces org manager RBAC on payouts ledger', async () => {
    const service = new CommerceService();
    const mock = createCommerceMockAdmin({
      orders: [
        {
          id: ORDER_ID,
          buyer_user_id: BUYER_ID,
          status: 'paid',
          currency: 'usd',
          total_cents: 14900,
          platform_fee_cents: 2235,
          stripe_session_id: 'cs_f3_1',
          transfer_group: 'order_f3_group',
          created_at: '2026-11-27T10:00:00Z',
          paid_at: '2026-11-27T10:01:00Z',
        },
      ],
      orderItems: [
        {
          id: 'item-1',
          order_id: ORDER_ID,
          course_id: COURSE_A,
          seller_organization_id: ORG_A,
          unit_amount_cents: 14900,
          platform_fee_cents: 2235,
          vendor_net_cents: 12665,
        },
      ],
      courses: [{ id: COURSE_A, title: 'Zero Trust Packet Lab' }],
      transfers: [
        {
          id: TRANSFER_A,
          order_id: ORDER_ID,
          seller_organization_id: ORG_A,
          stripe_account_id: 'acct_express_999',
          amount_cents: 12665,
          stripe_transfer_id: 'tr_live_123',
          status: 'transferred',
          created_at: '2026-11-27T10:01:05Z',
        },
      ],
      connectIntegration: {
        external_ref: 'acct_express_999',
        config: { accountId: 'acct_express_999', mode: 'stripe' },
        status: 'connected',
      },
    });
    vi.spyOn(service as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(mock.admin);
    const controller = new CommerceController(service);

    await expect(controller.listOrders({ principal: undefined })).rejects.toThrow(UnauthorizedException);
    await expect(
      controller.listOrders({
        principal: { sub: BUYER_ID, role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['analytics:read'] },
      }),
    ).rejects.toThrow(ForbiddenException);

    const ordersRes = await controller.listOrders({
      principal: { sub: BUYER_ID, role: 'authenticated' },
    });
    expect(ordersRes.persisted).toBe(true);
    expect(ordersRes.orders).toHaveLength(1);
    expect(ordersRes.orders[0]).toMatchObject({
      id: ORDER_ID,
      status: 'paid',
      totalCents: 14900,
      items: [
        {
          courseId: COURSE_A,
          courseTitle: 'Zero Trust Packet Lab',
          unitAmountCents: 14900,
          vendorNetCents: 12665,
        },
      ],
    });

    await expect(
      controller.listPayouts('not-a-uuid', {
        principal: { sub: BUYER_ID, role: 'authenticated', orgId: ORG_A, workspaceRole: 'owner' },
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      controller.listPayouts(ORG_A, {
        principal: { sub: BUYER_ID, role: 'authenticated', orgId: ORG_A, workspaceRole: 'instructor' },
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.listPayouts(ORG_A, {
        principal: { sub: 'k2', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['courses:write'] },
      }),
    ).rejects.toThrow(ForbiddenException);

    const payoutsRes = await controller.listPayouts(ORG_A, {
      principal: { sub: 'k1', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['analytics:read'] },
    });
    expect(payoutsRes).toMatchObject({
      organizationId: ORG_A,
      persisted: true,
      connectAccount: { accountId: 'acct_express_999', mode: 'stripe', status: 'connected' },
      summary: {
        totalTransferredCents: 12665,
        totalSimulatedCents: 0,
        totalPendingCents: 0,
        totalFailedCents: 0,
      },
    });
    expect(payoutsRes.payouts).toHaveLength(1);
  });
});
