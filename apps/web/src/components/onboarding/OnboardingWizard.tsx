'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { OnboardingProvider, useOnboarding, type OnboardingStep } from '@onboardjs/react';
import { AnimatePresence, motion } from 'motion/react';
import posthog from 'posthog-js';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowLeft';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { BookOpenTextIcon } from '@phosphor-icons/react/dist/ssr/BookOpenText';
import { BuildingsIcon } from '@phosphor-icons/react/dist/ssr/Buildings';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { GraduationCapIcon } from '@phosphor-icons/react/dist/ssr/GraduationCap';
import { MicrophoneIcon } from '@phosphor-icons/react/dist/ssr/Microphone';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import {
  ONBOARDING_STORAGE_KEY,
  type OnboardingGoal,
  type OnboardingPreferences,
} from '@/lib/onboarding';
import { saveOnboardingPreferencesAction } from '@/app/onboarding/actions';
import { toast } from 'sonner';

interface WizardContext {
  flowData: Record<string, unknown>;
  [key: string]: unknown;
}

const GOAL_OPTIONS: Array<{
  id: OnboardingGoal;
  title: string;
  desc: string;
  icon: typeof BookOpenTextIcon;
}> = [
  {
    id: 'build_courses',
    title: 'Build & Sell Courses',
    desc: 'Drag-and-drop lessons, AI course builder, and marketplace checkout.',
    icon: SparkleIcon,
  },
  {
    id: 'learn_exams',
    title: 'Take Courses & Exams',
    desc: 'Interactive coding labs, quizzes, streaks, and proctored tests.',
    icon: BookOpenTextIcon,
  },
  {
    id: 'hiring_voice',
    title: 'Run Hiring & Voice Interviews',
    desc: 'LiveKit camera/screen interviews, AI voice screening, and rubrics.',
    icon: MicrophoneIcon,
  },
  {
    id: 'manage_school',
    title: 'Manage a School or Team',
    desc: 'Seat allocation, custom domains, API keys, and plugins.',
    icon: BuildingsIcon,
  },
];

const TEAM_SIZE_OPTIONS = [
  'Just me (1)',
  'Small team (2–25)',
  'School / Bootcamp (25–250)',
  'Enterprise (250+)',
];

const HIRING_TOOL_OPTIONS = [
  'AI Voice Screening',
  'Live Coding + Camera',
  'Screen Recording Proctoring',
  'ATS Scorecard Export',
];

const LEARNING_TRACK_OPTIONS = [
  'Cybersecurity',
  'AI & Machine Learning',
  'Software Engineering',
  'Data Science',
  'Cloud & DevOps',
];

const DISCOVERY_OPTIONS = [
  'Google Search',
  'YouTube',
  'X / LinkedIn',
  'Friend or Colleague',
  'University / Bootcamp',
  'Other',
];

