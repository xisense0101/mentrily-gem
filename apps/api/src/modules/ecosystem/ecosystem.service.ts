import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Body, Controller, Get, Inject, Injectable, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type CreateApiKeyInput,
  CreateApiKeySchema,
  type PluginManifest,
  PluginManifestSchema,
} from '@mentrily/contracts';
import { z } from 'zod';
import { Public, type RequestPrincipal } from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';
import { MANAGER_WORKSPACE_ROLES, verifyWorkspaceAccess } from '../../common/tenant-access.js';
import { parseWithBadRequest } from '../../common/zod-body.js';

export interface StoredApiKeyRecord {
  id: string;
  organizationId: string;
  name: string;
  keyPrefix: string;
  keyHashSha256: string;
  scopes: CreateApiKeyInput['scopes'];
  createdAt: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class EcosystemService {
  private readonly apiKeys: StoredApiKeyRecord[] = [];
  private readonly plugins = new Map<string, PluginManifest>();

  constructor() {
    this.plugins.set(
      'acme.canvas-sync',
      PluginManifestSchema.parse({
        id: 'acme.canvas-sync',
        name: 'Canvas Gradebook Bridge',
        version: '1.2.0',
        publisher: 'Mentrily Ecosystem',
        scopes: ['courses:read', 'grades:write'],
        events: ['exam.completed', 'course.published'],
        uiSlots: [
          {
            slot: 'admin.integrations.card',
            label: 'Canvas LTI Sync',
            iframeUrl: 'https://plugins.mentrily.com/canvas-sync',
          },
        ],
      }),
    );
  }

  /** Issues prefix-hashed mnt_live_* key; returns plaintext secret ONCE while retaining only SHA-256 hash. */
  createScopedApiKey(rawInput: unknown) {
    const input = parseWithBadRequest(CreateApiKeySchema, rawInput);
    const prefixHex = randomBytes(4).toString('hex');
    const secretHex = randomBytes(16).toString('hex');
    const keyPrefix = `mnt_live_${prefixHex}`;
    const plaintextKey = `${keyPrefix}_${secretHex}`;
    const keyHashSha256 = createHash('sha256').update(plaintextKey).digest('hex');

    const record: StoredApiKeyRecord = {
      id: randomUUID(),
      organizationId: input.organizationId,
      name: input.name,
      keyPrefix,
      keyHashSha256,
      scopes: input.scopes,
      createdAt: new Date().toISOString(),
    };
    this.apiKeys.unshift(record);

    const supabase = getSupabaseAdminClient();
    return {
      key: {
        id: record.id,
        organizationId: record.organizationId,
        name: record.name,
        keyPrefix: record.keyPrefix,
        scopes: record.scopes,
        createdAt: record.createdAt,
      },
      plaintextKey,
      persistenceMode: supabase ? ('supabase_ready' as const) : ('memory_preview' as const),
      _record: record,
    };
  }

  async persistApiKeyRecord(record: StoredApiKeyRecord, actorUserId?: string): Promise<boolean> {
    const supabase = getSupabaseAdminClient();
    if (!supabase || !actorUserId || !UUID_PATTERN.test(actorUserId) || !UUID_PATTERN.test(record.organizationId)) {
      return false;
    }
    const { error } = await supabase.from('workspace_api_keys').insert({
      id: record.id,
      organization_id: record.organizationId,
      name: record.name,
      key_prefix: record.keyPrefix,
      key_hash: record.keyHashSha256,
      scopes: record.scopes,
      created_by: actorUserId,
    });
    if (error) {
      console.warn('[ecosystem] workspace_api_keys insert skipped:', error.message);
      return false;
    }
    return true;
  }

  listApiKeys(organizationId?: string) {
    return this.apiKeys
      .filter((k) => !organizationId || k.organizationId === organizationId)
      .map(({ keyHashSha256: _redactedHash, ...publicMeta }) => publicMeta);
  }

  async listApiKeysFromDb(organizationId?: string) {
    const memoryKeys = this.listApiKeys(organizationId);
    const supabase = getSupabaseAdminClient();
    if (!supabase || !organizationId || !UUID_PATTERN.test(organizationId)) {
      return memoryKeys;
    }
    const { data, error } = await supabase
      .from('workspace_api_keys')
      .select('id, organization_id, name, key_prefix, scopes, created_at')
      .eq('organization_id', organizationId)
      .is('revoked_at', null)
      .order('created_at', { ascending: false })
      .limit(25);
    if (error || !Array.isArray(data)) {
      return memoryKeys;
    }
    const dbKeys = data.map((row) => ({
      id: String(row.id),
      organizationId: String(row.organization_id),
      name: String(row.name),
      keyPrefix: String(row.key_prefix),
      scopes: Array.isArray(row.scopes) ? (row.scopes as CreateApiKeyInput['scopes']) : [],
      createdAt: String(row.created_at),
    }));
    const seen = new Set(dbKeys.map((k) => k.id));
    return [...dbKeys, ...memoryKeys.filter((k) => !seen.has(k.id))];
  }

  async revokeApiKey(organizationId: string, keyId: string): Promise<{ revoked: boolean }> {
    const idx = this.apiKeys.findIndex((k) => k.id === keyId && k.organizationId === organizationId);
    if (idx !== -1) {
      this.apiKeys.splice(idx, 1);
    }
    const supabase = getSupabaseAdminClient();
    if (!supabase || !UUID_PATTERN.test(organizationId) || !UUID_PATTERN.test(keyId)) {
      return { revoked: idx !== -1 };
    }
    const { error } = await supabase
      .from('workspace_api_keys')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', keyId)
      .eq('organization_id', organizationId)
      .is('revoked_at', null);
    return { revoked: !error };
  }

  verifyScopedApiKey(rawCandidate: string) {
    const candidateHash = createHash('sha256').update(rawCandidate.trim()).digest('hex');
    const candidateBuf = Buffer.from(candidateHash, 'utf8');
    for (const entry of this.apiKeys) {
      const targetBuf = Buffer.from(entry.keyHashSha256, 'utf8');
      if (candidateBuf.length === targetBuf.length && timingSafeEqual(candidateBuf, targetBuf)) {
        return {
          valid: true,
          organizationId: entry.organizationId,
          scopes: entry.scopes,
          keyPrefix: entry.keyPrefix,
        };
      }
    }
    return { valid: false };
  }

  async verifyScopedApiKeyWithDb(rawCandidate: string) {
    const mem = this.verifyScopedApiKey(rawCandidate);
    if (mem.valid) return mem;
    const supabase = getSupabaseAdminClient();
    if (!supabase) return mem;
    const candidateHash = createHash('sha256').update(rawCandidate.trim()).digest('hex');
    const { data } = await supabase
      .from('workspace_api_keys')
      .select('organization_id, scopes, key_prefix')
      .eq('key_hash', candidateHash)
      .is('revoked_at', null)
      .maybeSingle();
    if (!data) return { valid: false };
    return {
      valid: true,
      organizationId: String(data.organization_id),
      scopes: Array.isArray(data.scopes) ? data.scopes : [],
      keyPrefix: String(data.key_prefix),
    };
  }

  listPlugins() {
    return Array.from(this.plugins.values());
  }

  async listPluginsFromDb(organizationId?: string): Promise<PluginManifest[]> {
    const defaults = this.listPlugins();
    const supabase = getSupabaseAdminClient();
    if (!supabase || !organizationId || !UUID_PATTERN.test(organizationId)) {
      return defaults;
    }
    const { data, error } = await supabase
      .from('workspace_plugins')
      .select('manifest')
      .eq('organization_id', organizationId)
      .eq('enabled', true)
      .order('created_at', { ascending: false });
    if (error || !Array.isArray(data) || data.length === 0) {
      return defaults;
    }
    const merged = new Map<string, PluginManifest>();
    for (const item of defaults) merged.set(item.id, item);
    for (const row of data) {
      const parsed = PluginManifestSchema.safeParse(row.manifest);
      if (parsed.success) merged.set(parsed.data.id, parsed.data);
    }
    return Array.from(merged.values());
  }

  registerPlugin(rawManifest: unknown) {
    const manifest = parseWithBadRequest(PluginManifestSchema, rawManifest);
    this.plugins.set(manifest.id, manifest);
    return {
      registered: true,
      sandboxMode: 'iframe_postMessage_and_quickjs_wasm',
      manifest,
    };
  }

  async persistPluginToDb(organizationId: string | undefined, manifest: PluginManifest, actorUserId?: string): Promise<boolean> {
    const supabase = getSupabaseAdminClient();
    if (!supabase || !organizationId || !UUID_PATTERN.test(organizationId) || !actorUserId || !UUID_PATTERN.test(actorUserId)) {
      return false;
    }
    const { error } = await supabase.from('workspace_plugins').upsert(
      {
        organization_id: organizationId,
        plugin_id: manifest.id,
        manifest,
        enabled: true,
        installed_by: actorUserId,
      },
      { onConflict: 'organization_id,plugin_id' },
    );
    return !error;
  }
}

@ApiTags('Vertical SaaS Ecosystem')
@Controller('v1/ecosystem')
export class EcosystemController {
  constructor(@Inject(EcosystemService) private readonly service: EcosystemService) {}

