'use client';

import { useId, useMemo, useState } from 'react';
import type {
  WorkspaceMonthlyActivityPoint,
  WorkspaceWeeklyActivityPoint,
} from '@/lib/courses/repository-parsers';
import {
  buildActivityChartPoints,
  buildActivitySvgPaths,
  buildYearlyActivitySeries,
  type ActivityChartPoint,
} from './dashboard-stats';

type ActivityRange = 'weekly' | 'monthly' | 'yearly';

interface WorkspaceActivityChartProps {
  weekly: WorkspaceWeeklyActivityPoint[];
  monthly: WorkspaceMonthlyActivityPoint[];
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 220;

const RANGE_TABS: Array<{ id: ActivityRange; label: string; caption: string }> = [
  { id: 'weekly', label: 'Weekly', caption: 'Last 7 days' },
  { id: 'monthly', label: 'Monthly', caption: 'Last 6 months' },
  { id: 'yearly', label: 'Yearly', caption: 'Cumulative YTD' },
];

export function WorkspaceActivityChart({ weekly, monthly }: WorkspaceActivityChartProps) {
  const gradientId = useId();
  const [range, setRange] = useState<ActivityRange>('weekly');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const activeSeries = useMemo(() => {
    if (range === 'weekly') return weekly;
    if (range === 'monthly') return monthly;
    return buildYearlyActivitySeries(monthly);
  }, [range, weekly, monthly]);

  const points = useMemo(
    () => buildActivityChartPoints(activeSeries, CHART_WIDTH, CHART_HEIGHT),
    [activeSeries],
  );

  const paths = useMemo(() => buildActivitySvgPaths(points, CHART_HEIGHT), [points]);

  const totalCompletions = useMemo(
    () => activeSeries.reduce((sum, pt) => sum + (Number.isFinite(pt.completions) ? pt.completions : 0), 0),
    [activeSeries],
  );
  const totalEnrollments = useMemo(
    () => activeSeries.reduce((sum, pt) => sum + (Number.isFinite(pt.enrollments) ? pt.enrollments : 0), 0),
    [activeSeries],
  );

  const activeIndex =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < points.length
      ? hoveredIndex
      : points.length > 0
        ? points.length - 1
        : null;
  const activePoint: ActivityChartPoint | null =
    activeIndex !== null ? points[activeIndex] ?? null : null;

  const activeTabMeta = RANGE_TABS.find((t) => t.id === range) ?? RANGE_TABS[0]!;

  // Clamp tooltip horizontal percentage so popover never overflows left/right edges
  const tooltipLeftPct = activePoint
    ? Math.min(82, Math.max(18, (activePoint.x / CHART_WIDTH) * 100))
    : 50;

  return (
    <section className="glass-card flex min-w-0 flex-col justify-between p-5 sm:p-6" aria-label="Activity and progress chart">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg font-bold text-foreground sm:text-xl">
              Activity &amp; Progress
            </h2>
            <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 text-[11px] font-bold text-primary">
              {activeTabMeta.caption}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-ink">
            <span className="font-bold text-foreground">{totalCompletions}</span> lesson completions ·{' '}
            <span className="font-bold text-foreground">{totalEnrollments}</span> enrollments
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Activity chart timeframe"
          className="inline-flex rounded-xl border border-border bg-surface-muted/70 p-1"
        >
          {RANGE_TABS.map((tab) => {
            const selected = range === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setRange(tab.id);
                  setHoveredIndex(null);
                }}
                className={`min-h-[32px] rounded-lg px-3 text-xs font-bold transition ${
                  selected
                    ? 'bg-[#22192f] text-white shadow-xs'
                    : 'text-muted-ink hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="relative mt-5 min-w-0">
        {points.length === 0 ? (
          <div className="grid h-52 place-items-center rounded-2xl border border-dashed border-border bg-surface-muted/35 p-6 text-center text-xs text-muted-ink">
            No activity recorded yet for this timeframe. Complete a lesson or enroll in a course to populate trends.
          </div>
        ) : (
          <>
            {activePoint && (
              <div
                style={{ left: `${tooltipLeftPct}%` }}
                className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-xl border border-border bg-[#22192f] px-3 py-2 text-[11px] text-white shadow-lg transition-[left] duration-150"
              >
                <div className="font-bold text-white/90">
                  {activePoint.label}
                  {activePoint.subtitle && activePoint.subtitle !== activePoint.label
                    ? ` · ${activePoint.subtitle}`
                    : ''}
                </div>
                <div className="mt-1 flex items-center gap-3 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[#a78bfa]" />
                    <span>{activePoint.completions} completions</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[#fb923c]" />
                    <span>{activePoint.enrollments} enrollments</span>
                  </span>
                </div>
              </div>
            )}

            <div className="pt-10">
              <svg
                viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                className="h-48 w-full overflow-visible sm:h-52"
                role="img"
                aria-label="Completions and enrollments line chart"
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {[0.2, 0.45, 0.7, 0.9].map((ratio) => {
                  const y = (CHART_HEIGHT * ratio).toFixed(1);
                  return (
                    <line
                      key={ratio}
                      x1={20}
                      x2={CHART_WIDTH - 20}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      className="text-border/80"
                      strokeDasharray="3 4"
                      strokeWidth={1}
                    />
                  );
                })}

                {activePoint && (
                  <line
                    x1={activePoint.x}
                    x2={activePoint.x}
                    y1={14}
                    y2={CHART_HEIGHT - 20}
                    stroke="var(--primary)"
                    strokeOpacity="0.45"
                    strokeDasharray="3 4"
                    strokeWidth={1.5}
                  />
                )}

                {paths.completionsArea && (
                  <path d={paths.completionsArea} fill={`url(#${gradientId})`} />
                )}

                {paths.enrollmentsLine && (
                  <path
                    d={paths.enrollmentsLine}
                    fill="none"
                    stroke="var(--accent-warm)"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {paths.completionsLine && (
                  <path
                    d={paths.completionsLine}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth={2.75}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {points.map((pt, idx) => {
                  const isActive = activePoint?.index === idx;
                  return (
                    <g key={`${pt.label}-${idx}`}>
                      {isActive && (
                        <>
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={10}
                            fill="var(--primary)"
                            fillOpacity="0.16"
                          />
                          <circle
                            cx={pt.x}
                            cy={pt.enrollmentsY}
                            r={4.5}
                            fill="var(--surface)"
                            stroke="var(--accent-warm)"
                            strokeWidth={2}
                          />
                        </>
                      )}
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isActive ? 5 : 3.5}
                        fill={isActive ? 'var(--primary)' : 'var(--surface)'}
                        stroke="var(--primary)"
                        strokeWidth={2.25}
                      />
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={18}
                        fill="transparent"
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredIndex(idx)}
                        onClick={() => setHoveredIndex(idx)}
                      />
                    </g>
                  );
                })}
              </svg>

              <div className="mt-2 flex items-center justify-between gap-1 px-2 text-[11px] font-semibold text-muted-ink">
                {points.map((pt, idx) => (
                  <button
                    key={`${pt.label}-axis-${idx}`}
                    type="button"
                    aria-pressed={activePoint?.index === idx}
                    aria-label={`${pt.label}: ${pt.completions} completions, ${pt.enrollments} enrollments`}
                    onClick={() => setHoveredIndex(idx)}
                    onFocus={() => setHoveredIndex(idx)}
                    className={`truncate rounded px-1.5 py-0.5 transition ${
                      activePoint?.index === idx ? 'bg-accent-lavender font-bold text-primary' : 'hover:text-foreground'
                    }`}
                  >
                    {pt.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3 text-[11px] font-semibold text-muted-ink">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full bg-primary" />
            Completions
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-accent-warm" />
            Enrollments
          </span>
        </div>
        <span>Hover or tap a point to inspect</span>
      </div>
    </section>
  );
}
