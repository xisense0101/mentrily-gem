import { describe, expect, it } from 'vitest';
import { buildPostHogUpstreamUrl, handleEdgeRequest, type EdgeEnv } from './index.js';

const env: EdgeEnv = {
  POSTHOG_API_HOST: 'https://us.i.posthog.com',
  POSTHOG_ASSETS_HOST: 'https://us-assets.i.posthog.com',
};

describe('Cloudflare edge PostHog & SaaS hostname router', () => {
  it('routes static scripts to us-assets and strips auth tokens', () => {
    const target = buildPostHogUpstreamUrl(
      'https://ingest.mentrily.com/m-events/static/array.js?token_hash=secret&v=1',
      env,
    );
    expect(target).toBe('https://us-assets.i.posthog.com/static/array.js?v=1');
  });

  it('strips cookies and auth headers before proxying PostHog events', async () => {
    let seenHeaders: Headers | undefined;
    const res = await handleEdgeRequest(
      new Request('https://ingest.mentrily.com/m-events/e/?ip=1', {
        method: 'POST',
        headers: { cookie: 'sb=secret', authorization: 'Bearer x' },
        body: '{}',
      }),
      env,
      async (_input, init) => {
        seenHeaders = new Headers(init?.headers);
        return new Response('{"status":1}', { status: 200 });
      },
    );
    expect(res.status).toBe(200);
    expect(seenHeaders?.get('cookie')).toBeNull();
    expect(seenHeaders?.get('authorization')).toBeNull();
  });

  it('strips untrusted incoming tenant headers and injects Cloudflare KV tenant config to APP_ORIGIN', async () => {
    let forwardedHeaders: Headers | undefined;
    const res = await handleEdgeRequest(
      new Request('https://learn.university.edu/sign-in', {
        headers: {
          host: 'learn.university.edu',
          'x-mentrily-tenant-config': '{"slug":"spoofed-admin"}',
        },
      }),
      {
        ...env,
        APP_ORIGIN: 'https://origin.mentrily.internal',
        TENANT_HOSTS_KV: {
          async get(key) {
            return key === 'host:learn.university.edu' ? '{"slug":"uni-alpha"}' : null;
          },
        },
      },
      async (_input, init) => {
        forwardedHeaders = new Headers(init?.headers);
        return new Response('ok', { status: 200 });
      },
    );
    expect(res.status).toBe(200);
    expect(forwardedHeaders?.get('x-mentrily-tenant-config')).toBe('{"slug":"uni-alpha"}');

    let unmappedHeaders: Headers | undefined;
    const unmappedRes = await handleEdgeRequest(
      new Request('https://evil.example.com/sign-in', {
        headers: {
          host: 'evil.example.com',
          'x-mentrily-tenant-config': '{"slug":"spoofed"}',
        },
      }),
      {
        ...env,
        APP_ORIGIN: 'https://origin.mentrily.internal',
      },
      async (_input, init) => {
        unmappedHeaders = new Headers(init?.headers);
        return new Response('ok', { status: 200 });
      },
    );
    expect(unmappedRes.status).toBe(200);
    expect(unmappedHeaders?.get('x-mentrily-tenant-config')).toBeNull();
  });

  it('normalizes IPv6 hosts safely and returns 502 instead of throwing when upstream is unreachable', async () => {
    let seenKey = '';
    const okRes = await handleEdgeRequest(
      new Request('http://[::1]:8787/sign-in', { headers: { host: '[::1]:8787' } }),
      {
        ...env,
        APP_ORIGIN: 'https://origin.mentrily.internal',
        TENANT_HOSTS_KV: {
          async get(key) {
            seenKey = key;
            return null;
          },
        },
      },
      async () => new Response('ok', { status: 200 }),
    );
    expect(okRes.status).toBe(200);
    expect(seenKey).toBe('host:[::1]');

    const errRes = await handleEdgeRequest(
      new Request('https://ingest.mentrily.com/m-events/e/', { method: 'POST', body: '{}' }),
      env,
      async () => {
        throw new Error('ECONNREFUSED');
      },
    );
    expect(errRes.status).toBe(502);
  });
});
