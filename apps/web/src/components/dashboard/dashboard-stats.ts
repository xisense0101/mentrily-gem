import type {
  WorkspaceDashboardStats,
  WorkspaceMonthlyActivityPoint,
  WorkspaceProgressBreakdown,
} from '@/lib/courses/repository-parsers';
import type { WorkspaceNavContext } from '@/lib/workspace-context';

export const PROGRESS_PILL_COUNT = 40;

export type ProgressSegmentKey = 'passed' | 'inProgress' | 'enrolled' | 'notStarted';

export interface ProgressSegmentSummary {
  key: ProgressSegmentKey;
  label: string;
  count: number;
  percentage: number;
  pillCount: number;
}

export interface NormalizedProgressSegments {
  isEmpty: boolean;
  totalCount: number;
  segments: ProgressSegmentSummary[];
  pills: ProgressSegmentKey[];
}

export interface ActivitySeriesInputPoint {
  label: string;
  date?: string;
  month?: string;
  subtitle?: string;
  completions: number;
  enrollments: number;
}

export interface ActivityChartPoint {
  index: number;
  label: string;
  subtitle: string;
  completions: number;
  enrollments: number;
  x: number;
  y: number;
  completionsY: number;
  enrollmentsY: number;
}

export interface ActivitySvgPaths {
  completionsLine: string;
  completionsArea: string;
  enrollmentsLine: string;
}

const SEGMENT_METADATA: Array<{ key: ProgressSegmentKey; label: string }> = [
  { key: 'passed', label: 'Passed' },
  { key: 'inProgress', label: 'In Progress' },
  { key: 'enrolled', label: 'Enrolled' },
  { key: 'notStarted', label: 'Not Started' },
];

