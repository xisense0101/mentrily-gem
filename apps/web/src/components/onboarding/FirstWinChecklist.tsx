'use client';

import { useState } from 'react';
import Link from 'next/link';
import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { CircleIcon } from '@phosphor-icons/react/dist/ssr/Circle';
import { CompassIcon } from '@phosphor-icons/react/dist/ssr/Compass';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import {
  EditorialIllustration,
  type EditorialIllustrationName,
} from '@/components/illustrations/EditorialIllustration';

type Persona = 'student' | 'creator' | 'hr' | 'partner';

const PERSONA_FIRST_WIN: Record<
  Persona,
  {
    headline: string;
    illustration: EditorialIllustrationName;
    badgeLabel: string;
    firstWinAction: { label: string; href: string };
    steps: Array<{ id: string; label: string; done?: boolean }>;
  }
> = {
  student: {
    headline: '60-second First Win: Run one real Cyber or Python micro-unit without setup forms.',
    illustration: 'learning',
    badgeLabel: 'Interactive Track',
    firstWinAction: { label: 'Launch Sample Code Lab', href: '/w/learner-home/exam' },
    steps: [
      { id: 'acct', label: 'Workspace initialized & RLS scoped', done: true },
      { id: 'check', label: 'Complete 3-minute diagnostic unit' },
      { id: 'xp', label: 'Unlock streak & AI whiteboard walkthrough' },
      { id: 'cert', label: 'Earn verified credential' },
    ],
  },
  creator: {
    headline: '3-click intent -> Human-gated AI course skeleton -> Edit Module 1 before publishing.',
    illustration: 'designer-mindset',
    badgeLabel: '3-Click Studio',
    firstWinAction: { label: 'Open AI Course Builder', href: '/w/creator-studio/builder' },
    steps: [
      { id: 'studio', label: 'Creator Studio provisioned', done: true },
      { id: 'outline', label: 'Generate 4-module paused outline' },
      { id: 'unit', label: 'Customize Module 1 lab or TipTap lesson' },
      { id: 'payout', label: 'Connect Stripe Express only at Publish' },
    ],
  },
  hr: {
    headline: 'Drop into a pre-seeded Engineering Interview Cohort before touching SAML/ATS keys.',
    illustration: 'hire',
    badgeLabel: 'Cohort Pre-Seeded',
    firstWinAction: { label: 'Preview Proctored Assessment', href: '/w/acme-hiring-team/exam' },
    steps: [
      { id: 'cohort', label: 'Sample hiring cohort seeded', done: true },
      { id: 'run', label: 'Run candidate code suite on OnlineCompiler' },
      { id: 'proctor', label: 'Inspect tiered proctoring telemetry' },
      { id: 'kombo', label: 'Connect Kombo ATS scorecard sync' },
    ],
  },
  partner: {
    headline: 'Preview university/bootcamp seat limits & custom subdomain before KYB paperwork.',
    illustration: 'collaboration',
    badgeLabel: 'Campus White-Label',
    firstWinAction: { label: 'Open Partner Controls', href: '/w/university-alpha/admin' },
    steps: [
      { id: 'tenant', label: 'Partner workspace provisioned (500 seats)', done: true },
      { id: 'domain', label: 'Verify Cloudflare for SaaS CNAME record' },
      { id: 'lti', label: 'Register LTI 1.3 Canvas/Moodle link' },
      { id: 'cohort', label: 'Allocate initial cohort seats' },
    ],
  },
};

export function FirstWinChecklist() {
  const [persona, setPersona] = useState<Persona>('creator');
  const [completedIds, setCompletedIds] = useState<string[]>(['acct', 'studio', 'cohort', 'tenant']);

  const current = PERSONA_FIRST_WIN[persona];

  const startSpotTour = () => {
    const tour = driver({
      showProgress: true,
      steps: [
        {
          element: '#onboarding-checklist-card',
          popover: {
            title: 'Zero-Overwhelm Onboarding',
            description: 'Zeigarnik progress starts 1/4 done and hides billing/webhooks until your first win.',
          },
        },
        {
          element: '#quick-actions-grid',
          popover: {
            title: 'Mentori Pastel Action Cards',
            description: 'Jump directly into Courses, AI Builder, or Proctored Sandboxes in one click.',
          },
        },
      ],
    });
    tour.drive();
  };

  return (
    <section id="onboarding-checklist-card" className="mentori-pastel-card bg-accent-sage/80 p-6 sm:px-8 sm:py-7">
      <div className="grid gap-6 lg:grid-cols-[1.45fr_0.55fr] lg:items-center">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-widest text-foreground/75">
                Minimal Progressive Onboarding · 60-Second First Win
              </span>
              <h2 className="mt-1 font-display text-2xl font-bold">Start without overwhelm</h2>
            </div>

            <button
              type="button"
              onClick={startSpotTour}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/75 px-3.5 text-xs font-bold text-foreground transition hover:bg-white"
            >
              <CompassIcon weight="duotone" className="size-4 text-primary" /> Guided Spotlight Tour
            </button>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {(
              [
                ['student', 'Student'],
                ['creator', 'Creator'],
                ['hr', 'HR / Hiring'],
                ['partner', 'University Partner'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPersona(key)}
                className={`min-h-[36px] rounded-full px-3.5 text-xs font-bold transition ${
                  persona === key ? 'bg-foreground text-surface' : 'bg-white/60 text-foreground/75 hover:bg-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <p className="mt-3 text-sm text-foreground/80">{current.headline}</p>

          <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {current.steps.map((step) => {
              const checked = completedIds.includes(step.id);
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() =>
                    setCompletedIds((prev) =>
                      prev.includes(step.id) ? prev.filter((x) => x !== step.id) : [...prev, step.id],
                    )
                  }
                  className="flex min-h-[44px] items-start gap-2.5 rounded-xl bg-white/65 p-3 text-left text-xs transition hover:bg-white/90"
                >
                  {checked ? (
                    <CheckCircleIcon weight="duotone" className="mt-0.5 size-4 shrink-0 text-primary" />
                  ) : (
                    <CircleIcon weight="duotone" className="mt-0.5 size-4 shrink-0 text-muted-ink" />
                  )}
                  <span className={checked ? 'font-bold text-foreground' : 'text-muted-ink'}>{step.label}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-4">
            <Link
              href={current.firstWinAction.href}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-accent-warm px-4 text-xs font-bold text-white shadow-xs transition hover:opacity-95"
            >
              <RocketLaunchIcon weight="duotone" className="size-4" /> {current.firstWinAction.label}
            </Link>
          </div>
        </div>

        <div className="hidden flex-col items-center justify-center p-2 text-center lg:flex">
          <EditorialIllustration name={current.illustration} accent="ink" className="h-44 w-auto" />
          <span className="mt-3 rounded-full bg-surface/85 px-3 py-1 text-[11px] font-bold text-foreground">
            {current.badgeLabel}
          </span>
        </div>
      </div>
    </section>
  );
}
