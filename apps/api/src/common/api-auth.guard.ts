import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getSupabaseAdminClient } from './supabase-admin.js';
export { assertPrincipalScope } from './tenant-access.js';

export const IS_PUBLIC_KEY = 'mentrily_is_public';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export interface RequestPrincipal {
  sub: string;
  aud?: string;
  role?: string;
  orgId?: string;
  workspaceRole?: string;
  scopes?: string[];
  mentrilyOrgs?: Array<{ org_id: string; role: string }>;
  isDevPreview?: boolean;
}

/** Verifies HS256 JWT tokens with strict algorithm, signature, and exp validation. */
export function verifyBearerJwt(token: string, secret: string): RequestPrincipal | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !secret) return null;

  try {
    const header = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8')) as { alg?: string };
    if (header.alg !== 'HS256') return null;

    const expectedSig = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
    const actualSig = Buffer.from(parts[2]!, 'base64url');
    if (expectedSig.length !== actualSig.length || !timingSafeEqual(expectedSig, actualSig)) {
      return null;
    }

    const claims = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as {
      sub?: string;
      aud?: string;
      role?: string;
      org_id?: string;
      workspace_role?: string;
      mentrily_orgs?: Array<{ org_id?: string; role?: string }>;
      exp?: number;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (!claims.sub || typeof claims.exp !== 'number' || claims.exp <= 0 || nowSec > claims.exp) {
      return null;
    }
    const mentrilyOrgs = Array.isArray(claims.mentrily_orgs)
      ? claims.mentrily_orgs
          .filter((item): item is { org_id: string; role: string } => Boolean(item?.org_id && item?.role))
      : undefined;

    return {
      sub: claims.sub,
      ...(typeof claims.aud === 'string' ? { aud: claims.aud } : {}),
      ...(typeof claims.role === 'string' ? { role: claims.role } : {}),
      ...(typeof claims.org_id === 'string' ? { orgId: claims.org_id } : {}),
      ...(typeof claims.workspace_role === 'string' ? { workspaceRole: claims.workspace_role } : {}),
      ...(mentrilyOrgs && mentrilyOrgs.length > 0 ? { mentrilyOrgs } : {}),
    };
  } catch {
    return null;
  }
}

/** Verifies an organization-scoped `mnt_live_*` API key against `workspace_api_keys`. */
export async function verifyScopedApiKeyCredential(rawKey: string): Promise<RequestPrincipal | null> {
  const trimmed = rawKey.trim();
  if (!trimmed.startsWith('mnt_live_')) return null;

  const admin = getSupabaseAdminClient();
  if (!admin) return null;

  const keyHash = createHash('sha256').update(trimmed).digest('hex');
  const { data, error } = await admin
    .from('workspace_api_keys')
    .select('id, organization_id, scopes, created_by, expires_at')
    .eq('key_hash', keyHash)
    .is('revoked_at', null)
    .maybeSingle();

  if (error || !data) return null;
  if (data.expires_at && Date.parse(String(data.expires_at)) <= Date.now()) return null;

  // Usage telemetry is best-effort and never a dependency of authentication.
  try {
    const usageUpdate = admin.from('workspace_api_keys').update?.({ last_used_at: new Date().toISOString() });
    if (usageUpdate) {
      void usageUpdate.eq('id', data.id).is('revoked_at', null);
    }
  } catch {
    // Older Supabase test doubles / read-only adapters may not expose update().
  }

  const scopes = Array.isArray(data.scopes) ? (data.scopes as string[]) : [];
  const workspaceRole = scopes.some((scope) => scope === 'admin' || scope === '*')
    ? 'admin'
    : 'api_key';
  return {
    sub: String(data.created_by ?? `api-key:${data.id}`),
    role: 'api_key',
    orgId: String(data.organization_id),
    workspaceRole,
    scopes,
  };
}

@Injectable()
export class ApiAuthGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector?: Reflector) {}

  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const isPublic = this.reflector?.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requireAuth =
      process.env.MENTRILY_REQUIRE_AUTH === 'true' || process.env.NODE_ENV === 'production';

    const req = context.switchToHttp().getRequest<{
      headers?: Record<string, string | string[] | undefined>;
      principal?: RequestPrincipal;
    }>();

    const rawAuth = req.headers?.authorization;
    const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
    const rawApiKey = req.headers?.['x-api-key'];
    const apiKeyHeader = Array.isArray(rawApiKey) ? rawApiKey[0] : rawApiKey;

    if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim().startsWith('mnt_live_')) {
      return verifyScopedApiKeyCredential(apiKeyHeader).then((principal) => {
        if (!principal) {
          throw new UnauthorizedException('Invalid API key');
        }
        req.principal = principal;
        return true;
      });
    }

    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (token.startsWith('mnt_live_')) {
        return verifyScopedApiKeyCredential(token).then((principal) => {
          if (!principal) {
            throw new UnauthorizedException('Invalid API key');
          }
          req.principal = principal;
          return true;
        });
      }
      const internalSecret = process.env.MENTRILY_INTERNAL_API_SECRET;
      if (internalSecret) {
        const a = Buffer.from(token, 'utf8');
        const b = Buffer.from(internalSecret, 'utf8');
        if (a.length === b.length && timingSafeEqual(a, b)) {
          req.principal = { sub: 'service-internal', role: 'admin' };
          return true;
        }
      }

      const jwtSecret = process.env.SUPABASE_JWT_SECRET;
      if (jwtSecret) {
        const verified = verifyBearerJwt(token, jwtSecret);
        if (verified) {
          const nextPrincipal: RequestPrincipal = { sub: verified.sub };
          if (verified.role) nextPrincipal.role = verified.role;
          if (verified.orgId) nextPrincipal.orgId = verified.orgId;
          if (verified.workspaceRole) nextPrincipal.workspaceRole = verified.workspaceRole;
          if (verified.mentrilyOrgs) nextPrincipal.mentrilyOrgs = verified.mentrilyOrgs;
          req.principal = nextPrincipal;
          return true;
        }
      }

      const admin = getSupabaseAdminClient();
      if (admin && token.length > 20) {
        return admin.auth.getUser(token).then(({ data, error }) => {
          if (error || !data.user) {
            throw new UnauthorizedException('Invalid bearer credential');
          }
          req.principal = { sub: data.user.id, role: 'authenticated' };
          return true;
        });
      }

      throw new UnauthorizedException('Invalid bearer credential');
    }

    if (requireAuth) {
      throw new UnauthorizedException('Authentication required');
    }

    req.principal = { sub: 'dev-preview', role: 'instructor', isDevPreview: true };
    return true;
  }
}
