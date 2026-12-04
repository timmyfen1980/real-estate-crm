/* eslint-disable @typescript-eslint/no-explicit-any */
// GET/POST /api/admin/newsletter-issue — session-auth issue status + approve
// for the Monthly Homeowner Newsletter (powers the panel on the campaign
// detail page). GET returns the current/next issue approval status; POST
// { issue: 'YYYY-MM' } records the approval and resumes paused enrollments.

import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getIssueStatus,
  approveIssue,
  skipIssue,
  resolveNewsletterCampaignId,
} from '@/lib/newsletterIssue';
import { resolveActiveMembership } from '@/lib/currentAccount';

async function requireUser() {
  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value;
        },
      },
    }
  );
  const {
    data: { user },
  } = await supabaseAuth.auth.getUser();
  return user;
}

// The caller's ACTIVE account's newsletter campaign — the panel and
// approvals always act on the account the user is looking at, never
// a pinned campaign.
async function requireCampaignId(): Promise<
  { campaignId: string } | { response: NextResponse }
> {
  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value;
        },
      },
    }
  );
  const {
    data: { user },
  } = await supabaseAuth.auth.getUser();
  if (!user) {
    return {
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
      response: NextResponse.json({ error: 'No account found.' }, { status: 403 }),
    };
  }
  const campaignId = await resolveNewsletterCampaignId(
    serviceDb(),
    membership.account_id
  );
  if (!campaignId) {
    return {
      response: NextResponse.json(
        { error: 'No newsletter campaign for this account.' },
        { status: 404 }
      ),
    };
  }
  return { campaignId };
}

function serviceDb(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function GET() {
  try {
    const resolved = await requireCampaignId();
    if ('response' in resolved) return resolved.response;
    return NextResponse.json(
      await getIssueStatus(serviceDb(), new Date(), resolved.campaignId)
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    if (!user) {
      return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });
    }
    const resolved = await requireCampaignId();
    if ('response' in resolved) return resolved.response;
    const { campaignId } = resolved;
    const body = await req.json().catch(() => ({}));
    const issue = typeof body.issue === 'string' ? body.issue : '';
    const action = typeof body.action === 'string' ? body.action : 'approve';
    const supabase = serviceDb();
    if (action === 'skip') {
      await skipIssue(supabase, issue, campaignId);
      return NextResponse.json({
        skipped: true,
        issue,
        issue_status: await getIssueStatus(supabase, new Date(), campaignId),
      });
    }
    const result = await approveIssue(
      supabase,
      issue,
      user.email || 'crm-user',
      campaignId
    );
    return NextResponse.json({
      approved: true,
      issue,
      enrollments_resumed: result.resumed,
      issue_status: await getIssueStatus(supabase, new Date(), campaignId),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
