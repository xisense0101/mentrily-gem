'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export interface AllocateSeatResult {
  error?: string;
  success?: string;
}

const ASSIGNABLE_ROLES = new Set(['admin', 'instructor', 'proctor', 'hr_interviewer', 'member']);

export async function allocateSeatAction(input: {
  workspaceSlug: string;
  email: string;
  role: string;
}): Promise<AllocateSeatResult> {
  if (!getSupabaseConfig()) {
    return { error: 'Workspace seat allocation requires configured Supabase.' };
  }
  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail.includes('@') || !ASSIGNABLE_ROLES.has(input.role)) {
    return { error: 'Provide a valid user email and assignable workspace role.' };
  }

  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, input.workspaceSlug) : null;
  if (!workspace?.organizationId || !canAccessWorkspaceArea(workspace, 'admin')) {
    return { error: 'Only workspace owners or admins can allocate seats.' };
  }

  const url = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    return { error: 'Server directory lookup key is unavailable.' };
  }

  try {
    const adminClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: usersData, error: listErr } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 200 });
    if (listErr) {
      return { error: 'Unable to look up registered account directory.' };
    }
    const targetUser = usersData.users.find((u) => u.email?.toLowerCase() === cleanEmail);
    if (!targetUser) {
      return { error: `No registered Mentrily user found for ${cleanEmail}. Ask them to create an account first.` };
    }

    const supabase = await createSupabaseServerClient();
    const { error: rpcError } = await supabase.rpc('allocate_organization_seat', {
      p_organization_id: workspace.organizationId,
      p_target_user_id: targetUser.id,
      p_role: input.role,
    });

    if (rpcError) {
      return { error: rpcError.message || 'Seat limit reached or insufficient role permission.' };
    }

    revalidatePath(`/w/${input.workspaceSlug}/admin`);
    return { success: `Assigned ${cleanEmail} as ${input.role}.` };
  } catch {
    return { error: 'Seat allocation failed. Please try again.' };
  }
}
