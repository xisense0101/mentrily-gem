'use client';

import { useActionState, useEffect, useRef } from 'react';
import { createCourseDraftAction, type DraftActionState } from './actions';

const INITIAL_STATE: DraftActionState = {};

export function CreateCourseDraftForm({ workspaceSlug }: { workspaceSlug: string }) {
  const [state, action, pending] = useActionState(createCourseDraftAction, INITIAL_STATE);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.createdId) formRef.current?.reset();
  }, [state.createdId]);

  return (
    <form ref={formRef} action={action} className="space-y-4" aria-label="Create a course draft">
      <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
      <div>
        <label htmlFor="course-title" className="mb-1.5 block text-sm font-semibold">Course title</label>
        <input id="course-title" name="title" required maxLength={160} disabled={pending}
          placeholder="e.g. Practical cloud security"
          className="min-h-12 w-full rounded-xl border border-border bg-surface px-3.5 text-sm outline-none disabled:opacity-60" />
      </div>
      <div>
        <label htmlFor="course-description" className="mb-1.5 block text-sm font-semibold">What will learners achieve?</label>
        <textarea id="course-description" name="description" rows={3} maxLength={4000} disabled={pending}
          placeholder="A short outcome learners can understand"
          className="w-full resize-y rounded-xl border border-border bg-surface px-3.5 py-3 text-sm outline-none disabled:opacity-60" />
      </div>
      <div>
        <label htmlFor="course-category" className="mb-1.5 block text-sm font-semibold">Category</label>
        <select id="course-category" name="category" defaultValue="general" disabled={pending}
          className="min-h-12 w-full rounded-xl border border-border bg-surface px-3.5 text-sm outline-none disabled:opacity-60">
          <option value="general">General</option>
          <option value="software">Software</option>
          <option value="cybersecurity">Cybersecurity</option>
          <option value="ai_ml">AI and machine learning</option>
          <option value="data_science">Data science</option>
          <option value="cloud_devops">Cloud and DevOps</option>
        </select>
      </div>
      {state.error && <p role="alert" className="rounded-xl bg-accent-peach px-3 py-2 text-sm">{state.error}</p>}
      {state.success && <p role="status" className="rounded-xl bg-accent-sage px-3 py-2 text-sm">{state.success}</p>}
      <button type="submit" disabled={pending}
        className="min-h-12 w-full rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-60">
        {pending ? 'Creating draft…' : 'Create course draft'}
      </button>
    </form>
  );
}
