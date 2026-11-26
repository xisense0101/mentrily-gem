'use client';

import { motion, useReducedMotion } from 'motion/react';
import { GraduationCapIcon } from '@phosphor-icons/react/dist/ssr/GraduationCap';
import { AppIcon } from '@/components/icons/AppIcon';

const BEAM_PATHS = [
  'M 96 66 C 165 66, 175 130, 232 130',
  'M 96 194 C 165 194, 175 130, 232 130',
  'M 288 130 C 345 130, 355 52, 424 52',
  'M 288 130 C 345 130, 355 130, 424 130',
  'M 288 130 C 345 130, 355 208, 424 208',
];

export function EcosystemBeamShowcase() {
  const prefersReduced = useReducedMotion();

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-[#faf7f1] p-4 dark:bg-surface-muted/40">
      <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-muted-ink">
        <span>Live Execution &amp; Connector Mesh</span>
        <span className="rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
          Zero-Egress Edge
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:hidden">
        {[
          { icon: 'logos:cloudflare-icon', title: 'Cloudflare', sub: 'KV · Turnstile' },
          { icon: 'logos:vercel-ai-sdk', title: 'Vercel AI v7', sub: 'Paused Gate' },
          { icon: 'logos:supabase-icon', title: 'Supabase RLS', sub: 'FOR UPDATE' },
          { icon: 'logos:docker-icon', title: 'Labs & Code', sub: 'gVisor · E2B' },
          { icon: 'logos:posthog-icon', title: 'PostHog · Connect', sub: 'Splits & Funnels' },
        ].map((item) => (
          <div key={item.title} className="flex items-center gap-2 rounded-xl bg-surface px-2.5 py-2 shadow-xs ring-1 ring-border">
            <AppIcon icon={item.icon} className="size-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[11px] font-bold">{item.title}</div>
              <div className="truncate text-[10px] text-muted-ink">{item.sub}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="relative mx-auto hidden h-[256px] w-full max-w-[520px] sm:block">
        <svg viewBox="0 0 520 260" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="beamGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#6f33f0" stopOpacity="0.15" />
              <stop offset="50%" stopColor="#6f33f0" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#c44422" stopOpacity="0.9" />
            </linearGradient>
          </defs>

          {BEAM_PATHS.map((d, idx) => (
            <g key={d}>
              <path d={d} fill="none" stroke="oklch(0.87 0.015 290)" strokeWidth="2" />
              <motion.path
                d={d}
                fill="none"
                stroke="url(#beamGrad)"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeDasharray="34 180"
                initial={{ strokeDashoffset: 214 }}
                animate={prefersReduced ? { strokeDashoffset: 0 } : { strokeDashoffset: [214, 0] }}
                transition={{
                  repeat: prefersReduced ? 0 : Infinity,
                  duration: 2.2 + idx * 0.25,
                  ease: 'linear',
                }}
              />
            </g>
          ))}
        </svg>

        {/* Left Inputs: Cloudflare Edge & Vercel AI SDK */}
        <div className="absolute left-2 top-8 flex items-center gap-2 rounded-xl bg-surface px-3 py-2 shadow-sm ring-1 ring-border">
          <AppIcon icon="logos:cloudflare-icon" className="size-5 shrink-0" />
          <div className="leading-tight">
            <div className="text-[11px] font-bold">Cloudflare</div>
            <div className="text-[10px] text-muted-ink">KV · Turnstile</div>
          </div>
        </div>

        <div className="absolute bottom-8 left-2 flex items-center gap-2 rounded-xl bg-surface px-3 py-2 shadow-sm ring-1 ring-border">
          <AppIcon icon="logos:vercel-ai-sdk" className="size-5 shrink-0" />
          <div className="leading-tight">
            <div className="text-[11px] font-bold">Vercel AI v7</div>
            <div className="text-[10px] text-muted-ink">Paused Gate</div>
          </div>
        </div>

        {/* Center Mentrily Core */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="grid size-16 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg ring-4 ring-accent-lavender">
            <GraduationCapIcon weight="duotone" className="size-8" />
          </div>
        </div>

        {/* Right Targets: Supabase, Polyglot Labs, Telemetry */}
        <div className="absolute right-2 top-4 flex items-center gap-2 rounded-xl bg-surface px-3 py-2 shadow-sm ring-1 ring-border">
          <AppIcon icon="logos:supabase-icon" className="size-5 shrink-0" />
          <div className="leading-tight">
            <div className="text-[11px] font-bold">Supabase RLS</div>
            <div className="text-[10px] text-muted-ink">FOR UPDATE</div>
          </div>
        </div>

        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-2 rounded-xl bg-surface px-3 py-2 shadow-sm ring-1 ring-border">
          <AppIcon icon="logos:python" className="size-5 shrink-0" />
          <AppIcon icon="logos:docker-icon" className="size-5 shrink-0" />
          <div className="leading-tight">
            <div className="text-[11px] font-bold">Labs &amp; Code</div>
            <div className="text-[10px] text-muted-ink">gVisor · E2B</div>
          </div>
        </div>

        <div className="absolute bottom-4 right-2 flex items-center gap-2 rounded-xl bg-surface px-3 py-2 shadow-sm ring-1 ring-border">
          <AppIcon icon="logos:stripe" className="size-4 shrink-0" />
          <AppIcon icon="logos:posthog-icon" className="size-4 shrink-0" />
          <div className="leading-tight">
            <div className="text-[11px] font-bold">Connect · PostHog</div>
            <div className="text-[10px] text-muted-ink">Splits &amp; Funnels</div>
          </div>
        </div>
      </div>
    </div>
  );
}
