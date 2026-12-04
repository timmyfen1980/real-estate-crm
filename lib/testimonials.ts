/* eslint-disable @typescript-eslint/no-explicit-any */
// Testimonials — one home for every client review.
//
// Clients leave ONE review on thefcgroup.ca/testimonials; it lands in
// the testimonials table as 'pending' and shows on the website once a
// team member approves it in the CRM. The team can also add reviews by
// hand (e.g. pasted from Google), hide them, or delete them, and share
// any testimonial to social media as a branded quote graphic.
//
// GOOGLE NOTE: a Google review can only ever be posted by the reviewer,
// from their own Google account — there is no way to push a testimonial
// into Google. The website's thank-you screen therefore hands the
// client a copy-and-post button for Google instead.

import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { FC_ACCOUNT_ID } from '@/lib/contractorHours';
import { PLATFORM_ACCOUNT_ID, resolveActiveMembership } from '@/lib/currentAccount';

export { FC_ACCOUNT_ID };

// These two URLs are the FC Group's OWN public pages — FC-account
// values only. Other accounts must never inherit them: their review
// links come from their own website (see testimonialsPageUrlFor) or
// are omitted entirely.
export const TESTIMONIALS_PAGE_URL = 'https://www.thefcgroup.ca/testimonials';
export const GOOGLE_REVIEW_URL =
  'https://www.google.com/maps/search/?api=1&query=Fennessey+Comeau+Group+Whitby';

// The public testimonials page for an account: the FC constant for
// the platform account; another account's own website + /testimonials
// when it has a website; otherwise null (no link is offered).
export function testimonialsPageUrlFor(account: {
  id: string;
  website_url?: string | null;
}): string | null {
  if (account.id === PLATFORM_ACCOUNT_ID) return TESTIMONIALS_PAGE_URL;
  const site = (account.website_url || '').replace(/\/+$/, '');
  return site ? `${site}/testimonials` : null;
}

export interface TestimonialContext {
  userId: string;
  accountId: string;
  role: string;
  isOwner: boolean;
  supabase: SupabaseClient;
}

export type TestimonialAuthResult =
  | { ok: true; ctx: TestimonialContext }
  | { ok: false; response: NextResponse };

// Any member of the caller's ACTIVE account may manage that
// account's testimonials — every query is scoped to the active
// account, so no account ever sees another account's reviews.
export async function requireTeamAccess(): Promise<TestimonialAuthResult> {
  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { get(name: string) { return cookieStore.get(name)?.value; } } }
  );
  const {
    data: { user },
  } = await supabaseAuth.auth.getUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Not authenticated.' }, { status: 401 }),
    };
  }

  const membership = await resolveActiveMembership(
    supabaseAuth,
    user.id,
    cookieStore.get('fc_active_account_id')?.value
  );

  if (!membership?.account_id) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'No access to this account.' },
        { status: 403 }
      ),
    };
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  return {
    ok: true,
    ctx: {
      userId: user.id,
      accountId: membership.account_id,
      role: membership.role,
      isOwner: membership.role === 'owner',
      supabase,
    },
  };
}
