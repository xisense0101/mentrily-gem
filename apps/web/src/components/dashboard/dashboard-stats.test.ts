import { describe, expect, it } from 'vitest';
import {
  buildActivityChartPoints,
  buildActivitySvgPaths,
  buildYearlyActivitySeries,
  normalizeProgressSegments,
  PROGRESS_PILL_COUNT,
} from './dashboard-stats';

describe('normalizeProgressSegments', () => {
  it('handles zero-division on an empty workspace with 0% defaults and 40 pills', () => {
    const result = normalizeProgressSegments({
      passed: 0,
      inProgress: 0,
      enrolled: 0,
      notStarted: 0,
    });

    expect(result.isEmpty).toBe(true);
    expect(result.totalCount).toBe(0);
    expect(result.pills).toHaveLength(PROGRESS_PILL_COUNT);
    expect(result.pills.every((key) => key === 'notStarted')).toBe(true);
    expect(result.segments.map((s) => ({ key: s.key, percentage: s.percentage }))).toEqual([
      { key: 'passed', percentage: 0 },
      { key: 'inProgress', percentage: 0 },
      { key: 'enrolled', percentage: 0 },
      { key: 'notStarted', percentage: 0 },
    ]);
  });

  it('maps 40 vertical pills and percentages accurately across buckets', () => {
    const result = normalizeProgressSegments({
      passed: 50,
      inProgress: 25,
      enrolled: 15,
      notStarted: 10,
    });

    expect(result.isEmpty).toBe(false);
    expect(result.totalCount).toBe(100);
    expect(result.pills).toHaveLength(40);
    expect(result.segments.map((s) => [s.key, s.percentage, s.pillCount])).toEqual([
      ['passed', 50, 20],
      ['inProgress', 25, 10],
      ['enrolled', 15, 6],
      ['notStarted', 10, 4],
    ]);
    expect(result.pills.filter((k) => k === 'passed')).toHaveLength(20);
    expect(result.pills.filter((k) => k === 'inProgress')).toHaveLength(10);
    expect(result.pills.filter((k) => k === 'enrolled')).toHaveLength(6);
    expect(result.pills.filter((k) => k === 'notStarted')).toHaveLength(4);
  });

  it('clamps invalid or negative inputs and keeps percentages within [0, 100]', () => {
    const result = normalizeProgressSegments({
      passed: -10,
      inProgress: Number.NaN,
      enrolled: 3,
      notStarted: Number.POSITIVE_INFINITY,
    });

    expect(result.totalCount).toBe(3);
    expect(result.pills).toHaveLength(40);
    for (const seg of result.segments) {
      expect(seg.percentage).toBeGreaterThanOrEqual(0);
      expect(seg.percentage).toBeLessThanOrEqual(100);
      expect(Number.isFinite(seg.percentage)).toBe(true);
    }
    expect(result.segments.find((s) => s.key === 'enrolled')?.percentage).toBe(100);
    expect(result.segments.find((s) => s.key === 'enrolled')?.pillCount).toBe(40);
  });

  it('allocates exact pill count for even splits using largest remainder', () => {
    const result = normalizeProgressSegments({
      passed: 1,
      inProgress: 1,
      enrolled: 1,
      notStarted: 1,
    });

    expect(result.segments.map((s) => s.percentage)).toEqual([25, 25, 25, 25]);
    expect(result.segments.map((s) => s.pillCount)).toEqual([10, 10, 10, 10]);
    expect(result.pills).toHaveLength(40);
  });
});

describe('buildActivityChartPoints', () => {
  it('returns an empty array for an empty series', () => {
    expect(buildActivityChartPoints([], 640, 220)).toEqual([]);
  });

  it('computes bounded finite coordinates on flat all-zero data without NaN', () => {
    const flat = [
      { label: 'Mon', date: '2026-11-20', completions: 0, enrollments: 0 },
      { label: 'Tue', date: '2026-11-21', completions: 0, enrollments: 0 },
      { label: 'Wed', date: '2026-11-22', completions: 0, enrollments: 0 },
    ];
    const points = buildActivityChartPoints(flat, 640, 220);

    expect(points).toHaveLength(3);
    for (const pt of points) {
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
      expect(Number.isFinite(pt.enrollmentsY)).toBe(true);
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(640);
      expect(pt.y).toBeGreaterThanOrEqual(0);
      expect(pt.y).toBeLessThanOrEqual(220);
      expect(pt.y).toBe(points[0]!.y);
    }
  });

  it('handles a single data point cleanly without division by zero', () => {
    const points = buildActivityChartPoints(
      [{ label: 'Nov', month: '2026-11', completions: 12, enrollments: 5 }],
      600,
      200,
    );

    expect(points).toHaveLength(1);
    expect(points[0]!.x).toBe(300);
    expect(Number.isFinite(points[0]!.y)).toBe(true);
    expect(points[0]!.y).toBeLessThan(200);
  });

  it('orders x left-to-right and maps higher completions closer to top edge', () => {
    const points = buildActivityChartPoints(
      [
        { label: 'Mon', date: '2026-11-20', completions: 0, enrollments: 2 },
        { label: 'Tue', date: '2026-11-21', completions: 10, enrollments: 4 },
        { label: 'Wed', date: '2026-11-22', completions: 5, enrollments: 8 },
      ],
      640,
      220,
    );

    expect(points[0]!.x).toBeLessThan(points[1]!.x);
    expect(points[1]!.x).toBeLessThan(points[2]!.x);
    // Peak completions (10) has smaller Y than 5, which has smaller Y than 0
    expect(points[1]!.y).toBeLessThan(points[2]!.y);
    expect(points[2]!.y).toBeLessThan(points[0]!.y);
  });

  it('builds valid SVG line and area paths without NaN', () => {
    const points = buildActivityChartPoints(
      [
        { label: 'Mon', completions: 2, enrollments: 1 },
        { label: 'Tue', completions: 6, enrollments: 3 },
      ],
      640,
      220,
    );
    const paths = buildActivitySvgPaths(points, 220);
    expect(paths.completionsLine.startsWith('M ')).toBe(true);
    expect(paths.completionsArea.endsWith('Z')).toBe(true);
    expect(paths.enrollmentsLine.startsWith('M ')).toBe(true);
    expect(paths.completionsLine).not.toContain('NaN');
    expect(paths.completionsArea).not.toContain('NaN');
  });

  it('aggregates monthly series into cumulative yearly points without mutating input', () => {
    const monthly = [
      { label: 'Sep', month: '2026-09', completions: 4, enrollments: 2 },
      { label: 'Oct', month: '2026-10', completions: 6, enrollments: 3 },
    ];
    const yearly = buildYearlyActivitySeries(monthly);
    expect(yearly).toEqual([
      { label: 'Sep', subtitle: '2026-09 · YTD', completions: 4, enrollments: 2 },
      { label: 'Oct', subtitle: '2026-10 · YTD', completions: 10, enrollments: 5 },
    ]);
    expect(monthly[1]!.completions).toBe(6);
  });
});
