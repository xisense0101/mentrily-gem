import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, Inject, Injectable, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type LabCapabilityRequirements,
  type LabRuntime,
  LaunchLabSessionSchema,
  selectOptimalLabRuntime,
} from '@mentrily/contracts';
import { z } from 'zod';
import { Public, type RequestPrincipal } from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';
import {
  ALL_MEMBER_ROLES,
  AUTHOR_WORKSPACE_ROLES,
  MANAGER_WORKSPACE_ROLES,
  verifyWorkspaceAccess,
} from '../../common/tenant-access.js';
import { parseWithBadRequest } from '../../common/zod-body.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ExtendedLaunchLabSessionSchema = LaunchLabSessionSchema.extend({
  unitId: z.string().uuid().optional(),
  presetId: z.string().trim().min(1).max(120).optional(),
});

export interface PersistedLabSession {
  id: string;
  organizationId: string;
  unitId: string | null;
  userId: string;
  provider: LabRuntime;
  presetId: string;
  sandboxId: string;
  status: 'ready' | 'preview_simulated' | 'terminated' | 'error';
  launchPath?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LabLaunchDescriptor {
  runtime: LabRuntime;
  executionMode: 'browser_wasm' | 'cloud_microvm' | 'cloud_gpu' | 'isolated_cyber_range';
  isolationHeadersRequired?: Record<string, string>;
  configured: boolean;
  notes: string;
}

const LAB_CATALOG = [
  {
    id: 'cyber-packet-triage',
    title: 'Cyber Defense: Packet Capture & Firewall Triage',
    domain: 'Cybersecurity',
    requirements: {
      track: 'cyber_single_vm' as const,
      requiresGpu: false,
      requiresRawSockets: true,
      requiresMultiNodeNetwork: false,
    },
    template: 'e2b-cyber-kali-lite',
    templateId: 'e2b-cyber-kali-lite',
    summary: 'Capture anomalous beacons via tcpdump/nmap inside an E2B Firecracker microVM (<200ms boot).',
  },
  {
    id: 'ai-lora-finetuning',
    title: 'AI Engineering: QLoRA Fine-Tuning on NVIDIA T4 GPU',
    domain: 'AI / ML',
    requirements: {
      track: 'ai_gpu' as const,
      requiresGpu: true,
      requiresRawSockets: false,
      requiresMultiNodeNetwork: false,
    },
    template: 'modal-t4-pytorch-2.6',
    templateId: 'modal-t4-pytorch-2.6',
    summary: 'Train, benchmark, and serve quantized adapters inside ephemeral Modal NVIDIA GPU sandboxes.',
  },
  {
    id: 'ds-pyodide-notebook',
    title: 'Data Science: In-Browser Pyodide Pandas Notebook',
    domain: 'Data Science',
    requirements: {
      track: 'data_notebook' as const,
      requiresGpu: false,
      requiresRawSockets: false,
      requiresMultiNodeNetwork: false,
    },
    template: 'jupyterlite-pyodide-wasm',
    templateId: 'jupyterlite-pyodide-wasm',
    summary: 'Zero-server WASM Python/NumPy notebook graded via postMessage checkpoints.',
  },
  {
    id: 'web-react-container',
    title: 'Frontend Engineering: WebContainers Full-Stack Node Sandbox',
    domain: 'Software',
    requirements: {
      track: 'frontend_node' as const,
      requiresGpu: false,
      requiresRawSockets: false,
      requiresMultiNodeNetwork: false,
    },
    template: 'webcontainer-node-24',
    templateId: 'webcontainer-node-24',
    summary: 'Boot full Node.js & Vite apps on dedicated /lab/web COOP+COEP origin.',
  },
] as const;

const PRESET_ALIASES: Record<string, (typeof LAB_CATALOG)[number]['id']> = {
  'cyber-network-triage': 'cyber-packet-triage',
  'ai-gpu-finetune': 'ai-lora-finetuning',
};

function mapDbLabSession(row: Record<string, unknown>): PersistedLabSession {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    unitId: typeof row.unit_id === 'string' ? row.unit_id : null,
    userId: String(row.user_id),
    provider: row.provider as LabRuntime,
    presetId: String(row.preset_id),
    sandboxId: String(row.sandbox_id),
    status: row.status as PersistedLabSession['status'],
    launchPath: typeof row.launch_path === 'string' ? row.launch_path : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

@Injectable()
export class LabsService {
  private readonly memorySessions = new Map<string, PersistedLabSession[]>();

  getCatalog() {
    return LAB_CATALOG.map((item) => ({
      ...item,
      resolved: this.describeRuntime(item.requirements),
    }));
  }

  private resolvePreset(presetId: string | undefined, track: LabCapabilityRequirements['track']) {
    if (presetId) {
      const normalized = PRESET_ALIASES[presetId] ?? presetId;
      const byId = LAB_CATALOG.find((item) => item.id === normalized);
      if (byId) return byId;
    }
    return LAB_CATALOG.find((item) => item.requirements.track === track);
  }

  private resolveCompatibleRuntime(requirements: LabCapabilityRequirements, override?: LabRuntime): LabRuntime {
    const optimal = selectOptimalLabRuntime(requirements);
    if (!override) return optimal;
    if (requirements.requiresGpu && override !== 'modal') return optimal;
    if (requirements.requiresMultiNodeNetwork && override !== 'kata') return optimal;
    if (requirements.requiresRawSockets && override !== 'e2b' && override !== 'kata') return optimal;
    return override;
  }

  describeRuntime(requirements: LabCapabilityRequirements, override?: LabRuntime): LabLaunchDescriptor {
    const runtime = this.resolveCompatibleRuntime(requirements, override);

    if (runtime === 'webcontainer') {
      return {
        runtime,
        executionMode: 'browser_wasm',
        configured: true,
        isolationHeadersRequired: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
        },
        notes: 'Mount on dedicated isolated /lab/web route so COOP/COEP headers do not break external embeds.',
      };
    }

    if (runtime === 'jupyterlite') {
      return {
        runtime,
        executionMode: 'browser_wasm',
        configured: true,
        notes: 'Uses self-hosted static JupyterLite + Pyodide WASM kernel with postMessage cell grading.',
      };
    }

    if (runtime === 'e2b') {
      return {
        runtime,
        executionMode: 'cloud_microvm',
        configured: Boolean(process.env.E2B_API_KEY),
        notes: 'Firecracker microVM with full Linux kernel for nmap/tcpdump/iptables/Docker cyber labs.',
      };
    }

    if (runtime === 'modal') {
      return {
        runtime,
        executionMode: 'cloud_gpu',
        configured: Boolean(process.env.MODAL_TOKEN_ID && process.env.MODAL_TOKEN_SECRET),
        notes: 'Modal NVIDIA GPU Sandbox (T4-B200) for PyTorch training, inference, and fine-tuning labs.',
      };
    }

    return {
      runtime: 'kata',
      executionMode: 'isolated_cyber_range',
      configured: Boolean(process.env.CYBER_RANGE_ORCHESTRATOR_URL),
      notes: 'Multi-node Kata Containers / Firecracker VPC subnet with @xterm/xterm & KasmVNC/Guacamole.',
    };
  }

  private async persistSessionRecord(input: {
    organizationId: string;
    unitId?: string;
    actorUserId?: string;
    provider: LabRuntime;
    presetId: string;
    sandboxId: string;
    status: 'ready' | 'preview_simulated';
    launchPath?: string;
    metadata: Record<string, unknown>;
  }): Promise<{ sessionId: string; persisted: boolean }> {
    const now = new Date().toISOString();
    const admin = getSupabaseAdminClient();
    const validActor = Boolean(input.actorUserId && UUID_PATTERN.test(input.actorUserId));

    if (admin && validActor) {
      const baseInsert = {
        organization_id: input.organizationId,
        unit_id: input.unitId ?? null,
        user_id: input.actorUserId!,
        provider: input.provider,
        preset_id: input.presetId,
        sandbox_id: input.sandboxId,
        status: input.status,
        launch_path: input.launchPath ?? null,
        metadata: input.metadata,
      };
      let { data, error } = await admin.from('lab_sessions').insert(baseInsert).select('id').single();
      if (error?.code === '23503' && input.unitId) {
        ({ data, error } = await admin
          .from('lab_sessions')
          .insert({ ...baseInsert, unit_id: null })
          .select('id')
          .single());
      }
      if (!error && data?.id) {
        return { sessionId: String(data.id), persisted: true };
      }
    }

    const sessionId = randomUUID();
    const record: PersistedLabSession = {
      id: sessionId,
      organizationId: input.organizationId,
      unitId: input.unitId ?? null,
      userId: input.actorUserId ?? 'dev-preview',
      provider: input.provider,
      presetId: input.presetId,
      sandboxId: input.sandboxId,
      status: input.status,
      launchPath: input.launchPath ?? null,
      createdAt: now,
      updatedAt: now,
    };
    const existing = this.memorySessions.get(input.organizationId) ?? [];
    this.memorySessions.set(input.organizationId, [record, ...existing].slice(0, 25));
    return { sessionId, persisted: false };
  }

  async launchSandbox(rawInput: unknown, actorUserId?: string) {
    const parsed = parseWithBadRequest(ExtendedLaunchLabSessionSchema, rawInput);
    const descriptor = this.describeRuntime(parsed.requirements, parsed.preferredRuntime);
    const preset = this.resolvePreset(parsed.presetId, parsed.requirements.track);
    const resolvedPresetId = parsed.presetId ?? preset?.id ?? parsed.requirements.track;

    let sandboxId = `${descriptor.runtime}-${randomUUID().slice(0, 8)}`;
    let responseStatus: 'provisioned' | 'ready' | 'preview_simulated' = descriptor.configured
      ? 'ready'
      : 'preview_simulated';
    const launchPath = descriptor.runtime === 'webcontainer' ? '/lab/web' : undefined;

    if (descriptor.runtime === 'e2b' && process.env.E2B_API_KEY) {
      try {
        const res = await fetch('https://api.e2b.dev/sandboxes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': process.env.E2B_API_KEY,
          },
          body: JSON.stringify({ templateID: preset?.templateId || 'base', timeout: 300 }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data = (await res.json()) as { sandboxID?: string };
          sandboxId = data.sandboxID ?? `e2b-${randomUUID()}`;
          responseStatus = 'provisioned';
        }
      } catch {
        // Fall through cleanly to local sandbox topology response
      }
    }

    const dbStatus: 'ready' | 'preview_simulated' =
      responseStatus === 'provisioned' || responseStatus === 'ready' ? 'ready' : 'preview_simulated';
    const { sessionId, persisted } = await this.persistSessionRecord({
      organizationId: parsed.organizationId,
      unitId: parsed.unitId,
      actorUserId,
      provider: descriptor.runtime,
      presetId: resolvedPresetId,
      sandboxId,
      status: dbStatus,
      launchPath,
      metadata: {
        executionMode: descriptor.executionMode,
        configured: descriptor.configured,
        templateId: preset?.templateId ?? null,
        requestedUnitId: parsed.unitId ?? null,
      },
    });

    return {
      sessionId,
      persisted,
      organizationId: parsed.organizationId,
      unitId: parsed.unitId,
      presetId: resolvedPresetId,
      sandboxId,
      status: responseStatus,
      ...(launchPath ? { launchPath } : {}),
      ...descriptor,
    };
  }

  private async isStaffSessionReader(
    organizationId: string,
    principal: RequestPrincipal | undefined,
  ): Promise<boolean> {
    if (!principal) return false;
    if (principal.role === 'admin' || principal.isDevPreview) return true;
    const staffRoles = new Set<string>([...AUTHOR_WORKSPACE_ROLES, ...MANAGER_WORKSPACE_ROLES]);
    const directRole = principal.orgId === organizationId ? (principal.workspaceRole ?? principal.role) : undefined;
    if (directRole && staffRoles.has(directRole)) return true;
    const tokenOrgRole = principal.mentrilyOrgs?.find((item) => item.org_id === organizationId)?.role;
    if (tokenOrgRole && staffRoles.has(tokenOrgRole)) return true;

    const admin = getSupabaseAdminClient();
    if (!admin || !UUID_PATTERN.test(principal.sub)) return false;
    const { data } = await admin
      .from('organization_memberships')
      .select('role')
      .eq('organization_id', organizationId)
      .eq('user_id', principal.sub)
      .maybeSingle();
    return Boolean(data?.role && staffRoles.has(String(data.role)));
  }

  async listSessions(organizationId: string, principal?: RequestPrincipal) {
    const admin = getSupabaseAdminClient();
    if (!admin || !UUID_PATTERN.test(organizationId)) {
      return {
        persisted: false,
        sessions: this.memorySessions.get(organizationId) ?? [],
      };
    }

    const staff = await this.isStaffSessionReader(organizationId, principal);
    let query = admin
      .from('lab_sessions')
      .select('id, organization_id, unit_id, user_id, provider, preset_id, sandbox_id, status, launch_path, created_at, updated_at')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(25);

    if (!staff && principal?.sub && UUID_PATTERN.test(principal.sub)) {
      query = query.eq('user_id', principal.sub);
    }

    const { data, error } = await query;
    if (error) {
      return {
        persisted: false,
        sessions: this.memorySessions.get(organizationId) ?? [],
      };
    }

    const dbSessions = (data ?? []).map((row) => mapDbLabSession(row as Record<string, unknown>));
    return {
      persisted: true,
      sessions: dbSessions,
    };
  }

  async terminateSession(sessionId: string, principal?: RequestPrincipal) {
    const admin = getSupabaseAdminClient();
    if (admin) {
      const { data: row, error } = await admin
        .from('lab_sessions')
        .select('id, organization_id, user_id, provider, sandbox_id, status')
        .eq('id', sessionId)
        .maybeSingle();

      if (!error && row) {
        const orgId = String(row.organization_id);
        if (principal !== undefined) {
          await verifyWorkspaceAccess(principal, orgId, ALL_MEMBER_ROLES);
          if (String(row.user_id) !== principal.sub && principal.role !== 'admin' && !principal.isDevPreview) {
            await verifyWorkspaceAccess(principal, orgId, MANAGER_WORKSPACE_ROLES);
          }
        }

        if (row.provider === 'e2b' && process.env.E2B_API_KEY && typeof row.sandbox_id === 'string') {
          try {
            await fetch(`https://api.e2b.dev/sandboxes/${encodeURIComponent(row.sandbox_id)}`, {
              method: 'DELETE',
              headers: { 'X-API-Key': process.env.E2B_API_KEY },
              signal: AbortSignal.timeout(4000),
            });
          } catch {
            // Best-effort remote teardown
          }
        }

        await admin
          .from('lab_sessions')
          .update({ status: 'terminated', updated_at: new Date().toISOString() })
          .eq('id', sessionId);

        return {
          terminated: true,
          sessionId,
          status: 'terminated' as const,
          persisted: true,
        };
      }
    }

    for (const [orgId, list] of this.memorySessions.entries()) {
      const index = list.findIndex((item) => item.id === sessionId);
      if (index !== -1) {
        if (principal !== undefined) {
          await verifyWorkspaceAccess(principal, orgId, ALL_MEMBER_ROLES);
        }
        const updated = list.map((item) =>
          item.id === sessionId ? { ...item, status: 'terminated' as const, updatedAt: new Date().toISOString() } : item,
        );
        this.memorySessions.set(orgId, updated);
        return {
          terminated: true,
          sessionId,
          status: 'terminated' as const,
          persisted: false,
        };
      }
    }

    throw new NotFoundException('Lab session not found');
  }

  /** Describes the Depot.dev Startup Plan remote BuildKit pipeline for Cyber Range & AI GPU OCI images. */
  getDepotBuildPlan(target: 'api' | 'web' | 'proctoring-ws' | 'cyber-lab' | 'ai-gpu-lab' = 'cyber-lab') {
    const projectId = process.env.DEPOT_PROJECT_ID?.trim() || 'mentrily-gem';
    const registryUrl = process.env.DEPOT_REGISTRY_URL?.trim() || 'registry.depot.dev';
    const configured = Boolean(process.env.DEPOT_TOKEN?.trim() && process.env.DEPOT_PROJECT_ID?.trim());

    return {
      provider: 'depot.dev',
      plan: 'startup',
      configured,
      projectId,
      registryUrl,
      target,
      bakeFile: 'docker-bake.hcl',
      dockerfile:
        target === 'cyber-lab'
          ? 'infra/labs/cyber-range.Dockerfile'
          : target === 'ai-gpu-lab'
            ? 'infra/labs/ai-gpu.Dockerfile'
            : target === 'proctoring-ws'
              ? 'services/proctoring-ws/Dockerfile'
              : `apps/${target}/Dockerfile`,
      imageTag: `${registryUrl}/${projectId}/${target}:latest`,
      cliCommand: `depot bake ${target} -f docker-bake.hcl --project ${projectId} --save`,
      runnerLabel: 'depot-ubuntu-24.04-4',
      availableTargets: ['api', 'web', 'proctoring-ws', 'cyber-lab', 'ai-gpu-lab'] as const,
    };
  }

  /** Queries live Depot.dev Core Project & BuildService records when DEPOT_TOKEN is active. */
  async getLiveDepotProjectSnapshot() {
    const plan = this.getDepotBuildPlan('cyber-lab');
    const token = process.env.DEPOT_TOKEN?.trim();
    const projectId = process.env.DEPOT_PROJECT_ID?.trim();
    if (!token || !projectId) {
      return {
        ...plan,
        liveApiReachable: false,
        project: null,
        recentBuilds: [] as Array<Record<string, unknown>>,
      };
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    try {
      const [projRes, buildsRes] = await Promise.all([
        fetch('https://api.depot.dev/depot.core.v1.ProjectService/GetProject', {
          method: 'POST',
          headers,
          body: JSON.stringify({ projectId }),
          signal: AbortSignal.timeout(5000),
        }),
        fetch('https://api.depot.dev/depot.core.v1.BuildService/ListBuilds', {
          method: 'POST',
          headers,
          body: JSON.stringify({ projectId, pageSize: 6 }),
          signal: AbortSignal.timeout(5000),
        }),
      ]);

      const projJson = projRes.ok ? ((await projRes.json()) as { project?: Record<string, unknown> }) : null;
      const buildsJson = buildsRes.ok ? ((await buildsRes.json()) as { builds?: Array<Record<string, unknown>> }) : null;
      return {
        ...plan,
        liveApiReachable: projRes.ok,
        project: projJson?.project ?? null,
        recentBuilds: buildsJson?.builds ?? [],
      };
    } catch {
      return {
        ...plan,
        liveApiReachable: false,
        project: null,
        recentBuilds: [] as Array<Record<string, unknown>>,
      };
    }
  }
}

const BuildTemplateSchema = z.object({
  organizationId: z.string().uuid().optional(),
  target: z.enum(['api', 'web', 'proctoring-ws', 'cyber-lab', 'ai-gpu-lab']).default('cyber-lab'),
});

@ApiTags('Labs')
@Controller('v1/labs')
export class LabsController {
  constructor(@Inject(LabsService) private readonly service: LabsService) {}

  @Public()
  @Get('catalog')
  @ApiOperation({ summary: 'List Cyber, AI GPU, Pyodide Notebook, and WebContainer lab presets' })
  listCatalog() {
    return {
      labs: this.service.getCatalog(),
      depot: this.service.getDepotBuildPlan('cyber-lab'),
    };
  }

  @Public()
  @Get('depot/status')
  @ApiOperation({ summary: 'Inspect Depot.dev remote BuildKit & OCI sandbox image pipeline status' })
  depotStatus() {
    return this.service.getDepotBuildPlan('cyber-lab');
  }

  @Public()
  @Get('depot/builds')
  @ApiOperation({ summary: 'Fetch live Depot.dev Startup Plan hardware, cache policy, and recent build records' })
  depotBuilds() {
    return this.service.getLiveDepotProjectSnapshot();
  }

  @Post('build-template')
  @ApiOperation({ summary: 'Generate or preview Depot Bake remote OCI build descriptor for a service/lab image' })
  async buildTemplate(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(BuildTemplateSchema, body);
    if (req !== undefined && parsed.organizationId) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, MANAGER_WORKSPACE_ROLES);
    }
    return this.service.getDepotBuildPlan(parsed.target);
  }

