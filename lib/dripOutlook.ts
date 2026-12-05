// Shared "what actually goes out next" outlook for campaign enrollments
// (Tim, 2026-12-05). Every surface that renders an enrollment's
// step / next-send info — the lead page's Email Drips, the contact
// page's Email Automations, the leads list, the campaign contacts
// table — derives it HERE so no two surfaces can disagree.
//
// NEWSLETTER (Monthly Issue model, audience 'newsletter'): the
// enrollment row's current_step / next_send_at are frozen at enrollment
// time and are NEVER used or advanced by the sender, so printing them
// shows a stale "Step 1 · next <enrollment date>" forever. The real
// outlook is the next monthly issues this contact has NOT yet received
// — derived exactly the way the send pipeline decides its audience
// (lib/newsletterIssue.ts): an issue exists for a month only when the
// campaign has a sequence row for that month's step, a skipped issue
// never sends, and "received" means an email_logs 'sent' row for that
// issue's sequence inside that month's Toronto window. Newsletter
// outlooks carry NO step numbers at all (Tim, 2026-12-05) — just the
// next issue months.
//
// STEP-MODEL drips: current_step is the step that sends at
// next_send_at, and each following step is honestly projectable from
// the delay chain (the processor schedules step k+1 at
// send-time(step k) + delay_days of sequence k+1). Following steps
// whose projected date lands within ~2 months are listed too.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  approvalKeyFor,
  getSkippedIssues,
  issueKeyFor,
  monthName,
  stepForMonth,
  torontoMonthWindow,
  torontoYearMonth,
} from './newsletterIssue';

export type OutlookEnrollment = {
  id: string;
  contact_id: string;
  campaign_id: string;
  status: string;
  current_step: number;
  next_send_at: string | null;
};

export type EnrollmentOutlook = {
  isNewsletter: boolean;
  // Newsletter only: the next issues this contact has not received,
  // e.g. ['January issue', 'February issue']. Empty when none could be
  // determined — callers then show no "next" claim.
  issues: string[];
  // Step campaigns only: a sequence row exists for current_step (when
  // false, nothing will actually send — callers suppress the next
  // date), plus the projected following steps within the window.
  hasNextStep: boolean;
  following: { step: number; dateIso: string }[];
};

const FOLLOWING_CAP = 3;
const WINDOW_DAYS = 62;
const DAY_MS = 86400000;

// 'Dec 12' style, matching the short format used in drip summaries.
export function fmtOutlookDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', {
    month: 'short',
    day: 'numeric',
  });
}

type SeqRow = { id: string; step_number: number; delay_days: number | null };

export async function getEnrollmentOutlooks(
  supabase: SupabaseClient,
  enrollments: OutlookEnrollment[],
  campaignAudience: Record<string, string | null | undefined>
): Promise<Record<string, EnrollmentOutlook>> {
  const out: Record<string, EnrollmentOutlook> = {};
  if (enrollments.length === 0) return out;

  const campaignIds = [...new Set(enrollments.map((e) => e.campaign_id))];
  const { data: seqData } = await supabase
    .from('email_sequences')
    .select('id, campaign_id, step_number, delay_days')
    .in('campaign_id', campaignIds);
  const seqByCampaign: Record<string, Map<number, SeqRow>> = {};
  for (const s of (seqData || []) as any[]) {
    if (!seqByCampaign[s.campaign_id]) {
      seqByCampaign[s.campaign_id] = new Map();
    }
    seqByCampaign[s.campaign_id].set(s.step_number, {
      id: s.id,
      step_number: s.step_number,
      delay_days: s.delay_days,
    });
  }

  const newsletterIds = campaignIds.filter(
    (id) => campaignAudience[id] === 'newsletter'
  );

  // Sent history is only needed for ACTIVE newsletter enrollments —
  // the same email_logs evidence the send pipeline itself checks.
  const nlActive = enrollments.filter(
    (e) => newsletterIds.includes(e.campaign_id) && e.status === 'active'
  );
  let sentLogs: {
    contact_id: string;
    campaign_id: string;
    sequence_id: string;
    sent_at: string;
  }[] = [];
  let skipped: string[] = [];
  if (nlActive.length > 0) {
    const contactIds = [...new Set(nlActive.map((e) => e.contact_id))];
    const [logsResult, skippedList] = await Promise.all([
      supabase
        .from('email_logs')
        .select('contact_id, campaign_id, sequence_id, sent_at')
        .in('contact_id', contactIds)
        .in('campaign_id', newsletterIds)
        .eq('status', 'sent')
        .limit(10000),
      getSkippedIssues(supabase),
    ]);
    sentLogs = (logsResult.data || []) as any[];
    skipped = skippedList;
  }

  const now = new Date();
  const { year, month } = torontoYearMonth(now);
  const horizon = now.getTime() + WINDOW_DAYS * DAY_MS;

  for (const e of enrollments) {
    if (newsletterIds.includes(e.campaign_id)) {
      const issues: string[] = [];
      if (e.status === 'active') {
        const seqMap = seqByCampaign[e.campaign_id];
        for (let ahead = 0; ahead <= 13 && issues.length < 2; ahead++) {
          const m = ((month - 1 + ahead) % 12) + 1;
          const y = year + Math.floor((month - 1 + ahead) / 12);
          const seq = seqMap?.get(stepForMonth(m));
          // No sequence row for that month = no issue exists in this
          // campaign (same rule as getIssueStatus).
          if (!seq) continue;
          if (skipped.includes(approvalKeyFor(e.campaign_id, issueKeyFor(y, m)))) {
            continue;
          }
          const win = torontoMonthWindow(
            new Date(Date.UTC(y, m - 1, 15, 12, 0, 0))
          );
          const received = sentLogs.some(
            (l) =>
              l.contact_id === e.contact_id &&
              l.campaign_id === e.campaign_id &&
              l.sequence_id === seq.id &&
              l.sent_at >= win.startIso &&
              l.sent_at < win.endIso
          );
          if (received) continue;
          issues.push(`${monthName(m)} issue`);
        }
      }
      out[e.id] = { isNewsletter: true, issues, hasNextStep: false, following: [] };
      continue;
    }

    const seqMap = seqByCampaign[e.campaign_id];
    const hasNextStep = !!seqMap?.get(e.current_step);
    const following: { step: number; dateIso: string }[] = [];
    if (e.status === 'active' && hasNextStep && e.next_send_at) {
      // The pending step sends at next_send_at — or, if that moment
      // has already passed, on the next processor run (~now). Each
      // following step then lands delay_days after the previous one,
      // exactly how the processor schedules them.
      let t = Math.max(new Date(e.next_send_at).getTime(), now.getTime());
      for (
        let s = e.current_step + 1;
        s <= e.current_step + 24 && following.length < FOLLOWING_CAP;
        s++
      ) {
        const seq = seqMap?.get(s);
        if (!seq) break;
        t += (seq.delay_days || 0) * DAY_MS;
        if (t > horizon) break;
        following.push({ step: s, dateIso: new Date(t).toISOString() });
      }
    }
    out[e.id] = { isNewsletter: false, issues: [], hasNextStep, following };
  }

  return out;
}
