'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { isSafeExternalHttpsUrl, type LessonBlock } from '@mentrily/contracts';
import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/ssr/ArrowSquareOut';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { AppIcon } from '@/components/icons/AppIcon';
import {
  EditorialIllustration,
  isEditorialIllustrationName,
} from '@/components/illustrations/EditorialIllustration';
import { sanitizeLessonHtml } from './sanitize-lesson-html';

const DynamicExcalidrawViewer = dynamic(() => import('@/components/svg/ExcalidrawCanvasInner'), {
  ssr: false,
  loading: () => (
    <div className="grid h-[320px] place-items-center rounded-xl border border-border bg-surface-muted/40 text-xs text-muted-ink">
      Loading whiteboard…
    </div>
  ),
});

function WhiteboardSupportingCard({
  block,
}: {
  block: Extract<LessonBlock, { type: 'whiteboard' }>;
}) {
  const [openCanvas, setOpenCanvas] = useState(false);
  const elementCount = Array.isArray(block.scene?.elements) ? block.scene.elements.length : 0;

  return (
    <div className="overflow-hidden rounded-2xl border border-dashed border-primary/35 bg-accent-lavender/25 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <AppIcon icon="streamline-plump-color:presentation-flat" className="size-12 shrink-0" />
          <div>
            <p className="text-sm font-bold text-foreground">{block.title || 'Architecture Whiteboard'}</p>
            <p className="text-xs text-muted-ink">
              {elementCount > 0 ? `${elementCount} diagram elements` : 'Interactive concept diagram'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOpenCanvas((v) => !v)}
          className="min-h-9 rounded-xl border border-border bg-surface px-3.5 text-xs font-bold text-foreground shadow-xs hover:border-primary"
        >
          {openCanvas ? 'Hide whiteboard' : 'Open whiteboard'}
        </button>
      </div>
      {openCanvas && (
        <div className="mt-4">
          <DynamicExcalidrawViewer
            initialScene={block.scene}
            viewModeEnabled
            heightClassName="h-[340px]"
          />
        </div>
      )}
    </div>
  );
}

function UnsafeOrEmptyAssetNotice({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-2xl border border-dashed border-border bg-surface-muted/60 p-4 text-xs font-semibold text-muted-ink">
      <WarningCircleIcon className="size-4 shrink-0 text-accent-warm" />
      <span>{label} requires a valid public HTTPS URL.</span>
    </div>
  );
}

