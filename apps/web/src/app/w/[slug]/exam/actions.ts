'use server';

import {
  ProctoringEventTypeSchema,
  ProctoringSignalSourceSchema,
  ProctoringTierSchema,
} from '@mentrily/contracts';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export interface StartProctoringResult {
  error?: string;
  sessionId?: string;
  assessmentId?: string;
  maxWarnings?: number;
}

export interface RecordPostgresSignalResult {
  error?: string;
  warningCount?: number;
}

export async function startLiveProctoringSessionAction(input: {
  workspaceSlug: string;
  title: string;
  tier: string;
  codeProvider: string;
}): Promise<StartProctoringResult> {
  if (!getSupabaseConfig()) {
    return { error: 'Live proctoring sessions require configured Supabase.' };
  }
  const tierParsed = ProctoringTierSchema.safeParse(input.tier);
  if (!tierParsed.success || !input.title.trim()) {
    return { error: 'Invalid assessment title or proctoring tier.' };
  }

  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, input.workspaceSlug) : null;
  if (!workspace?.organizationId) {
    return { error: 'Sign in cleanly as a workspace member to start a live session.' };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('start_proctoring_session', {
    p_organization_id: workspace.organizationId,
    p_title: input.title.trim(),
    p_proctoring_tier: tierParsed.data,
    p_code_provider: ['onlinecompiler', 'judge0', 'piston', 'fixture'].includes(input.codeProvider)
      ? input.codeProvider
      : 'onlinecompiler',
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    return { error: 'Could not initialize Postgres proctoring session.' };
  }

  const row = data[0] as Record<string, unknown>;
  return {
    sessionId: typeof row.session_id === 'string' ? row.session_id : undefined,
    assessmentId: typeof row.assessment_id === 'string' ? row.assessment_id : undefined,
    maxWarnings: typeof row.max_warnings === 'number' ? row.max_warnings : 5,
  };
}

export async function recordPostgresProctoringEventAction(input: {
  workspaceSlug: string;
  sessionId: string;
  signalSource: string;
  eventType: string;
  severity: 'info' | 'warning' | 'critical';
  metadata?: Record<string, unknown>;
}): Promise<RecordPostgresSignalResult> {
  if (!getSupabaseConfig()) {
    return { error: 'Supabase not configured.' };
  }
  const srcParsed = ProctoringSignalSourceSchema.safeParse(input.signalSource);
  const evtParsed = ProctoringEventTypeSchema.safeParse(input.eventType);
  if (!srcParsed.success || !evtParsed.success || !/^[0-9a-f-]{36}$/i.test(input.sessionId)) {
    return { error: 'Invalid signal payload.' };
  }

  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, input.workspaceSlug) : null;
  if (!workspace?.organizationId) {
    return { error: 'Workspace authentication required.' };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('record_proctoring_event', {
    p_session_id: input.sessionId,
    p_signal_source: srcParsed.data,
    p_event_type: evtParsed.data,
    p_severity: input.severity,
    p_metadata: input.metadata ?? {},
  });

  if (error || typeof data !== 'number') {
    return { error: error?.message ?? 'Policy rejected signal.' };
  }
  return { warningCount: data };
}