  @Get('api-keys')
  @ApiOperation({ summary: 'List scoped workspace API key metadata (hashes & plaintext omitted)' })
  async listKeys(
    @Query('organizationId') organizationId?: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const targetOrg = organizationId ?? req?.principal?.orgId;
    if (req !== undefined && targetOrg) {
      await verifyWorkspaceAccess(req.principal, targetOrg, MANAGER_WORKSPACE_ROLES);
    }
    return { keys: await this.service.listApiKeysFromDb(targetOrg) };
  }

  @Post('api-keys')
  @ApiOperation({ summary: 'Mint prefix-hashed mnt_live_* scoped API key' })
  async createKey(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const input = parseWithBadRequest(CreateApiKeySchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, input.organizationId, MANAGER_WORKSPACE_ROLES);
    }
    const { _record, ...created } = this.service.createScopedApiKey(input);
    const saved = await this.service.persistApiKeyRecord(_record, req?.principal?.sub);
    return {
      ...created,
      persistenceMode: saved ? ('supabase_persisted' as const) : created.persistenceMode,
    };
  }

  @Post('api-keys/:keyId/revoke')
  @ApiOperation({ summary: 'Revoke a scoped API key cleanly' })
  async revokeKey(
    @Param('keyId') keyId: string,
    @Body() body: unknown,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const parsed = parseWithBadRequest(z.object({ organizationId: z.string().uuid() }), body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, MANAGER_WORKSPACE_ROLES);
    }
    return this.service.revokeApiKey(parsed.organizationId, keyId);
  }

  @Post('api-keys/verify')
  @ApiOperation({ summary: 'Verify scoped API key using timing-safe SHA-256 comparison' })
  verifyKey(@Body() body: unknown) {
    const parsed = parseWithBadRequest(z.object({ apiKey: z.string().min(12).max(200) }), body);
    return this.service.verifyScopedApiKeyWithDb(parsed.apiKey);
  }

  @Public()
  @Get('plugins')
  @ApiOperation({ summary: 'List registered sandboxed mentrily-plugin.json extensions' })
  listPlugins(@Query('organizationId') organizationId?: string) {
    return this.service.listPluginsFromDb(organizationId).then((plugins) => ({ plugins }));
  }

  @Post('plugins')
  @ApiOperation({ summary: 'Validate SSRF-safe mentrily-plugin.json manifest and register UI slot extension' })
  async registerPlugin(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const rawOrg =
      body && typeof body === 'object' && 'organizationId' in body && typeof (body as { organizationId?: unknown }).organizationId === 'string'
        ? (body as { organizationId: string }).organizationId
        : req?.principal?.orgId;
    if (req !== undefined && rawOrg) {
      await verifyWorkspaceAccess(req.principal, rawOrg, MANAGER_WORKSPACE_ROLES);
    }
    const result = this.service.registerPlugin(body);
    const saved = await this.service.persistPluginToDb(rawOrg, result.manifest, req?.principal?.sub);
    return { ...result, persisted: saved };
  }
}
