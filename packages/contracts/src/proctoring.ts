import { z } from 'zod';

export const ProctoringTierSchema = z.enum([
  'BASIC_EVENT_MONITORING',
  'AI_PROCTORED',
  'RESERVED_LIVE_MONITORING',
]);
export type ProctoringTier = z.infer<typeof ProctoringTierSchema>;

export const ProctoringSignalSourceSchema = z.enum([
  'SKILIQ_SDK',
  'MEDIAPIPE_VISION',
  'SILERO_VAD',
  'SEB_JS_API',
  'ELECTRON_IPC',
  'CLIPBOARD_GUARD',
]);

export const ProctoringEventTypeSchema = z.enum([
  'EXIT_FULLSCREEN',
  'TAB_SWITCH',
  'MOUSE_LEAVE',
  'EXTERNAL_DEVICE',
  'NETWORK_TIMEOUT',
  'DURATION_TIMEOUT',
  'NO_FACE',
  'MULTIPLE_FACES',
  'HEAD_TURN',
  'PHONE_DETECTED',
  'SPEECH_DETECTED',
  'VM_DETECTED',
  'COPY_ATTEMPTED',
  'PASTE_ATTEMPTED',
]);

export const RecordProctoringEventSchema = z.object({
  sessionId: z.string().uuid(),
  signalSource: ProctoringSignalSourceSchema,
  eventType: ProctoringEventTypeSchema,
  severity: z.enum(['info', 'warning', 'critical']).default('warning'),
  artifactR2Key: z.string().max(512).optional(),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
});
export type RecordProctoringEvent = z.infer<typeof RecordProctoringEventSchema>;