  @Post('resolve-runtime')
  @ApiOperation({ summary: 'Resolve optimal interactive Cyber, AI/GPU, or Browser WASM lab runtime' })
  resolveRuntime(@Body() body: unknown) {
    const parsed = parseWithBadRequest(LaunchLabSessionSchema, body);
    return {
      organizationId: parsed.organizationId,
      unitId: parsed.unitId,
      ...this.service.describeRuntime(parsed.requirements, parsed.preferredRuntime),
    };
  }

  @Post('launch')
  @ApiOperation({ summary: 'Provision or preview a Cyber, AI GPU, or WASM interactive lab session' })
  async launchLab(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(ExtendedLaunchLabSessionSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, ALL_MEMBER_ROLES);
    }
    return this.service.launchSandbox(parsed, req?.principal?.sub);
  }

  @Get('sessions/:organizationId')
  @ApiOperation({ summary: 'List persisted lab sessions for an organization' })
  async listSessions(
    @Param('organizationId') organizationId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const orgId = parseWithBadRequest(z.string().uuid(), organizationId);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, orgId, ALL_MEMBER_ROLES);
    }
    return this.service.listSessions(orgId, req?.principal);
  }

  @Post('sessions/:sessionId/terminate')
  @ApiOperation({ summary: 'Terminate an active lab session' })
  async terminateSession(
    @Param('sessionId') sessionId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const parsedSessionId = parseWithBadRequest(z.string().uuid(), sessionId);
    return this.service.terminateSession(parsedSessionId, req?.principal);
  }
}
