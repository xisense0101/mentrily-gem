import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Controller, Delete, Get, Post, Req, Res } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { McpServer } from '@modelcontextprotocol/server';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { COMPILER_LANGUAGE_CATALOG, selectOptimalLabRuntime, type WorkspaceRole } from '@mentrily/contracts';
import { z } from 'zod';
import {
  Public,
  type RequestPrincipal,
  verifyBearerJwt,
  verifyScopedApiKeyCredential,
} from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';
import {
  ALL_MEMBER_ROLES,
  assertPrincipalScope,
  STAFF_AND_HR_ROLES,
} from '../../common/tenant-access.js';

/** Verifies RFC 8707 audience / bearer token presence before executing MCP tools. */
export function buildProtectedResourceMetadata() {
  const publicUrl = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
  const supabaseAuthUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    ? `${process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, '')}/auth/v1`
    : `${publicUrl}/oauth`;
  return {
    resource: `${publicUrl}/mcp`,
    authorization_servers: [supabaseAuthUrl],
    scopes_supported: ['courses:read', 'labs:execute', 'analytics:read'],
    bearer_methods_supported: ['header'],
  };
}

function normalizeHeader(value?: string | string[]): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function mcpErrorResult(message: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: message }) }],
  };
}

function checkMcpScope(principal: RequestPrincipal | undefined, requiredScope: string) {
  try {
    assertPrincipalScope(principal, requiredScope);
  } catch (err) {
    return mcpErrorResult(err instanceof Error ? err.message : `Forbidden: missing ${requiredScope} scope`);
  }

  if (principal && principal.role !== 'admin' && !principal.isDevPreview && Array.isArray(principal.scopes)) {
    if (
      !principal.scopes.includes('admin') &&
      !principal.scopes.includes('*') &&
      !principal.scopes.includes(requiredScope)
    ) {
      return mcpErrorResult(`Forbidden: credential missing ${requiredScope} scope`);
    }
  }

  return null;
}

async function authorizeMcpOrganizationAccess(
  principal: RequestPrincipal | undefined,
  organizationId: string,
  requiredScope: string,
  allowedRoles: readonly WorkspaceRole[],
) {
  const scopeError = checkMcpScope(principal, requiredScope);
  if (scopeError) {
    return scopeError;
  }

  if (!principal || principal.role === 'admin' || principal.isDevPreview) {
    return null;
  }

  if (principal.orgId || principal.role === 'api_key') {
    if (principal.orgId !== organizationId) {
      return mcpErrorResult('Forbidden: credential does not belong to target organization');
    }
    if (
      principal.role !== 'api_key' &&
      principal.workspaceRole &&
      !allowedRoles.includes(principal.workspaceRole as WorkspaceRole)
    ) {
      return mcpErrorResult('Forbidden: insufficient workspace role permissions');
    }
    return null;
  }

  if (principal.mentrilyOrgs && principal.mentrilyOrgs.length > 0) {
    const match = principal.mentrilyOrgs.find((item) => item.org_id === organizationId);
    if (!match) {
      return mcpErrorResult('Forbidden: credential does not belong to target organization');
    }
    if (!allowedRoles.includes(match.role as WorkspaceRole)) {
      return mcpErrorResult('Forbidden: insufficient workspace role permissions');
    }
    return null;
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    const { data: membership } = await admin
      .from('organization_memberships')
      .select('role')
      .eq('organization_id', organizationId)
      .eq('user_id', principal.sub)
      .maybeSingle();

    if (!membership || !allowedRoles.includes(membership.role as WorkspaceRole)) {
      return mcpErrorResult('Forbidden: user does not belong to target organization');
    }
  }

  return null;
}

