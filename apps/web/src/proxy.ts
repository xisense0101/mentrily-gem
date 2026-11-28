import { timingSafeEqual } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const FORWARDED_HOST_PATTERN = /^[a-z0-9.-]+(:\d{1,5})?$/i;
const PRESERVED_PREFIXES = ['/w', '/api', '/_next', '/sign-in', '/marketplace', '/account', '/auth'] as const;
const PRESERVED_EXACT_PATHS = new Set(['/favicon.ico', '/icon.svg', '/robots.txt', '/sitemap.xml']);

function isProtectedPath(pathname: string): boolean {
  return pathname === '/account' || pathname.startsWith('/account/') || pathname === '/w' || pathname.startsWith('/w/');
}

function shouldPreservePath(pathname: string): boolean {
  if (PRESERVED_EXACT_PATHS.has(pathname)) {
    return true;
  }
  return PRESERVED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function isTrustedEdgeRequest(request: NextRequest): boolean {
  const expectedSecret = process.env.EDGE_PROXY_SECRET?.trim();
  if (!expectedSecret) {
    return process.env.NODE_ENV !== 'production';
  }
  const providedSecret = request.headers.get('x-mentrily-edge-secret')?.trim();
  if (!providedSecret) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedSecret, 'utf8');
  const providedBuf = Buffer.from(providedSecret, 'utf8');
  return expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf);
}

function buildSignInRedirectUrl(request: NextRequest): URL {
  const rawForwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const rawForwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (
    rawForwardedHost &&
    FORWARDED_HOST_PATTERN.test(rawForwardedHost) &&
    !rawForwardedHost.includes('..') &&
    isTrustedEdgeRequest(request)
  ) {
    const requestUrl = new URL(request.url);
    const protocol =
      rawForwardedProto === 'https' || rawForwardedProto === 'http'
        ? rawForwardedProto
        : requestUrl.protocol.replace(/:$/, '');
    try {
      const signInUrl = new URL('/sign-in', `${protocol}://${rawForwardedHost}`);
      if (signInUrl.host.toLowerCase() === rawForwardedHost.toLowerCase()) {
        return signInUrl;
      }
    } catch {
      // Fall back to request.url when forwarded host cannot form a valid URL
    }
  }
  return new URL('/sign-in', request.url);
}

function resolveTenantSlug(request: NextRequest): string | null {
  const raw = request.headers.get('x-mentrily-tenant-config');
  if (!raw || !isTrustedEdgeRequest(request)) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as { slug?: unknown };
    if (typeof parsed?.slug === 'string' && SLUG_PATTERN.test(parsed.slug)) {
      return parsed.slug;
    }
    return null;
  } catch {
    return null;
  }
}

function buildTenantRewriteUrl(request: NextRequest, slug: string): URL | null {
  const { pathname } = request.nextUrl;
  if (shouldPreservePath(pathname)) {
    return null;
  }
  const rewriteUrl = request.nextUrl.clone();
  rewriteUrl.pathname = pathname === '/' ? `/w/${slug}` : `/w/${slug}${pathname}`;
  return rewriteUrl;
}

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  const tenantSlug = resolveTenantSlug(request);
  const rewriteUrl = tenantSlug ? buildTenantRewriteUrl(request, tenantSlug) : null;
  const effectivePathname = rewriteUrl ? rewriteUrl.pathname : request.nextUrl.pathname;

  const createPassThroughResponse = () =>
    rewriteUrl ? NextResponse.rewrite(rewriteUrl, { request }) : NextResponse.next({ request });

  let response = createPassThroughResponse();

  if (!url || !key) {
    if (process.env.NODE_ENV === 'production' && isProtectedPath(effectivePathname)) {
      const signInUrl = buildSignInRedirectUrl(request);
      signInUrl.searchParams.set('error', 'auth_unconfigured');
      return NextResponse.redirect(signInUrl);
    }
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (values) => {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = createPassThroughResponse();
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  if (isProtectedPath(effectivePathname) && !data?.claims?.sub) {
    const signInUrl = buildSignInRedirectUrl(request);
    signInUrl.searchParams.set('next', effectivePathname);
    return NextResponse.redirect(signInUrl);
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
