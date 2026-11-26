'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { PenNibIcon } from '@phosphor-icons/react/dist/ssr/PenNib';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { RoughWhiteboardCanvas } from '@/components/visuals/RoughWhiteboardCanvas';

const ExcalidrawCanvas = dynamic(() => import('./ExcalidrawCanvasInner'), {
  ssr: false,
  loading: () => <div className="grid h-[360px] place-items-center text-xs text-muted-ink">Loading Excalidraw MIT whiteboard...</div>,
});

const TIMELINE_STEPS = [
  {
    id: 'ingest',
    title: '1. Edge Ingestion & Tenant KV',
    caption: 'Cloudflare Worker strips PII tokens & resolves partner hostname in <5ms.',
  },
  {
    id: 'isolate',
    title: '2. Zero-Trust Cyber & Code Sandbox',
    caption: 'E2B Firecracker microVM & OnlineCompiler gVisor isolate untrusted student workloads.',
  },
  {
    id: 'verify',
    title: '3. Signed Telemetry & Grading',
    caption: 'Go WebSocket + Supabase RLS + Svix deliver tamper-resistant exam & ATS scorecards.',
  },
] as const;

export function PlayTimelineWhiteboard() {
  const [mode, setMode] = useState<'timeline' | 'excalidraw'>('timeline');
  const [step, setStep] = useState(1);
  const [replaySeed, setReplaySeed] = useState(0);

  return (
    <section className="glass-card p-6 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-accent-warm">
            <SparkleIcon weight="duotone" className="size-3.5" /> Interactive RoughJS Board · Mentori playTimeline
          </span>
          <h2 className="mt-1 font-display text-2xl font-bold">Visual Concept Walkthrough</h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode('timeline')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition ${
              mode === 'timeline' ? 'bg-primary text-primary-foreground shadow-xs' : 'border border-border bg-surface hover:bg-surface-muted'
            }`}
          >
            <SparkleIcon weight="duotone" className="size-4" /> Guided RoughJS
          </button>
          <button
            type="button"
            onClick={() => setMode('excalidraw')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition ${
              mode === 'excalidraw' ? 'bg-primary text-primary-foreground shadow-xs' : 'border border-border bg-surface hover:bg-surface-muted'
            }`}
          >
            <PenNibIcon weight="duotone" className="size-4" /> Freehand Excalidraw (MIT)
          </button>
        </div>
      </div>

      {mode === 'timeline' ? (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
          <div className="space-y-3">
            <RoughWhiteboardCanvas step={step} replaySeed={replaySeed} />

            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex gap-1.5">
                {[1, 2, 3].map((idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setStep(idx)}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition ${
                      step === idx ? 'bg-primary text-primary-foreground' : 'bg-surface-muted text-muted-ink hover:text-foreground'
                    }`}
                  >
                    Step {idx}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setStep(3);
                  setReplaySeed((s) => s + 1);
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-semibold hover:bg-surface-muted"
              >
                <ArrowCounterClockwiseIcon weight="bold" className="size-3.5" /> Re-Sketch Strokes
              </button>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3">
            {TIMELINE_STEPS.map((item, idx) => {
              const active = step === idx + 1;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStep(idx + 1)}
                  className={`rounded-2xl border p-3.5 text-left transition ${
                    active ? 'border-primary/40 bg-accent-lavender/75' : 'border-border bg-surface hover:bg-surface-muted'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span>{item.title}</span>
                    {active && <PlayIcon weight="duotone" className="size-4 text-primary" />}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-ink">{item.caption}</p>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="mt-5">
          <ExcalidrawCanvas />
        </div>
      )}
    </section>
  );
}
