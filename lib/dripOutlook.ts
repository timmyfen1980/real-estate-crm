// Shared "what actually goes out next" outlook for campaign enrollments
// (Tim, 2026-12-05). Every surface that renders an enrollment's
// step / next-send info — the lead page's Email Drips, the contact
// page's Email Automations, the leads list, the campaign contacts
// table — derives it HERE so no two surfaces can disagree.
//
// NEWSLETTER (Monthly Issue model, audience 'newsletter'): the
// enrollment row's current_step / next_send_at are frozen at enrollment
// time and are NEVER used or advanced by the sender, so printing them
// shows a stale "Step 1 · next <enrollment date>" forever. The
// newsletter isn't a stepped drip — the whole truth is binary
// (Tim, 2026-12-05): enrolled or not, and if enrolled, the next issue
// going to them. That next issue is derived exactly the way the send
// pipeline decides its audience (lib/newsletterIssue.ts): an issue
// exists for a month only when the campaign has a content row in
// that month's year-aware issue slot (issueStepFor), a skipped issue
// never sends, and "received" means an email_logs 'sent' row for
// this campaign inside that month's Toronto window (one issue per
// campaign per month, so the campaign+window check IS the issue
// check). No step numbers, no dates — just the next issue's month
// name.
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
  issueStepFor,
  monthName,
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
  completed_at?: string | null;
  // Pause provenance (Tim, 2026-12-05): stamped by every pause path —
  // when it happened, and whether the contact unsubscribed, a team
  // member turned it off, or an automated rule did. Null on rows
  // paused before the stamp existed.
  paused_at?: string | null;
  paused_source?: string | null;
  paused_by_user_id?: string | null;
};

export type EnrollmentOutlook = {
  isNewsletter: boolean;
  // Newsletter only: month name of the next issue this contact has
  // not received, e.g. 'January'. Null when it could not be
  // determined — callers then show "Enrolled" with no next claim.
  nextIssueMonth: string | null;
  // Step campaigns only: a sequence row exists for current_step (when
  // false, nothing will actually send — callers suppress the next
  // date), plus the projected following steps within the window.
  hasNextStep: boolean;
  following: { step: number; dateIso: string }[];
  // Paused enrollments only: the full provenance label, e.g.
  // 'Stopped Dec 3 · unsubscribed' / 'Stopped Dec 3 · turned off by
  // Tim Fennessey' / 'Stopped Dec 3 · automatic'. Null when the row
  // carries no pause stamp (paused before stamps existed) — callers
  // then fall back to the plain 'Stopped' / 'Paused' rendering rather
  // than inventing a date or an actor.
  stoppedLabel: string | null;
};

const FOLLOWING_CAP = 3;
const WINDOW_DAYS = 62;
const DAY_MS = 86400000;

// Newsletter rows are binary (Tim, 2026-12-05): enrolled, or stopped.
// A paused row stamped since 2026-12-05 carries paused_at +
// paused_source (+ paused_by_user_id for manual pauses); surfaces
// prefer the outlook's stoppedLabel, which resolves the actor's name.
// Rows paused before the stamp existed have no honest stop date —
// 'Stopped' stands bare rather than inventing one. A completed row
// does carry completed_at.
export function newsletterStoppedLabel(e: {
  status: string;
  completed_at?: string | null;
  paused_at?: string | null;
  paused_source?: string | null;
}): string {
  if (e.status === 'completed' && e.completed_at) {
    return `Stopped ${new Date(e.completed_at).toLocaleDateString('en-CA', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })}`;
  }
  if (e.status === 'paused' && e.paused_at) {
    // No actor name available to this sync helper — the outlook's
    // stoppedLabel (which resolves names) wins wherever it exists;
    // this fallback still carries the date + source honestly.
    const base = `Stopped ${fmtOutlookDay(e.paused_at)}`;
    if (e.paused_source === 'unsubscribe') return `${base} · unsubscribed`;
    if (e.paused_source === 'system') return `${base} · automatic`;
    if (e.paused_source === 'manual') return `${base} · turned off by the team`;
    return base;
  }
  return 'Stopped';
}

// The provenance label for a paused enrollment, with the actor's
// name resolved (Tim, 2026-12-05: "was it unsubscribed or did one of
// us turn it off"). Null when there is no stamp to report.
export function pausedProvenanceLabel(
  e: {
    status: string;
    paused_at?: string | null;
    paused_source?: string | null;
    paused_by_user_id?: string | null;
  },
  userNames: Record<string, string>
): string | null {
  if (e.status !== 'paused' || !e.paused_at) return null;
  const base = `Stopped ${fmtOutlookDay(e.paused_at)}`;
  if (e.paused_source === 'unsubscribe') return `${base} · unsubscribed`;
  if (e.paused_source === 'system') return `${base} · automatic`;
  if (e.paused_source === 'manual') {
    const name = e.paused_by_user_id ? userNames[e.paused_by_user_id] : null;
    return name ? `${base} · turned off by ${name}` : `${base} · turned off by the team`;
  }
  return base;
}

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

  // Resolve the names of team members who paused enrollments, so the
  // stopped label can say WHO turned it off (Tim, 2026-12-05).
  const pauserIds = [
    ...new Set(
      enrollments
        .filter((e) => e.status === 'paused' && e.paused_by_user_id)
        .map((e) => e.paused_by_user_id as string)
    ),
  ];
  const userNames: Record<string, string> = {};
  if (pauserIds.length > 0) {
    const { data: profileRows } = await supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', pauserIds);
    for (const p of (profileRows || []) as any[]) {
      if (p.full_name) userNames[p.id] = p.full_name;
    }
  }

  const now = new Date();
  const { year, month } = torontoYearMonth(now);
  const horizon = now.getTime() + WINDOW_DAYS * DAY_MS;

  for (const e of enrollments) {
    if (newsletterIds.includes(e.campaign_id)) {
      let nextIssueMonth: string | null = null;
      if (e.status === 'active') {
        const seqMap = seqByCampaign[e.campaign_id];
        for (let ahead = 0; ahead <= 13; ahead++) {
          const m = ((month - 1 + ahead) % 12) + 1;
          const y = year + Math.floor((month - 1 + ahead) / 12);
          const seq = seqMap?.get(issueStepFor(y, m));
          // No content row in that month's issue slot = no issue
          // exists in this campaign (same rule as getIssueStatus).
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
              l.sent_at >= win.startIso &&
              l.sent_at < win.endIso
          );
          if (received) continue;
          nextIssueMonth = monthName(m);
          break;
        }
      }
      out[e.id] = {
        isNewsletter: true,
        nextIssueMonth,
        hasNextStep: false,
        following: [],
        stoppedLabel: pausedProvenanceLabel(e, userNames),
      };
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
    out[e.id] = {
      isNewsletter: false,
      nextIssueMonth: null,
      hasNextStep,
      following,
      stoppedLabel: pausedProvenanceLabel(e, userNames),
    };
  }

  return out;
}
