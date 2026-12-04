// Multi-account support — a login can belong to more than one account
// (Tim owns the FC Group account and is also a member of Joan Rogers'
// account). The ACTIVE account is the one the dashboard shows and the
// one session-auth API routes act on.
//
// Resolution order (pickActiveMembership):
//   1. The stored preference — localStorage on the client, the
//      'fc_active_account_id' cookie on the server — when the user is
//      still a member of that account.
//   2. The account the user owns (accounts.owner_user_id = userId).
//   3. The first membership (oldest account_users row first).
//
// The client helpers persist the resolved id to BOTH localStorage and
// the cookie, so server routes reading the cookie act on the same
// account the user is looking at. Before this helper existed, every
// page resolved the account with account_users .single(), which
// errors as soon as a user has two memberships.

import type { SupabaseClient } from '@supabase/supabase-js';

export const ACTIVE_ACCOUNT_STORAGE_KEY = 'fc_active_account_id';
export const ACTIVE_ACCOUNT_COOKIE = 'fc_active_account_id';

export interface AccountMembership {
  account_id: string;
  role: string;
  account_name: string | null;
  account_owner_user_id: string | null;
}

// All of the user's memberships, oldest first, with each account's
// display name and owner attached. Two queries on purpose: if the
// accounts lookup ever fails, the memberships still resolve (names
// and the owned-account preference degrade, nothing breaks).
export async function getMemberships(
  supabase: SupabaseClient,
  userId: string
): Promise<AccountMembership[]> {
  const { data: rows } = await supabase
    .from('account_users')
    .select('account_id, role, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  const memberships: AccountMembership[] = (rows || []).map((r: any) => ({
    account_id: r.account_id as string,
    role: (r.role as string) || '',
    account_name: null,
    account_owner_user_id: null,
  }));

  if (memberships.length > 0) {
    const ids = memberships.map((m) => m.account_id);
    const { data: accounts } = await supabase
      .from('accounts')
      .select('id, name, owner_user_id')
      .in('id', ids);
    const byId = new Map<string, any>();
    (accounts || []).forEach((a: any) => byId.set(a.id, a));
    memberships.forEach((m) => {
      const account = byId.get(m.account_id);
      if (account) {
        m.account_name = account.name || null;
        m.account_owner_user_id = account.owner_user_id || null;
      }
    });
  }

  return memberships;
}

// Pure pick, shared by client and server: the preferred id wins when
// it is one of the user's memberships; otherwise the owned account;
// otherwise the first membership. Null when there are no memberships.
export function pickActiveMembership(
  memberships: AccountMembership[],
  userId: string,
  preferredId?: string | null
): AccountMembership | null {
  if (!memberships || memberships.length === 0) return null;
  if (preferredId) {
    const preferred = memberships.find((m) => m.account_id === preferredId);
    if (preferred) return preferred;
  }
  const owned = memberships.find((m) => m.account_owner_user_id === userId);
  if (owned) return owned;
  return memberships[0];
}

function readStoredAccountId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_ACCOUNT_STORAGE_KEY);
  } catch {
    return null;
  }
}

// Persist the active account: localStorage for the client, cookie for
// the server. Called by the switcher and whenever the client resolves
// the active account, so the two never drift apart.
export function setActiveAccountId(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_ACCOUNT_STORAGE_KEY, id);
  } catch {
    // Storage unavailable (private mode etc.) — the cookie still carries it.
  }
  try {
    document.cookie = `${ACTIVE_ACCOUNT_COOKIE}=${encodeURIComponent(
      id
    )}; path=/; SameSite=Lax`;
  } catch {
    // Non-browser context — nothing to mirror to.
  }
}

// Client: the active account id for this user, resolved from the
// stored preference and mirrored back to localStorage + cookie.
export function getActiveAccount(
  memberships: AccountMembership[],
  userId: string
): string | null {
  const active = pickActiveMembership(
    memberships,
    userId,
    readStoredAccountId()
  );
  if (active) {
    setActiveAccountId(active.account_id);
    return active.account_id;
  }
  return null;
}

// Client convenience: fetch memberships and return the active one
// ({ account_id, role, ... }) or null — the drop-in replacement for
// the old account_users .single() lookups.
export async function getActiveMembership(
  supabase: SupabaseClient,
  userId: string
): Promise<AccountMembership | null> {
  if (!userId) return null;
  const memberships = await getMemberships(supabase, userId);
  const activeId = getActiveAccount(memberships, userId);
  if (!activeId) return null;
  return memberships.find((m) => m.account_id === activeId) || null;
}

// Server: same resolution, with the preferred id supplied by the
// caller (the 'fc_active_account_id' cookie from next/headers).
export async function resolveActiveMembership(
  supabase: SupabaseClient,
  userId: string,
  preferredId?: string | null
): Promise<AccountMembership | null> {
  if (!userId) return null;
  const memberships = await getMemberships(supabase, userId);
  return pickActiveMembership(memberships, userId, preferredId);
}
