// Shared helpers for the Monthly Issue newsletter model.
//
// The Monthly Homeowner Newsletter no longer runs as a per-contact drip.
// Under this model:
//  - An issue is a content object identified by year+month (key
//    'YYYY-MM'). Its content lives in email_sequences at the step
//    number given by issueStepFor(year, month) — a year-aware slot, so
//    January 2027 can never resolve to January 2026's content, and a
//    month with no row simply has NO issue (flagged as missing, never
//    silently replaced by another month's or year's content).
//  - Steps 1–12 are the ARCHIVED authored year (June 2026 – May 2027).
//    They are kept for reference only and are never selected by the
//    issue machinery (Tim, 2026-12-05: issues are created fresh each
//    month going forward; January 2027 onward are new issues).
//  - An issue may only send when it has been explicitly approved (a
//    row in public.newsletter_approvals). No row = not approved =
//    nothing sends (fail-safe). An issue can only send during its own
//    calendar month (America/Toronto).
//  - Each run sends the current issue to active enrollments that have
//    not already received it this month (checked against email_logs
//    at the campaign level — one issue per campaign per month), up to
//    the remaining daily cap. current_step / next_send_at are never
//    used or advanced for the newsletter.

import type { SupabaseClient } from '@supabase/supabase-js';

export const NEWSLETTER_CAMPAIGN_ID = 'bb0b2174-639b-43fc-9f03-2bb289210de2';

// Per-account newsletters: every account's Monthly Issue campaign is
// its email_campaigns row with audience 'newsletter' (the FC campaign
// above is the original). Approvals and skips are keyed per campaign:
// the FC campaign keeps the historic plain 'YYYY-MM' issue keys, and
// every other campaign's keys are prefixed with its campaign id, so
// two accounts' issues can never collide in newsletter_approvals or
// the skipped-issues list.
export async function resolveNewsletterCampaignId(
  supabase: SupabaseClient,
  accountId: string
): Promise<string | null> {
  const { data } = await supabase
    .from('email_campaigns')
    .select('id')
    .eq('account_id', accountId)
    .eq('audience', 'newsletter')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data as any)?.id || null;
}

export async function getNewsletterCampaignIds(
  supabase: SupabaseClient
): Promise<string[]> {
  const { data } = await supabase
    .from('email_campaigns')
    .select('id')
    .eq('audience', 'newsletter');
  const ids = ((data || []) as any[]).map((r) => r.id as string);
  if (!ids.includes(NEWSLETTER_CAMPAIGN_ID)) ids.push(NEWSLETTER_CAMPAIGN_ID);
  return ids;
}

export function approvalKeyFor(campaignId: string, issueKey: string): string {
  return campaignId === NEWSLETTER_CAMPAIGN_ID
    ? issueKey
    : `${campaignId}:${issueKey}`;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function monthName(month: number): string {
  return MONTH_NAMES[month - 1] || '';
}

// The ARCHIVE sequence runs June -> May, so a calendar month maps to
// a fixed step within steps 1–12. Kept for archive-era references
// only — the live issue machinery uses issueStepFor below.
export function stepForMonth(month: number): number {
  return ((month - 6 + 12) % 12) + 1;
}

// Year-aware issue slot (Tim, 2026-12-05): the step number encoding
// BOTH the year and the month of an issue. December 2026 = 100,
// January 2027 = 101, February 2027 = 102, ... December 2027 = 112,
// January 2028 = 113. Slots start at 100 so they can never collide
// with the archived steps 1–12, and every year+month gets exactly
// one slot — no wrap, no repeats, nothing to "run out": a month
// whose slot is empty has no issue, full stop.
export function issueStepFor(year: number, month: number): number {
  return 100 + (year - 2026) * 12 + month - 12;
}

// Inverse of issueStepFor; null for archive-era steps (< 100).
export function issueYearMonthForStep(
  step: number
): { year: number; month: number } | null {
  if (step < 100) return null;
  const monthIndex = 11 + (step - 100); // months since January 2026, 0-based
  return {
    year: 2026 + Math.floor(monthIndex / 12),
    month: (monthIndex % 12) + 1,
  };
}

// The content row for one issue, or null when that month has no
// issue drafted in this campaign.
export async function getIssueContent(
  supabase: SupabaseClient,
  campaignId: string,
  year: number,
  month: number
): Promise<any | null> {
  const { data } = await supabase
    .from('email_sequences')
    .select('*')
    .eq('campaign_id', campaignId)
    .eq('step_number', issueStepFor(year, month))
    .maybeSingle();
  return data || null;
}

export function issueKeyFor(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function parseIssueKey(
  key: string
): { year: number; month: number } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) };
}

export function torontoYearMonth(date: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  let year = 0;
  let month = 0;
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    if (p.type === 'month') month = Number(p.value);
  }
  return { year, month };
}

