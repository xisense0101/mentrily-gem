export interface EdgeEnv {
  POSTHOG_API_HOST: string;
  POSTHOG_ASSETS_HOST: string;
  TENANT_HOSTS_KV?: {
    get(key: string): Promise<string | null>;
  };
  APP_ORIGIN?: string;
  EDGE_PROXY_SECRET?: string;
}

const SENSITIVE_QUERY_KEYS = new Set(['token', 'token_hash', 'code', 'state', 'access_token', 'refresh_token']);

function extractHostname(rawHost: string | null, fallbackHostname: string): string {
  const candidate = (rawHost ?? fallbackHostname).trim().toLowerCase();
  if (!candidate) return fallbackHostname.toLowerCase();
  try {
    return new URL(`http://${candidate}`).hostname.toLowerCase();
  } catch {
    return fallbackHostname.toLowerCase();
  }
}

async function forwardWithFallback(
  fetcher: typeof fetch,
  targetUrl: string,
  init: RequestInit,
  failureMessage: string,
): Promise<Response> {
  try {
    return await fetcher(targetUrl, init);
  } catch {
    return new Response(JSON.stringify({ error: failureMessage }), {
      status: 502,
      headers: { 'content-type': 'application/json' },
    });
  }
}

/** Strips one-time auth params and forwards PostHog analytics/replays without Next/Vercel egress overhead. */
export function buildPostHogUpstreamUrl(requestUrl: string, env: EdgeEnv): string | null {
  const url = new URL(requestUrl);
  if (url.pathname !== '/m-events' && !url.pathname.startsWith('/m-events/')) {
    return null;
  }

  for (const key of Array.from(url.searchParams.keys())) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }

  const suffix = url.pathname.slice('/m-events'.length) || '/';
  const isStaticAsset = suffix.startsWith('/static/');
  const targetOrigin = (isStaticAsset ? env.POSTHOG_ASSETS_HOST : env.POSTHOG_API_HOST).replace(/\/+$/, '');
  const target = new URL(`${targetOrigin}${suffix.startsWith('/') ? suffix : `/${suffix}`}`);
  target.search = url.search;
  return target.toString();
}

export async function handleEdgeRequest(
  request: Request,
  env: EdgeEnv,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const posthogTarget = buildPostHogUpstreamUrl(request.url, env);
  if (posthogTarget) {
    const headers = new Headers(request.headers);
    headers.delete('host');
    headers.delete('cookie');
    headers.delete('authorization');
    headers.delete('x-api-key');
    return forwardWithFallback(
      fetcher,
      posthogTarget,
      {
        method: request.method,
        headers,
        redirect: 'manual',
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      },
      'Analytics upstream unreachable',
    );
  }

  const incomingUrl = new URL(request.url);
  const host = extractHostname(request.headers.get('host'), incomingUrl.hostname);
  const tenantMapping = host && env.TENANT_HOSTS_KV ? await env.TENANT_HOSTS_KV.get(`host:${host}`) : null;

  const forwardedHeaders = new Headers(request.headers);
  // Prevent untrusted external clients from spoofing internal tenant headers.
  forwardedHeaders.delete('x-mentrily-tenant-config');
  forwardedHeaders.delete('x-mentrily-edge-host');
  forwardedHeaders.delete('x-mentrily-edge-secret');
  if (tenantMapping) {
    forwardedHeaders.set('x-mentrily-tenant-config', tenantMapping);
  }
  forwardedHeaders.set('x-forwarded-host', host);
  if (env.EDGE_PROXY_SECRET) {
    forwardedHeaders.set('x-mentrily-edge-secret', env.EDGE_PROXY_SECRET);
  }

  if (env.APP_ORIGIN) {
    const originUrl = new URL(`${env.APP_ORIGIN.replace(/\/+$/, '')}${incomingUrl.pathname}${incomingUrl.search}`);
    return forwardWithFallback(
      fetcher,
      originUrl.toString(),
      {
        method: request.method,
        headers: forwardedHeaders,
        redirect: 'manual',
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      },
      'Origin upstream unreachable',
    );
  }

  return new Response(
    JSON.stringify({ error: 'APP_ORIGIN is not configured' }),
    { status: 503, headers: { 'content-type': 'application/json' } },
  );
}

const worker = {
  fetch: (request: Request, env: EdgeEnv) => handleEdgeRequest(request, env),
};

export default worker;
