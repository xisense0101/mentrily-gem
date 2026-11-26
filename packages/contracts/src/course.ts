import { z } from 'zod';

export const CourseCategorySchema = z.enum([
  'general',
  'software',
  'cybersecurity',
  'ai_ml',
  'data_science',
  'cloud_devops',
]);

export const CourseVisibilitySchema = z.enum(['organization', 'marketplace', 'unlisted']);

export const UnitKindSchema = z.enum([
  'TEXT',
  'VIDEO',
  'CODE',
  'NOTEBOOK',
  'CYBER_LAB',
  'AI_LAB',
  'WHITEBOARD',
  'LIVE_SESSION',
  'QUIZ',
]);
export type UnitKind = z.infer<typeof UnitKindSchema>;

export const ExecutionProviderTargetSchema = z.enum([
  'none',
  'onlinecompiler',
  'judge0',
  'piston',
  'jupyterlite',
  'webcontainer',
  'e2b',
  'modal',
  'kata',
]);
export type ExecutionProviderTarget = z.infer<typeof ExecutionProviderTargetSchema>;

export const CourseBlueprintUnitSchema = z.object({
  title: z.string().trim().min(1).max(160),
  kind: UnitKindSchema,
  objective: z.string().trim().min(1).max(400),
  estimatedMinutes: z.number().int().min(1).max(180),
  recommendedRuntime: ExecutionProviderTargetSchema,
});

export const CourseBlueprintModuleSchema = z.object({
  title: z.string().trim().min(1).max(160),
  summary: z.string().trim().min(1).max(600),
  units: z.array(CourseBlueprintUnitSchema).min(1).max(12),
});

export const CourseBlueprintSchema = z.object({
  title: z.string().trim().min(1).max(160),
  category: CourseCategorySchema,
  targetAudience: z.string().trim().min(1).max(200),
  pedagogicalStyle: z.enum(['micro_learning', 'deep_bootcamp', 'socratic_workshop']),
  modules: z.array(CourseBlueprintModuleSchema).min(1).max(10),
});
export type CourseBlueprint = z.infer<typeof CourseBlueprintSchema>;

export const GenerateCourseBlueprintInputSchema = z.object({
  topic: z.string().trim().min(2).max(240),
  category: CourseCategorySchema.default('software'),
  targetAudience: z.string().trim().min(2).max(120).default('Intermediate builders'),
  pedagogicalStyle: z.enum(['micro_learning', 'deep_bootcamp', 'socratic_workshop']).default('deep_bootcamp'),
  moduleCount: z.number().int().min(2).max(6).default(4),
});
export type GenerateCourseBlueprintInput = z.infer<typeof GenerateCourseBlueprintInputSchema>;

export const GenerateModuleLessonInputSchema = z.object({
  topic: z.string().trim().min(2).max(240),
  category: CourseCategorySchema.default('software'),
  moduleTitle: z.string().trim().min(2).max(160),
  moduleSummary: z.string().trim().min(2).max(600),
});
export type GenerateModuleLessonInput = z.infer<typeof GenerateModuleLessonInputSchema>;

export const LessonContentDraftSchema = z.object({
  html: z.string().min(10).max(20000),
  quizQuestion: z.string().min(5).max(400),
  quizChoices: z.array(z.string().min(1).max(200)).min(2).max(5),
  correctChoiceIndex: z.number().int().min(0).max(4),
  starterCode: z.string().min(1).max(10000),
  language: z.string().min(1).max(40),
});
export type LessonContentDraft = z.infer<typeof LessonContentDraftSchema>;