// 'YYYY-MM-DD' for `date` in America/Toronto.
export function torontoDateStr(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  let y = '';
  let m = '';
  let d = '';
  for (const p of parts) {
    if (p.type === 'year') y = p.value;
    if (p.type === 'month') m = p.value;
    if (p.type === 'day') d = p.value;
  }
  return `${y}-${m}-${d}`;
}

// The approval window for an issue opens on the 20th of the month
// BEFORE the issue month (Tim, 2026-10-23): the 'Approve December'
// task must not appear until Nov 20.
export function approvalOpensOn(year: number, month: number): string {
  const m = month === 1 ? 12 : month - 1;
  const y = month === 1 ? year - 1 : year;
  return `${y}-${String(m).padStart(2, '0')}-20`;
}

export function currentIssueKey(now: Date = new Date()): string {
  const { year, month } = torontoYearMonth(now);
  return issueKeyFor(year, month);
}

export function nextIssueKey(key: string): string {
  const parsed = parseIssueKey(key);
  if (!parsed) return key;
  const month = parsed.month === 12 ? 1 : parsed.month + 1;
  const year = parsed.month === 12 ? parsed.year + 1 : parsed.year;
  return issueKeyFor(year, month);
}

function torontoOffsetMinutes(date: Date): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Toronto',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts: Record<string, string> = {};
  for (const p of dtf.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second)
  );
  return Math.round((asUtc - date.getTime()) / 60000);
}

function torontoMonthStart(year: number, month: number): Date {
  const utcMidnight = Date.UTC(year, month - 1, 1, 0, 0, 0);
  const probe = new Date(utcMidnight + 5 * 60 * 60 * 1000);
  const offset = torontoOffsetMinutes(probe);
  return new Date(utcMidnight - offset * 60 * 1000);
}

