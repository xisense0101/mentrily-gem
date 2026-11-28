import { notFound } from 'next/navigation';
import { MicrophoneIcon } from '@phosphor-icons/react/dist/ssr/Microphone';
import { AppShell } from '@/components/shell/AppShell';
import {
  AiHiringVoiceConsole,
  type HiringRecommendation,
  type HiringSessionSummary,
  type HiringVoiceProvider,
  type RubricScores,
} from '@/components/hiring/AiHiringVoiceConsole';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export const dynamic = 'force-dynamic';

export default async function WorkspaceHiringPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace) notFound();

  let initialSessions: HiringSessionSummary[] = [];
  if (directory.mode === 'live' && workspace.organizationId && getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase
        .from('ai_hiring_sessions')
        .select(
          'id, organization_id, candidate_name, candidate_email, role_title, room_id, voice_provider, status, rubric_scores, overall_score, recommendation, summary, created_at, completed_at',
        )
        .eq('organization_id', workspace.organizationId)
        .order('created_at', { ascending: false })
        .limit(20);

      if (Array.isArray(data)) {
        initialSessions = data.map((row) => {
          const r = row as Record<string, unknown>;
          const rawScores =
            r.rubric_scores && typeof r.rubric_scores === 'object' && !Array.isArray(r.rubric_scores)
              ? (r.rubric_scores as Partial<RubricScores>)
              : {};
          return {
            id: String(r.id),
            organizationId: String(r.organization_id),
            candidateName: String(r.candidate_name),
            candidateEmail: typeof r.candidate_email === 'string' ? r.candidate_email : null,
            roleTitle: String(r.role_title),
            roomId: String(r.room_id),
            voiceProvider: (r.voice_provider as HiringVoiceProvider) ?? 'livekit_browser_voice',
            status: (r.status as HiringSessionSummary['status']) ?? 'active',
            rubricScores: rawScores,
            overallScore: typeof r.overall_score === 'number' ? r.overall_score : null,
            recommendation: (r.recommendation as HiringRecommendation | null) ?? null,
            summary: typeof r.summary === 'string' ? r.summary : null,
            createdAt: String(r.created_at),
            completedAt: typeof r.completed_at === 'string' ? r.completed_at : null,
          };
        });
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return (
    <AppShell workspace={workspace} workspaces={directory.workspaces}>
      <div className="space-y-5">
        <div className="glass-card grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-lavender px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-primary">
              <MicrophoneIcon weight="duotone" className="size-3.5" /> AI Voice Interviews &amp; 4-Axis Rubric Scoring
            </span>
            <h1 className="mt-2.5 font-display text-3xl font-bold">{workspace.name} · Hiring &amp; Voice</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
              Conduct structured AI voice technical interviews with Web Speech turn-taking or text fallback, jump directly into LiveKit collaborative coding rooms, and generate 4-axis hiring scorecards.
            </p>
          </div>
          <EditorialIllustration name="hire" accent="primary" className="h-36 w-auto shrink-0 sm:h-40" />
        </div>

        <AiHiringVoiceConsole
          workspaceSlug={workspace.slug}
          organizationId={workspace.organizationId}
          initialSessions={initialSessions}
        />
      </div>
    </AppShell>
  );
}
