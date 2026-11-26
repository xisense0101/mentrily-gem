'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';

export interface CreateWorkspaceState {
  error?: string;
}

const VALID_WORKSPACE_TYPES = new Set([
  'personal',
  'creator',
  'institution',
  'partner',
  'enterprise',
]);

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

export async function createWorkspaceAction(
  _previous: CreateWorkspaceState,
  formData: FormData,
): Promise<CreateWorkspaceState> {
  if (!getSupabaseConfig()) {
    return { error: 'Workspace creation requires configured Supabase authentication.' };
  }

  const rawName = formData.get('name');
  const rawSlug = formData.get('slug');
  const rawType = formData.get('workspaceType');
  const rawSeats = formData.get('maxSeats');

  const name = typeof rawName === 'string' ? rawName.trim() : '';
  const slug = typeof rawSlug === 'string' ? rawSlug.trim().toLowerCase() : '';
  const workspaceType = typeof rawType === 'string' && VALID_WORKSPACE_TYPES.has(rawType)
    ? rawType
    : 'institution';
  const parsedSeats = typeof rawSeats === 'string' && rawSeats.trim() !== ''
    ? Number.parseInt(rawSeats, 10)
    : 25;

  if (name.length < 2 || name.length > 120) {
    return { error: 'Workspace name must contain between 2 and 120 characters.' };
  }
  if (slug !== '' && !SLUG_PATTERN.test(slug)) {
    return { error: 'Workspace slug must use 3-64 lowercase letters, numbers, or hyphens.' };
  }
  if (!Number.isSafeInteger(parsedSeats) || parsedSeats < 1 || parsedSeats > 100000) {
    return { error: 'Seat capacity must be between 1 and 100,000.' };
  }

  let createdSlug: string | null = null;
  let errorMessage: string | null = null;

  try {
    const supabase = await createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return { error: 'Sign in again to create a workspace.' };
    }

    const { data: orgId, error: rpcError } = await supabase.rpc('create_organization', {
      p_name: name,
      p_slug: slug || null,
      p_workspace_type: workspaceType,
      p_max_seats: parsedSeats,
    });

    if (rpcError) {
      errorMessage = rpcError.code === '23505'
        ? 'That workspace URL slug is already taken. Try a different slug.'
        : 'Unable to create workspace right now. Please try again.';
    } else if (typeof orgId !== 'string') {
      errorMessage = 'Workspace created, but could not load its identifier.';
    } else {
      const { data: orgRow, error: readError } = await supabase
        .from('organizations')
        .select('slug')
        .eq('id', orgId)
        .single();
      if (readError || !orgRow || typeof orgRow.slug !== 'string') {
        errorMessage = 'Workspace created. Return to account directory to open it.';
      } else {
        createdSlug = orgRow.slug;
      }
    }
  } catch {
    errorMessage = 'Workspace creation failed. Please try again.';
  }

  if (errorMessage) {
    return { error: errorMessage };
  }

  revalidatePath('/account');
  if (createdSlug) {
    redirect(`/w/${createdSlug}`);
  }
  redirect('/account');
}
