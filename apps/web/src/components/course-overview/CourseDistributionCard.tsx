'use client';

import type { CourseSummary } from '@/lib/courses/repository';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import { StorefrontIcon } from '@phosphor-icons/react/dist/ssr/Storefront';

export interface CourseDistributionCardProps {
  courseStatus: CourseSummary['status'];
  visibility: CourseSummary['visibility'];
  priceDollars: string;
  busy: boolean;
  onVisibilityChange: (visibility: CourseSummary['visibility']) => void;
  onPriceChange: (priceDollars: string) => void;
  onSaveDistribution: () => void;
  onPublish: () => void;
}

export function CourseDistributionCard({
  courseStatus,
  visibility,
  priceDollars,
  busy,
  onVisibilityChange,
  onPriceChange,
  onSaveDistribution,
  onPublish,
}: CourseDistributionCardProps) {
  const numericPrice = Number.parseFloat(priceDollars);
  const priceBadge =
    Number.isFinite(numericPrice) && numericPrice > 0
      ? `$${numericPrice.toFixed(2)} USD`
      : 'Free';

  return (
    <section className="rounded-[1.45rem] border border-border bg-surface p-5 shadow-[0_10px_26px_oklch(0.268_0.055_308_/_0.04)] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          <StorefrontIcon weight="duotone" className="size-5 text-accent-warm" />
          <span>Pricing &amp; Marketplace Plan</span>
        </h2>
        <span className="rounded-full bg-accent-peach px-3 py-1 text-xs font-bold text-accent-warm">
          {priceBadge}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-ink">
        Choose who can discover and enroll in this course, then publish when lessons are ready.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="course-visibility-select"
            className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-ink"
          >
            Distribution
          </label>
          <select
            id="course-visibility-select"
            aria-label="Course visibility"
            value={visibility}
            onChange={(e) => onVisibilityChange(e.target.value as CourseSummary['visibility'])}
            className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
          >
            <option value="organization">Workspace Members Only</option>
            <option value="marketplace">Public Course Marketplace</option>
            <option value="unlisted">Unlisted Link</option>
          </select>
        </div>
        <div>
          <label
            htmlFor="course-price-usd"
            className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-ink"
          >
            Price (USD)
          </label>
          <input
            id="course-price-usd"
            aria-label="Price in USD"
            type="number"
            min={0}
            step="0.01"
            value={priceDollars}
            onChange={(e) => onPriceChange(e.target.value)}
            placeholder="0.00"
            className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={onSaveDistribution}
          className="min-h-10 rounded-xl border border-border bg-accent-peach px-4 text-xs font-bold text-accent-warm hover:opacity-90 disabled:opacity-50"
        >
          Save Distribution
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onPublish}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-50"
        >
          <RocketLaunchIcon weight="duotone" className="size-4" />
          {courseStatus === 'published' ? 'Republish Revision' : 'Publish Course'}
        </button>
      </div>
    </section>
  );
}
