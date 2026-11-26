import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { LessonBlock } from '@mentrily/contracts';

const COURSE_ASSETS_BUCKET = 'mentrily-assets';
const SIGNED_URL_TTL_SECONDS = 3600;
const MAX_COURSE_ASSET_PATH_LENGTH = 512;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COURSE_ASSET_PATH_PATTERN =
  /^(?:courses\/)?[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/i;
const ASSET_BLOCK_TYPES = new Set<LessonBlock['type']>(['image', 'video', 'pdf', 'audio', 'resource']);

export type CourseStorageClient = Pick<SupabaseClient, 'storage'>;

export interface PublicMarketplaceCourse {
  id: string;
  slug: string;
  title: string;
  category: string;
  priceCents: number;
  thumbnailPath?: string;
  thumbnailUrl?: string;
  organizationName: string;
  organizationSlug: string;
}

/** Validates that a Storage key stays inside `<org_id>/<course_id>/...` (or legacy `courses/<org_id>/<course_id>/...`) without traversal. */
export function isValidCourseAssetPath(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const trimmed = path.trim();
  if (!trimmed || trimmed.length > MAX_COURSE_ASSET_PATH_LENGTH || trimmed.includes('..')) {
    return false;
  }
  if (!COURSE_ASSET_PATH_PATTERN.test(trimmed)) return false;
  return !trimmed.split('/').some((segment) => segment === '.' || segment === '..');
}

function createServiceRoleClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) return null;

  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function resolveStorageClient(client?: CourseStorageClient): CourseStorageClient | null {
  return client ?? createServiceRoleClient();
}

/** Signs one `mentrily-assets` path dynamically with a 1-hour expiry, returning null when invalid or unconfigured. */
export async function signCourseThumbnailUrl(
  path: string | null | undefined,
  client?: CourseStorageClient,
): Promise<string | null> {
  if (!isValidCourseAssetPath(path)) return null;
  const trimmed = path.trim();
  const signed = await signCourseThumbnailUrls([trimmed], client);
  return signed[trimmed] ?? null;
}

/** Signs multiple unique valid `mentrily-assets` paths dynamically in parallel, falling back gracefully when unconfigured. */
export async function signCourseThumbnailUrls(
  paths: readonly (string | null | undefined)[],
  client?: CourseStorageClient,
): Promise<Record<string, string>> {
  const uniquePaths = Array.from(
    new Set(paths.filter((path): path is string => isValidCourseAssetPath(path)).map((path) => path.trim())),
  );
  if (uniquePaths.length === 0) return {};

  const storageClient = resolveStorageClient(client);
  if (!storageClient) return {};

  const bucket = storageClient.storage.from(COURSE_ASSETS_BUCKET);
  const signedEntries = await Promise.all(
    uniquePaths.map(async (path): Promise<readonly [string, string] | null> => {
      try {
        const { data, error } = await bucket.createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
        if (error || !data?.signedUrl) return null;
        return [path, data.signedUrl] as const;
      } catch {
        return null;
      }
    }),
  );

  const result: Record<string, string> = {};
  for (const entry of signedEntries) {
    if (entry) {
      result[entry[0]] = entry[1];
    }
  }
  return result;
}

/** Best-effort removal of superseded `mentrily-assets` objects (for example on thumbnail Reset or replace). */
export async function deleteCourseAssetPaths(
  paths: readonly (string | null | undefined)[],
  client?: CourseStorageClient,
): Promise<void> {
  const validPaths = Array.from(
    new Set(paths.filter((path): path is string => isValidCourseAssetPath(path)).map((path) => path.trim())),
  );
  if (validPaths.length === 0) return;

  const storageClient = resolveStorageClient(client);
  if (!storageClient) return;

  try {
    await storageClient.storage.from(COURSE_ASSETS_BUCKET).remove(validPaths);
  } catch {
    // Cleanup of replaced or cleared assets is strictly best-effort.
  }
}

function readBlockStoragePath(block: LessonBlock): string | null {
  if (!ASSET_BLOCK_TYPES.has(block.type)) return null;
  const candidate = (block as { storagePath?: unknown }).storagePath;
  return isValidCourseAssetPath(candidate) ? candidate.trim() : null;
}

