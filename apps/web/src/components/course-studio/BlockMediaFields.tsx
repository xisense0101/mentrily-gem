'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { isSafeExternalHttpsUrl, type LessonBlock } from '@mentrily/contracts';
import { CloudArrowUpIcon } from '@phosphor-icons/react/dist/ssr/CloudArrowUp';
import { ImageIcon } from '@phosphor-icons/react/dist/ssr/Image';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { toast } from 'sonner';
import { createSignedAssetUploadAction } from '@/app/w/[slug]/courses/[courseId]/actions';
import {
  EDITORIAL_ILLUSTRATIONS,
  EditorialIllustration,
  isEditorialIllustrationName,
} from '@/components/illustrations/EditorialIllustration';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';

interface BlockMediaFieldsProps {
  block: Extract<LessonBlock, { type: 'image' | 'video' | 'pdf' | 'audio' | 'resource' | 'embed' }>;
  workspaceSlug: string;
  courseId: string;
  demoMode: boolean;
  onUpdate: (patch: Record<string, unknown>) => void;
}

function HttpsSafetyHint({ url }: { url: string }) {
  if (!url.trim() || isSafeExternalHttpsUrl(url)) return null;
  return (
    <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-accent-warm">
      <WarningCircleIcon className="size-3.5 shrink-0" />
      Must be a public https:// URL (local/private hosts are blocked).
    </p>
  );
}

