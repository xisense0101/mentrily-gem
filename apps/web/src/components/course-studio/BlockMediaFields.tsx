'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { isSafeExternalHttpsUrl, type LessonBlock } from '@mentrily/contracts';
import { CloudArrowUpIcon } from '@phosphor-icons/react/dist/ssr/CloudArrowUp';
import { ImageIcon } from '@phosphor-icons/react/dist/ssr/Image';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { toast } from 'sonner';
import {
  createMuxVideoUploadAction,
  createSignedAssetUploadAction,
  deleteMuxVideoAction,
  getMuxVideoUploadStatusAction,
} from '@/app/w/[slug]/courses/[courseId]/actions';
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

const ASSET_LIMITS = {
  image: 25 * 1024 * 1024,
  pdf: 100 * 1024 * 1024,
  audio: 100 * 1024 * 1024,
  resource: 250 * 1024 * 1024,
  video: 4 * 1024 * 1024 * 1024,
} as const;

function displayBytes(bytes: number) {
  if (bytes >= 1024 * 1024 * 1024) return `${Math.round(bytes / (1024 * 1024 * 1024))} GB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function mediaContentType(file: File, type: 'image' | 'pdf' | 'audio' | 'resource' | 'video') {
  if (file.type) return file.type;
  if (type === 'pdf' && file.name.toLowerCase().endsWith('.pdf')) return 'application/pdf';
  return 'application/octet-stream';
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
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [checkingMuxStatus, setCheckingMuxStatus] = useState(false);
  const [showSvgPicker, setShowSvgPicker] = useState(false);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pollTimerRef = useRef<number | null>(null);

  const acceptByType: Record<string, string> = {
    image: 'image/*',
    video: 'video/*',
    pdf: 'application/pdf,.pdf',
    audio: 'audio/*',
    resource: '*/*',
  };

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    pollTimerRef.current = null;
  }, []);

  useEffect(() => clearPollTimer, [clearPollTimer]);

  const checkMuxStatus = useCallback(async (uploadId: string, shouldPoll = false) => {
    clearPollTimer();
    setCheckingMuxStatus(true);
    try {
      const result = await getMuxVideoUploadStatusAction({ workspaceSlug, courseId, uploadId });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      const status = result.status ?? 'processing';
      onUpdate({
        muxUploadId: uploadId,
        muxAssetId: result.assetId,
        muxPlaybackId: result.playbackId,
        muxStatus: status,
        ...(result.playbackId ? { url: '' } : {}),
      });
      if (status === 'ready') {
        toast.success('Your Mux video is ready to preview.');
      } else if (status === 'errored') {
        toast.error('Mux could not process this video. Upload another file or use an external URL.');
      } else if (shouldPoll) {
        pollTimerRef.current = window.setTimeout(() => void checkMuxStatus(uploadId, true), 5000);
      }
    } finally {
      setCheckingMuxStatus(false);
    }
  }, [clearPollTimer, courseId, onUpdate, workspaceSlug]);

  const handleMuxVideoUpload = async (file: File) => {
    const contentType = mediaContentType(file, 'video');
    if (!contentType.startsWith('video/')) {
      toast.error('Choose a recognized video file.');
      return;
    }
    if (file.size > ASSET_LIMITS.video) {
      toast.error(`Videos must be ${displayBytes(ASSET_LIMITS.video)} or smaller.`);
      return;
    }
    setUploading(true);
    setUploadProgress(0);
    try {
      const signed = await createMuxVideoUploadAction({
        workspaceSlug,
        courseId,
        fileName: file.name,
        contentType,
        byteSize: file.size,
      });
      const uploadUrl = signed.uploadUrl;
      if (signed.error || !signed.uploadId || !uploadUrl) {
        toast.error(signed.error ?? 'Could not start the Mux upload.');
        return;
      }

      onUpdate({
        muxUploadId: signed.uploadId,
        muxAssetId: undefined,
        muxPlaybackId: undefined,
        muxStatus: 'uploading',
        storagePath: undefined,
        url: '',
        title: file.name,
      });

      await new Promise<void>((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('PUT', uploadUrl);
        request.setRequestHeader('Content-Type', contentType);
        request.upload.onprogress = (progress) => {
          if (progress.lengthComputable) setUploadProgress(Math.round((progress.loaded / progress.total) * 100));
        };
        request.onerror = () => reject(new Error('The video upload could not reach Mux.'));
        request.onload = () => {
          if (request.status >= 200 && request.status < 300) resolve();
          else reject(new Error(`Mux rejected the video upload (${request.status}).`));
        };
        request.send(file);
      });
      setUploadProgress(100);
      onUpdate({ muxUploadId: signed.uploadId, muxStatus: 'processing' });
      toast.message('Video uploaded. Mux is preparing adaptive playback.');
      void checkMuxStatus(signed.uploadId, true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Video upload failed.');
      onUpdate({ muxStatus: 'errored' });
    } finally {
      setUploading(false);
    }
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (demoMode) {
      toast.info('Signed Storage upload is available inside workspace courses. Paste an HTTPS URL or pick an Editorial SVG in demo mode.');
      event.target.value = '';
      return;
    }

    if (block.type === 'video') {
      await handleMuxVideoUpload(file);
      event.target.value = '';
      return;
    }

    const supportedBlockType = block.type as 'image' | 'pdf' | 'audio' | 'resource';
    const contentType = mediaContentType(file, supportedBlockType);
    const isExpectedType =
      (supportedBlockType === 'image' && contentType.startsWith('image/')) ||
      (supportedBlockType === 'pdf' && contentType === 'application/pdf') ||
      (supportedBlockType === 'audio' && contentType.startsWith('audio/')) ||
      supportedBlockType === 'resource';
    if (!isExpectedType) {
      toast.error(`Choose a valid ${supportedBlockType} file.`);
      event.target.value = '';
      return;
    }
    if (file.size > ASSET_LIMITS[supportedBlockType]) {
      toast.error(`${supportedBlockType} files must be ${displayBytes(ASSET_LIMITS[supportedBlockType])} or smaller.`);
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
        contentType,
        byteSize: file.size,
        assetType: supportedBlockType,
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
    const muxStatus = block.muxStatus;
    const muxPlaybackId = block.muxPlaybackId;
    const videoPreviewSrc = localPreviewUrl || (isSafeExternalHttpsUrl(block.url) ? block.url : '');
    const removeMuxVideo = async () => {
      if (!block.muxUploadId && !block.muxAssetId) return;
      if (!window.confirm('Remove this hosted Mux video? This cannot be undone.')) return;
      const result = await deleteMuxVideoAction({
        workspaceSlug,
        courseId,
        uploadId: block.muxUploadId,
        assetId: block.muxAssetId,
      });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      clearPollTimer();
      onUpdate({ muxUploadId: undefined, muxAssetId: undefined, muxPlaybackId: undefined, muxStatus: undefined });
      toast.success(result.success ?? 'Hosted video removed.');
    };
    return (
      <div className="space-y-3">
        <div className="rounded-2xl border border-primary/20 bg-accent-lavender/30 p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.14em] text-primary">Mux video</p>
              <p className="mt-1 text-xs leading-5 text-muted-ink">Adaptive streaming, automatic encoding, and a responsive learner player.</p>
            </div>
            {muxStatus && (
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${
                muxStatus === 'ready' ? 'bg-emerald-100 text-emerald-800' : muxStatus === 'errored' ? 'bg-red-100 text-red-700' : 'bg-white text-primary'
              }`}>
                {muxStatus === 'ready' ? 'Ready' : muxStatus === 'errored' ? 'Needs attention' : muxStatus}
              </span>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept={acceptByType.video}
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
            {uploading ? `Uploading${uploadProgress === null ? '…' : ` ${uploadProgress}%`}` : 'Upload to Mux'}
          </button>
          {block.muxUploadId && muxStatus !== 'ready' && (
            <button type="button" disabled={checkingMuxStatus} onClick={() => void checkMuxStatus(block.muxUploadId!)} className="min-h-9 rounded-xl border border-primary/20 bg-white px-3 text-xs font-bold text-primary hover:border-primary disabled:opacity-60">
              {checkingMuxStatus ? 'Checking…' : 'Refresh status'}
            </button>
          )}
          {block.muxUploadId && (
            <button type="button" onClick={() => void removeMuxVideo()} className="min-h-9 rounded-xl px-2 text-xs font-bold text-muted-ink hover:bg-white hover:text-red-700">
              Remove
            </button>
          )}
          </div>
          {uploading && uploadProgress !== null && (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/80"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${uploadProgress}%` }} /></div>
          )}
        </div>
        {muxPlaybackId ? (
          <iframe title={block.title || 'Mux video preview'} src={`https://player.mux.com/${encodeURIComponent(muxPlaybackId)}`} allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;" allowFullScreen className="aspect-video w-full rounded-xl border border-border bg-black" />
        ) : videoPreviewSrc ? (
          <video controls src={videoPreviewSrc} className="aspect-video w-full rounded-xl border border-border bg-black" />
        ) : null}
        <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
          <div className="sm:col-span-2">
            <input
              value={block.url}
              onChange={(e) => {
                setLocalPreviewUrl(null);
                onUpdate({ url: e.target.value });
              }}
              placeholder="External HTTPS video URL (fallback)"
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