// [start, end) instants covering the Toronto calendar month containing `date`.
export function torontoMonthWindow(date: Date): {
  startIso: string;
  endIso: string;
} {
  const { year, month } = torontoYearMonth(date);
  const start = torontoMonthStart(year, month);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const end = torontoMonthStart(nextYear, nextMonth);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export type IssueApproval = {
  approved: boolean;
  approved_at: string | null;
  approved_by: string | null;
  error?: string;
};

// Fail-safe: any error (including the approvals table not existing yet)
// is reported as NOT approved.
export async function getIssueApproval(
  supabase: SupabaseClient,
  issueKey: string,
  campaignId: string = NEWSLETTER_CAMPAIGN_ID
): Promise<IssueApproval> {
  const { data, error } = await supabase
    .from('newsletter_approvals')
    .select('issue_key, approved_at, approved_by')
    .eq('issue_key', approvalKeyFor(campaignId, issueKey))
    .maybeSingle();
  if (error) {
    return {
      approved: false,
      approved_at: null,
      approved_by: null,
      error: error.message,
    };
  }
  if (!data) {
    return { approved: false, approved_at: null, approved_by: null };
  }
  return {
    approved: true,
    approved_at: data.approved_at,
    approved_by: data.approved_by,
  };
}

export async function isIssueApproved(
  supabase: SupabaseClient,
  issueKey: string,
  campaignId: string = NEWSLETTER_CAMPAIGN_ID
): Promise<boolean> {
  const approval = await getIssueApproval(supabase, issueKey, campaignId);
  return approval.approved;
}

// Skipped issues (Tim, 2026-10-22): an issue Tim has decided not to
// send at all — e.g. October 2026, which most subscribers already
// received under the old drip before the Monthly Issue model. A
// skip can never arm a send: approvals are rows in
// newsletter_approvals, and this list lives elsewhere (a storage
// JSON, the same pattern as the lawyer directory / Syngrafii
// settings). A skipped issue simply stays unapproved forever; the
// panel shows it as skipped instead of offering the Approve
// button. Reads fail safe to "not skipped".
const SKIPPED_ISSUES_PATH = 'system/newsletter-skipped-issues.json';

export async function getSkippedIssues(
  supabase: SupabaseClient
): Promise<string[]> {
  try {
    const { data, error } = await supabase.storage
      .from('client-documents')
      .download(SKIPPED_ISSUES_PATH);
    if (error || !data) return [];
    const parsed = JSON.parse(await data.text());
    const list = (parsed && parsed.skipped) || [];
    return Array.isArray(list)
      ? list.filter((k: any) => typeof k === 'string')
      : [];
  } catch {
    return [];
  }
}

export async function skipIssue(
  supabase: SupabaseClient,
  issueKey: string,
  campaignId: string = NEWSLETTER_CAMPAIGN_ID
): Promise<{ skipped: string[] }> {
  if (!parseIssueKey(issueKey)) {
    throw new Error(`Invalid issue key "${issueKey}" — expected YYYY-MM.`);
  }
  const skipped = await getSkippedIssues(supabase);
  const scopedKey = approvalKeyFor(campaignId, issueKey);
  if (!skipped.includes(scopedKey)) skipped.push(scopedKey);
  const { error } = await supabase.storage
    .from('client-documents')
    .upload(
      SKIPPED_ISSUES_PATH,
      JSON.stringify({ skipped }, null, 2),
      { contentType: 'application/json', upsert: true }
    );
  if (error) {
    throw new Error(`Could not record the skip: ${error.message}`);
  }
  return { skipped };
}

export type IssueInfo = {
  key: string;
  year: number;
  month: number;
  month_name: string;
  step: number;
  subject: string | null;
  approved: boolean;
  approved_at: string | null;
  approved_by: string | null;
  skipped: boolean;
  // True when NO content exists for this month in this campaign.
  // A missing issue can never send and is never offered for
  // approval — it is surfaced loudly via IssueStatus.missing_issue
  // instead (Tim, 2026-12-05).
  missing: boolean;
  approval_error?: string;
};

export type IssueStatus = {
  campaign_id: string;
  generated_at: string;
  current_issue: IssueInfo;
  next_issue: IssueInfo;
  pending_issue: IssueInfo | null;
  queued_issue: IssueInfo | null;
  pending_opens_on: string | null;
  // The first upcoming month with no drafted issue, when that hole
  // matters NOW: it is the current month, it sits at or before the
  // next approvable issue, or it falls inside the 3-month runway
  // horizon. Null when the runway is whole. This is the loud flag —
  // the newsletter panel and the Tasks page render it as an alert.
  missing_issue: IssueInfo | null;
  enrollments: {
    total: number;
    active: number;
    paused: number;
    completed: number;
    other: number;
  };
  sent_this_month: number;
};

export async function getIssueStatus(
  supabase: SupabaseClient,
  now: Date = new Date(),
  campaignId: string = NEWSLETTER_CAMPAIGN_ID
): Promise<IssueStatus> {
  const { year, month } = torontoYearMonth(now);
  const curKey = issueKeyFor(year, month);

  const { data: seqs } = await supabase
    .from('email_sequences')
    .select('step_number, subject')
    .eq('campaign_id', campaignId);
  const subjectFor = (step: number): string | null => {
    const row = (seqs || []).find((s) => s.step_number === step);
    return row ? row.subject : null;
  };
  // An issue EXISTS for a month only when a content row sits in
  // that month's year-aware slot (issueStepFor). The archived steps
  // 1–12 are never consulted. A month with no row is `missing`:
  // there is nothing to approve or send for it. Missing is NOT the
  // same as skipped — a skipped month (e.g. Joan's December 2026,
  // recorded in the skipped-issues list when her December step was
  // removed on 2026-12-04) is a deliberate no-issue and stays
  // quiet, while a missing month inside the runway horizon is
  // flagged loudly via missing_issue below (Tim, 2026-12-05).
  const issueExists = (y: number, m: number): boolean =>
    (seqs || []).some((s) => s.step_number === issueStepFor(y, m));

  const [curApproval, skippedIssues] = await Promise.all([
    getIssueApproval(supabase, curKey, campaignId),
    getSkippedIssues(supabase),
  ]);

  const { data: enrollmentRows } = await supabase
    .from('contact_campaigns')
    .select('status')
    .eq('campaign_id', campaignId)
    .limit(10000);
  const counts = { total: 0, active: 0, paused: 0, completed: 0, other: 0 };
  for (const row of enrollmentRows || []) {
    counts.total++;
    if (row.status === 'active') counts.active++;
    else if (row.status === 'paused') counts.paused++;
    else if (row.status === 'completed') counts.completed++;
    else counts.other++;
  }

  const window = torontoMonthWindow(now);
  const { count: sentCount } = await supabase
    .from('email_logs')
    .select('*', { count: 'exact', head: true })
    .eq('campaign_id', campaignId)
    .eq('status', 'sent')
    .gte('sent_at', window.startIso)
    .lt('sent_at', window.endIso);

  const buildInfo = (
    key: string,
    y: number,
    m: number,
    approval: IssueApproval
  ): IssueInfo => {
    const step = issueStepFor(y, m);
    const info: IssueInfo = {
      key,
      year: y,
      month: m,
      month_name: monthName(m),
      step,
      subject: subjectFor(step),
      approved: approval.approved,
      approved_at: approval.approved_at,
      approved_by: approval.approved_by,
      skipped: skippedIssues.includes(approvalKeyFor(campaignId, key)),
      missing: !issueExists(y, m),
    };
    if (approval.error) info.approval_error = approval.error;
    return info;
  };

  const currentInfo = buildInfo(curKey, year, month, curApproval);

  // The approval panel is a decision queue (Tim, 2026-10-22): it
  // shows ONLY the next issue still waiting on a decision — the
  // first month from the current issue onward that HAS CONTENT and
  // is neither approved nor skipped — and decided issues leave the
  // panel entirely. Approve November and December becomes the front
  // of the queue (`queued_issue`) — but it only turns into the
  // actionable `pending_issue` once its approval window opens on
  // the 20th of the month before (Tim, 2026-10-23), so nothing
  // asks for December's approval in October. `next_issue` keeps
  // its first-undecided-after-current meaning, with the plain
  // calendar-next issue as its fallback.
  //
  // Missing months (no content, not skipped) never enter the
  // queue — there is nothing to approve — but the first such hole
  // is reported as `missing_issue` when it matters now: it IS the
  // current month, it falls inside the 3-month runway horizon, or
  // it sits before the next approvable issue (a hole in front of
  // the queue). Beyond the horizon, a missing month is just the
  // future the runway has not reached yet and stays quiet.
  let calendarNext: IssueInfo | null = null;
  let nextInfo: IssueInfo | null = null;
  let queuedInfo: IssueInfo | null = null;
  let queuedOpensOn: string | null = null;
  let queuedAhead: number | null = null;
  let missingInfo: IssueInfo | null = null;
  let missingAhead: number | null = null;
  for (let ahead = 0; ahead <= 12; ahead++) {
    const m = ((month - 1 + ahead) % 12) + 1;
    const y = year + Math.floor((month - 1 + ahead) / 12);
    const key = issueKeyFor(y, m);
    const info =
      ahead === 0
        ? currentInfo
        : buildInfo(
            key,
            y,
            m,
            await getIssueApproval(supabase, key, campaignId)
          );
    if (ahead === 1) calendarNext = info;
    if (info.missing && !info.skipped && missingInfo === null) {
      missingInfo = info;
      missingAhead = ahead;
    }
    if (!info.approved && !info.skipped && !info.missing) {
      if (!queuedInfo) {
        queuedInfo = info;
        queuedOpensOn = approvalOpensOn(y, m);
        queuedAhead = ahead;
      }
      if (ahead >= 1 && !nextInfo) {
        nextInfo = info;
      }
    }
    if (nextInfo && missingInfo) break;
  }

  const missingIssue =
    missingInfo !== null &&
    missingAhead !== null &&
    (missingAhead === 0 ||
      missingAhead <= 3 ||
      (queuedAhead !== null && missingAhead < queuedAhead))
      ? missingInfo
      : null;

  // The front of the queue becomes the pending (actionable) issue
  // only once its approval window has opened — the 20th of the
  // month before the issue (Tim, 2026-10-23). Before that, the
  // panel and the approval task stay quiet; `queued_issue` and
  // `pending_opens_on` say what is in line and when it opens.
  const pendingInfo =
    queuedInfo && queuedOpensOn && torontoDateStr(now) >= queuedOpensOn
      ? queuedInfo
      : null;

  return {
    campaign_id: campaignId,
    generated_at: now.toISOString(),
    current_issue: currentInfo,
    next_issue: nextInfo || calendarNext || currentInfo,
    pending_issue: pendingInfo,
    queued_issue: queuedInfo,
    pending_opens_on: queuedOpensOn,
    missing_issue: missingIssue,
    enrollments: counts,
    sent_this_month: sentCount || 0,
  };
}

// Approving an issue is the single arming action: record the approval AND
// resume every paused newsletter enrollment. The sender still only sends
// the CURRENT month's issue, and only inside its own month, so approving a
// future issue early can never send anything out of season.
export async function approveIssue(
  supabase: SupabaseClient,
  issueKey: string,
  approvedBy: string,
  campaignId: string = NEWSLETTER_CAMPAIGN_ID
): Promise<{ resumed: number }> {
  if (!parseIssueKey(issueKey)) {
    throw new Error(`Invalid issue key "${issueKey}" — expected YYYY-MM.`);
  }
  const { error } = await supabase.from('newsletter_approvals').upsert(
    {
      issue_key: approvalKeyFor(campaignId, issueKey),
      approved_at: new Date().toISOString(),
      approved_by: approvedBy,
    },
    { onConflict: 'issue_key' }
  );
  if (error) {
    throw new Error(`Could not record approval: ${error.message}`);
  }
  const { data, error: resumeError } = await supabase
    .from('contact_campaigns')
    .update({
      status: 'active',
      paused_at: null,
      paused_source: null,
      paused_by_user_id: null,
    })
    .eq('campaign_id', campaignId)
    .eq('status', 'paused')
    .select('id');
  if (resumeError) {
    throw new Error(
      `Approval recorded, but resuming enrollments failed: ${resumeError.message}`
    );
  }
  return { resumed: (data || []).length };
}
