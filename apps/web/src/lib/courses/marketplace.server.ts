import 'server-only';
import type { MarketplaceCourseItem } from '@/components/marketplace/MarketplaceSplitWorkbench';
import type { EditorialIllustrationName } from '@/components/illustrations/EditorialIllustration';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { isValidCourseAssetPath, signCourseThumbnailUrls } from './storage-urls.server';

const CATEGORY_META: Record<
  string,
  {
    label: string;
    illustration: EditorialIllustrationName;
    accent: 'primary' | 'warm' | 'ink';
    stack: string[];
    tint: string;
  }
> = {
  cybersecurity: {
    label: 'Cybersecurity · Firecracker Labs',
    illustration: 'server-cluster',
    accent: 'warm',
    stack: ['skill-icons:linux-light', 'skill-icons:docker'],
    tint: 'bg-accent-peach/80',
  },
  ai_ml: {
    label: 'AI / ML · Modal GPU + JupyterLite',
    illustration: 'educator',
    accent: 'primary',
    stack: ['skill-icons:pytorch-light', 'skill-icons:python-light'],
    tint: 'bg-accent-lavender/80',
  },
  software: {
    label: 'Software · OnlineCompiler + LiveKit',
    illustration: 'code-review',
    accent: 'ink',
    stack: ['skill-icons:golang', 'skill-icons:postgresql-light'],
    tint: 'bg-accent-sage/85',
  },
  cloud_devops: {
    label: 'Cloud & DevOps · Multi-Region Labs',
    illustration: 'server-cluster',
    accent: 'primary',
    stack: ['skill-icons:docker', 'skill-icons:kubernetes'],
    tint: 'bg-accent-lavender/80',
  },
  data_science: {
    label: 'Data Science · Browser Notebooks',
    illustration: 'business-analytics',
    accent: 'ink',
    stack: ['skill-icons:python-light', 'skill-icons:postgresql-light'],
    tint: 'bg-accent-sage/85',
  },
  general: {
    label: 'Interactive Course Track',
    illustration: 'bookshelves',
    accent: 'primary',
    stack: ['skill-icons:typescript'],
    tint: 'bg-accent-lavender/80',
  },
};

function formatPriceLabel(priceCents: number): string {
  if (!Number.isFinite(priceCents) || priceCents <= 0) {
    return 'Free Cohort Preview';
  }
  return `$${(priceCents / 100).toFixed(priceCents % 100 === 0 ? 0 : 2)}`;
}

/** Reads authenticated RLS-scoped published marketplace courses cleanly and merges before showcase tracks. */
export async function loadLiveMarketplaceListings(
  fallbackListings: MarketplaceCourseItem[],
): Promise<MarketplaceCourseItem[]> {
  if (!getSupabaseConfig()) {
    return fallbackListings;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) {
      return fallbackListings;
    }

    const { data, error } = await supabase
      .from('courses')
      .select('id, slug, title, category, price_cents, thumbnail_path, organizations!inner(name, slug)')
      .eq('status', 'published')
      .eq('visibility', 'marketplace')
      .order('updated_at', { ascending: false })
      .limit(12);

    if (error || !Array.isArray(data) || data.length === 0) {
      return fallbackListings;
    }

    const thumbnailPaths = data
      .map((row) => (row && typeof row === 'object' ? (row as Record<string, unknown>).thumbnail_path : null))
      .filter((path): path is string => isValidCourseAssetPath(path));

    let signedThumbnails = await signCourseThumbnailUrls(thumbnailPaths);
    if (thumbnailPaths.length > 0 && Object.keys(signedThumbnails).length === 0) {
      signedThumbnails = await signCourseThumbnailUrls(thumbnailPaths, supabase);
    }

    const liveItems: MarketplaceCourseItem[] = [];
    const seenSlugs = new Set<string>();

    for (const row of data) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const id = typeof r.id === 'string' ? r.id : null;
      const slug = typeof r.slug === 'string' ? r.slug : null;
      const title = typeof r.title === 'string' ? r.title : null;
      const categoryKey = typeof r.category === 'string' ? r.category : 'general';
      const priceCents = typeof r.price_cents === 'number' && Number.isFinite(r.price_cents) ? r.price_cents : 0;
      const thumbnailPath = isValidCourseAssetPath(r.thumbnail_path) ? r.thumbnail_path.trim() : null;
      const thumbnailUrl = thumbnailPath ? signedThumbnails[thumbnailPath] : undefined;
      const org = r.organizations && !Array.isArray(r.organizations) && typeof r.organizations === 'object'
        ? (r.organizations as Record<string, unknown>)
        : null;
      const orgName = org && typeof org.name === 'string' ? org.name : 'Published Creator Workspace';
      const orgSlug = org && typeof org.slug === 'string' ? org.slug : 'creator';
      if (!id || !slug || !title || seenSlugs.has(slug)) continue;
      seenSlugs.add(slug);

      const meta = CATEGORY_META[categoryKey] ?? CATEGORY_META.general!;
      liveItems.push({
        courseId: id,
        slug,
        title,
        category: meta.label,
        priceCents,
        priceLabel: formatPriceLabel(priceCents),
        creator: orgName,
        vendorConnectAccountId: `acct_${orgSlug.replace(/[^a-z0-9]/g, '_')}`,
        href: `/w/${orgSlug}/courses/${id}`,
        ...(thumbnailUrl ? { thumbnailUrl } : {}),
        illustration: meta.illustration,
        accent: meta.accent,
        stack: meta.stack,
        tint: meta.tint,
      });
    }

    return [...liveItems, ...fallbackListings.filter((item) => !seenSlugs.has(item.slug))];
  } catch {
    return fallbackListings;
  }
}