/** Immutably re-signs `storagePath` assets on `image`, `video`, `pdf`, `audio`, and `resource` blocks. */
export async function hydrateBlockAssetUrls(
  blocks: readonly LessonBlock[],
  client?: CourseStorageClient,
): Promise<LessonBlock[]> {
  if (blocks.length === 0) return [];

  const paths: string[] = [];
  for (const block of blocks) {
    const path = readBlockStoragePath(block);
    if (path) paths.push(path);
  }

  const signedUrls = paths.length > 0 ? await signCourseThumbnailUrls(paths, client) : {};

  return blocks.map((block) => {
    const path = readBlockStoragePath(block);
    const signedUrl = path ? signedUrls[path] : undefined;
    if (signedUrl) {
      return { ...block, url: signedUrl } as LessonBlock;
    }
    return { ...block };
  });
}

function mapPublicMarketplaceCourseRow(
  raw: unknown,
  signedThumbnails: Record<string, string>,
): PublicMarketplaceCourse | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === 'string' ? row.id : null;
  const slug = typeof row.slug === 'string' ? row.slug : null;
  const title = typeof row.title === 'string' ? row.title : null;
  if (!id || !slug || !title) return null;

  const category = typeof row.category === 'string' ? row.category : 'general';
  const priceCents =
    typeof row.price_cents === 'number' && Number.isFinite(row.price_cents) ? row.price_cents : 0;
  const thumbnailPath = isValidCourseAssetPath(row.thumbnail_path)
    ? row.thumbnail_path.trim()
    : undefined;
  const thumbnailUrl = thumbnailPath ? signedThumbnails[thumbnailPath] : undefined;
  const org =
    row.organizations && !Array.isArray(row.organizations) && typeof row.organizations === 'object'
      ? (row.organizations as Record<string, unknown>)
      : null;
  const organizationName =
    org && typeof org.name === 'string' ? org.name : 'Published Creator Workspace';
  const organizationSlug = org && typeof org.slug === 'string' ? org.slug : 'creator';

  return {
    id,
    slug,
    title,
    category,
    priceCents,
    ...(thumbnailPath ? { thumbnailPath } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    organizationName,
    organizationSlug,
  };
}

/** Narrow server-side lookup for a single public `published` + `marketplace` course by ID. */
export async function loadPublicMarketplaceCourseById(
  courseId: string,
): Promise<PublicMarketplaceCourse | null> {
  if (!UUID_PATTERN.test(courseId)) return null;
  const serviceClient = createServiceRoleClient();
  if (!serviceClient) return null;

  try {
    const { data, error } = await serviceClient
      .from('courses')
      .select('id, slug, title, category, price_cents, thumbnail_path, organizations!inner(name, slug)')
      .eq('id', courseId)
      .eq('status', 'published')
      .eq('visibility', 'marketplace')
      .maybeSingle();

    if (error || !data || typeof data !== 'object') {
      return null;
    }

    const rawThumb = (data as Record<string, unknown>).thumbnail_path;
    const signedThumbnails = isValidCourseAssetPath(rawThumb)
      ? await signCourseThumbnailUrls([rawThumb], serviceClient)
      : {};

    return mapPublicMarketplaceCourseRow(data, signedThumbnails);
  } catch {
    return null;
  }
}

/** Narrow server-side lookup for public `published` + `marketplace` courses and their signed thumbnails. */
export async function loadPublicMarketplaceCourses(limit = 12): Promise<PublicMarketplaceCourse[]> {
  const serviceClient = createServiceRoleClient();
  if (!serviceClient) return [];

  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(50, Math.trunc(limit))) : 12;

  try {
    const { data, error } = await serviceClient
      .from('courses')
      .select('id, slug, title, category, price_cents, thumbnail_path, organizations!inner(name, slug)')
      .eq('status', 'published')
      .eq('visibility', 'marketplace')
      .order('updated_at', { ascending: false })
      .limit(safeLimit);

    if (error || !Array.isArray(data) || data.length === 0) {
      return [];
    }

    const thumbnailPaths = data
      .map((row) => (row && typeof row === 'object' ? (row as Record<string, unknown>).thumbnail_path : null))
      .filter((path): path is string => isValidCourseAssetPath(path));

    const signedThumbnails = await signCourseThumbnailUrls(thumbnailPaths, serviceClient);
    const items: PublicMarketplaceCourse[] = [];

    for (const raw of data) {
      const mapped = mapPublicMarketplaceCourseRow(raw, signedThumbnails);
      if (mapped) items.push(mapped);
    }

    return items;
  } catch {
    return [];
  }
}
