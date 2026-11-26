import { type WorkspaceRole } from '@mentrily/contracts';

export interface WorkspaceNavContext {
  organizationId?: string;
  slug: string;
  name: string;
  workspaceType: 'personal' | 'creator' | 'institution' | 'partner' | 'enterprise';
  role: WorkspaceRole;
  maxSeats: number;
  usedSeats: number | null;
  customHostname?: string;
  isPreview?: boolean;
}

export const DEFAULT_WORKSPACES: WorkspaceNavContext[] = [
  {
    slug: 'learner-home',
    name: 'Personal Learner Space',
    workspaceType: 'personal',
    role: 'member',
    maxSeats: 1,
    usedSeats: 1,
    isPreview: true,
  },
  {
    slug: 'creator-studio',
    name: 'Creator Course Studio',
    workspaceType: 'creator',
    role: 'instructor',
    maxSeats: 10,
    usedSeats: 3,
    isPreview: true,
  },
  {
    slug: 'university-alpha',
    name: 'University Alpha (Partner)',
    workspaceType: 'partner',
    role: 'partner_admin',
    maxSeats: 500,
    usedSeats: 142,
    customHostname: 'learn.university-alpha.edu',
    isPreview: true,
  },
  {
    slug: 'acme-hiring-team',
    name: 'Acme Engineering Hiring',
    workspaceType: 'enterprise',
    role: 'hr_interviewer',
    maxSeats: 100,
    usedSeats: 28,
    isPreview: true,
  },
];

export function resolveWorkspaceContext(slug: string): WorkspaceNavContext | null {
  return DEFAULT_WORKSPACES.find((w) => w.slug === slug) ?? null;
}
