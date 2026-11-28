import type { WorkspaceDashboardStats } from '@/lib/courses/repository-parsers';
import type { WorkspaceNavContext } from '@/lib/workspace-context';

export type DashboardLens = 'auto' | 'creator' | 'learner' | 'hr' | 'admin';

export interface DashboardCourseItem {
  id: string;
  title: string;
  description?: string;
  status: string;
  visibility: string;
  category?: string;
  thumbnailUrl?: string | null;
  moduleCount: number;
  unitCount: number;
  enrolled: boolean;
  progressPercent: number;
  completedUnits: number;
  priceCents?: number;
}

export interface DashboardExamItem {
  id: string;
  title: string;
  durationMinutes: number;
  examMode: 'ai_proctored' | 'hr_live_interview';
  proctoringTier: string;
  requireCamera: boolean;
  requireScreenShare: boolean;
}

export interface DashboardHiringItem {
  id: string;
  candidateName: string;
  roleTitle: string;
  status: string;
  overallScore: number | null;
  recommendation: string | null;
  roomId: string;
}

export interface DashboardAnnouncementItem {
  id: string;
  title: string;
  body: string;
  author: string;
  dateLabel: string;
  tag: string;
}

export interface RoleDashboardProps {
  workspace: WorkspaceNavContext;
  stats: WorkspaceDashboardStats;
  courses: DashboardCourseItem[];
  exams: DashboardExamItem[];
  hiringSessions: DashboardHiringItem[];
  announcements: DashboardAnnouncementItem[];
  isPreviewData?: boolean;
}
