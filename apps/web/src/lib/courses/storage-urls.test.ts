import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LessonBlock } from '@mentrily/contracts';

vi.mock('server-only', () => ({}));

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const COURSE_ID = '22222222-2222-4222-8222-222222222222';

describe('course storage URLs server helper', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('validates mentrily-assets object paths and rejects traversal or malformed paths', async () => {
    const { isValidCourseAssetPath } = await import('./storage-urls.server');

    expect(isValidCourseAssetPath(`${ORG_ID}/${COURSE_ID}/cover.png`)).toBe(true);
    expect(isValidCourseAssetPath(`courses/${ORG_ID}/${COURSE_ID}/media/handout_v1.pdf`)).toBe(true);

    expect(isValidCourseAssetPath(`../${ORG_ID}/${COURSE_ID}/cover.png`)).toBe(false);
    expect(isValidCourseAssetPath(`${ORG_ID}/${COURSE_ID}/../secret.png`)).toBe(false);
    expect(isValidCourseAssetPath(`${ORG_ID}/cover.png`)).toBe(false);
    expect(isValidCourseAssetPath(`${ORG_ID}/${COURSE_ID}/`)).toBe(false);
    expect(isValidCourseAssetPath(`${ORG_ID}/${COURSE_ID}/.`)).toBe(false);
    expect(isValidCourseAssetPath('')).toBe(false);
  });

  it('signs thumbnail URLs and cleans up valid paths on best-effort delete', async () => {
    const { signCourseThumbnailUrl, signCourseThumbnailUrls, deleteCourseAssetPaths } = await import(
      './storage-urls.server'
    );

    const createSignedUrl = vi.fn(async (path: string) => ({
      data: { signedUrl: `https://example.supabase.co/storage/v1/object/sign/mentrily-assets/${path}?token=abc` },
      error: null,
    }));
    const remove = vi.fn(async () => ({ data: [], error: null }));
    const from = vi.fn(() => ({ createSignedUrl, remove }));
    const client = { storage: { from } } as never;

    const validPath = `${ORG_ID}/${COURSE_ID}/cover.png`;
    const single = await signCourseThumbnailUrl(validPath, client);
    expect(single).toBe(
      `https://example.supabase.co/storage/v1/object/sign/mentrily-assets/${validPath}?token=abc`,
    );
    expect(from).toHaveBeenCalledWith('mentrily-assets');
    expect(createSignedUrl).toHaveBeenCalledWith(validPath, 3600);

    expect(await signCourseThumbnailUrl('../bad/path.png', client)).toBeNull();

    const batch = await signCourseThumbnailUrls([validPath, validPath, '../bad.png', null], client);
    expect(batch).toEqual({
      [validPath]: `https://example.supabase.co/storage/v1/object/sign/mentrily-assets/${validPath}?token=abc`,
    });

    await deleteCourseAssetPaths([validPath, '../ignored.png'], client);
    expect(remove).toHaveBeenCalledWith([validPath]);
  });

  it('falls back gracefully when service role credentials are unconfigured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');

    const {
      signCourseThumbnailUrl,
      signCourseThumbnailUrls,
      deleteCourseAssetPaths,
      loadPublicMarketplaceCourseById,
      loadPublicMarketplaceCourses,
    } = await import('./storage-urls.server');

    expect(await signCourseThumbnailUrl(`${ORG_ID}/${COURSE_ID}/cover.png`)).toBeNull();
    expect(await signCourseThumbnailUrls([`${ORG_ID}/${COURSE_ID}/cover.png`])).toEqual({});
    await expect(deleteCourseAssetPaths([`${ORG_ID}/${COURSE_ID}/cover.png`])).resolves.toBeUndefined();
    expect(await loadPublicMarketplaceCourses()).toEqual([]);
    expect(await loadPublicMarketplaceCourseById(COURSE_ID)).toBeNull();
    expect(await loadPublicMarketplaceCourseById('not-a-uuid')).toBeNull();
  });

  it('loads public published marketplace courses and signs valid thumbnails when configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-secret');

    const thumbPath = `${ORG_ID}/${COURSE_ID}/cover.png`;
    const limit = vi.fn(async () => ({
      data: [
        {
          id: COURSE_ID,
          slug: 'cyber-defense',
          title: 'Cyber Defense',
          category: 'cybersecurity',
          price_cents: 4900,
          thumbnail_path: thumbPath,
          organizations: { name: 'Alpha Lab', slug: 'alpha-lab' },
        },
      ],
      error: null,
    }));
    const order = vi.fn(() => ({ limit }));
    const eqVisibility = vi.fn(() => ({ order }));
    const eqStatus = vi.fn(() => ({ eq: eqVisibility }));
    const select = vi.fn(() => ({ eq: eqStatus }));
    const from = vi.fn(() => ({ select }));
    const createSignedUrl = vi.fn(async (path: string) => ({
      data: { signedUrl: `https://signed.example/${path}` },
      error: null,
    }));

    vi.doMock('@supabase/supabase-js', () => ({
      createClient: vi.fn(() => ({
        from,
        storage: { from: vi.fn(() => ({ createSignedUrl, remove: vi.fn() })) },
      })),
    }));

    const { loadPublicMarketplaceCourses } = await import('./storage-urls.server');
    const items = await loadPublicMarketplaceCourses(6);

    expect(from).toHaveBeenCalledWith('courses');
    expect(eqStatus).toHaveBeenCalledWith('status', 'published');
    expect(eqVisibility).toHaveBeenCalledWith('visibility', 'marketplace');
    expect(limit).toHaveBeenCalledWith(6);
    expect(items).toEqual([
      {
        id: COURSE_ID,
        slug: 'cyber-defense',
        title: 'Cyber Defense',
        category: 'cybersecurity',
        priceCents: 4900,
        thumbnailPath: thumbPath,
        thumbnailUrl: `https://signed.example/${thumbPath}`,
        organizationName: 'Alpha Lab',
        organizationSlug: 'alpha-lab',
      },
    ]);

    vi.doUnmock('@supabase/supabase-js');
  });

  it('loads a single public marketplace course by ID with signed thumbnail', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-secret');

    const thumbPath = `${ORG_ID}/${COURSE_ID}/hero.jpg`;
    const maybeSingle = vi.fn(async () => ({
      data: {
        id: COURSE_ID,
        slug: 'kernel-hardening',
        title: 'Kernel Hardening',
        category: 'cybersecurity',
        price_cents: 9900,
        thumbnail_path: thumbPath,
        organizations: { name: 'Sec Lab', slug: 'sec-lab' },
      },
      error: null,
    }));
    const eqVisibility = vi.fn(() => ({ maybeSingle }));
    const eqStatus = vi.fn(() => ({ eq: eqVisibility }));
    const eqId = vi.fn(() => ({ eq: eqStatus }));
    const select = vi.fn(() => ({ eq: eqId }));
    const from = vi.fn(() => ({ select }));
    const createSignedUrl = vi.fn(async (path: string) => ({
      data: { signedUrl: `https://signed.example/${path}` },
      error: null,
    }));

    vi.doMock('@supabase/supabase-js', () => ({
      createClient: vi.fn(() => ({
        from,
        storage: { from: vi.fn(() => ({ createSignedUrl, remove: vi.fn() })) },
      })),
    }));

    const { loadPublicMarketplaceCourseById } = await import('./storage-urls.server');
    expect(await loadPublicMarketplaceCourseById('invalid-id')).toBeNull();

    const course = await loadPublicMarketplaceCourseById(COURSE_ID);
    expect(eqId).toHaveBeenCalledWith('id', COURSE_ID);
    expect(eqStatus).toHaveBeenCalledWith('status', 'published');
    expect(eqVisibility).toHaveBeenCalledWith('visibility', 'marketplace');
    expect(course).toEqual({
      id: COURSE_ID,
      slug: 'kernel-hardening',
      title: 'Kernel Hardening',
      category: 'cybersecurity',
      priceCents: 9900,
      thumbnailPath: thumbPath,
      thumbnailUrl: `https://signed.example/${thumbPath}`,
      organizationName: 'Sec Lab',
      organizationSlug: 'sec-lab',
    });

    vi.doUnmock('@supabase/supabase-js');
  });

  it('immutably hydrates storagePath URLs across image, video, pdf, audio, and resource blocks', async () => {
    const { hydrateBlockAssetUrls } = await import('./storage-urls.server');

    const imgPath = `${ORG_ID}/${COURSE_ID}/diagram.png`;
    const videoPath = `${ORG_ID}/${COURSE_ID}/intro.mp4`;
    const pdfPath = `${ORG_ID}/${COURSE_ID}/slides.pdf`;
    const audioPath = `${ORG_ID}/${COURSE_ID}/briefing.mp3`;
    const resourcePath = `${ORG_ID}/${COURSE_ID}/lab-notes.zip`;

    const originalBlocks = [
      { id: 'b1', type: 'text', html: '<p>Hello</p>' },
      { id: 'b2', type: 'image', url: '', storagePath: imgPath, alt: 'Diagram', caption: '' },
      { id: 'b3', type: 'video', url: '', title: 'Intro', storagePath: videoPath },
      { id: 'b4', type: 'pdf', title: 'Slides', url: '', storagePath: pdfPath },
      { id: 'b5', type: 'audio', title: 'Audio', url: '', storagePath: audioPath },
      { id: 'b6', type: 'resource', label: 'Notes', url: '', storagePath: resourcePath },
    ] as unknown as LessonBlock[];

    const createSignedUrl = vi.fn(async (path: string) => ({
      data: { signedUrl: `https://signed.example/${path}` },
      error: null,
    }));
    const client = { storage: { from: vi.fn(() => ({ createSignedUrl, remove: vi.fn() })) } } as never;

    const hydrated = await hydrateBlockAssetUrls(originalBlocks, client);

    expect(hydrated).not.toBe(originalBlocks);
    expect((originalBlocks[1] as { url: string }).url).toBe('');
    expect((hydrated[0] as { html: string }).html).toBe('<p>Hello</p>');
    expect((hydrated[1] as { url: string }).url).toBe(`https://signed.example/${imgPath}`);
    expect((hydrated[2] as { url: string }).url).toBe(`https://signed.example/${videoPath}`);
    expect((hydrated[3] as { url: string }).url).toBe(`https://signed.example/${pdfPath}`);
    expect((hydrated[4] as { url: string }).url).toBe(`https://signed.example/${audioPath}`);
    expect((hydrated[5] as { url: string }).url).toBe(`https://signed.example/${resourcePath}`);
  });
});
