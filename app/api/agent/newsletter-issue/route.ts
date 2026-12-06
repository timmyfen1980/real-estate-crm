import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  NEWSLETTER_CAMPAIGN_ID,
  getIssueContent,
  issueStepFor,
  issueYearMonthForStep,
  parseIssueKey,
  resolveNewsletterCampaignId,
} from '@/lib/newsletterIssue';

// /api/agent/newsletter-issue — create + inspect Monthly Issue
// newsletter issues for Rea (Tim's agent). Bearer-gated with
// REA_AGENT_SECRET, following the other /api/agent/* routes.
//
// Under the year-aware issue model (Tim, 2026-12-05), an issue for
// YYYY-MM is a row in email_sequences at step issueStepFor(year,
// month) in the account's newsletter campaign. Creating is
// IDEMPOTENT: if an issue already exists for that month, it is
// returned unchanged (created: false) — drafts Tim may have edited
// are never overwritten by the runway job or a repeated request.
//
// GET  ?issue=YYYY-MM[&campaign_id=|&account_id=]
//        -> { exists, campaign_id, issue: {issue_key, step, subject,
//             cta_text, cta_link, body_html} | null }
// GET  (no issue) -> { campaign_id, issues: [{issue_key, step,
//             subject}] } — every drafted issue in the campaign.
// POST { issue: 'YYYY-MM', subject, body_html, cta_text?, cta_link?,
//        campaign_id? | account_id? }
//        -> { created, campaign_id, issue: {...} }
// Campaign resolution: campaign_id wins, then account_id (that
// account's audience='newsletter' campaign), else the FC campaign.

function authorized(request: NextRequest): boolean {
  const auth = request.headers.get('authorization') || '';
  const secret = process.env.REA_AGENT_SECRET;
  return !!secret && auth === `Bearer ${secret}`;
}

function db(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

async function resolveCampaign(
  supabase: SupabaseClient,
  campaignIdParam: string | null,
  accountIdParam: string | null
): Promise<{ campaignId: string } | { error: string; status: number }> {
  if (campaignIdParam) {
    const { data } = await supabase
      .from('email_campaigns')
      .select('id, audience')
      .eq('id', campaignIdParam)
      .maybeSingle();
    if (!data) return { error: 'campaign not found', status: 404 };
    if ((data as any).audience !== 'newsletter') {
      return { error: 'campaign is not a newsletter campaign', status: 400 };
    }
    return { campaignId: campaignIdParam };
  }
  if (accountIdParam) {
    const id = await resolveNewsletterCampaignId(supabase, accountIdParam);
    if (!id) {
      return {
        error: 'no newsletter campaign for this account',
        status: 404,
      };
    }
    return { campaignId: id };
  }
  return { campaignId: NEWSLETTER_CAMPAIGN_ID };
}

function issueShape(row: any) {
  const ym = issueYearMonthForStep(row.step_number);
  return {
    issue_key: ym
      ? `${ym.year}-${String(ym.month).padStart(2, '0')}`
      : null,
    step: row.step_number,
    subject: row.subject,
    cta_text: row.cta_text ?? null,
    cta_link: row.cta_link ?? null,
  };
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const supabase = db();
  const params = request.nextUrl.searchParams;
  const resolved = await resolveCampaign(
    supabase,
    params.get('campaign_id'),
    params.get('account_id')
  );
  if ('error' in resolved) {
    return NextResponse.json(
      { error: resolved.error },
      { status: resolved.status }
    );
  }
  const { campaignId } = resolved;

  const issueParam = params.get('issue');
  if (issueParam) {
    const parsed = parseIssueKey(issueParam);
    if (!parsed) {
      return NextResponse.json(
        { error: `Invalid issue "${issueParam}" — expected YYYY-MM.` },
        { status: 400 }
      );
    }
    const row = await getIssueContent(
      supabase,
      campaignId,
      parsed.year,
      parsed.month
    );
    return NextResponse.json({
      campaign_id: campaignId,
      exists: !!row,
      issue: row ? { ...issueShape(row), body_html: row.body_html } : null,
    });
  }

  const { data: rows } = await supabase
    .from('email_sequences')
    .select('step_number, subject, cta_text, cta_link')
    .eq('campaign_id', campaignId)
    .gte('step_number', 100)
    .order('step_number', { ascending: true });
  return NextResponse.json({
    campaign_id: campaignId,
    issues: (rows || []).map(issueShape),
  });
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = await request.json().catch(() => ({}));
  const issueParam = typeof body.issue === 'string' ? body.issue : '';
  const parsed = parseIssueKey(issueParam);
  if (!parsed) {
    return NextResponse.json(
      { error: `Invalid issue "${issueParam}" — expected YYYY-MM.` },
      { status: 400 }
    );
  }
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const bodyHtml =
    typeof body.body_html === 'string' ? body.body_html : '';
  if (!subject || !bodyHtml) {
    return NextResponse.json(
      { error: 'subject and body_html are required' },
      { status: 400 }
    );
  }

  const supabase = db();
  const resolved = await resolveCampaign(
    supabase,
    typeof body.campaign_id === 'string' ? body.campaign_id : null,
    typeof body.account_id === 'string' ? body.account_id : null
  );
  if ('error' in resolved) {
    return NextResponse.json(
      { error: resolved.error },
      { status: resolved.status }
    );
  }
  const { campaignId } = resolved;

  const existing = await getIssueContent(
    supabase,
    campaignId,
    parsed.year,
    parsed.month
  );
  if (existing) {
    return NextResponse.json({
      created: false,
      campaign_id: campaignId,
      issue: issueShape(existing),
    });
  }

  const { data: inserted, error } = await supabase
    .from('email_sequences')
    .insert({
      campaign_id: campaignId,
      step_number: issueStepFor(parsed.year, parsed.month),
      subject,
      body_html: bodyHtml,
      cta_text: typeof body.cta_text === 'string' ? body.cta_text : null,
      cta_link: typeof body.cta_link === 'string' ? body.cta_link : null,
      delay_days: 0,
    })
    .select('step_number, subject, cta_text, cta_link')
    .single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({
    created: true,
    campaign_id: campaignId,
    issue: issueShape(inserted),
  });
}