/** Authenticates MCP requests via scoped mnt_live_* API keys, internal secret, HS256 JWTs, or Supabase Auth user tokens. */
export async function authenticateMcpHeaders(
  headers: Record<string, string | string[] | undefined>,
): Promise<RequestPrincipal | null> {
  const rawApiKey = normalizeHeader(headers['x-api-key']).trim();
  const rawAuth = normalizeHeader(headers.authorization).trim();
  const bearerToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice('Bearer '.length).trim() : '';

  const apiKeyCandidate = rawApiKey.startsWith('mnt_live_')
    ? rawApiKey
    : bearerToken.startsWith('mnt_live_')
      ? bearerToken
      : '';

  if (apiKeyCandidate) {
    return verifyScopedApiKeyCredential(apiKeyCandidate);
  }

  if (!bearerToken) {
    return null;
  }

  const internalSecret = process.env.MENTRILY_INTERNAL_API_SECRET;
  if (internalSecret) {
    const a = Buffer.from(bearerToken, 'utf8');
    const b = Buffer.from(internalSecret, 'utf8');
    if (a.length === b.length && timingSafeEqual(a, b)) {
      return { sub: 'service-internal', role: 'admin' };
    }
  }

  const jwtSecret = process.env.SUPABASE_JWT_SECRET;
  const expectedAud = buildProtectedResourceMetadata().resource;
  if (jwtSecret) {
    const verified = verifyBearerJwt(bearerToken, jwtSecret);
    const audValid = Boolean(verified?.aud && (verified.aud === expectedAud || verified.aud === 'authenticated'));
    if (verified && audValid) {
      return verified;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin && bearerToken.length > 20) {
    const { data, error } = await admin.auth.getUser(bearerToken);
    if (!error && data.user) {
      return {
        sub: data.user.id,
        role: 'authenticated',
      };
    }
  }

  return null;
}

export function createMentrilyMcpServer(principal?: RequestPrincipal) {
  const server = new McpServer({
    name: 'mentrily-gem-mcp',
    version: '0.2.0',
  });

  server.registerTool(
    'list_supported_compilers',
    {
      description: 'List supported programming language compilers & Judge0/OnlineCompiler runtime mappings.',
      inputSchema: z.object({}),
    },
    async () => ({
      content: [{ type: 'text' as const, text: JSON.stringify(COMPILER_LANGUAGE_CATALOG, null, 2) }],
    }),
  );

  server.registerTool(
    'recommend_lab_runtime',
    {
      description: 'Recommend compliant sandbox runtime (E2B Cyber, Modal GPU, Kata Range, JupyterLite, WebContainer).',
      inputSchema: z.object({
        track: z.enum(['frontend_node', 'data_notebook', 'cyber_single_vm', 'ai_gpu', 'cyber_range']),
        requiresGpu: z.boolean().default(false),
        requiresRawSockets: z.boolean().default(false),
        requiresMultiNodeNetwork: z.boolean().default(false),
      }),
    },
    async (args) => ({
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({
            recommendedRuntime: selectOptimalLabRuntime(args),
            ...args,
          }),
        },
      ],
    }),
  );

  server.registerTool(
    'list_published_marketplace_courses',
    {
      description: 'Read live published public marketplace courses from Mentrily Supabase catalog.',
      inputSchema: z.object({
        category: z.string().optional(),
      }),
    },
    async ({ category }) => {
      const scopeError = checkMcpScope(principal, 'courses:read');
      if (scopeError) {
        return scopeError;
      }
      const admin = getSupabaseAdminClient();
      if (!admin) {
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ persisted: false, courses: [] }) }],
        };
      }
      let query = admin
        .from('courses')
        .select('id, slug, title, category, price_cents, currency, organizations!inner(name, slug)')
        .eq('status', 'published')
        .eq('visibility', 'marketplace')
        .order('updated_at', { ascending: false })
        .limit(15);
      if (category) {
        query = query.eq('category', category);
      }
      const { data, error } = await query;
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({ persisted: !error, courses: data ?? [] }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'list_workspace_courses',
    {
      description: 'List courses scoped to an authorized tenant workspace organizationId.',
      inputSchema: z.object({
        organizationId: z.string().uuid(),
        status: z.enum(['draft', 'published', 'archived']).optional(),
      }),
    },
    async ({ organizationId, status }) => {
      const authError = await authorizeMcpOrganizationAccess(
        principal,
        organizationId,
        'courses:read',
        ALL_MEMBER_ROLES,
      );
      if (authError) {
        return authError;
      }

      const admin = getSupabaseAdminClient();
      if (!admin) {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({ persisted: false, organizationId, courses: [] }, null, 2),
            },
          ],
        };
      }

      let query = admin
        .from('courses')
        .select('id, slug, title, category, status, visibility, price_cents, currency, updated_at')
        .eq('organization_id', organizationId)
        .order('updated_at', { ascending: false })
        .limit(25);
      if (status) {
        query = query.eq('status', status);
      }
      const { data, error } = await query;
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({ persisted: !error, organizationId, courses: data ?? [] }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'list_proctoring_sessions',
    {
      description: 'List recent proctoring sessions scoped to an authorized tenant workspace organizationId.',
      inputSchema: z.object({
        organizationId: z.string().uuid(),
        status: z.enum(['active', 'completed', 'terminated']).optional(),
      }),
    },
    async ({ organizationId, status }) => {
      const authError = await authorizeMcpOrganizationAccess(
        principal,
        organizationId,
        'analytics:read',
        STAFF_AND_HR_ROLES,
      );
      if (authError) {
        return authError;
      }

      const admin = getSupabaseAdminClient();
      if (!admin) {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({ persisted: false, organizationId, sessions: [] }, null, 2),
            },
          ],
        };
      }

      let query = admin
        .from('proctoring_sessions')
        .select('id, status, warning_count, started_at, ended_at, user_id, assessments(title, proctoring_tier, max_warnings)')
        .eq('organization_id', organizationId)
        .order('started_at', { ascending: false })
        .limit(25);
      if (status) {
        query = query.eq('status', status);
      }
      const { data, error } = await query;
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({ persisted: !error, organizationId, sessions: data ?? [] }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'analytics_summary',
    {
      description: 'Read tenant workspace analytics summary (seats, courses, assessments, proctoring, pending outbox).',
      inputSchema: z.object({
        organizationId: z.string().uuid(),
      }),
    },
    async ({ organizationId }) => {
      const authError = await authorizeMcpOrganizationAccess(
        principal,
        organizationId,
        'analytics:read',
        STAFF_AND_HR_ROLES,
      );
      if (authError) {
        return authError;
      }

      const admin = getSupabaseAdminClient();
      if (!admin) {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(
                {
                  persisted: false,
                  organizationId,
                  summary: {
                    membersCount: 0,
                    seatsConsumed: 0,
                    coursesCount: 0,
                    publishedCoursesCount: 0,
                    assessmentsCount: 0,
                    proctoringSessionsCount: 0,
                    pendingOutboxEvents: 0,
                  },
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      const [orgRes, membersRes, seatsRes, coursesRes, publishedRes, assessmentsRes, sessionsRes, outboxRes] =
        await Promise.all([
          admin.from('organizations').select('name, slug, max_seats').eq('id', organizationId).maybeSingle(),
          admin
            .from('organization_memberships')
            .select('user_id', { count: 'exact', head: true })
            .eq('organization_id', organizationId),
          admin
            .from('organization_memberships')
            .select('user_id', { count: 'exact', head: true })
            .eq('organization_id', organizationId)
            .eq('seat_consumed', true),
          admin
            .from('courses')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', organizationId),
          admin
            .from('courses')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', organizationId)
            .eq('status', 'published'),
          admin
            .from('assessments')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', organizationId),
          admin
            .from('proctoring_sessions')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', organizationId),
          admin
            .from('outbox_events')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', organizationId)
            .is('processed_at', null),
        ]);

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(
              {
                persisted: true,
                organizationId,
                organization: orgRes.data ?? null,
                summary: {
                  membersCount: membersRes.count ?? 0,
                  seatsConsumed: seatsRes.count ?? 0,
                  coursesCount: coursesRes.count ?? 0,
                  publishedCoursesCount: publishedRes.count ?? 0,
                  assessmentsCount: assessmentsRes.count ?? 0,
                  proctoringSessionsCount: sessionsRes.count ?? 0,
                  pendingOutboxEvents: outboxRes.count ?? 0,
                },
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    'inspect_depot_project',
    {
      description: 'Query Depot.dev Startup Plan hardware, cache policy, and latest builds for Mentrily container builds.',
      inputSchema: z.object({}),
    },
    async () => {
      const scopeError = checkMcpScope(principal, 'labs:execute');
      if (scopeError) {
        return scopeError;
      }
      const token = process.env.DEPOT_TOKEN?.trim();
      const projectId = process.env.DEPOT_PROJECT_ID?.trim();
      if (!token || !projectId) {
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ configured: false }) }],
        };
      }
      const res = await fetch('https://api.depot.dev/depot.core.v1.ProjectService/GetProject', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId }),
        signal: AbortSignal.timeout(5000),
      });
      const json = res.ok ? await res.json() : { error: `HTTP ${res.status}` };
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ configured: true, ...json }, null, 2) }],
      };
    },
  );

  return server;
}

