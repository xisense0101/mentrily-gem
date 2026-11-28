import { createHash, createHmac } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ForbiddenException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import * as apiAuth from '../../common/api-auth.guard.js';
import * as supabaseAdmin from '../../common/supabase-admin.js';
import {
  assertWorkspaceAccess,
  MANAGER_WORKSPACE_ROLES,
  STAFF_AND_HR_ROLES,
  verifyWorkspaceAccess,
} from '../../common/tenant-access.js';
import {
  authenticateMcpHeaders,
  buildProtectedResourceMetadata,
  createMentrilyMcpServer,
  McpController,
} from './mcp.controller.js';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';

function signHs256Jwt(claims: Record<string, unknown>, secret: string): string {
  const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = createHmac('sha256', secret).update(`${hdr}.${payload}`).digest('base64url');
  return `${hdr}.${payload}.${sig}`;
}

type ToolHandler = (args: Record<string, unknown>, extra?: unknown) => Promise<{
  isError?: boolean;
  content: Array<{ type: string; text: string }>;
}>;

function getToolHandler(principal: apiAuth.RequestPrincipal | undefined, toolName: string): ToolHandler {
  const server = createMentrilyMcpServer(principal) as unknown as {
    _registeredTools: Record<string, { handler: ToolHandler }>;
  };
  const tool = server._registeredTools[toolName];
  if (!tool) {
    throw new Error(`Missing MCP tool: ${toolName}`);
  }
  return tool.handler;
}

