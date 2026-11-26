import { Body, Controller, Get, Inject, Injectable, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PlanVideoSessionSchema } from '@mentrily/contracts';
import { z } from 'zod';
import { Public, type RequestPrincipal } from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';
import { STAFF_AND_HR_ROLES, assertWorkspaceAccess } from '../../common/tenant-access.js';
import { parseWithBadRequest } from '../../common/zod-body.js';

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

@Injectable()
export class CommerceService {
  /**
   * Computes Stripe Connect Separate Charges & Transfers allocations across multiple course vendors.
   * Uses exact integer cent rounding so multi-vendor marketplace carts never drift by 1 cent.
   */
  calculateMarketplaceTransfers(rawInput: unknown) {
    const input = parseWithBadRequest(SplitCheckoutSchema, rawInput);
    const transfersByVendor = new Map<string, { vendorAccountId: string; grossCents: number; platformFeeCents: number; netTransferCents: number }>();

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

  /** Persists planned video topologies into live_video_sessions when Supabase admin client + valid UUID actor exist. */
  async persistVideoSession(input: {
    organizationId: string;
    roomId: string;
    title: string;
    mode: 'hr_interview' | 'cohort_breakout' | 'webinar_10k';
    stageEngine: string;
    broadcastEngine?: string;
    createdBy: string;
  }) {
    const admin = getSupabaseAdminClient();
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!admin || !uuidPattern.test(input.organizationId) || !uuidPattern.test(input.createdBy)) {
      return { persisted: false };
    }

    const { error } = await admin.from('live_video_sessions').upsert(
      {
        organization_id: input.organizationId,
        room_id: input.roomId,
        title: input.title,
        mode: input.mode,
        stage_engine: input.stageEngine === 'cloudflare_realtimekit' ? 'cloudflare_realtimekit' : 'livekit_webrtc',
        broadcast_engine: input.broadcastEngine === 'mux_ll_hls_dvr' ? 'mux_ll_hls_dvr' : 'none',
        created_by: input.createdBy,
      },
      { onConflict: 'organization_id,room_id' },
    );

    if (error) {
      console.warn('[commerce] Failed to persist live_video_sessions row:', error.message);
      return { persisted: false };
    }
    return { persisted: true };
  }

  /** Lists persisted live video sessions scoped strictly by organizationId. */
  async listVideoSessions(organizationId: string) {
    const admin = getSupabaseAdminClient();
    if (!admin) {
      return { persisted: false, sessions: [] as Array<Record<string, unknown>> };
    }
    const { data, error } = await admin
      .from('live_video_sessions')
      .select('id, organization_id, room_id, title, mode, stage_engine, broadcast_engine, created_at')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      console.warn('[commerce] Failed to read live_video_sessions:', error.message);
      return { persisted: true, sessions: [] as Array<Record<string, unknown>> };
    }
    return { persisted: true, sessions: data ?? [] };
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
  listVideoSessions(@Param('organizationId') organizationId: string, @Req() req?: { principal?: RequestPrincipal }) {
    if (req !== undefined) {
      assertWorkspaceAccess(req.principal, organizationId, STAFF_AND_HR_ROLES);
    }
    return this.service.listVideoSessions(organizationId);
  }

  @Post('video/plan')
  @ApiOperation({ summary: 'Provision LiveKit WebRTC / Cloudflare RealtimeKit / Mux LL-HLS session topology' })
  planVideo(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(PlanVideoSessionSchema, body);
    if (req !== undefined) {
      assertWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES);
    }
    const plan = this.service.planVideoSession(parsed.mode, parsed.roomId);
    if (req?.principal?.sub) {
      void this.service.persistVideoSession({
        organizationId: parsed.organizationId,
        roomId: parsed.roomId,
        title: parsed.title,
        mode: parsed.mode,
        stageEngine: plan.stageEngine,
        broadcastEngine: 'broadcastEngine' in plan ? plan.broadcastEngine : 'none',
        createdBy: req.principal.sub,
      });
    }
    return {
      organizationId: parsed.organizationId,
      title: parsed.title,
      roomId: parsed.roomId,
      ...plan,
      livekitUrl: process.env.LIVEKIT_URL ?? 'wss://livekit.local.mentrily.dev',
      livekitConfigured: Boolean(process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET),
    };
  }
}
