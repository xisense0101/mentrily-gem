import { notFound } from 'next/navigation';
import { AppShell } from '@/components/shell/AppShell';
import { UnifiedWorkspaceDashboard } from '@/components/dashboard/UnifiedWorkspaceDashboard';
import { createPreviewDashboardStats } from '@/components/dashboard/dashboard-stats';
import type { OnboardingPreferences } from '@/lib/onboarding';
import type {
  DashboardAnnouncementItem,
  DashboardCourseItem,
  DashboardExamItem,
  DashboardHiringItem,
} from '@/components/dashboard/types';
import { type WorkspaceDashboardStats } from '@/lib/courses/repository-parsers';
import { getWorkspaceDashboardStatsForRequest } from '@/lib/courses/server';
import { signCourseThumbnailUrls } from '@/lib/courses/storage-urls.server';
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

const PREVIEW_COURSES: DashboardCourseItem[] = [
  {
    id: 'preview-defend-api',
    title: 'Defend the API: Zero-Trust Foundations',
    description: 'Interactive Python packet triage, rate-limiter coding, and threat modeling.',
    status: 'published',
    visibility: 'marketplace',
    category: 'cybersecurity',
    moduleCount: 3,
    unitCount: 7,
    enrolled: true,
    progressPercent: 57,
    completedUnits: 4,
  },
  {
    id: 'preview-ai-agents',
    title: 'Production AI Agents & Voice Evaluators',
    description: 'Build structured LLM workflows with Groq, LiveKit voice rooms, and rubric grading.',
    status: 'published',
    visibility: 'organization',
    category: 'ai_ml',
    moduleCount: 4,
    unitCount: 10,
    enrolled: true,
    progressPercent: 20,
    completedUnits: 2,
  },
  {
    id: 'preview-distributed-go',
    title: 'Realtime WebSocket Gateways in Go',
    description: 'Design origin-safe, rate-limited Socket/WS hubs with race-tested concurrency.',
    status: 'published',
    visibility: 'marketplace',
    category: 'software',
    moduleCount: 3,
    unitCount: 8,
    enrolled: false,
    progressPercent: 0,
    completedUnits: 0,
  },
];

