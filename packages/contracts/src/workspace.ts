import { z } from 'zod';

export const WorkspaceTypeSchema = z.enum([
  'personal',
  'creator',
  'institution',
  'partner',
  'enterprise',
]);
export type WorkspaceType = z.infer<typeof WorkspaceTypeSchema>;

export const WorkspaceRoleSchema = z.enum([
  'owner',
  'partner_admin',
  'admin',
  'instructor',
  'proctor',
  'hr_interviewer',
  'member',
]);
export type WorkspaceRole = z.infer<typeof WorkspaceRoleSchema>;

export const CreateOrganizationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/)
    .optional(),
  workspaceType: WorkspaceTypeSchema.default('institution'),
  maxSeats: z.number().int().min(1).max(100000).default(25),
});

export const AllocateSeatSchema = z.object({
  organizationId: z.string().uuid(),
  targetUserId: z.string().uuid(),
  role: WorkspaceRoleSchema.exclude(['owner']).default('member'),
});