function nonNegativeFinite(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function clampPercentage(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

/**
 * Distributes an integer budget proportionally using the largest-remainder method
 * so allocated buckets always sum strictly to `targetTotal`.
 */
function allocateLargestRemainder(counts: readonly number[], targetTotal: number): number[] {
  const sum = counts.reduce((acc, n) => acc + n, 0);
  if (sum <= 0 || targetTotal <= 0) {
    return counts.map(() => 0);
  }

  const rawShares = counts.map((c) => (c / sum) * targetTotal);
  const floored = rawShares.map((s) => Math.floor(s));
  let remainder = targetTotal - floored.reduce((acc, n) => acc + n, 0);

  const rankedIndices = rawShares
    .map((s, index) => ({ index, frac: s - floored[index]! }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);

  for (let i = 0; i < rankedIndices.length && remainder > 0; i += 1) {
    const idx = rankedIndices[i]!.index;
    floored[idx] = floored[idx]! + 1;
    remainder -= 1;
  }

  return floored;
}

/**
 * Normalizes a workspace progress breakdown into `[0, 100]` percentages
 * and maps `40` segmented vertical pills across `passed`, `inProgress`,
 * `enrolled`, and `notStarted` without division-by-zero on empty workspaces.
 */
export function normalizeProgressSegments(
  breakdown: WorkspaceProgressBreakdown,
  totalPills = PROGRESS_PILL_COUNT,
): NormalizedProgressSegments {
  const safePills = Math.max(1, Math.floor(nonNegativeFinite(totalPills)));
  const rawCounts = SEGMENT_METADATA.map((meta) => nonNegativeFinite(breakdown[meta.key]));
  const totalCount = rawCounts.reduce((acc, n) => acc + n, 0);

  if (totalCount === 0) {
    const segments: ProgressSegmentSummary[] = SEGMENT_METADATA.map((meta) => ({
      key: meta.key,
      label: meta.label,
      count: 0,
      percentage: 0,
      pillCount: meta.key === 'notStarted' ? safePills : 0,
    }));

    return {
      isEmpty: true,
      totalCount: 0,
      segments,
      pills: Array.from({ length: safePills }, () => 'notStarted'),
    };
  }

  const percentages = allocateLargestRemainder(rawCounts, 100).map(clampPercentage);
  const pillCounts = allocateLargestRemainder(rawCounts, safePills);

  const segments: ProgressSegmentSummary[] = SEGMENT_METADATA.map((meta, index) => ({
    key: meta.key,
    label: meta.label,
    count: rawCounts[index]!,
    percentage: percentages[index]!,
    pillCount: pillCounts[index]!,
  }));

  const pills: ProgressSegmentKey[] = [];
  for (const seg of segments) {
    for (let i = 0; i < seg.pillCount; i += 1) {
      pills.push(seg.key);
    }
  }

  return {
    isEmpty: false,
    totalCount,
    segments,
    pills,
  };
}

/**
 * Computes bounded, finite SVG chart coordinates (`x`, `y`, `enrollmentsY`)
 * for an activity series, guarding against empty, single-point, and all-zero datasets.
 */
export function buildActivityChartPoints(
  series: readonly ActivitySeriesInputPoint[],
  width: number,
  height: number,
): ActivityChartPoint[] {
  if (!Array.isArray(series) || series.length === 0) {
    return [];
  }

  const safeWidth = Math.max(1, Number.isFinite(width) && width > 0 ? width : 640);
  const safeHeight = Math.max(1, Number.isFinite(height) && height > 0 ? height : 220);

  const padX = Math.min(28, safeWidth * 0.08);
  const padTop = Math.min(20, safeHeight * 0.12);
  const padBottom = Math.min(24, safeHeight * 0.14);

  const plotWidth = Math.max(1, safeWidth - padX * 2);
  const plotHeight = Math.max(1, safeHeight - padTop - padBottom);
  const baselineY = padTop + plotHeight;

  const sanitized = series.map((point) => ({
    label: point.label || '—',
    subtitle: point.subtitle ?? point.date ?? point.month ?? point.label ?? '',
    completions: nonNegativeFinite(point.completions),
    enrollments: nonNegativeFinite(point.enrollments),
  }));

  const maxValue = Math.max(
    1,
    ...sanitized.map((point) => Math.max(point.completions, point.enrollments)),
  );

  const clampX = (val: number) => Math.min(safeWidth, Math.max(0, val));
  const clampY = (val: number) => Math.min(safeHeight, Math.max(0, val));

  return sanitized.map((point, index) => {
    const rawX =
      sanitized.length === 1
        ? safeWidth / 2
        : padX + (index / (sanitized.length - 1)) * plotWidth;
    const rawCompletionsY = baselineY - (point.completions / maxValue) * plotHeight;
    const rawEnrollmentsY = baselineY - (point.enrollments / maxValue) * plotHeight;

    const x = Number(clampX(rawX).toFixed(2));
    const completionsY = Number(clampY(rawCompletionsY).toFixed(2));
    const enrollmentsY = Number(clampY(rawEnrollmentsY).toFixed(2));

    return {
      index,
      label: point.label,
      subtitle: point.subtitle,
      completions: point.completions,
      enrollments: point.enrollments,
      x,
      y: completionsY,
      completionsY,
      enrollmentsY,
    };
  });
}

/**
 * Generates crisp SVG `<path>` strings for completions line, soft area fill,
 * and secondary enrollments trend line.
 */
export function buildActivitySvgPaths(
  points: readonly ActivityChartPoint[],
  height: number,
): ActivitySvgPaths {
  if (points.length === 0) {
    return { completionsLine: '', completionsArea: '', enrollmentsLine: '' };
  }

  const safeHeight = Math.max(1, Number.isFinite(height) && height > 0 ? height : 220);
  const padBottom = Math.min(24, safeHeight * 0.14);
  const baselineY = Math.max(0, safeHeight - padBottom);

  const completionsLine = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`)
    .join(' ');
  const enrollmentsLine = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.enrollmentsY.toFixed(2)}`)
    .join(' ');

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const completionsArea = `${completionsLine} L ${last.x.toFixed(2)} ${baselineY.toFixed(2)} L ${first.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;

  return {
    completionsLine,
    completionsArea,
    enrollmentsLine,
  };
}

/**
 * Rolls up monthly activity points into a cumulative year-to-date progression
 * without mutating the source array.
 */
export function buildYearlyActivitySeries(
  monthly: readonly WorkspaceMonthlyActivityPoint[],
): ActivitySeriesInputPoint[] {
  let cumulativeCompletions = 0;
  let cumulativeEnrollments = 0;

  return monthly.map((entry) => {
    cumulativeCompletions += nonNegativeFinite(entry.completions);
    cumulativeEnrollments += nonNegativeFinite(entry.enrollments);
    return {
      label: entry.label,
      subtitle: `${entry.month || entry.label} · YTD`,
      completions: cumulativeCompletions,
      enrollments: cumulativeEnrollments,
    };
  });
}

/**
 * Builds clearly labeled preview metrics for demo / unconfigured workspaces
 * so `/w/[slug]` renders the complete Image 4 dashboard experience safely.
 */
export function createPreviewDashboardStats(workspace: WorkspaceNavContext): WorkspaceDashboardStats {
  const isMember = workspace.role === 'member';
  return {
    role: workspace.role,
    isStaff: !isMember,
    seatsUsed: workspace.usedSeats ?? 1,
    maxSeats: workspace.maxSeats,
    totalCourses: isMember ? 4 : 8,
    publishedCourses: isMember ? 4 : 6,
    totalEnrollments: isMember ? 3 : 148,
    completedUnitsCount: isMember ? 14 : 392,
    avgScore: isMember ? 91.5 : 88.4,
    activitySeries: {
      weekly: [
        { label: 'Mon', date: 'Preview · Mon', completions: isMember ? 2 : 18, enrollments: isMember ? 1 : 9 },
        { label: 'Tue', date: 'Preview · Tue', completions: isMember ? 1 : 24, enrollments: isMember ? 0 : 14 },
        { label: 'Wed', date: 'Preview · Wed', completions: isMember ? 3 : 31, enrollments: isMember ? 1 : 12 },
        { label: 'Thu', date: 'Preview · Thu', completions: isMember ? 2 : 27, enrollments: isMember ? 0 : 16 },
        { label: 'Fri', date: 'Preview · Fri', completions: isMember ? 4 : 42, enrollments: isMember ? 1 : 21 },
        { label: 'Sat', date: 'Preview · Sat', completions: isMember ? 1 : 19, enrollments: isMember ? 0 : 8 },
        { label: 'Sun', date: 'Preview · Sun', completions: isMember ? 1 : 22, enrollments: isMember ? 0 : 11 },
      ],
      monthly: [
        { label: 'Jun', month: 'Preview · Jun', completions: isMember ? 4 : 46, enrollments: isMember ? 1 : 18 },
        { label: 'Jul', month: 'Preview · Jul', completions: isMember ? 6 : 62, enrollments: isMember ? 1 : 24 },
        { label: 'Aug', month: 'Preview · Aug', completions: isMember ? 8 : 58, enrollments: isMember ? 2 : 21 },
        { label: 'Sep', month: 'Preview · Sep', completions: isMember ? 9 : 74, enrollments: isMember ? 2 : 29 },
        { label: 'Oct', month: 'Preview · Oct', completions: isMember ? 11 : 88, enrollments: isMember ? 3 : 34 },
        { label: 'Nov', month: 'Preview · Nov', completions: isMember ? 14 : 96, enrollments: isMember ? 3 : 38 },
      ],
    },
    topLearners: isMember
      ? [{ anonId: 'self-preview', label: 'You', xp: 1492, completedUnits: 14, avgScore: 91.5 }]
      : [
          { anonId: 'demo-a1', label: 'Learner #A94F1C', xp: 2490, completedUnits: 24, avgScore: 94.2 },
          { anonId: 'demo-b2', label: 'Learner #B31D08', xp: 2180, completedUnits: 21, avgScore: 91.8 },
          { anonId: 'demo-c3', label: 'Learner #C78E42', xp: 1940, completedUnits: 19, avgScore: 89.5 },
          { anonId: 'demo-d4', label: 'Learner #D12A90', xp: 1620, completedUnits: 16, avgScore: 87.0 },
        ],
    progressBreakdown: isMember
      ? { passed: 2, inProgress: 1, enrolled: 1, notStarted: 0 }
      : { passed: 48, inProgress: 36, enrolled: 28, notStarted: 16 },
  };
}
