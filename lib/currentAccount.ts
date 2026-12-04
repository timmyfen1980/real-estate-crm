// Multi-account support — a login can belong to more than one account,
// and the platform admin can additionally step into ANY account without
// holding a membership in it (Tim owns the platform's home account; he
// is NOT a member of Joan Rogers' account, he enters it as admin). The
// ACTIVE account is the one the dashboard shows and the one
// session-auth API routes act on.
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

// The platform's home account. Its owner is the platform admin: the
// switcher offers them every account on the platform, and their stored
// preference may name an account they hold no membership in — the
// resolver synthesizes an owner membership for it. Everyone else only
// ever sees the accounts they belong to. (Same FC account id the
// offers / training / contractor-hours modules pin to.)
export const PLATFORM_ACCOUNT_ID = 'a540905b-7cd7-4dd6-bba0-162c07978bd6';

export async function isPlatformAdmin(
  supabase: SupabaseClient,
  userId: string
): Promise<boolean> {
  if (!userId) return false;
  const { data } = await supabase
    .from('accounts')
    .select('owner_user_id')
    .eq('id', PLATFORM_ACCOUNT_ID)
    .maybeSingle();
  return !!data && (data as any).owner_user_id === userId;
}

async function getAccountRow(
  supabase: SupabaseClient,
  accountId: string
): Promise<{ id: string; name: string | null; owner_user_id: string | null } | null> {
  const { data } = await supabase
    .from('accounts')
    .select('id, name, owner_user_id')
    .eq('id', accountId)
    .maybeSingle();
  if (!data) return null;
  return {
    id: (data as any).id as string,
    name: ((data as any).name as string) || null,
    owner_user_id: ((data as any).owner_user_id as string) || null,
  };
}

function synthesizeAdminMembership(account: {
  id: string;
  name: string | null;
  owner_user_id: string | null;
}): AccountMembership {
  return {
    account_id: account.id,
    role: 'owner',
    account_name: account.name,
    account_owner_user_id: account.owner_user_id,
  };
}

// Shared resolution behind getActiveMembership / resolveActiveMembership:
// the normal pick first; when the stored preference names an account the
// user is NOT a member of, a platform admin still lands there (synthesized
// owner membership). A non-admin's foreign preference is ignored.
async function resolveWithAdmin(
  supabase: SupabaseClient,
  userId: string,
  preferredId?: string | null
): Promise<AccountMembership | null> {
  const memberships = await getMemberships(supabase, userId);
  const picked = pickActiveMembership(memberships, userId, preferredId);
  if (!preferredId || (picked && picked.account_id === preferredId)) {
    return picked;
  }
  if (await isPlatformAdmin(supabase, userId)) {
    const account = await getAccountRow(supabase, preferredId);
    if (account) return synthesizeAdminMembership(account);
  }
  return picked;
}

// The accounts the switcher offers this user: their memberships — or,
// for the platform admin, EVERY account (their own role where they hold
// a membership, owner elsewhere).
export async function getSwitchableAccounts(
  supabase: SupabaseClient,
  userId: string
): Promise<AccountMembership[]> {
  const memberships = await getMemberships(supabase, userId);
  if (!(await isPlatformAdmin(supabase, userId))) return memberships;
  const { data: accounts } = await supabase
    .from('accounts')
    .select('id, name, owner_user_id')
    .order('created_at', { ascending: true });
  if (!accounts || accounts.length === 0) return memberships;
  const byId = new Map<string, AccountMembership>();
  memberships.forEach((m) => byId.set(m.account_id, m));
  return (accounts as any[]).map(
    (a) =>
      byId.get(a.id as string) ||
      synthesizeAdminMembership({
        id: a.id as string,
        name: (a.name as string) || null,
        owner_user_id: (a.owner_user_id as string) || null,
      })
  );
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
  const active = await resolveWithAdmin(
    supabase,
    userId,
    readStoredAccountId()
  );
  if (active) setActiveAccountId(active.account_id);
  return active;
}

// Server: same resolution, with the preferred id supplied by the
// caller (the 'fc_active_account_id' cookie from next/headers).
export async function resolveActiveMembership(
  supabase: SupabaseClient,
  userId: string,
  preferredId?: string | null
): Promise<AccountMembership | null> {
  if (!userId) return null;
  return resolveWithAdmin(supabase, userId, preferredId);
}

// The EFFECTIVE user for display personalization (view parity): when
// the viewer is stepped into an account they do not belong to — the
// platform admin inside a client account like Joan Rogers', where the
// membership is synthesized — everything personal (header name/photo,
// production bar, badges, dashboard scoping) must resolve to the
// ACCOUNT OWNER, so the admin sees exactly what the owner sees. A real
// member of the account always sees their own perspective. Display
// only: writes keep recording the real signed-in user. The approved
// Aidan/Beth View-as will reuse this helper with an explicit override.
export async function resolveEffectiveUserId(
  supabase: SupabaseClient,
  userId: string,
  membership: AccountMembership | null
): Promise<string> {
  if (!membership?.account_id) return userId;
  if (membership.account_owner_user_id === userId) return userId;
  const { data } = await supabase
    .from('account_users')
    .select('user_id')
    .eq('account_id', membership.account_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (data) return userId;
  return membership.account_owner_user_id || userId;
}