export default async function WorkspaceHubPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace) notFound();

  const isLiveWorkspace =
    directory.mode === 'live' && Boolean(workspace.organizationId) && Boolean(getSupabaseConfig());

  let stats: WorkspaceDashboardStats | null = null;
  let coursesList: DashboardCourseItem[] = [];
  let examsList: DashboardExamItem[] = [];
  let hiringList: DashboardHiringItem[] = [];
  let initialOnboardingPrefs: OnboardingPreferences | null = null;
  let isPreviewData = Boolean(workspace.isPreview) || !isLiveWorkspace;

  if (isLiveWorkspace && workspace.organizationId) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id ?? null;
      const rawOnboarding = userData.user?.user_metadata?.onboarding;
      if (
        rawOnboarding &&
        typeof rawOnboarding === 'object' &&
        Array.isArray((rawOnboarding as OnboardingPreferences).goals)
      ) {
        initialOnboardingPrefs = rawOnboarding as OnboardingPreferences;
      }

      const [statsResult, coursesResult, assessmentsResult, hiringResult] = await Promise.allSettled([
        getWorkspaceDashboardStatsForRequest(workspace.organizationId),
        supabase
          .from('courses')
          .select('id, title, description, status, visibility, category, thumbnail_path, price_cents')
          .eq('organization_id', workspace.organizationId)
          .order('updated_at', { ascending: false })
          .limit(12),
        supabase
          .from('assessments')
          .select('id, title, duration_minutes, exam_mode, proctoring_tier, require_camera, require_screen_share')
          .eq('organization_id', workspace.organizationId)
          .order('created_at', { ascending: false })
          .limit(6),
        workspace.role !== 'member'
          ? supabase
              .from('ai_hiring_sessions')
              .select('id, candidate_name, role_title, status, overall_score, recommendation, room_id')
              .eq('organization_id', workspace.organizationId)
              .order('created_at', { ascending: false })
              .limit(6)
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (statsResult.status === 'fulfilled') {
        stats = statsResult.value;
        isPreviewData = false;
      } else {
        stats = createEmptyLiveStats(workspace.role, workspace.usedSeats ?? 0, workspace.maxSeats);
        isPreviewData = false;
      }

      if (coursesResult.status === 'fulfilled' && Array.isArray(coursesResult.value.data)) {
        const rawCourses = coursesResult.value.data as Array<Record<string, unknown>>;
        const courseIds = rawCourses.map((c) => String(c.id));
        const thumbnailPaths = rawCourses
          .map((c) => (typeof c.thumbnail_path === 'string' ? c.thumbnail_path : null))
          .filter((p): p is string => Boolean(p));

        const [signedThumbnails, modulesRes, unitsRes, enrollmentsRes, completionsRes] =
          await Promise.all([
            signCourseThumbnailUrls(thumbnailPaths),
            courseIds.length > 0
              ? supabase.from('course_modules').select('id, course_id').in('course_id', courseIds)
              : Promise.resolve({ data: [] }),
            courseIds.length > 0
              ? supabase.from('course_units').select('id, course_id').in('course_id', courseIds)
              : Promise.resolve({ data: [] }),
            courseIds.length > 0 && userId
              ? supabase
                  .from('course_enrollments')
                  .select('course_id')
                  .eq('user_id', userId)
                  .in('course_id', courseIds)
              : Promise.resolve({ data: [] }),
            courseIds.length > 0 && userId
              ? supabase
                  .from('unit_completions')
                  .select('course_id, unit_id')
                  .eq('user_id', userId)
                  .in('course_id', courseIds)
              : Promise.resolve({ data: [] }),
          ]);

        const moduleCounts = new Map<string, number>();
        for (const m of (modulesRes.data ?? []) as Array<Record<string, unknown>>) {
          const cid = String(m.course_id);
          moduleCounts.set(cid, (moduleCounts.get(cid) ?? 0) + 1);
        }
        const unitCounts = new Map<string, number>();
        for (const u of (unitsRes.data ?? []) as Array<Record<string, unknown>>) {
          const cid = String(u.course_id);
          unitCounts.set(cid, (unitCounts.get(cid) ?? 0) + 1);
        }
        const enrolledSet = new Set<string>(
          ((enrollmentsRes.data ?? []) as Array<Record<string, unknown>>).map((e) =>
            String(e.course_id),
          ),
        );
        const completedCounts = new Map<string, number>();
        for (const uc of (completionsRes.data ?? []) as Array<Record<string, unknown>>) {
          const cid = String(uc.course_id);
          completedCounts.set(cid, (completedCounts.get(cid) ?? 0) + 1);
        }

        coursesList = rawCourses.map((item) => {
          const id = String(item.id);
          const thumbPath = typeof item.thumbnail_path === 'string' ? item.thumbnail_path : null;
          const totalUnits = unitCounts.get(id) ?? 0;
          const doneUnits = completedCounts.get(id) ?? 0;
          const progressPercent =
            totalUnits > 0 ? Math.min(100, Math.round((doneUnits / totalUnits) * 100)) : 0;

          return {
            id,
            title: String(item.title),
            ...(typeof item.description === 'string' ? { description: item.description } : {}),
            status: String(item.status),
            visibility: String(item.visibility),
            ...(typeof item.category === 'string' ? { category: item.category } : {}),
            thumbnailUrl: thumbPath ? (signedThumbnails[thumbPath] ?? null) : null,
            moduleCount: moduleCounts.get(id) ?? 0,
            unitCount: totalUnits,
            enrolled: enrolledSet.has(id) || workspace.role !== 'member',
            progressPercent,
            completedUnits: doneUnits,
            ...(typeof item.price_cents === 'number' ? { priceCents: item.price_cents } : {}),
          };
        });
      }

      if (assessmentsResult.status === 'fulfilled' && Array.isArray(assessmentsResult.value.data)) {
        examsList = (assessmentsResult.value.data as Array<Record<string, unknown>>).map((row) => ({
          id: String(row.id),
          title: String(row.title),
          durationMinutes: Number(row.duration_minutes ?? 45),
          examMode:
            row.exam_mode === 'hr_live_interview' ? 'hr_live_interview' : 'ai_proctored',
          proctoringTier: String(row.proctoring_tier ?? 'AI_PROCTORED'),
          requireCamera: Boolean(row.require_camera ?? true),
          requireScreenShare: Boolean(row.require_screen_share ?? false),
        }));
      }

      if (hiringResult.status === 'fulfilled' && Array.isArray(hiringResult.value.data)) {
        hiringList = (hiringResult.value.data as Array<Record<string, unknown>>).map((row) => ({
          id: String(row.id),
          candidateName: String(row.candidate_name ?? 'Candidate'),
          roleTitle: String(row.role_title ?? 'Engineer'),
          status: String(row.status ?? 'active'),
          overallScore: typeof row.overall_score === 'number' ? row.overall_score : null,
          recommendation: typeof row.recommendation === 'string' ? row.recommendation : null,
          roomId: String(row.room_id ?? 'hr-room'),
        }));
      }
    } catch {
      stats = createEmptyLiveStats(workspace.role, workspace.usedSeats ?? 0, workspace.maxSeats);
      isPreviewData = false;
    }
  } else {
    coursesList = PREVIEW_COURSES;
  }

  const resolvedStats = stats ?? createPreviewDashboardStats(workspace);
  const resolvedWorkspace =
    stats && workspace.usedSeats === null
      ? { ...workspace, usedSeats: stats.seatsUsed }
      : workspace;

  const announcements: DashboardAnnouncementItem[] = [
    ...(examsList.length > 0
      ? [
          {
            id: `exam-${examsList[0]!.id}`,
            title: `Assessment Open: ${examsList[0]!.title}`,
            body: `Duration: ${examsList[0]!.durationMinutes} minutes. Mode: ${
              examsList[0]!.examMode === 'hr_live_interview' ? 'HR Live Interview' : 'AI Proctored'
            }. Ensure camera readiness before starting the countdown.`,
            author: workspace.name,
            dateLabel: 'Active',
            tag: 'Exam Notice',
          },
        ]
      : []),
    {
      id: 'welcome-announcement',
      title: `Welcome to ${workspace.name}`,
      body: 'Explore modular coding tracks, interactive LiveKit rooms, and AI-proctored assessments directly from your workspace dashboard.',
      author: 'Workspace Staff',
      dateLabel: 'Pinned',
      tag: 'Announcement',
    },
  ];

  return (
    <AppShell workspace={resolvedWorkspace} workspaces={directory.workspaces}>
      <UnifiedWorkspaceDashboard
        workspace={resolvedWorkspace}
        stats={resolvedStats}
        courses={coursesList}
        exams={examsList}
        hiringSessions={hiringList}
        announcements={announcements}
        isPreviewData={isPreviewData}
        initialOnboardingPrefs={initialOnboardingPrefs}
      />
    </AppShell>
  );
}
