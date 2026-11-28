import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

describe('Mux direct upload server helper', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('creates a public direct upload while keeping credentials in the authorization header', async () => {
    vi.stubEnv('MUX_TOKEN_ID', 'token-id');
    vi.stubEnv('MUX_TOKEN_SECRET', 'token-secret');
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      data: { id: 'upload-1', url: 'https://storage.example/upload', status: 'waiting' },
    }), { status: 201 })) as unknown as typeof fetch;
    const { createMuxDirectUpload } = await import('./video.server');

    await expect(createMuxDirectUpload({ corsOrigin: 'https://app.example', passthrough: 'course:1' }, fetcher)).resolves.toEqual({
      id: 'upload-1', url: 'https://storage.example/upload', status: 'waiting',
    });
    expect(fetcher).toHaveBeenCalledWith(
      'https://api.mux.com/video/v1/uploads',
      expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ Authorization: expect.stringMatching(/^Basic /) }) }),
    );
  });

  it('extracts a ready public playback ID and maps terminal errors', async () => {
    vi.stubEnv('MUX_TOKEN_ID', 'token-id');
    vi.stubEnv('MUX_TOKEN_SECRET', 'token-secret');
    const { getMuxDirectUploadStatus } = await import('./video.server');
    const readyFetcher = vi.fn(async () => new Response(JSON.stringify({
      data: { id: 'upload-1', passthrough: 'course:1', asset_id: 'asset-1', asset: { status: 'ready', playback_ids: [{ id: 'playback-1', policy: 'public' }] } },
    }), { status: 200 })) as unknown as typeof fetch;
    await expect(getMuxDirectUploadStatus('upload-1', readyFetcher)).resolves.toEqual({
      uploadId: 'upload-1', status: 'ready', assetId: 'asset-1', playbackId: 'playback-1', passthrough: 'course:1',
    });

    const errorFetcher = vi.fn(async () => new Response(JSON.stringify({
      data: { id: 'upload-2', status: 'errored' },
    }), { status: 200 })) as unknown as typeof fetch;
    await expect(getMuxDirectUploadStatus('upload-2', errorFetcher)).resolves.toEqual({ uploadId: 'upload-2', status: 'errored' });
  });
});
