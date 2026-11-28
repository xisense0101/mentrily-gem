'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { isSafeExternalHttpsUrl, type LessonBlock } from '@mentrily/contracts';
import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/ssr/ArrowSquareOut';
import { BroadcastIcon } from '@phosphor-icons/react/dist/ssr/Broadcast';
import { CopyIcon } from '@phosphor-icons/react/dist/ssr/Copy';
import { PlayCircleIcon } from '@phosphor-icons/react/dist/ssr/PlayCircle';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { toast } from 'sonner';
import { AppIcon } from '@/components/icons/AppIcon';
import {
  EditorialIllustration,
  isEditorialIllustrationName,
} from '@/components/illustrations/EditorialIllustration';
import { authorizedApiFetch, getSupabaseBrowserClient } from '@/lib/supabase/browser';
import { sanitizeLessonHtml } from './sanitize-lesson-html';

const DEFAULT_ORG_ID = '10000000-0000-4000-8000-000000000001';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface LabLaunchResponse {
  sessionId?: string;
  sandboxId: string;
  status: string;
  runtime: string;
  executionMode: string;
  notes?: string;
  launchPath?: string;
}

const LIVE_MODE_LABELS: Record<'hr_interview' | 'cohort_breakout' | 'webinar_10k', string> = {
  hr_interview: 'HR Interview',
  cohort_breakout: 'Cohort Breakout',
  webinar_10k: '10K Webinar',
};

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

