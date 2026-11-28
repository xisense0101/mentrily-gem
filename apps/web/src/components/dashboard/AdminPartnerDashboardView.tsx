'use client';

import Link from 'next/link';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { GlobeHemisphereWestIcon } from '@phosphor-icons/react/dist/ssr/GlobeHemisphereWest';
import { KeyIcon } from '@phosphor-icons/react/dist/ssr/Key';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/ssr/SlidersHorizontal';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/ssr/UsersThree';
import { AppIcon } from '@/components/icons/AppIcon';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import type { RoleDashboardProps } from './types';

export function AdminPartnerDashboardView({
  workspace,
  stats,
  courses,
  exams,
}: RoleDashboardProps) {
  const seatPct = stats.maxSeats > 0 ? Math.min(100, Math.round((stats.seatsUsed / stats.maxSeats) * 100)) : 0;

  return (
    <div className="min-w-0 space-y-6">
      <section className="glass-card p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-sage px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-foreground">
              Institution &amp; Partner Admin Console
            </span>
            <h2 className="font-display text-2xl font-bold text-foreground sm:text-3xl">
              {workspace.name} · Tenant Governance &amp; Operations
            </h2>
            <p className="max-w-2xl text-xs text-muted-ink">
              Monitor atomic seat capacity, custom domain verification, Stripe Connect payouts, scoped API keys, plugins, and exam invigilation.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Link
                href={`/w/${workspace.slug}/admin`}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground"
              >
                <SlidersHorizontalIcon weight="duotone" className="size-4" />
                Open Admin &amp; Connectors
              </Link>
              <Link
                href={`/w/${workspace.slug}/exam?view=audit`}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground hover:bg-surface-muted"
              >
                Invigilator Audit Logs
              </Link>
            </div>
          </div>
          <EditorialIllustration name="collaboration" accent="primary" className="h-32 w-auto shrink-0" />
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="glass-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted-ink">Seat Utilization</span>
            <UsersThreeIcon weight="duotone" className="size-5 text-primary" />
          </div>
          <div className="mt-2 font-display text-3xl font-bold">
            {stats.seatsUsed} / {stats.maxSeats}
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${seatPct}%` }} />
          </div>
          <p className="mt-2 text-[11px] text-muted-ink">{seatPct}% allocated via FOR UPDATE seat RPC</p>
        </div>

        <div className="glass-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted-ink">Custom Domain</span>
            <GlobeHemisphereWestIcon weight="duotone" className="size-5 text-primary" />
          </div>
          <div className="mt-2 truncate font-mono text-sm font-bold text-foreground">
            {workspace.customHostname ?? `${workspace.slug}.mentrily.com`}
          </div>
          <p className="mt-2 text-[11px] text-muted-ink">
            Edge KV + Cloudflare for SaaS hostname routing
          </p>
          <Link href={`/w/${workspace.slug}/admin`} className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
            Configure DNS <ArrowRightIcon weight="bold" className="size-3" />
          </Link>
        </div>

        <div className="glass-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted-ink">Catalog &amp; Assessments</span>
            <AppIcon icon="solar:shield-check-bold-duotone" className="size-5 text-primary" />
          </div>
          <div className="mt-2 font-display text-3xl font-bold">
            {courses.length} Courses · {exams.length} Exams
          </div>
          <p className="mt-2 text-[11px] text-muted-ink">
            {stats.totalEnrollments} total enrollments · {stats.avgScore}% avg score
          </p>
          <Link href={`/w/${workspace.slug}/admin`} className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
            <KeyIcon weight="bold" className="size-3" /> API Keys &amp; Plugins
          </Link>
        </div>
      </div>
    </div>
  );
}
