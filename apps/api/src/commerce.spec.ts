import { createHmac } from 'node:crypto';
import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyBearerJwt } from './common/api-auth.guard.js';
import { CommerceController, CommerceService } from './modules/commerce/commerce.service.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const COURSE_A = '22222222-2222-4222-8222-222222222221';
const COURSE_B = '22222222-2222-4222-8222-222222222222';
const BUYER_ID = '33333333-3333-4333-8333-333333333333';

function createMockSupabaseAdmin(options: {
  courses?: Array<Record<string, unknown>>;
  integrations?: Array<Record<string, unknown>>;
  orderRow?: Record<string, unknown> | null;
  orderItems?: Array<Record<string, unknown>>;
  videoSession?: Record<string, unknown> | null;
  membershipRole?: string | null;
}) {
  const insertedOrders: unknown[] = [];
  const updatedOrders: unknown[] = [];
  const insertedItems: unknown[] = [];
  const insertedTransfers: unknown[] = [];
  const upsertedEnrollments: unknown[] = [];
  const upsertedVideoSessions: unknown[] = [];

  const from = vi.fn((table: string) => {
    if (table === 'courses') {
      return {
        select: vi.fn().mockReturnValue({
          in: vi.fn().mockResolvedValue({ data: options.courses ?? [], error: null }),
        }),
      };
    }
    if (table === 'external_integrations') {
      const chain = {
        select: vi.fn(),
        in: vi.fn(),
        eq: vi.fn(),
        then: (resolve: (val: unknown) => unknown) =>
          Promise.resolve({ data: options.integrations ?? [], error: null }).then(resolve),
      };
      chain.select.mockReturnValue(chain);
      chain.in.mockReturnValue(chain);
      chain.eq.mockReturnValue(chain);
      return chain;
    }
    if (table === 'marketplace_orders') {
      const selectChain = {
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: options.orderRow ?? null, error: null }),
        }),
      };
      return {
        insert: vi.fn(async (row: unknown) => {
          insertedOrders.push(row);
          return { error: null };
        }),
        update: vi.fn((patch: unknown) => {
          updatedOrders.push(patch);
          return {
            eq: vi.fn().mockResolvedValue({ error: null }),
          };
        }),
        select: vi.fn().mockReturnValue(selectChain),
      };
    }
    if (table === 'marketplace_order_items') {
      return {
        insert: vi.fn(async (rows: unknown) => {
          insertedItems.push(rows);
          return { error: null };
        }),
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ data: options.orderItems ?? [], error: null }),
        }),
      };
    }
    if (table === 'vendor_payout_transfers') {
      return {
        insert: vi.fn(async (rows: unknown) => {
          insertedTransfers.push(rows);
          return { error: null };
        }),
      };
    }
    if (table === 'course_enrollments') {
      return {
        upsert: vi.fn(async (rows: unknown) => {
          upsertedEnrollments.push(rows);
          return { error: null };
        }),
      };
    }
    if (table === 'live_video_sessions') {
      const chain = {
        select: vi.fn(),
        eq: vi.fn(),
        order: vi.fn(),
        limit: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({ data: options.videoSession ?? null, error: null }),
        upsert: vi.fn((row: unknown) => {
          upsertedVideoSessions.push(row);
          return {
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({ data: { id: 'vid-1', ...(row as object) }, error: null }),
            }),
          };
        }),
      };
      chain.select.mockReturnValue(chain);
      chain.eq.mockReturnValue(chain);
      chain.order.mockReturnValue(chain);
      chain.limit.mockResolvedValue({ data: options.videoSession ? [options.videoSession] : [], error: null });
      return chain;
    }
    if (table === 'organization_memberships') {
      const chain = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: options.membershipRole ? { role: options.membershipRole } : null,
          error: null,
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
    insertedOrders,
    updatedOrders,
    insertedItems,
    insertedTransfers,
    upsertedEnrollments,
    upsertedVideoSessions,
  };
}