export function BlockMediaFields({
  block,
  workspaceSlug,
  courseId,
  demoMode,
  onUpdate,
}: BlockMediaFieldsProps) {
  const [uploading, setUploading] = useState(false);
  const [showSvgPicker, setShowSvgPicker] = useState(false);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const acceptByType: Record<string, string> = {
    image: 'image/*',
    pdf: 'application/pdf,.pdf',
    audio: 'audio/*',
    resource: '*/*',
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (demoMode) {
      toast.info('Signed Storage upload is available inside workspace courses. Paste an HTTPS URL or pick an Editorial SVG in demo mode.');
      event.target.value = '';
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      toast.error('Browser Supabase Storage client unavailable.');
      event.target.value = '';
      return;
    }

    setUploading(true);
    try {
      const signed = await createSignedAssetUploadAction({
        workspaceSlug,
        courseId,
        fileName: file.name,
      });
      if (signed.error || !signed.path || !signed.token) {
        toast.error(signed.error ?? 'Could not sign upload.');
        return;
      }

      const { error: uploadError } = await supabase.storage
        .from('mentrily-assets')
        .uploadToSignedUrl(signed.path, signed.token, file);
      if (uploadError) {
        toast.error(`Upload failed: ${uploadError.message}`);
        return;
      }

      const { data: signedView } = await supabase.storage
        .from('mentrily-assets')
        .createSignedUrl(signed.path, 3600);

      const viewUrl = signedView?.signedUrl ?? '';
      if (viewUrl) {
        setLocalPreviewUrl(viewUrl);
      }

      const safeUrl = isSafeExternalHttpsUrl(viewUrl) ? viewUrl : '';
      if (block.type === 'image') {
        onUpdate({
          storagePath: signed.path,
          url: safeUrl,
          presetIllustration: undefined,
          alt: block.alt || file.name,
        });
      } else {
        onUpdate({
          storagePath: signed.path,
          url: safeUrl,
          ...(block.type === 'resource'
            ? { label: block.label || file.name }
            : { title: block.title || file.name }),
        });
      }
      toast.success(`Uploaded "${file.name}"`);
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  if (block.type === 'image') {
    const presetName = isEditorialIllustrationName(block.presetIllustration)
      ? block.presetIllustration
      : null;
    const previewSrc = localPreviewUrl || (isSafeExternalHttpsUrl(block.url) ? block.url : '');

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept={acceptByType.image}
            onChange={handleUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:border-primary disabled:opacity-50"
          >
            <CloudArrowUpIcon className="size-4 text-primary" />
            {uploading ? 'Uploading…' : 'Upload image'}
          </button>
          <button
            type="button"
            onClick={() => setShowSvgPicker((v) => !v)}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
              showSvgPicker || presetName
                ? 'border-primary bg-accent-lavender text-primary'
                : 'border-border bg-surface text-foreground'
            }`}
          >
            <ImageIcon className="size-4" />
            {presetName ? `SVG: ${presetName}` : 'Mentori Editorial SVG'}
          </button>
          {presetName && (
            <button
              type="button"
              onClick={() => onUpdate({ presetIllustration: undefined })}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-muted-ink hover:text-foreground"
            >
              Clear SVG
            </button>
          )}
        </div>

        {showSvgPicker && (
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-background p-2.5 sm:grid-cols-5">
            {EDITORIAL_ILLUSTRATIONS.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => {
                  onUpdate({ presetIllustration: name, url: '', storagePath: undefined });
                  setLocalPreviewUrl(null);
                  setShowSvgPicker(false);
                }}
                className={`flex flex-col items-center rounded-xl border p-2 text-center transition hover:border-primary ${
                  presetName === name
                    ? 'border-primary bg-accent-lavender/60'
                    : 'border-border bg-surface'
                }`}
              >
                <EditorialIllustration name={name} className="h-12 w-auto" />
                <span className="mt-1 w-full truncate text-[10px] font-bold text-foreground">
                  {name}
                </span>
              </button>
            ))}
          </div>
        )}

        {(presetName || previewSrc) && (
          <div className="flex items-center justify-center rounded-xl border border-border bg-background p-3">
            {presetName ? (
              <EditorialIllustration name={presetName} className="h-32 w-auto" />
            ) : (
              <img src={previewSrc} alt={block.alt || 'Uploaded preview'} className="max-h-40 object-contain" />
            )}
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <input
              value={block.url}
              onChange={(e) => {
                setLocalPreviewUrl(null);
                onUpdate({ url: e.target.value, presetIllustration: undefined });
              }}
              placeholder="Public HTTPS image URL"
              aria-label="Image URL"
              className="min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
            />
            <HttpsSafetyHint url={block.url} />
          </div>
          <input
            value={block.alt}
            onChange={(e) => onUpdate({ alt: e.target.value })}
            placeholder="Alternative text"
            aria-label="Alternative text"
            className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
          />
          <input
            value={block.caption}
            onChange={(e) => onUpdate({ caption: e.target.value })}
            placeholder="Caption"
            aria-label="Image caption"
            className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
          />
        </div>
      </div>
    );
  }

  if (block.type === 'video') {
    return (
      <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
        <div className="sm:col-span-2">
          <input
            value={block.url}
            onChange={(e) => onUpdate({ url: e.target.value })}
            placeholder="Public HTTPS video URL"
            aria-label="Video URL"
            className="min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
          />
          <HttpsSafetyHint url={block.url} />
        </div>
        <input
          value={block.title}
          onChange={(e) => onUpdate({ title: e.target.value })}
          placeholder="Video title"
          aria-label="Video title"
          className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
        />
        <input
          type="number"
          min={0}
          max={600}
          value={block.durationMinutes ?? ''}
          onChange={(e) => onUpdate({ durationMinutes: e.target.value ? Number(e.target.value) : undefined })}
          placeholder="Minutes"
          aria-label="Video duration minutes"
          className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
        />
      </div>
    );
  }

  if (block.type === 'embed') {
    return (
      <div className="grid gap-2">
        <input
          value={block.title}
          onChange={(e) => onUpdate({ title: e.target.value })}
          placeholder="Embed title"
          aria-label="Embed title"
          className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
        />
        <div>
          <input
            value={block.embedUrl}
            onChange={(e) => onUpdate({ embedUrl: e.target.value })}
            placeholder="Public HTTPS embed URL (e.g. https://...)"
            aria-label="Embed URL"
            className="min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
          />
          <HttpsSafetyHint url={block.embedUrl} />
        </div>
      </div>
    );
  }

  const labelOrTitle = block.type === 'resource' ? block.label : block.title;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept={acceptByType[block.type] ?? '*/*'}
          onChange={handleUpload}
          className="hidden"
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:border-primary disabled:opacity-50"
        >
          <CloudArrowUpIcon className="size-4 text-primary" />
          {uploading ? 'Uploading…' : `Upload ${block.type.toUpperCase()}`}
        </button>
        {block.storagePath && (
          <span className="truncate text-[11px] font-semibold text-muted-ink">
            Stored: {block.storagePath.split('/').pop()}
          </span>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          value={labelOrTitle}
          onChange={(e) =>
            onUpdate(block.type === 'resource' ? { label: e.target.value } : { title: e.target.value })
          }
          placeholder={block.type === 'resource' ? 'Resource label' : `${block.type.toUpperCase()} title`}
          aria-label={block.type === 'resource' ? 'Resource label' : 'Asset title'}
          className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
        />
        <div>
          <input
            value={block.url}
            onChange={(e) => onUpdate({ url: e.target.value })}
            placeholder="Public HTTPS URL"
            aria-label="Asset URL"
            className="min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
          />
          <HttpsSafetyHint url={block.url} />
        </div>
      </div>
    </div>
  );
}
