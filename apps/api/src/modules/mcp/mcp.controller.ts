import type { IncomingMessage, ServerResponse } from 'node:http';
import { Controller, Get, Post, Req, Res } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { McpServer } from '@modelcontextprotocol/server';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { COMPILER_LANGUAGE_CATALOG, selectOptimalLabRuntime } from '@mentrily/contracts';
import { z } from 'zod';
import { Public, verifyBearerJwt } from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';

/** Verifies RFC 8707 audience / bearer token presence before executing MCP tools. */
export function buildProtectedResourceMetadata() {
  const publicUrl = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
  const supabaseAuthUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    ? `${process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, '')}/auth/v1`
    : `${publicUrl}/oauth`;
  return {
    resource: `${publicUrl}/mcp`,
    authorization_servers: [supabaseAuthUrl],
    scopes_supported: ['courses:read', 'labs:read', 'analytics:read'],
    bearer_methods_supported: ['header'],
  };
}

export function createMentrilyMcpServer() {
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
    'inspect_depot_project',
    {
      description: 'Query Depot.dev Startup Plan hardware, cache policy, and latest builds for Mentrily container builds.',
      inputSchema: z.object({}),
    },
    async () => {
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
  @Public()
  @Get('.well-known/oauth-protected-resource')
  @ApiOperation({ summary: 'RFC 9728 Protected Resource Metadata for OAuth 2.1 MCP clients' })
  protectedResourceMetadata() {
    return buildProtectedResourceMetadata();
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
    const requireAuth =
      process.env.NODE_ENV === 'production'
        ? process.env.MCP_REQUIRE_AUTH !== 'false'
        : process.env.MCP_REQUIRE_AUTH === 'true';
    const rawAuth = req.headers.authorization;
    const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;

    if (requireAuth) {
      const resourceMetaUrl = `${(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '')}/.well-known/oauth-protected-resource`;
      const token = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const jwtSecret = process.env.SUPABASE_JWT_SECRET;
      const verified = jwtSecret && token ? verifyBearerJwt(token, jwtSecret) : null;
      const expectedAud = buildProtectedResourceMetadata().resource;
      const audValid = Boolean(verified?.aud && (verified.aud === expectedAud || verified.aud === 'authenticated'));
      if (!verified || !audValid) {
        reply.header('WWW-Authenticate', `Bearer resource_metadata="${resourceMetaUrl}"`);
        reply.status(401);
        reply.send({ error: 'unauthorized' });
        return;
      }
    }

    const server = createMentrilyMcpServer();
    const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    reply.hijack?.();
    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } finally {
      await transport.close();
      await server.close();
    }
  }
}