describe('CommerceService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.LIVEKIT_API_SECRET;
    delete process.env.LIVEKIT_API_KEY;
  });

  it('computes exact multi-vendor Stripe Connect separate transfer splits', () => {
    const commerce = new CommerceService();
    const quote = commerce.calculateMarketplaceTransfers({
      transferGroup: 'order_123',
      platformFeeBps: 1500,
      items: [
        {
          courseId: '11111111-1111-4111-8111-111111111111',
          vendorConnectAccountId: 'acct_vendor_a',
          unitAmountCents: 10000,
          quantity: 1,
        },
        {
          courseId: '22222222-2222-4222-8222-222222222222',
          vendorConnectAccountId: 'acct_vendor_b',
          unitAmountCents: 20000,
          quantity: 1,
        },
      ],
    });

    expect(quote.totalChargeCents).toBe(30000);
    expect(quote.totalPlatformFeeCents).toBe(4500);
    expect(quote.transfers).toHaveLength(2);
    expect(quote.transfers[0]?.netTransferCents).toBe(8500);
    expect(quote.transfers[1]?.netTransferCents).toBe(17000);
  });

  it('plans webinar_10k over LiveKit RTMP Egress -> Mux LL-HLS and handles zero-DB session listings safely', async () => {
    const commerce = new CommerceService();
    const plan = commerce.planVideoSession('webinar_10k', 'webinar-key-1');
    expect(plan.broadcastEngine).toBe('mux_ll_hls_dvr');
    expect(plan.egressTarget).toContain('rtmp://live.mux.com/app/');

    const sessions = await commerce.listVideoSessions(ORG_ID);
    expect(Array.isArray(sessions.sessions)).toBe(true);
  });

  it('rejects unpublished or missing courses during authoritative marketplace checkout', async () => {
    const commerce = new CommerceService();
    const mock = createMockSupabaseAdmin({
      courses: [
        {
          id: COURSE_A,
          organization_id: ORG_ID,
          title: 'Unpublished Draft',
          status: 'draft',
          visibility: 'marketplace',
          price_cents: 4900,
          currency: 'usd',
        },
      ],
    });
    vi.spyOn(commerce as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(mock.admin);

    await expect(
      commerce.checkoutMarketplace({ courseIds: [COURSE_A], confirmSandbox: true }, BUYER_ID),
    ).rejects.toThrow(BadRequestException);

    await expect(
      commerce.checkoutMarketplace({ courseIds: [COURSE_B], confirmSandbox: true }, BUYER_ID),
    ).rejects.toThrow(BadRequestException);
  });

  it('completes sandbox checkout when STRIPE_SECRET_KEY is unset and enrolls buyer', async () => {
    const commerce = new CommerceService();
    const mock = createMockSupabaseAdmin({
      courses: [
        {
          id: COURSE_A,
          organization_id: ORG_ID,
          title: 'Zero Trust Labs',
          status: 'published',
          visibility: 'marketplace',
          price_cents: 14900,
          currency: 'usd',
        },
      ],
      integrations: [
        {
          organization_id: ORG_ID,
          external_ref: 'acct_seller_123',
          config: {},
          status: 'connected',
        },
      ],
    });
    vi.spyOn(commerce as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(mock.admin);

    const result = await commerce.checkoutMarketplace({ courseIds: [COURSE_A], confirmSandbox: true }, BUYER_ID);

    expect(result.mode).toBe('sandbox');
    expect(result.status).toBe('paid');
    expect(result.totalCents).toBe(14900);
    expect(mock.insertedOrders[0]).toMatchObject({
      buyer_user_id: BUYER_ID,
      status: 'paid',
      total_cents: 14900,
    });
    expect(mock.insertedTransfers[0]).toEqual([
      expect.objectContaining({
        seller_organization_id: ORG_ID,
        stripe_account_id: 'acct_seller_123',
        amount_cents: 12665,
        status: 'simulated',
      }),
    ]);
    expect(mock.upsertedEnrollments[0]).toEqual([
      {
        course_id: COURSE_A,
        user_id: BUYER_ID,
        source: 'marketplace_purchase',
      },
    ]);
  });

  it('creates a Stripe Checkout Session with transfer_group when STRIPE_SECRET_KEY is set and verifies webhook', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_123';

    const commerce = new CommerceService();
    const mock = createMockSupabaseAdmin({
      courses: [
        {
          id: COURSE_A,
          organization_id: ORG_ID,
          title: 'GPU Fine-Tuning',
          status: 'published',
          visibility: 'marketplace',
          price_cents: 19900,
          currency: 'usd',
        },
      ],
      orderRow: {
        id: '44444444-4444-4444-8444-444444444444',
        buyer_user_id: BUYER_ID,
        status: 'pending',
        stripe_session_id: 'cs_test_999',
      },
      orderItems: [{ course_id: COURSE_A }],
    });
    vi.spyOn(commerce as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(mock.admin);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'cs_test_999', url: 'https://checkout.stripe.com/c/pay/cs_test_999' }), {
        status: 200,
      }),
    );

    const checkout = await commerce.checkoutMarketplace({ courseIds: [COURSE_A] }, BUYER_ID);
    expect(checkout.mode).toBe('stripe');
    expect(checkout.checkoutUrl).toBe('https://checkout.stripe.com/c/pay/cs_test_999');
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.stripe.com/v1/checkout/sessions',
      expect.objectContaining({ method: 'POST' }),
    );

    const webhookPayload = JSON.stringify({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_999',
          payment_status: 'paid',
          payment_intent: 'pi_test_123',
          client_reference_id: '44444444-4444-4444-8444-444444444444',
          metadata: { order_id: '44444444-4444-4444-8444-444444444444' },
        },
      },
    });
    const rawBody = Buffer.from(webhookPayload, 'utf8');
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', 'whsec_test_123').update(`${ts}.${webhookPayload}`).digest('hex');

    await expect(
      commerce.handleStripeWebhook(rawBody, `t=${ts},v1=${'0'.repeat(64)}`),
    ).rejects.toThrow(UnauthorizedException);

    const webhookRes = await commerce.handleStripeWebhook(rawBody, `t=${ts},v1=${sig}`);
    expect(webhookRes).toMatchObject({ received: true, paid: true, enrolledCourseIds: [COURSE_A] });
    expect(mock.updatedOrders.some((patch) => (patch as { status?: string }).status === 'paid')).toBe(true);
    expect(mock.upsertedEnrollments[0]).toEqual([
      {
        course_id: COURSE_A,
        user_id: BUYER_ID,
        source: 'marketplace_purchase',
      },
    ]);
  });

  it('mints role-scoped LiveKit room JWTs and enforces workspace membership', async () => {
    process.env.LIVEKIT_API_SECRET = 'lk_secret_value';
    process.env.LIVEKIT_API_KEY = 'lk_key_123';

    const commerce = new CommerceService();
    const mock = createMockSupabaseAdmin({
      videoSession: {
        id: '55555555-5555-4555-8555-555555555555',
        organization_id: ORG_ID,
        room_id: 'launch-keynote',
        title: 'Launch Keynote',
        mode: 'webinar_10k',
        stage_engine: 'livekit_webrtc',
        broadcast_engine: 'mux_ll_hls_dvr',
        status: 'ready',
      },
    });
    vi.spyOn(commerce as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(mock.admin);

    const controller = new CommerceController(commerce);

    await expect(
      controller.mintRoomToken(
        'launch-keynote',
        { organizationId: ORG_ID },
        { principal: { sub: BUYER_ID, role: 'authenticated', orgId: '99999999-9999-4999-8999-999999999999', workspaceRole: 'owner' } },
      ),
    ).rejects.toThrow(ForbiddenException);

    const attendeeRes = await controller.mintRoomToken(
      'launch-keynote',
      { organizationId: ORG_ID },
      { principal: { sub: BUYER_ID, role: 'authenticated', orgId: ORG_ID, workspaceRole: 'member' } },
    );
    expect(attendeeRes.grants.canPublish).toBe(false);
    expect(attendeeRes.grants.canSubscribe).toBe(true);
    expect(verifyBearerJwt(attendeeRes.token, 'lk_secret_value')?.sub).toBe(BUYER_ID);

    const hostRes = await controller.mintRoomToken(
      'launch-keynote',
      { organizationId: ORG_ID },
      { principal: { sub: BUYER_ID, role: 'authenticated', orgId: ORG_ID, workspaceRole: 'instructor' } },
    );
    expect(hostRes.grants.canPublish).toBe(true);
    expect(hostRes.grants.roomAdmin).toBe(true);
  });
});
