'use client';

import { useActionState } from 'react';
import { BuildingsIcon } from '@phosphor-icons/react/dist/ssr/Buildings';
import { PlusCircleIcon } from '@phosphor-icons/react/dist/ssr/PlusCircle';
import { createWorkspaceAction, type CreateWorkspaceState } from './actions';

const INITIAL_STATE: CreateWorkspaceState = {};

export function CreateWorkspaceForm() {
  const [state, action, pending] = useActionState(createWorkspaceAction, INITIAL_STATE);

  return (
    <form action={action} className="space-y-4 text-left" aria-label="Create a workspace">
      <div>
        <label htmlFor="workspace-name" className="mb-1.5 block text-xs font-semibold">
          Workspace name
        </label>
        <input
          id="workspace-name"
          name="name"
          required
          minLength={2}
          maxLength={120}
          disabled={pending}
          placeholder="e.g. Vertex Cloud Academy"
          className="min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-sm outline-none disabled:opacity-60"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="workspace-type" className="mb-1.5 block text-xs font-semibold">
            Workspace type
          </label>
          <select
            id="workspace-type"
            name="workspaceType"
            defaultValue="institution"
            disabled={pending}
            className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm outline-none disabled:opacity-60"
          >
            <option value="institution">Institution / Campus</option>
            <option value="creator">Creator Studio</option>
            <option value="enterprise">Enterprise / Hiring</option>
            <option value="partner">Partner Organization</option>
            <option value="personal">Personal Track</option>
          </select>
        </div>

        <div>
          <label htmlFor="workspace-seats" className="mb-1.5 block text-xs font-semibold">
            Seat capacity
          </label>
          <input
            id="workspace-seats"
            name="maxSeats"
            type="number"
            min={1}
            max={100000}
            defaultValue={25}
            disabled={pending}
            className="min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-sm outline-none disabled:opacity-60"
          />
        </div>
      </div>

      <div>
        <label htmlFor="workspace-slug" className="mb-1.5 block text-xs font-semibold">
          Custom URL slug <span className="font-normal text-muted-ink">(optional)</span>
        </label>
        <input
          id="workspace-slug"
          name="slug"
          maxLength={64}
          disabled={pending}
          placeholder="e.g. vertex-cloud-academy"
          className="min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-sm outline-none disabled:opacity-60"
        />
      </div>

      {state.error && (
        <p role="alert" className="rounded-xl bg-accent-peach px-3.5 py-2 text-xs font-medium text-foreground">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-sm disabled:opacity-60"
      >
        {pending ? <BuildingsIcon weight="duotone" className="size-4" /> : <PlusCircleIcon weight="duotone" className="size-4" />}
        {pending ? 'Provisioning workspace…' : 'Create workspace'}
      </button>
    </form>
  );
}