export function SupportingBlock({ block }: { block: LessonBlock }) {
  if (block.type === 'text') {
    const cleanHtml = sanitizeLessonHtml(block.html);
    if (!cleanHtml) return null;
    return (
      <div
        className="prose prose-sm sm:prose-base max-w-none text-[15px] leading-7 text-foreground/85 [&_a]:font-semibold [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:border-primary/40 [&_blockquote]:pl-4 [&_blockquote]:italic [&_code]:rounded [&_code]:bg-accent-lavender/60 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.88em] [&_h1]:font-display [&_h1]:text-2xl [&_h1]:font-black [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-bold [&_h3]:font-display [&_h3]:text-lg [&_h3]:font-bold [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-[#22192f] [&_pre]:p-3.5 [&_pre]:text-xs [&_pre]:text-[#f5efff] [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_ul]:list-disc [&_ul]:pl-5"
        dangerouslySetInnerHTML={{ __html: cleanHtml }}
      />
    );
  }

  if (block.type === 'banner') {
    const toneClass =
      block.tone === 'dark'
        ? 'bg-[#22192f] text-white'
        : block.tone === 'peach'
          ? 'bg-accent-peach text-foreground'
          : block.tone === 'sage'
            ? 'bg-accent-sage text-foreground'
            : 'bg-accent-lavender text-foreground';
    return (
      <aside className={`rounded-2xl p-5 ${toneClass}`}>
        {block.heading && <h3 className="font-display text-base font-bold">{block.heading}</h3>}
        {block.body && <p className="mt-1 whitespace-pre-wrap text-sm opacity-80">{block.body}</p>}
      </aside>
    );
  }

  if (block.type === 'image') {
    const presetName = isEditorialIllustrationName(block.presetIllustration)
      ? block.presetIllustration
      : null;
    const hasSafeUrl = isSafeExternalHttpsUrl(block.url);
    return (
      <figure className="overflow-hidden rounded-2xl border border-border bg-surface-muted/50">
        {presetName ? (
          <div className="grid min-h-48 place-items-center bg-surface p-6">
            <EditorialIllustration
              name={presetName}
              accent="primary"
              label={block.alt || block.caption || presetName}
              className="max-h-64 w-auto"
            />
          </div>
        ) : hasSafeUrl ? (
          <img
            src={block.url}
            alt={block.alt || 'Lesson image'}
            className="max-h-[420px] w-full object-contain"
          />
        ) : (
          <div className="grid min-h-44 place-items-center p-6">
            <AppIcon icon="streamline-plump-color:ai-generate-portrait-image-spark-flat" className="size-16" />
          </div>
        )}
        {block.caption && (
          <figcaption className="border-t border-border/60 bg-surface px-4 py-2.5 text-center text-xs text-muted-ink">
            {block.caption}
          </figcaption>
        )}
      </figure>
    );
  }

  if (block.type === 'video') {
    const hasSafeUrl = isSafeExternalHttpsUrl(block.url);
    return (
      <div className="overflow-hidden rounded-2xl border border-border bg-[#22192f]">
        {hasSafeUrl ? (
          <video controls src={block.url} className="aspect-video w-full" />
        ) : (
          <div className="grid aspect-video place-items-center gap-2 p-6 text-center text-white">
            <AppIcon icon="streamline-plump-color:camera-video-flat" className="size-16" />
            <p className="text-sm font-bold">{block.title || 'Video lesson'}</p>
            <p className="text-xs text-white/60">Provide a valid public HTTPS video URL to play.</p>
          </div>
        )}
      </div>
    );
  }

  if (block.type === 'pdf' || block.type === 'resource') {
    const label = block.type === 'pdf' ? block.title || 'Open PDF' : block.label || 'Open resource';
    if (!isSafeExternalHttpsUrl(block.url)) {
      return <UnsafeOrEmptyAssetNotice label={label} />;
    }
    return (
      <a
        href={block.url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 font-bold text-foreground transition hover:border-primary hover:bg-accent-lavender/20"
      >
        <span className="flex items-center gap-3">
          <AppIcon
            icon={block.type === 'pdf' ? 'streamline-plump-color:compress-pdf-flat' : 'streamline-plump-color:book-1-flat'}
            className="size-10 shrink-0"
          />
          <span className="text-sm">{label}</span>
        </span>
        <ArrowSquareOutIcon className="size-4 shrink-0 text-muted-ink" />
      </a>
    );
  }

  if (block.type === 'audio') {
    const hasSafeUrl = isSafeExternalHttpsUrl(block.url);
    return (
      <div className="rounded-2xl border border-border bg-surface p-4">
        <p className="mb-2 text-sm font-bold">{block.title || 'Audio lesson'}</p>
        {hasSafeUrl ? (
          <audio controls src={block.url} className="w-full" />
        ) : (
          <p className="text-xs text-muted-ink">Audio track requires a valid public HTTPS URL.</p>
        )}
      </div>
    );
  }

  if (block.type === 'embed') {
    if (!isSafeExternalHttpsUrl(block.embedUrl)) {
      return <UnsafeOrEmptyAssetNotice label={block.title || 'External embed'} />;
    }
    return (
      <iframe
        title={block.title || 'Embedded content'}
        src={block.embedUrl}
        sandbox="allow-scripts allow-forms allow-popups"
        className="h-[420px] w-full rounded-2xl border border-border bg-white"
      />
    );
  }

  if (block.type === 'whiteboard') {
    return <WhiteboardSupportingCard block={block} />;
  }

  if (block.type === 'cyber_lab' || block.type === 'ai_lab') {
    const isCyber = block.type === 'cyber_lab';
    return (
      <div className="flex items-center gap-4 rounded-2xl border border-[#2456b7]/15 bg-[#e8f1ff] p-5 text-[#2456b7]">
        <AppIcon
          icon={isCyber ? 'streamline-plump-color:airport-security-flat' : 'streamline-plump-color:ai-science-robot-flat'}
          className="size-14 shrink-0"
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-display text-base font-bold">
              {isCyber ? 'Cyber Lab Environment' : 'AI GPU Sandbox'}
            </p>
            <span className="rounded-full bg-white/75 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider">
              {block.presetId}
            </span>
          </div>
          {block.objective && <p className="mt-1 text-sm opacity-85">{block.objective}</p>}
        </div>
      </div>
    );
  }

  if (block.type === 'upsell' || block.type === 'referral') {
    return (
      <div className="rounded-2xl border border-accent-warm/20 bg-accent-peach p-5">
        <p className="font-display text-base font-bold text-foreground">
          {block.type === 'upsell' ? block.headline || 'Continue your learning path' : block.sharePrompt || 'Share with your team'}
        </p>
        <p className="mt-1 text-sm text-muted-ink">
          {block.type === 'upsell' ? block.ctaLabel : block.rewardText}
        </p>
      </div>
    );
  }

  return null;
}