describe('McpController (Workstream D + P1 Hardening)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.MCP_REQUIRE_AUTH;
    delete process.env.SUPABASE_JWT_SECRET;
    delete process.env.MENTRILY_INTERNAL_API_SECRET;
  });

  it('publishes updated OAuth protected resource metadata scopes_supported', () => {
    const meta = buildProtectedResourceMetadata();
    expect(meta.scopes_supported).toEqual(['courses:read', 'labs:execute', 'analytics:read']);
  });

  it('authenticates mnt_live_* scoped API keys, MENTRILY_INTERNAL_API_SECRET, mentrily_orgs JWTs, and Supabase Auth fallback', async () => {
    const keySpy = vi.spyOn(apiAuth, 'verifyScopedApiKeyCredential').mockResolvedValue({
      sub: 'api-owner',
      role: 'api_key',
      orgId: ORG_A,
      workspaceRole: 'api_key',
      scopes: ['analytics:read'],
    });

    const keyPrincipal = await authenticateMcpHeaders({
      authorization: 'Bearer mnt_live_12345678_abcdef1234567890',
    });
    expect(keySpy).toHaveBeenCalledTimes(1);
    expect(keyPrincipal?.role).toBe('api_key');
    expect(keyPrincipal?.scopes).toContain('analytics:read');

    process.env.MENTRILY_INTERNAL_API_SECRET = 'internal-mcp-secret';
    const internalPrincipal = await authenticateMcpHeaders({
      authorization: 'Bearer internal-mcp-secret',
    });
    expect(internalPrincipal).toEqual({ sub: 'service-internal', role: 'admin' });

    process.env.SUPABASE_JWT_SECRET = 'mcp-jwt-secret';
    const orgToken = signHs256Jwt(
      {
        sub: 'user-jwt-1',
        aud: 'authenticated',
        role: 'authenticated',
        mentrily_orgs: [{ org_id: ORG_A, role: 'instructor' }],
        exp: Math.floor(Date.now() / 1000) + 300,
      },
      'mcp-jwt-secret',
    );
    const jwtPrincipal = await authenticateMcpHeaders({
      authorization: `Bearer ${orgToken}`,
    });
    expect(jwtPrincipal?.mentrilyOrgs).toEqual([{ org_id: ORG_A, role: 'instructor' }]);

    const getUser = vi.fn().mockResolvedValue({
      data: { user: { id: 'auth-user-99' } },
      error: null,
    });
    vi.spyOn(supabaseAdmin, 'getSupabaseAdminClient').mockReturnValue({
      auth: { getUser },
    } as never);

    const supabasePrincipal = await authenticateMcpHeaders({
      authorization: 'Bearer supabase_access_token_longer_than_20_chars',
    });
    expect(getUser).toHaveBeenCalledWith('supabase_access_token_longer_than_20_chars');
    expect(supabasePrincipal).toEqual({ sub: 'auth-user-99', role: 'authenticated' });
  });

  it('prevents :write API key admin escalation and enforces scopes in assertWorkspaceAccess / verifyWorkspaceAccess', async () => {
    const rawWriteKey = 'mnt_live_writekey_1234567890';
    const rawAdminKey = 'mnt_live_adminkey_1234567890';
    const writeHash = createHash('sha256').update(rawWriteKey).digest('hex');

    vi.spyOn(supabaseAdmin, 'getSupabaseAdminClient').mockReturnValue({
      from: () => ({
        select: () => ({
          eq: (_col: string, val: string) => ({
            is: () => ({
              maybeSingle: async () => ({
                data:
                  val === writeHash
                    ? { id: 'k1', organization_id: ORG_A, scopes: ['courses:write'], created_by: 'u1' }
                    : { id: 'k2', organization_id: ORG_A, scopes: ['admin'], created_by: 'u1' },
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as never);

    const writePrincipal = await apiAuth.verifyScopedApiKeyCredential(rawWriteKey);
    expect(writePrincipal?.workspaceRole).toBe('api_key');

    const adminPrincipal = await apiAuth.verifyScopedApiKeyCredential(rawAdminKey);
    expect(adminPrincipal?.workspaceRole).toBe('admin');

    expect(() =>
      assertWorkspaceAccess(writePrincipal ?? undefined, ORG_A, STAFF_AND_HR_ROLES, 'courses:write'),
    ).not.toThrow();
    expect(() =>
      assertWorkspaceAccess(writePrincipal ?? undefined, ORG_A, STAFF_AND_HR_ROLES, 'analytics:read'),
    ).toThrow(ForbiddenException);
    expect(() =>
      assertWorkspaceAccess(writePrincipal ?? undefined, ORG_B, STAFF_AND_HR_ROLES, 'courses:write'),
    ).toThrow(ForbiddenException);
    expect(() =>
      assertWorkspaceAccess(writePrincipal ?? undefined, ORG_A, MANAGER_WORKSPACE_ROLES),
    ).toThrow(ForbiddenException);

    await expect(
      verifyWorkspaceAccess(writePrincipal ?? undefined, ORG_A, STAFF_AND_HR_ROLES, 'courses:write'),
    ).resolves.toBeUndefined();
    await expect(
      verifyWorkspaceAccess(writePrincipal ?? undefined, ORG_A, STAFF_AND_HR_ROLES, 'proctoring:write'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      verifyWorkspaceAccess(adminPrincipal ?? undefined, ORG_A, MANAGER_WORKSPACE_ROLES),
    ).resolves.toBeUndefined();
  });

  it('enforces assertPrincipalScope wildcards, mentrilyOrgs claims, and new workspace/proctoring MCP tools', async () => {
    const readKey: apiAuth.RequestPrincipal = {
      sub: 'key-1',
      role: 'api_key',
      orgId: ORG_A,
      workspaceRole: 'api_key',
      scopes: ['courses:read'],
    };
    const wildcardKey: apiAuth.RequestPrincipal = {
      sub: 'key-2',
      role: 'api_key',
      orgId: ORG_A,
      workspaceRole: 'admin',
      scopes: ['*'],
    };
    const orgsJwtPrincipal: apiAuth.RequestPrincipal = {
      sub: 'user-1',
      role: 'authenticated',
      mentrilyOrgs: [{ org_id: ORG_A, role: 'instructor' }],
    };

    const denyAnalytics = await getToolHandler(readKey, 'analytics_summary')({ organizationId: ORG_A });
    expect(denyAnalytics.isError).toBe(true);

    const denyDepot = await getToolHandler(readKey, 'inspect_depot_project')({});
    expect(denyDepot.isError).toBe(true);

    const allowMarketplace = await getToolHandler(readKey, 'list_published_marketplace_courses')({});
    expect(allowMarketplace.isError).toBeUndefined();

    const denyMarketplace = await getToolHandler(
      { ...readKey, scopes: ['analytics:read'] },
      'list_published_marketplace_courses',
    )({});
    expect(denyMarketplace.isError).toBe(true);

    const allowWildcardDepot = await getToolHandler(wildcardKey, 'inspect_depot_project')({});
    expect(allowWildcardDepot.isError).toBeUndefined();

    const allowOrgJwtSummary = await getToolHandler(orgsJwtPrincipal, 'analytics_summary')({
      organizationId: ORG_A,
    });
    expect(allowOrgJwtSummary.isError).toBeUndefined();

    const denyWrongOrgJwtSummary = await getToolHandler(orgsJwtPrincipal, 'analytics_summary')({
      organizationId: ORG_B,
    });
    expect(denyWrongOrgJwtSummary.isError).toBe(true);

    const fakeCourses = [{ id: 'c1', slug: 'sec-101', title: 'Security 101', status: 'published' }];
    const fakeSessions = [{ id: 's1', status: 'active', warning_count: 1 }];
    const mockQuery = (rows: unknown[]) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        limit: () => chain,
        then: (resolve: (val: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve),
      };
      return chain;
    };
    vi.spyOn(supabaseAdmin, 'getSupabaseAdminClient').mockReturnValue({
      from: (table: string) => {
        if (table === 'courses') return mockQuery(fakeCourses);
        if (table === 'proctoring_sessions') return mockQuery(fakeSessions);
        return mockQuery([]);
      },
    } as never);

    const coursesRes = await getToolHandler(readKey, 'list_workspace_courses')({ organizationId: ORG_A });
    expect(coursesRes.isError).toBeUndefined();
    expect(JSON.parse(coursesRes.content[0]!.text)).toMatchObject({
      persisted: true,
      organizationId: ORG_A,
      courses: fakeCourses,
    });

    const denyProctoring = await getToolHandler(readKey, 'list_proctoring_sessions')({
      organizationId: ORG_A,
    });
    expect(denyProctoring.isError).toBe(true);

    const allowProctoring = await getToolHandler(orgsJwtPrincipal, 'list_proctoring_sessions')({
      organizationId: ORG_A,
    });
    expect(allowProctoring.isError).toBeUndefined();
    expect(JSON.parse(allowProctoring.content[0]!.text)).toMatchObject({
      persisted: true,
      organizationId: ORG_A,
      sessions: fakeSessions,
    });
  });

  it('returns JSON 500 on pre-header transport error in handleMcpPost instead of hanging', async () => {
    const controller = new McpController();
    vi.spyOn(NodeStreamableHTTPServerTransport.prototype, 'handleRequest').mockRejectedValueOnce(
      new Error('Transport boom'),
    );

    const headers: Record<string, string> = {};
    let endedBody = '';
    const rawReply = {
      headersSent: false,
      writableEnded: false,
      statusCode: 200,
      setHeader: (k: string, v: string) => {
        headers[k] = v;
      },
      end: (chunk?: string) => {
        rawReply.writableEnded = true;
        if (chunk) endedBody = chunk;
      },
    } as unknown as ServerResponse;

    await controller.handleMcpPost(
      { raw: {} as IncomingMessage, headers: {} },
      {
        raw: rawReply,
        header: () => undefined,
        status: () => undefined,
        send: () => undefined,
        hijack: () => undefined,
      },
    );

    expect(rawReply.statusCode).toBe(500);
    expect(headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(endedBody)).toMatchObject({
      jsonrpc: '2.0',
      error: { code: -32603, message: 'Transport boom' },
      id: null,
    });
  });

  it('returns 405 for GET /mcp, 204 for authorized DELETE /mcp, and registers all MCP tools', async () => {
    const controller = new McpController();

    const getHeaders: Record<string, string> = {};
    let getStatus = 0;
    let getBody: unknown;
    controller.handleMcpGet({
      header: (k, v) => {
        getHeaders[k] = v;
      },
      status: (code) => {
        getStatus = code;
      },
      send: (body) => {
        getBody = body;
      },
    });
    expect(getStatus).toBe(405);
    expect(getHeaders.Allow).toBe('POST, DELETE');
    expect(getBody).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 } });

    process.env.MCP_REQUIRE_AUTH = 'true';
    let unauthStatus = 0;
    await controller.handleMcpDelete(
      { headers: {} },
      {
        header: () => undefined,
        status: (code) => {
          unauthStatus = code;
        },
        send: () => undefined,
      },
    );
    expect(unauthStatus).toBe(401);

    vi.spyOn(apiAuth, 'verifyScopedApiKeyCredential').mockResolvedValue({
      sub: 'api-owner',
      role: 'api_key',
      orgId: ORG_A,
      workspaceRole: 'api_key',
      scopes: ['analytics:read'],
    });

    let deleteStatus = 0;
    await controller.handleMcpDelete(
      { headers: { 'x-api-key': 'mnt_live_12345678_abcdef1234567890' } },
      {
        header: () => undefined,
        status: (code) => {
          deleteStatus = code;
        },
        send: () => undefined,
      },
    );
    expect(deleteStatus).toBe(204);

    const mcpServer = createMentrilyMcpServer() as unknown as {
      _registeredTools?: Record<string, unknown>;
    };
    expect(mcpServer._registeredTools).toBeDefined();
    expect(Object.keys(mcpServer._registeredTools ?? {})).toEqual(
      expect.arrayContaining(['analytics_summary', 'list_workspace_courses', 'list_proctoring_sessions']),
    );
  });
});
