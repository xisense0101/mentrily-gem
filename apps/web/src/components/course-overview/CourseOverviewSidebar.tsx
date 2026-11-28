'use client';

import { useEffect, useState, type ChangeEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { CloudArrowUpIcon } from '@phosphor-icons/react/dist/ssr/CloudArrowUp';
import { FileArrowDownIcon } from '@phosphor-icons/react/dist/ssr/FileArrowDown';
import { ImageIcon } from '@phosphor-icons/react/dist/ssr/Image';
import { toast } from 'sonner';
import {
  createSignedAssetUploadAction,
  updateCourseOverviewAction,
} from '@/app/w/[slug]/courses/[courseId]/actions';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { PluginSlotRenderer, type PluginSlotSummary } from '@/components/plugins/PluginSlotRenderer';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';

export interface CourseStorageAsset {
  name: string;
  path: string;
  signedUrl: string | null;
}

const MAX_THUMBNAIL_BYTES = 10 * 1024 * 1024;
const ALLOWED_THUMBNAIL_TYPES = new Set(['image/png', 'image/jpeg']);

export interface CourseOverviewSidebarProps {
  workspaceSlug: string;
  organizationId?: string;
  courseId: string;
  courseTitle: string;
  courseDescription: string;
  thumbnailPath?: string;
  thumbnailUrl?: string;
  assets: CourseStorageAsset[];
  plugins?: PluginSlotSummary[];
  userRole?: string;
  localPreview?: boolean;
  onLocalThumbnailChange?: (nextUrl: string | undefined) => void;
}

export function CourseOverviewSidebar({
  workspaceSlug,
  organizationId,
  courseId,
  courseTitle,
  courseDescription,
  thumbnailPath,
  thumbnailUrl,
  assets,
  plugins,
  userRole = 'instructor',
  localPreview = false,
  onLocalThumbnailChange,
}: CourseOverviewSidebarProps) {
  const router = useRouter();
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [resettingThumb, setResettingThumb] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [localPreviewThumb, setLocalPreviewThumb] = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);

  useEffect(() => {
    setCleared(false);
    setLocalPreviewThumb((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return null;
    });
  }, [thumbnailUrl]);

  const activeThumbUrl = cleared ? null : localPreviewThumb ?? thumbnailUrl ?? null;
  const hasThumbnail = Boolean(activeThumbUrl || (!cleared && thumbnailPath));

  const handleThumbnailUpload = async (evt: ChangeEvent<HTMLInputElement>) => {
    const file = evt.target.files?.[0];
    evt.target.value = '';
    if (!file) return;

    if (!ALLOWED_THUMBNAIL_TYPES.has(file.type)) {
      toast.error('Course thumbnail must be a PNG or JPG image.');
      return;
    }
    if (file.size > MAX_THUMBNAIL_BYTES) {
      toast.error('Thumbnail file must be 10 MB or smaller.');
      return;
    }

    if (localPreview) {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (dataUrl) {
          setCleared(false);
          setLocalPreviewThumb(dataUrl);
          onLocalThumbnailChange?.(dataUrl);
          toast.success('Updated preview thumbnail locally.');
        }
      };
      reader.readAsDataURL(file);
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      toast.error('Browser Supabase Storage client unavailable.');
      return;
    }

    setUploadingThumb(true);
    try {
      const signed = await createSignedAssetUploadAction({
        workspaceSlug,
        courseId,
        fileName: file.name,
        contentType: file.type || 'image/png',
        byteSize: file.size,
        assetType: 'image',
      });
      if (signed.error || !signed.path || !signed.token) {
        toast.error(signed.error ?? 'Could not sign thumbnail upload.');
        return;
      }

      const { error: uploadErr } = await supabase.storage
        .from('mentrily-assets')
        .uploadToSignedUrl(signed.path, signed.token, file);
      if (uploadErr) {
        toast.error(`Thumbnail upload failed: ${uploadErr.message}`);
        return;
      }

      const updateRes = await updateCourseOverviewAction({
        workspaceSlug,
        courseId,
        title: courseTitle,
        description: courseDescription,
        thumbnailPath: signed.path,
      });
      if (updateRes.error) {
        toast.error(updateRes.error);
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      setCleared(false);
      setLocalPreviewThumb(objectUrl);
      toast.success('Course thumbnail updated.');
      router.refresh();
    } finally {
      setUploadingThumb(false);
    }
  };

  const handleResetThumbnail = async () => {
    if (localPreview) {
      setCleared(true);
      setLocalPreviewThumb(null);
      onLocalThumbnailChange?.(undefined);
      toast.success('Thumbnail reset.');
      return;
    }

    setResettingThumb(true);
    try {
      const res = await updateCourseOverviewAction({
        workspaceSlug,
        courseId,
        title: courseTitle,
        description: courseDescription,
        clearThumbnail: true,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setCleared(true);
      setLocalPreviewThumb(null);
      toast.success(res.success ?? 'Thumbnail reset.');
      router.refresh();
    } finally {
      setResettingThumb(false);
    }
  };

  const handleAssetUpload = async (evt: ChangeEvent<HTMLInputElement>) => {
    const file = evt.target.files?.[0];
    evt.target.value = '';
    if (!file) return;
    if (localPreview) {
      toast.info('Sign in to a live workspace to upload course files to Supabase Storage.');
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      toast.error('Browser Supabase Storage client unavailable.');
      return;
    }

    setUploadingAsset(true);
    try {
      const signed = await createSignedAssetUploadAction({
        workspaceSlug,
        courseId,
        fileName: file.name,
        contentType: file.type || 'application/octet-stream',
        byteSize: file.size,
        assetType: 'resource',
      });
      if (signed.error || !signed.path || !signed.token) {
        toast.error(signed.error ?? 'Could not sign upload.');
        return;
      }
      const { error: uploadErr } = await supabase.storage
        .from('mentrily-assets')
        .uploadToSignedUrl(signed.path, signed.token, file);
      if (uploadErr) {
        toast.error(`Storage upload failed: ${uploadErr.message}`);
        return;
      }
      toast.success(`Uploaded "${file.name}" to mentrily-assets.`);
      router.refresh();
    } finally {
      setUploadingAsset(false);
    }
  };

  return (
    <aside className="space-y-5">
      <section className="rounded-[1.45rem] border border-border bg-surface p-5 shadow-[0_10px_26px_oklch(0.268_0.055_308_/_0.04)]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold">
            <ImageIcon weight="duotone" className="size-5 text-primary" />
            <span>Thumbnail</span>
          </h2>
          <span className="text-[11px] font-semibold text-muted-ink">PNG / JPG · ≤10MB</span>
        </div>

        <div className="mt-3 overflow-hidden rounded-2xl border border-border bg-accent-lavender/35">
          {activeThumbUrl ? (
            <img
              src={activeThumbUrl}
              alt={`${courseTitle} thumbnail`}
              className="h-44 w-full object-cover"
            />
          ) : (
            <div className="flex h-44 flex-col items-center justify-center p-4 text-center">
              <EditorialIllustration
                name="designer-mindset"
                accent="primary"
                className="h-32 w-auto"
              />
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center gap-2">
          <label className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-95">
            <CloudArrowUpIcon weight="duotone" className="size-4" />
            <span>{uploadingThumb ? 'Uploading...' : 'Upload'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg"
              onChange={handleThumbnailUpload}
              disabled={uploadingThumb || resettingThumb}
              className="hidden"
            />
          </label>
          <button
            type="button"
            disabled={!hasThumbnail || uploadingThumb || resettingThumb}
            onClick={() => void handleResetThumbnail()}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:border-primary disabled:opacity-40"
          >
            <ArrowCounterClockwiseIcon className="size-3.5" />
            Reset
          </button>
        </div>
      </section>

      <section className="rounded-[1.45rem] border border-border bg-surface p-5 shadow-[0_10px_26px_oklch(0.268_0.055_308_/_0.04)]">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <CloudArrowUpIcon weight="duotone" className="size-5 text-primary" />
          <span>Course Assets</span>
        </h2>
        <p className="mt-1 text-xs text-muted-ink">
          Upload PDFs, lab kits, or handouts under RLS-protected org folder paths.
        </p>
        <label className="mt-3 inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-primary/50 bg-accent-lavender/45 px-4 text-xs font-bold text-primary hover:bg-accent-lavender/70">
          <CloudArrowUpIcon weight="duotone" className="size-4" />
          <span>{uploadingAsset ? 'Uploading via Signed URL...' : 'Upload Course Asset'}</span>
          <input
            type="file"
            onChange={handleAssetUpload}
            disabled={uploadingAsset}
            className="hidden"
          />
        </label>

        {assets.length > 0 && (
          <ul className="mt-3 space-y-1.5 text-xs">
            {assets.map((asset) => (
              <li
                key={asset.path}
                className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted px-3 py-2"
              >
                <span className="truncate font-mono">{asset.name}</span>
                {asset.signedUrl && (
                  <a
                    href={asset.signedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 font-bold text-primary underline"
                  >
                    <FileArrowDownIcon weight="duotone" className="size-3.5" /> Open
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="relative overflow-hidden rounded-2xl bg-accent-lavender p-4">
        <EditorialIllustration
          name="designer-mindset"
          accent="primary"
          className="absolute -right-7 -bottom-6 h-28 w-44 opacity-85"
        />
        <div className="relative max-w-[13rem]">
          <p className="text-[10px] font-black uppercase tracking-wider text-primary">Quick Guide</p>
          <p className="mt-1 text-sm font-bold text-foreground">Lead with a crisp first lesson.</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-ink">
            Drag lessons across modules to pace theory, code sandboxes, and checkpoints.
          </p>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-2xl bg-accent-peach/80 p-4">
        <EditorialIllustration
          name="online-test"
          accent="warm"
          className="absolute -right-7 -bottom-6 h-28 w-44 opacity-85"
        />
        <div className="relative max-w-[13rem]">
          <p className="text-[10px] font-black uppercase tracking-wider text-accent-warm">
            Publish Check
          </p>
          <p className="mt-1 text-sm font-bold text-foreground">Preview before publishing.</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-ink">
            Draft lessons stay private until you publish a lesson or ship the full course.
          </p>
        </div>
      </div>

      <PluginSlotRenderer
        slot="creator.course.sidebar"
        plugins={plugins}
        workspaceSlug={workspaceSlug}
        organizationId={organizationId}
        courseId={courseId}
        userRole={userRole}
        skipFetch={localPreview}
      />
    </aside>
  );
}
