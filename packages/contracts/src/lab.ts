import { z } from 'zod';

export const LabRuntimeSchema = z.enum([
  'jupyterlite',
  'webcontainer',
  'e2b',
  'modal',
  'kata',
]);
export type LabRuntime = z.infer<typeof LabRuntimeSchema>;

export const LabCapabilityRequirementsSchema = z.object({
  track: z.enum(['frontend_node', 'data_notebook', 'cyber_single_vm', 'ai_gpu', 'cyber_range']),
  requiresGpu: z.boolean().default(false),
  requiresRawSockets: z.boolean().default(false),
  requiresMultiNodeNetwork: z.boolean().default(false),
});
export type LabCapabilityRequirements = z.infer<typeof LabCapabilityRequirementsSchema>;

export const LaunchLabSessionSchema = z.object({
  organizationId: z.string().uuid(),
  unitId: z.string().uuid(),
  requirements: LabCapabilityRequirementsSchema,
  preferredRuntime: LabRuntimeSchema.optional(),
});

/** Selects the lowest-cost compliant sandbox engine per lab workload. */
export function selectOptimalLabRuntime(req: LabCapabilityRequirements): LabRuntime {
  if (req.requiresMultiNodeNetwork || req.track === 'cyber_range') {
    return 'kata';
  }
  if (req.requiresGpu || req.track === 'ai_gpu') {
    return 'modal';
  }
  if (req.requiresRawSockets || req.track === 'cyber_single_vm') {
    return 'e2b';
  }
  if (req.track === 'data_notebook') {
    return 'jupyterlite';
  }
  return 'webcontainer';
}