function WizardStepBody({
  prefs,
  setPrefs,
  defaultWorkspaceName,
  defaultWorkspaceSlug,
  saving,
  onFinish,
}: {
  prefs: OnboardingPreferences;
  setPrefs: React.Dispatch<React.SetStateAction<OnboardingPreferences>>;
  defaultWorkspaceName: string;
  defaultWorkspaceSlug: string | null;
  saving: boolean;
  onFinish: (finalPrefs: OnboardingPreferences) => Promise<void>;
}) {
  const { currentStep, next, previous, state } = useOnboarding<WizardContext>();
  const stepId = currentStep?.id ?? 'goals';

  const toggleGoal = (goal: OnboardingGoal) => {
    setPrefs((prev) => {
      const exists = prev.goals.includes(goal);
      const nextGoals = exists
        ? prev.goals.filter((g) => g !== goal)
        : [...prev.goals, goal];
      return { ...prev, goals: nextGoals };
    });
  };

  const toggleMultiField = (field: 'hiringTools' | 'learningTracks', value: string) => {
    setPrefs((prev) => {
      const current = prev[field] ?? [];
      const nextList = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      return { ...prev, [field]: nextList };
    });
  };

  const canProceed = (() => {
    if (stepId === 'goals') return prefs.goals.length > 0;
    if (stepId === 'team_size') return Boolean(prefs.teamSize);
    if (stepId === 'hiring_tools') return (prefs.hiringTools?.length ?? 0) > 0;
    if (stepId === 'learning_tracks') return (prefs.learningTracks?.length ?? 0) > 0;
    if (stepId === 'discovery') return Boolean(prefs.discoverySource);
    return true;
  })();

  const handleNext = async () => {
    if (!canProceed) {
      toast.error('Please pick at least one option to continue.');
      return;
    }
    if (stepId === 'workspace_setup') {
      await onFinish({
        ...prefs,
        workspaceName: prefs.workspaceName?.trim() || defaultWorkspaceName,
        completedAt: new Date().toISOString(),
      });
      return;
    }
    await next({
      goals: prefs.goals,
      teamSize: prefs.teamSize,
      hiringTools: prefs.hiringTools,
      learningTracks: prefs.learningTracks,
      discoverySource: prefs.discoverySource,
    });
  };

  const stepNumber = Math.max(1, (state?.completedSteps ?? 0) + 1);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="mb-6 flex items-center justify-between gap-4">
        <Link href={defaultWorkspaceSlug ? `/w/${defaultWorkspaceSlug}` : '/'} className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <GraduationCapIcon weight="duotone" className="size-5" />
          </span>
          <span className="font-display text-xl font-bold tracking-tight">
            mentrily<span className="text-accent-warm">.</span>
          </span>
        </Link>

        <div className="flex items-center gap-3">
          <span className="rounded-full bg-accent-lavender px-3 py-1 text-xs font-bold text-primary">
            Step {stepNumber}
          </span>
          <Link
            href={defaultWorkspaceSlug ? `/w/${defaultWorkspaceSlug}` : '/account'}
            className="text-xs font-bold text-muted-ink hover:text-foreground"
          >
            Skip for now →
          </Link>
        </div>
      </div>

      <div className="glass-card overflow-hidden p-6 sm:p-8">
        <AnimatePresence mode="wait">
          <motion.div
            key={stepId}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.18 }}
            className="space-y-6"
          >
            {stepId === 'goals' && (
              <>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <span className="rounded-full bg-accent-peach px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-warm">
                      Multi-select
                    </span>
                    <h1 className="mt-2 font-display text-2xl font-bold text-foreground sm:text-3xl">
                      What do you want to use Mentrily for?
                    </h1>
                    <p className="mt-1 text-xs text-muted-ink">
                      Pick all that apply — we&apos;ll highlight these tools first while keeping everything else accessible.
                    </p>
                  </div>
                  <EditorialIllustration name="learning" className="hidden h-24 w-auto shrink-0 sm:block" />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {GOAL_OPTIONS.map(({ id, title, desc, icon: Icon }) => {
                    const selected = prefs.goals.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => toggleGoal(id)}
                        aria-pressed={selected}
                        className={`flex items-start gap-3.5 rounded-2xl border p-4 text-left transition ${
                          selected
                            ? 'border-primary bg-accent-lavender/55 shadow-sm ring-1 ring-primary/30'
                            : 'border-border bg-surface hover:border-primary/40 hover:bg-surface-muted/50'
                        }`}
                      >
                        <span
                          className={`grid size-10 shrink-0 place-items-center rounded-xl ${
                            selected ? 'bg-primary text-white' : 'bg-surface-muted text-primary'
                          }`}
                        >
                          <Icon weight="duotone" className="size-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-sm font-bold text-foreground">{title}</span>
                            {selected && <CheckCircleIcon weight="fill" className="size-4 shrink-0 text-primary" />}
                          </div>
                          <p className="mt-1 text-xs text-muted-ink">{desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {stepId === 'team_size' && (
              <>
                <div>
                  <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                    Single choice
                  </span>
                  <h2 className="mt-2 font-display text-2xl font-bold text-foreground">
                    How big is your team or learner group?
                  </h2>
                  <p className="mt-1 text-xs text-muted-ink">
                    Helps us size your workspace seat recommendations and collaboration tools.
                  </p>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {TEAM_SIZE_OPTIONS.map((opt) => {
                    const selected = prefs.teamSize === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setPrefs((p) => ({ ...p, teamSize: opt }))}
                        className={`flex items-center justify-between rounded-xl border px-4 py-3.5 text-left text-sm font-bold transition ${
                          selected
                            ? 'border-primary bg-accent-lavender/60 text-primary'
                            : 'border-border bg-surface text-foreground hover:border-primary/40'
                        }`}
                      >
                        <span>{opt}</span>
                        {selected && <CheckCircleIcon weight="fill" className="size-4 text-primary" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {stepId === 'hiring_tools' && (
              <>
                <div>
                  <span className="rounded-full bg-accent-peach px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-warm">
                    Multi-select
                  </span>
                  <h2 className="mt-2 font-display text-2xl font-bold text-foreground">
                    Which interview features do you want ready?
                  </h2>
                  <p className="mt-1 text-xs text-muted-ink">
                    We&apos;ll pre-configure these defaults for your Hiring &amp; Voice exams.
                  </p>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {HIRING_TOOL_OPTIONS.map((opt) => {
                    const selected = (prefs.hiringTools ?? []).includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => toggleMultiField('hiringTools', opt)}
                        className={`flex items-center justify-between rounded-xl border px-4 py-3.5 text-left text-sm font-bold transition ${
                          selected
                            ? 'border-primary bg-accent-lavender/60 text-primary'
                            : 'border-border bg-surface text-foreground hover:border-primary/40'
                        }`}
                      >
                        <span>{opt}</span>
                        {selected && <CheckCircleIcon weight="fill" className="size-4 text-primary" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {stepId === 'learning_tracks' && (
              <>
                <div>
                  <span className="rounded-full bg-accent-peach px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-warm">
                    Multi-select
                  </span>
                  <h2 className="mt-2 font-display text-2xl font-bold text-foreground">
                    Which subjects do you want to practice?
                  </h2>
                  <p className="mt-1 text-xs text-muted-ink">
                    Used to highlight matching courses and practice exams on your dashboard.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {LEARNING_TRACK_OPTIONS.map((track) => {
                    const selected = (prefs.learningTracks ?? []).includes(track);
                    return (
                      <button
                        key={track}
                        type="button"
                        onClick={() => toggleMultiField('learningTracks', track)}
                        className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold transition ${
                          selected
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-surface text-foreground hover:border-primary/40'
                        }`}
                      >
                        <span>{track}</span>
                        {selected && <CheckCircleIcon weight="fill" className="size-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {stepId === 'discovery' && (
              <>
                <div>
                  <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                    Single choice
                  </span>
                  <h2 className="mt-2 font-display text-2xl font-bold text-foreground">
                    Where did you find Mentrily?
                  </h2>
                  <p className="mt-1 text-xs text-muted-ink">
                    Quick attribution question so we know which channels are most helpful.
                  </p>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {DISCOVERY_OPTIONS.map((source) => {
                    const selected = prefs.discoverySource === source;
                    return (
                      <button
                        key={source}
                        type="button"
                        onClick={() => setPrefs((p) => ({ ...p, discoverySource: source }))}
                        className={`flex items-center justify-between rounded-xl border px-3.5 py-3 text-left text-xs font-bold transition ${
                          selected
                            ? 'border-primary bg-accent-lavender/60 text-primary'
                            : 'border-border bg-surface text-foreground hover:border-primary/40'
                        }`}
                      >
                        <span>{source}</span>
                        {selected && <CheckCircleIcon weight="fill" className="size-3.5 text-primary" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {stepId === 'workspace_setup' && (
              <>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <span className="rounded-full bg-accent-sage px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-foreground">
                      Final Step
                    </span>
                    <h2 className="mt-2 font-display text-2xl font-bold text-foreground">
                      Ready to tailor your dashboard
                    </h2>
                    <p className="mt-1 text-xs text-muted-ink">
                      Confirm your workspace label. Your prioritized tools will appear at the top while all other features stay available.
                    </p>
                  </div>
                  <EditorialIllustration name="collaboration" className="hidden h-24 w-auto shrink-0 sm:block" />
                </div>

                <div>
                  <label htmlFor="onboarding-ws-name" className="block text-xs font-bold text-foreground">
                    Workspace label
                  </label>
                  <input
                    id="onboarding-ws-name"
                    type="text"
                    value={prefs.workspaceName ?? defaultWorkspaceName}
                    onChange={(e) => setPrefs((p) => ({ ...p, workspaceName: e.target.value }))}
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm font-medium outline-none focus:border-primary"
                  />
                </div>
              </>
            )}
          </motion.div>
        </AnimatePresence>

        <div className="mt-8 flex items-center justify-between border-t border-border/70 pt-5">
          <button
            type="button"
            disabled={stepId === 'goals' || saving}
            onClick={() => void previous()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground hover:bg-surface-muted disabled:opacity-40"
          >
            <ArrowLeftIcon weight="bold" className="size-3.5" />
            Back
          </button>

          <button
            type="button"
            disabled={!canProceed || saving}
            onClick={() => void handleNext()}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-95 disabled:opacity-50"
          >
            <span>
              {saving
                ? 'Saving preferences...'
                : stepId === 'workspace_setup'
                  ? 'Finish & Open Dashboard'
                  : 'Continue'}
            </span>
            <ArrowRightIcon weight="bold" className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function OnboardingWizard({
  initialPrefs,
  defaultWorkspaceName,
  defaultWorkspaceSlug,
}: {
  initialPrefs: OnboardingPreferences | null;
  defaultWorkspaceName: string;
  defaultWorkspaceSlug: string | null;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState<OnboardingPreferences>(
    initialPrefs ?? {
      goals: ['build_courses'],
      hiringTools: ['Live Coding + Camera'],
      learningTracks: ['Cybersecurity'],
      workspaceName: defaultWorkspaceName,
    },
  );

  const steps = useMemo<OnboardingStep<WizardContext>[]>(
    () => [
      { id: 'goals', nextStep: 'team_size' },
      {
        id: 'team_size',
        condition: (ctx) => {
          const goals = (ctx.flowData.goals as OnboardingGoal[] | undefined) ?? [];
          return goals.includes('build_courses') || goals.includes('manage_school');
        },
        nextStep: 'hiring_tools',
      },
      {
        id: 'hiring_tools',
        condition: (ctx) => {
          const goals = (ctx.flowData.goals as OnboardingGoal[] | undefined) ?? [];
          return goals.includes('hiring_voice');
        },
        nextStep: 'learning_tracks',
      },
      {
        id: 'learning_tracks',
        condition: (ctx) => {
          const goals = (ctx.flowData.goals as OnboardingGoal[] | undefined) ?? [];
          return goals.includes('learn_exams');
        },
        nextStep: 'discovery',
      },
      { id: 'discovery', nextStep: 'workspace_setup' },
      { id: 'workspace_setup', nextStep: null },
    ],
    [],
  );

  const handleFinish = async (finalPrefs: OnboardingPreferences) => {
    setSaving(true);
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(finalPrefs));
    } catch {
      // Ignore storage errors
    }
    try {
      posthog.capture('onboarding_completed', {
        goals: finalPrefs.goals,
        discoverySource: finalPrefs.discoverySource,
        teamSize: finalPrefs.teamSize,
      });
    } catch {
      // Ignore analytics errors
    }

    const res = await saveOnboardingPreferencesAction(finalPrefs, defaultWorkspaceSlug);
    setSaving(false);
    if (!res.ok && res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Preferences saved! Your dashboard is now tailored.');
    router.push(res.redirectTo);
  };

  return (
    <OnboardingProvider<WizardContext>
      steps={steps}
      initialContext={{
        flowData: {
          goals: prefs.goals,
          teamSize: prefs.teamSize,
          hiringTools: prefs.hiringTools,
          learningTracks: prefs.learningTracks,
          discoverySource: prefs.discoverySource,
        },
      }}
    >
      <WizardStepBody
        prefs={prefs}
        setPrefs={setPrefs}
        defaultWorkspaceName={defaultWorkspaceName}
        defaultWorkspaceSlug={defaultWorkspaceSlug}
        saving={saving}
        onFinish={handleFinish}
      />
    </OnboardingProvider>
  );
}