function LabLaunchCard({
  block,
  workspaceSlug,
  organizationId,
  unitId,
}: {
  block: Extract<LessonBlock, { type: 'cyber_lab' | 'ai_lab' }>;
  workspaceSlug?: string;
  organizationId?: string;
  unitId?: string;
}) {
  const params = useParams<{ slug?: string; unitId?: string }>();
  const resolvedSlug = workspaceSlug ?? (typeof params?.slug === 'string' ? params.slug : undefined);
  const [resolvedUnitId, setResolvedUnitId] = useState<string | undefined>(
    unitId ?? (typeof params?.unitId === 'string' ? params.unitId : undefined),
  );
  const [resolvedOrgId, setResolvedOrgId] = useState<string>(organizationId ?? DEFAULT_ORG_ID);
  const [launching, setLaunching] = useState(false);
  const [launched, setLaunched] = useState<LabLaunchResponse | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);

  useEffect(() => {
    if (!resolvedUnitId && typeof window !== 'undefined') {
      const queryUnit = new URLSearchParams(window.location.search).get('unit');
      if (queryUnit) setResolvedUnitId(queryUnit);
    }
  }, [resolvedUnitId]);

  useEffect(() => {
    if (organizationId) {
      setResolvedOrgId(organizationId);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !resolvedSlug) return;
    let active = true;
    void supabase
      .from('organizations')
      .select('id')
      .eq('slug', resolvedSlug)
      .maybeSingle()
      .then(({ data }) => {
        if (active && typeof data?.id === 'string') {
          setResolvedOrgId(data.id);
        }
      });
    return () => {
      active = false;
    };
  }, [organizationId, resolvedSlug]);

  const isCyber = block.type === 'cyber_lab';
  const labsConsoleHref = resolvedSlug
    ? `/w/${encodeURIComponent(resolvedSlug)}/labs?preset=${encodeURIComponent(block.presetId)}`
    : `/w/university-alpha/labs?preset=${encodeURIComponent(block.presetId)}`;

  const handleLaunchLab = async () => {
    setLaunching(true);
    setLaunchError(null);
    try {
      const body: Record<string, unknown> = {
        organizationId: resolvedOrgId,
        presetId: block.presetId,
        requirements: {
          track: isCyber ? 'cyber_single_vm' : 'ai_gpu',
          requiresGpu: !isCyber,
          requiresRawSockets: isCyber,
          requiresMultiNodeNetwork: false,
        },
      };
      if (resolvedUnitId && UUID_PATTERN.test(resolvedUnitId)) {
        body.unitId = resolvedUnitId;
      }
      const res = await authorizedApiFetch('/v1/labs/launch', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new Error(`Lab launch failed (HTTP ${res.status})`);
      }
      const data = (await res.json()) as LabLaunchResponse;
      setLaunched(data);
    } catch (cause) {
      setLaunchError(
        cause instanceof Error ? cause.message : 'Unable to reach labs API. Open the Lab Console to launch manually.',
      );
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-[#2456b7]/15 bg-[#e8f1ff] p-5 text-[#1f3d7a]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <AppIcon
            icon={isCyber ? 'streamline-plump-color:airport-security-flat' : 'streamline-plump-color:ai-science-robot-flat'}
            className="size-14 shrink-0"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-display text-base font-bold">
                {isCyber ? 'Cyber Lab Environment' : 'AI GPU Sandbox'}
              </p>
              <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider">
                {block.presetId}
              </span>
            </div>
            {block.objective && <p className="mt-1 text-sm opacity-85">{block.objective}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={launching}
            onClick={handleLaunchLab}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#2456b7] px-3.5 text-xs font-bold text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
          >
            <RocketLaunchIcon weight="duotone" className="size-4" />
            {launching ? 'Launching…' : 'Launch Lab'}
          </button>
          <Link
            href={labsConsoleHref}
            className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#2456b7]/25 bg-white/85 px-3 text-xs font-bold text-[#2456b7] hover:bg-white"
          >
            Lab Console
            <ArrowSquareOutIcon className="size-3.5" />
          </Link>
        </div>
      </div>

      {launchError && (
        <div className="rounded-xl border border-amber-300 bg-white/85 px-3.5 py-2.5 text-xs text-amber-900">
          {launchError}
        </div>
      )}

      {launched && (
        <div className="grid gap-3 rounded-xl border border-[#2456b7]/15 bg-white/90 p-3.5 text-xs sm:grid-cols-3">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-ink">Status &amp; Runtime</div>
            <div className="mt-1 inline-flex items-center gap-1 font-bold text-[#1f3d7a]">
              <ShieldCheckIcon weight="duotone" className="size-4 text-emerald-600" />
              <span>
                {launched.status} · {launched.runtime} ({launched.executionMode})
              </span>
            </div>
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-ink">Sandbox ID</div>
            <div className="mt-1 font-mono font-bold text-foreground">{launched.sandboxId}</div>
          </div>
          <div className="flex flex-col justify-between gap-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-ink">Workspace Link</div>
            <Link
              href={launched.launchPath ?? labsConsoleHref}
              className="inline-flex items-center gap-1 font-bold text-primary underline"
            >
              {launched.launchPath ? `Open ${launched.launchPath}` : 'Manage in Lab Console'}
              <ArrowSquareOutIcon className="size-3.5" />
            </Link>
          </div>
          {launched.notes && <p className="text-[11px] text-muted-ink sm:col-span-3">{launched.notes}</p>}
        </div>
      )}
    </div>
  );
}

function LiveSessionCard({
  block,
  workspaceSlug,
}: {
  block: Extract<LessonBlock, { type: 'live_session' }>;
  workspaceSlug?: string;
}) {
  const params = useParams<{ slug?: string }>();
  const resolvedSlug = workspaceSlug ?? (typeof params?.slug === 'string' ? params.slug : 'university-alpha');
  const roomHref = `/w/${encodeURIComponent(resolvedSlug)}/live/${encodeURIComponent(block.roomId)}`;
  const hasReplay = Boolean(block.replayUrl && isSafeExternalHttpsUrl(block.replayUrl));

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/20 bg-accent-lavender/40 p-5">
      <div className="flex items-start gap-3.5">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
          <BroadcastIcon weight="duotone" className="size-6" />
        </span>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-display text-base font-bold text-foreground">
              {block.title || 'Live Cohort Session'}
            </p>
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-primary">
              {LIVE_MODE_LABELS[block.mode]}
            </span>
          </div>
          <p className="mt-1 font-mono text-xs text-muted-ink">Room: {block.roomId}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={roomHref}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-95"
        >
          <BroadcastIcon weight="duotone" className="size-4" />
          Join Live Room
        </Link>
        {hasReplay && (
          <a
            href={block.replayUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:border-primary"
          >
            <PlayCircleIcon weight="duotone" className="size-4 text-primary" />
            Watch Replay
          </a>
        )}
      </div>
    </div>
  );
}

function UpsellSupportingCard({
  block,
  workspaceSlug,
}: {
  block: Extract<LessonBlock, { type: 'upsell' }>;
  workspaceSlug?: string;
}) {
  const params = useParams<{ slug?: string }>();
  const resolvedSlug =
    block.targetOrgSlug?.trim() ||
    workspaceSlug ||
    (typeof params?.slug === 'string' ? params.slug : undefined);
  const targetCourseId = block.targetCourseId?.trim();
  const href =
    targetCourseId && resolvedSlug
      ? `/w/${encodeURIComponent(resolvedSlug)}/courses/${encodeURIComponent(targetCourseId)}`
      : '/marketplace';

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent-warm/20 bg-accent-peach p-5">
      <div className="min-w-0">
        <p className="font-display text-base font-bold text-foreground">
          {block.headline || 'Continue your learning path'}
        </p>
        <p className="mt-1 text-xs text-muted-ink">
          {targetCourseId ? 'Advance to the next recommended course.' : 'Browse all courses on the Mentrily Marketplace.'}
        </p>
      </div>
      <Link
        href={href}
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs transition hover:opacity-95"
      >
        {block.ctaLabel || 'Explore Course'}
        <ArrowSquareOutIcon className="size-3.5" />
      </Link>
    </div>
  );
}

function ReferralSupportingCard({
  block,
}: {
  block: Extract<LessonBlock, { type: 'referral' }>;
}) {
  const handleCopyInvite = async () => {
    if (typeof window === 'undefined' || !navigator.clipboard?.writeText) {
      toast.error('Clipboard is unavailable in this browser.');
      return;
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success('Invite link copied to clipboard!');
    } catch {
      toast.error('Could not copy invite link.');
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent-warm/20 bg-accent-peach p-5">
      <div className="min-w-0">
        <p className="font-display text-base font-bold text-foreground">
          {block.sharePrompt || 'Share with your team'}
        </p>
        {block.rewardText && <p className="mt-1 text-sm text-muted-ink">{block.rewardText}</p>}
      </div>
      <button
        type="button"
        onClick={() => void handleCopyInvite()}
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground shadow-xs transition hover:border-primary hover:text-primary active:scale-95"
      >
        <CopyIcon className="size-3.5" />
        Copy Invite Link
      </button>
    </div>
  );
}

export function SupportingBlock({
  block,
  workspaceSlug,
  organizationId,
  unitId,
}: {
  block: LessonBlock;
  workspaceSlug?: string;
  organizationId?: string;
  unitId?: string;
}) {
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
    const muxPlaybackId = typeof block.muxPlaybackId === 'string' && /^[a-zA-Z0-9]+$/.test(block.muxPlaybackId)
      ? block.muxPlaybackId
      : null;
    return (
      <div className="overflow-hidden rounded-2xl border border-border bg-[#22192f]">
        {muxPlaybackId ? (
          <iframe
            title={block.title || 'Video lesson'}
            src={`https://player.mux.com/${encodeURIComponent(muxPlaybackId)}`}
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
            allowFullScreen
            className="aspect-video w-full bg-black"
          />
        ) : hasSafeUrl ? (
          <video controls src={block.url} className="aspect-video w-full" />
        ) : block.muxStatus === 'uploading' || block.muxStatus === 'processing' ? (
          <div className="grid aspect-video place-items-center gap-2 p-6 text-center text-white">
            <AppIcon icon="streamline-plump-color:camera-video-flat" className="size-16" />
            <p className="text-sm font-bold">Video is being prepared</p>
            <p className="max-w-sm text-xs leading-5 text-white/60">This lesson video will appear automatically as soon as adaptive playback is ready.</p>
          </div>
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
    return (
      <LabLaunchCard
        block={block}
        workspaceSlug={workspaceSlug}
        organizationId={organizationId}
        unitId={unitId}
      />
    );
  }

  if (block.type === 'live_session') {
    return <LiveSessionCard block={block} workspaceSlug={workspaceSlug} />;
  }

  if (block.type === 'upsell') {
    return <UpsellSupportingCard block={block} workspaceSlug={workspaceSlug} />;
  }

  if (block.type === 'referral') {
    return <ReferralSupportingCard block={block} />;
  }

  return null;
}