@ApiTags('MCP')
@Controller()
export class McpController {
  private isAuthRequired(): boolean {
    return process.env.NODE_ENV === 'production'
      ? process.env.MCP_REQUIRE_AUTH !== 'false'
      : process.env.MCP_REQUIRE_AUTH === 'true';
  }

  private sendUnauthorized(reply: {
    header(k: string, v: string): unknown;
    status(code: number): unknown;
    send(body: unknown): void;
  }) {
    const resourceMetaUrl = `${(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '')}/.well-known/oauth-protected-resource`;
    reply.header('WWW-Authenticate', `Bearer resource_metadata="${resourceMetaUrl}"`);
    reply.status(401);
    reply.send({ error: 'unauthorized' });
  }

  @Public()
  @Get('.well-known/oauth-protected-resource')
  @ApiOperation({ summary: 'RFC 9728 Protected Resource Metadata for OAuth 2.1 MCP clients' })
  protectedResourceMetadata() {
    return buildProtectedResourceMetadata();
  }

  @Public()
  @Get('mcp')
  @ApiExcludeEndpoint()
  handleMcpGet(
    @Res()
    reply: {
      header(k: string, v: string): unknown;
      status(code: number): unknown;
      send(body: unknown): void;
    },
  ) {
    reply.header('Allow', 'POST, DELETE');
    reply.status(405);
    reply.send({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed. Use POST /mcp for stateless Streamable HTTP requests.',
      },
      id: null,
    });
  }

  @Public()
  @Delete('mcp')
  @ApiExcludeEndpoint()
  async handleMcpDelete(
    @Req() req: { headers: Record<string, string | string[] | undefined> },
    @Res()
    reply: {
      header(k: string, v: string): unknown;
      status(code: number): unknown;
      send(body: unknown): void;
    },
  ) {
    if (this.isAuthRequired()) {
      const principal = await authenticateMcpHeaders(req.headers);
      if (!principal) {
        this.sendUnauthorized(reply);
        return;
      }
    }
    reply.status(204);
    reply.send(undefined);
  }

  @Public()
  @Post('mcp')
  @ApiExcludeEndpoint()
  async handleMcpPost(
    @Req() req: { raw: IncomingMessage; body?: unknown; headers: Record<string, string | string[] | undefined> },
    @Res()
    reply: {
      raw: ServerResponse;
      header(k: string, v: string): unknown;
      status(code: number): unknown;
      send(body: unknown): void;
      hijack?: () => void;
    },
  ) {
    let principal: RequestPrincipal | undefined;
    if (this.isAuthRequired()) {
      const verified = await authenticateMcpHeaders(req.headers);
      if (!verified) {
        this.sendUnauthorized(reply);
        return;
      }
      principal = verified;
    }

    const server = createMentrilyMcpServer(principal);
    const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    try {
      reply.hijack?.();
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (error) {
      if (!reply.raw.headersSent) {
        reply.raw.statusCode = 500;
        reply.raw.setHeader('Content-Type', 'application/json');
        reply.raw.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: {
              code: -32603,
              message: error instanceof Error ? error.message : 'Internal MCP server error',
            },
            id: null,
          }),
        );
      } else if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    } finally {
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  }
}
