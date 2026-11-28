import 'server-only';

const MUX_VIDEO_API = 'https://api.mux.com/video/v1';

type Fetcher = typeof fetch;

export interface MuxDirectUpload {
  id: string;
  url: string;
  status: string;
}

export interface MuxVideoUploadStatus {
  uploadId: string;
  status: 'uploading' | 'processing' | 'ready' | 'errored';
  assetId?: string;
  playbackId?: string;
  passthrough?: string;
}

function muxCredentials() {
  const tokenId = process.env.MUX_TOKEN_ID?.trim();
  const tokenSecret = process.env.MUX_TOKEN_SECRET?.trim();
  if (!tokenId || !tokenSecret) return null;
  return { tokenId, tokenSecret };
}

function muxHeaders(credentials: { tokenId: string; tokenSecret: string }) {
  return {
    Authorization: `Basic ${Buffer.from(`${credentials.tokenId}:${credentials.tokenSecret}`).toString('base64')}`,
    'Content-Type': 'application/json',
  };
}

async function muxJson<T>(path: string, init: RequestInit, fetcher: Fetcher): Promise<T> {
  const credentials = muxCredentials();
  if (!credentials) throw new Error('Mux Video is not configured.');

  const response = await fetcher(`${MUX_VIDEO_API}${path}`, {
    ...init,
    headers: { ...muxHeaders(credentials), ...init.headers },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => null) as { data?: T; error?: { message?: string } } | null;
  if (!response.ok || !payload?.data) {
    throw new Error(payload?.error?.message || `Mux Video request failed (${response.status}).`);
  }
  return payload.data;
}

/** Creates a browser-direct Mux upload. Credentials never leave the server action. */
export async function createMuxDirectUpload(
  input: { corsOrigin: string; passthrough: string },
  fetcher: Fetcher = fetch,
): Promise<MuxDirectUpload> {
  const data = await muxJson<{ id?: unknown; url?: unknown; status?: unknown }>(
    '/uploads',
    {
      method: 'POST',
      body: JSON.stringify({
        cors_origin: input.corsOrigin,
        new_asset_settings: {
          playback_policies: ['public'],
          passthrough: input.passthrough,
        },
      }),
    },
    fetcher,
  );

  if (typeof data.id !== 'string' || typeof data.url !== 'string' || !data.url.startsWith('https://')) {
    throw new Error('Mux returned an invalid direct upload response.');
  }
  return { id: data.id, url: data.url, status: typeof data.status === 'string' ? data.status : 'waiting' };
}

/** Reads upload/asset state and extracts the public playback ID once Mux finishes processing. */
export async function getMuxDirectUploadStatus(
  uploadId: string,
  fetcher: Fetcher = fetch,
): Promise<MuxVideoUploadStatus> {
  const data = await muxJson<{
    id?: unknown;
    status?: unknown;
    asset_id?: unknown;
    passthrough?: unknown;
    asset?: { status?: unknown; playback_ids?: Array<{ id?: unknown; policy?: unknown }> };
  }>(`/uploads/${encodeURIComponent(uploadId)}`, { method: 'GET' }, fetcher);

  const assetId = typeof data.asset_id === 'string' ? data.asset_id : undefined;
  const assetStatus = data.asset?.status;
  const publicPlayback = data.asset?.playback_ids?.find((item) => item?.policy === 'public' && typeof item.id === 'string');
  const playbackId = typeof publicPlayback?.id === 'string' ? publicPlayback.id : undefined;
  const rawStatus = typeof assetStatus === 'string' ? assetStatus : data.status;
  const status: MuxVideoUploadStatus['status'] =
    rawStatus === 'ready' && playbackId
      ? 'ready'
      : rawStatus === 'errored' || rawStatus === 'cancelled' || rawStatus === 'timed_out'
        ? 'errored'
        : assetId
          ? 'processing'
          : 'uploading';

  const passthrough = typeof data.passthrough === 'string' ? data.passthrough : undefined;
  return {
    uploadId,
    status,
    ...(assetId ? { assetId } : {}),
    ...(playbackId ? { playbackId } : {}),
    ...(passthrough ? { passthrough } : {}),
  };
}

export async function deleteMuxVideo(input: { uploadId?: string; assetId?: string }, fetcher: Fetcher = fetch): Promise<void> {
  const path = input.assetId
    ? `/assets/${encodeURIComponent(input.assetId)}`
    : input.uploadId
      ? `/uploads/${encodeURIComponent(input.uploadId)}`
      : null;
  if (!path) return;
  await muxJson<Record<string, never>>(path, { method: 'DELETE' }, fetcher);
}
