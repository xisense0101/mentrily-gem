import { describe, expect, it } from 'vitest';
import { CommerceService } from './modules/commerce/commerce.service.js';

describe('CommerceService', () => {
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

    const sessions = await commerce.listVideoSessions('11111111-1111-4111-8111-111111111111');
    expect(Array.isArray(sessions.sessions)).toBe(true);
  });
});
