import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { issueYearMonthForStep } from '@/lib/newsletterIssue';

// GET /api/agent/newsletter-content — read-only export of the Monthly
// Homeowner Newsletter's DRAFTED ISSUES, for Rea (Tim's agent) to
// review and improve the newsletter month by month. Bearer-gated
// with REA_AGENT_SECRET; returns subjects, bodies, CTAs and delays
// only — no contact data, no send capabilities.
// v3 (2026-12-05): under the year-aware issue model, `steps` carries
// the live issue rows (step_number >= 100, each encoding its
// year+month) — this is what the monthly review flow picks from
// (the step whose subject names the upcoming month) and what
// send-newsletter-test renders. The pre-2027 authored steps 1–12
// are the archive: returned separately as `archive_steps`, never
// selected for sending or testing.
const NEWSLETTER_CAMPAIGN_ID = 'bb0b2174-639b-43fc-9f03-2bb289210de2';

export async function GET(request: NextRequest) {
  const auth = request.headers.get('authorization') || '';
  const secret = process.env.REA_AGENT_SECRET;
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { data: campaign, error: campaignError } = await supabase
    .from('email_campaigns')
    .select('id, name')
    .eq('id', NEWSLETTER_CAMPAIGN_ID)
    .single();

  if (campaignError) {
    return NextResponse.json({ error: campaignError.message }, { status: 500 });
  }

  const { data: rows, error: stepsError } = await supabase
    .from('email_sequences')
    .select('step_number, subject, body_html, cta_text, cta_link, delay_days')
    .eq('campaign_id', NEWSLETTER_CAMPAIGN_ID)
    .order('step_number');

  if (stepsError) {
    return NextResponse.json({ error: stepsError.message }, { status: 500 });
  }

  const issues: any[] = [];
  const archiveSteps: any[] = [];
  for (const row of rows || []) {
    const ym = issueYearMonthForStep(row.step_number);
    if (ym) {
      issues.push({
        ...row,
        issue_key: `${ym.year}-${String(ym.month).padStart(2, '0')}`,
      });
    } else {
      archiveSteps.push(row);
    }
  }

  return NextResponse.json({
    campaign,
    steps: issues,
    issues: issues.map((i) => ({
      issue_key: i.issue_key,
      step_number: i.step_number,
      subject: i.subject,
    })),
    archive_steps: archiveSteps,
  });
}
