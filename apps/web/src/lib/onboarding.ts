export type OnboardingGoal =
  | 'build_courses'
  | 'learn_exams'
  | 'hiring_voice'
  | 'manage_school';

export interface OnboardingPreferences {
  goals: OnboardingGoal[];
  teamSize?: string;
  hiringTools?: string[];
  learningTracks?: string[];
  discoverySource?: string;
  workspaceName?: string;
  completedAt?: string;
}

export const ONBOARDING_STORAGE_KEY = 'mentrily_onboarding_v1';

export type DashboardSectionKey = 'learning' | 'creator' | 'hiring' | 'admin';

export function getHighlightedSections(
  prefs: OnboardingPreferences | null | undefined,
  fallbackRole: string,
): Set<DashboardSectionKey> {
  if (prefs && Array.isArray(prefs.goals) && prefs.goals.length > 0) {
    const highlighted = new Set<DashboardSectionKey>();
    for (const goal of prefs.goals) {
      if (goal === 'learn_exams') highlighted.add('learning');
      if (goal === 'build_courses') highlighted.add('creator');
      if (goal === 'hiring_voice') highlighted.add('hiring');
      if (goal === 'manage_school') highlighted.add('admin');
    }
    return highlighted;
  }

  if (fallbackRole === 'member') return new Set<DashboardSectionKey>(['learning']);
  if (fallbackRole === 'hr_interviewer') return new Set<DashboardSectionKey>(['hiring']);
  if (fallbackRole === 'admin' || fallbackRole === 'partner_admin') {
    return new Set<DashboardSectionKey>(['admin', 'creator']);
  }
  return new Set<DashboardSectionKey>(['creator', 'learning']);
}

export function getOrderedSections(
  highlighted: Set<DashboardSectionKey>,
): DashboardSectionKey[] {
  const baseOrder: DashboardSectionKey[] = ['learning', 'creator', 'hiring', 'admin'];
  return [
    ...baseOrder.filter((key) => highlighted.has(key)),
    ...baseOrder.filter((key) => !highlighted.has(key)),
  ];
}
