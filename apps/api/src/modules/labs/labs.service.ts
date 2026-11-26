import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, Inject, Injectable, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type LabCapabilityRequirements,
  type LabRuntime,
  LaunchLabSessionSchema,
  selectOptimalLabRuntime,
} from '@mentrily/contracts';
import { z } from 'zod';
import { Public, type RequestPrincipal } from '../../common/api-auth.guard.js';
import { ALL_MEMBER_ROLES, MANAGER_WORKSPACE_ROLES, verifyWorkspaceAccess } from '../../common/tenant-access.js';
import { parseWithBadRequest } from '../../common/zod-body.js';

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
    summary: 'Boot full Node.js & Vite apps on dedicated /lab/web COOP+COEP origin.',
  },
] as const;

@Injectable()
export class LabsService {
  getCatalog() {
    return LAB_CATALOG.map((item) => ({
      ...item,
      resolved: this.describeRuntime(item.requirements),
    }));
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

  async launchSandbox(rawInput: unknown) {
    const parsed = parseWithBadRequest(LaunchLabSessionSchema, rawInput);
    const descriptor = this.describeRuntime(parsed.requirements, parsed.preferredRuntime);

    if (descriptor.runtime === 'e2b' && process.env.E2B_API_KEY) {
      try {
        const res = await fetch('https://api.e2b.dev/sandboxes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': process.env.E2B_API_KEY,
          },
          body: JSON.stringify({ templateID: 'base', timeout: 300 }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data = (await res.json()) as { sandboxID?: string };
          return {
            organizationId: parsed.organizationId,
            unitId: parsed.unitId,
            sandboxId: data.sandboxID ?? `e2b-${randomUUID()}`,
            status: 'provisioned' as const,
            ...descriptor,
          };
        }
      } catch {
        // Fall through cleanly to local sandbox topology response
      }
    }

    return {
      organizationId: parsed.organizationId,
      unitId: parsed.unitId,
      sandboxId: `${descriptor.runtime}-${randomUUID().slice(0, 8)}`,
      status: descriptor.configured ? ('ready' as const) : ('preview_simulated' as const),
      launchPath: descriptor.runtime === 'webcontainer' ? '/lab/web' : undefined,
      ...descriptor,
    };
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
    const parsed = parseWithBadRequest(LaunchLabSessionSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, ALL_MEMBER_ROLES);
    }
    return this.service.launchSandbox(parsed);
  }
}
