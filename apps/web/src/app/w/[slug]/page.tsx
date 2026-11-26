import { notFound } from 'next/navigation';
import { AppShell } from '@/components/shell/AppShell';
import {
  WorkspaceHomeDashboard,
  type WorkspaceDashboardCourseItem,
} from '@/components/dashboard/WorkspaceHomeDashboard';
import { createPreviewDashboardStats } from '@/components/dashboard/dashboard-stats';
import { type WorkspaceDashboardStats } from '@/lib/courses/repository-parsers';
import { getWorkspaceDashboardStatsForRequest } from '@/lib/courses/server';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

function createEmptyLiveStats(
  role: string,
  seatsUsed: number,
  maxSeats: number,
): WorkspaceDashboardStats {
  return {
    role,
    isStaff: role !== 'member',
    seatsUsed,
    maxSeats,
    totalCourses: 0,
    publishedCourses: 0,
    totalEnrollments: 0,
    completedUnitsCount: 0,
    avgScore: 0,
    activitySeries: { weekly: [], monthly: [] },
    topLearners: [],
    progressBreakdown: { passed: 0, inProgress: 0, enrolled: 0, notStarted: 0 },
  };
}

export default async function WorkspaceHubPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace) notFound();

  const isLiveWorkspace =
    directory.mode === 'live' && Boolean(workspace.organizationId) && Boolean(getSupabaseConfig());

  let stats: WorkspaceDashboardStats | null = null;
  let coursesList: WorkspaceDashboardCourseItem[] = [];
  let isPreviewData = Boolean(workspace.isPreview) || !isLiveWorkspace;

  if (isLiveWorkspace && workspace.organizationId) {
    try {
      const supabase = await createSupabaseServerClient();
      const [statsResult, coursesResult] = await Promise.allSettled([
        getWorkspaceDashboardStatsForRequest(workspace.organizationId),
        supabase
          .from('courses')
          .select('id, title, status, visibility, category')
          .eq('organization_id', workspace.organizationId)
          .order('updated_at', { ascending: false })
          .limit(4),
      ]);

      if (statsResult.status === 'fulfilled') {
        stats = statsResult.value;
        isPreviewData = false;
      } else {
        stats = createEmptyLiveStats(workspace.role, workspace.usedSeats ?? 0, workspace.maxSeats);
        isPreviewData = false;
      }

      if (coursesResult.status === 'fulfilled' && Array.isArray(coursesResult.value.data)) {
        coursesList = coursesResult.value.data.map((row) => {
          const item = row as Record<string, unknown>;
          return {
            id: String(item.id),
            title: String(item.title),
            status: String(item.status),
            visibility: String(item.visibility),
            ...(typeof item.category === 'string' ? { category: item.category } : {}),
          };
        });
      }
    } catch {
      stats = createEmptyLiveStats(workspace.role, workspace.usedSeats ?? 0, workspace.maxSeats);
      isPreviewData = false;
    }
  }

  const resolvedStats = stats ?? createPreviewDashboardStats(workspace);
  const resolvedWorkspace =
    stats && workspace.usedSeats === null
      ? { ...workspace, usedSeats: stats.seatsUsed }
      : workspace;

  return (
    <AppShell workspace={resolvedWorkspace} workspaces={directory.workspaces}>
      <WorkspaceHomeDashboard
        workspace={resolvedWorkspace}
        stats={resolvedStats}
        courses={coursesList}
        isPreviewData={isPreviewData}
      />
    </AppShell>
  );
}
