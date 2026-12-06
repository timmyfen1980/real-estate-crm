'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import { getActiveMembership, resolveEffectiveUserId } from '@/lib/currentAccount'
import EmailPreviewModal from '@/components/email/EmailPreviewModal'
import { buildEmailTemplate, buildNewsletterEmail } from '@/lib/emailTemplates'
import {
  getEnrollmentOutlooks,
  fmtOutlookDay,
  newsletterStoppedLabel,
  type EnrollmentOutlook,
} from '@/lib/dripOutlook'

type Campaign = {
  id: string
  name: string
  type: string | null
  audience: string | null
  is_active: boolean
  created_at: string
}

type Sequence = {
  id: string
  campaign_id: string
  step_number: number
  subject: string
  body_html: string
  delay_days: number
  cta_text: string | null
  cta_link: string | null
  created_at: string
}
type CampaignContact = {
  id: string
  contact_id: string
  current_step: number
  next_send_at: string | null
  completed_at: string | null
  paused_at: string | null
  paused_source: string | null
  paused_by_user_id: string | null
  status: string

  contacts: {
    first_name: string | null
    last_name: string | null
    email: string | null
    lifecycle_stage: string | null
  } | null
}

type Contact = {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  lifecycle_stage: string | null
  assigned_user_id: string | null
}

type NewsletterIssueInfo = {
  key: string
  month_name: string
  year: number
  step: number
  subject: string | null
  approved: boolean
  approved_at: string | null
  approved_by: string | null
  skipped: boolean
  missing: boolean
}

type NewsletterIssueStatus = {
  current_issue: NewsletterIssueInfo
  next_issue: NewsletterIssueInfo
  pending_issue: NewsletterIssueInfo | null
  queued_issue: NewsletterIssueInfo | null
  pending_opens_on: string | null
  missing_issue: NewsletterIssueInfo | null
  enrollments: { total: number; active: number; paused: number }
  sent_this_month: number
}

const NEWSLETTER_CAMPAIGN_ID = 'bb0b2174-639b-43fc-9f03-2bb289210de2'

export default function CampaignDetailPage() {
  const params = useParams()

  const campaignId = params.id as string

  const [loading, setLoading] = useState(true)

  const [campaign, setCampaign] = useState<Campaign | null>(null)

  const [sequences, setSequences] = useState<Sequence[]>([])

  const [editingSequence, setEditingSequence] = useState<Sequence | null>(null)

  const [saving, setSaving] = useState(false)
    const [previewOpen, setPreviewOpen] = useState(false)

  const [previewHtml, setPreviewHtml] = useState('')

  const [previewDisplayHtml, setPreviewDisplayHtml] = useState('')

  const [previewSubject, setPreviewSubject] = useState('')

  const nlImagesRef = useRef<{ hero?: string; team?: string }>({})

  const [agent, setAgent] = useState<any>(null)

  const [account, setAccount] = useState<any>(null)
  const [campaignContacts, setCampaignContacts] = useState<CampaignContact[]>([])
  const [outlooks, setOutlooks] = useState<Record<string, EnrollmentOutlook>>({})

  const [showEnrollModal, setShowEnrollModal] = useState(false)

const [availableContacts, setAvailableContacts] = useState<Contact[]>([])

const [selectedContactIds, setSelectedContactIds] = useState<string[]>([])

const [contactSearch, setContactSearch] = useState('')

const [enrolling, setEnrolling] = useState(false)

  const isNewsletterCampaign =
    campaignId === NEWSLETTER_CAMPAIGN_ID || campaign?.audience === 'newsletter'
  const isFcNewsletter = campaignId === NEWSLETTER_CAMPAIGN_ID

  const [issueStatus, setIssueStatus] =
    useState<NewsletterIssueStatus | null>(null)

  const [approvingIssue, setApprovingIssue] = useState<string | null>(null)

  const [skippingIssue, setSkippingIssue] = useState<string | null>(null)

  useEffect(() => {
    if (!isNewsletterCampaign) return

    fetch('/api/admin/newsletter-issue')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setIssueStatus(d))
      .catch(() => setIssueStatus(null))
  }, [isNewsletterCampaign])

  const handleApproveIssue = async (issue: string) => {
    setApprovingIssue(issue)

    try {
      const res = await fetch('/api/admin/newsletter-issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issue }),
      })

      const data = await res.json()

      if (data.issue_status) setIssueStatus(data.issue_status)
      window.dispatchEvent(new Event('rea:counts-refresh'))
    } finally {
      setApprovingIssue(null)
    }
  }

  const handleSkipIssue = async (issue: string) => {
    setSkippingIssue(issue)

    try {
      const res = await fetch('/api/admin/newsletter-issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'skip', issue }),
      })

      const data = await res.json()

      if (data.issue_status) setIssueStatus(data.issue_status)
      window.dispatchEvent(new Event('rea:counts-refresh'))
    } finally {
      setSkippingIssue(null)
    }
  }

  useEffect(() => {
    const load = async () => {
      setLoading(true)

      const { data: campaignData } = await supabase
        .from('email_campaigns')
        .select('*')
        .eq('id', campaignId)
        .single()

      const { data: sequenceData } = await supabase
        .from('email_sequences')
        .select('*')
        .eq('campaign_id', campaignId)
        .order('step_number', { ascending: true })

      setCampaign(campaignData || null)
      setSequences(sequenceData || [])
      const { data: campaignContactsData } = await supabase
  .from('contact_campaigns')
  .select(`
    id,
    contact_id,
    current_step,
    next_send_at,
    completed_at,
    paused_at,
    paused_source,
    paused_by_user_id,
    status,
    contacts (
      first_name,
      last_name,
      email,
      lifecycle_stage
    )
  `)
  .eq('campaign_id', campaignId)
  .order('next_send_at', { ascending: true })

setCampaignContacts(
  ((campaignContactsData || []) as unknown as CampaignContact[])
)
// Real per-contact outlook for the Current Step / Next Send columns
// (shared logic in lib/dripOutlook.ts — for the newsletter the raw
// current_step / next_send_at are frozen at enrollment and must
// never be printed; Tim, 2026-12-05).
setOutlooks(
  await getEnrollmentOutlooks(
    supabase,
    ((campaignContactsData || []) as any[]).map((item: any) => ({
      id: item.id,
      contact_id: item.contact_id,
      campaign_id: campaignId,
      status: item.status,
      current_step: item.current_step,
      next_send_at: item.next_send_at,
      completed_at: item.completed_at,
      paused_at: item.paused_at,
      paused_source: item.paused_source,
      paused_by_user_id: item.paused_by_user_id,
    })),
    { [campaignId]: campaignData?.audience || null }
  )
)
const enrolledIds =
  (campaignContactsData || []).map(
    (item: any) => item.contact_id
  )

const { data: availableContactsData } = await supabase
  .from('contacts')
  .select(`
    id,
    first_name,
    last_name,
    email,
    lifecycle_stage,
    assigned_user_id
  `)
  .eq('is_deleted', false)
  .eq('email_opt_in', true)

const filteredAvailable =
  (availableContactsData || []).filter(
    (contact: any) =>
      !enrolledIds.includes(contact.id)
  )

setAvailableContacts(filteredAvailable)
            const {
        data: { user },
      } = await supabase.auth.getUser()

      if (user) {
        const membership = await getActiveMembership(supabase, user.id)
        const effectiveUserId = await resolveEffectiveUserId(supabase, user.id, membership)
        const { data: profile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', effectiveUserId)
          .single()

        let accountData = null

        if (membership?.account_id) {
          const { data } = await supabase
            .from('accounts')
            .select('*')
            .eq('id', membership.account_id)
            .single()

          accountData = data
        }

        setAgent(profile)
        setAccount(accountData)
      }
      setLoading(false)
    }

    if (campaignId) {
      load()
    }
  }, [campaignId])

const handleSave = async () => {
  if (!editingSequence) return

  setSaving(true)

  const isNew =
    editingSequence.id.startsWith('new-')

  if (isNew) {
    const { data, error } = await supabase
      .from('email_sequences')
      .insert([
        {
          campaign_id: campaignId,
          step_number: editingSequence.step_number,
          subject: editingSequence.subject,
          body_html: editingSequence.body_html,
          delay_days: editingSequence.delay_days,
          cta_text: editingSequence.cta_text,
          cta_link: editingSequence.cta_link,
        },
      ])
      .select()
      .single()

    if (!error && data) {
      setSequences((prev) => [
        ...prev,
        data,
      ])

      setEditingSequence(null)
    }
  } else {
    const { error } = await supabase
      .from('email_sequences')
      .update({
        subject: editingSequence.subject,
        body_html: editingSequence.body_html,
        delay_days: editingSequence.delay_days,
        cta_text: editingSequence.cta_text,
        cta_link: editingSequence.cta_link,
      })
      .eq('id', editingSequence.id)

    if (!error) {
      setSequences((prev) =>
        prev.map((seq) =>
          seq.id === editingSequence.id
            ? editingSequence
            : seq
        )
      )

      setEditingSequence(null)
    }
  }

  setSaving(false)
}
const handleEnrollContacts = async () => {
  if (selectedContactIds.length === 0) return

  setEnrolling(true)

  const rows = selectedContactIds.map((contactId) => ({
    contact_id: contactId,
    campaign_id: campaignId,
    status: 'active',
    current_step: 1,
    next_send_at: new Date().toISOString(),
  }))

  const { error } = await supabase
    .from('contact_campaigns')
    .insert(rows)

  if (!error) {
    window.location.reload()
  }

  setEnrolling(false)
}
const handlePauseContact = async (id: string) => {
  // Pause provenance (Tim, 2026-12-05): stamp when + who turned it off.
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const pausedAt = new Date().toISOString()
  const { error } = await supabase
    .from('contact_campaigns')
    .update({
      status: 'paused',
      paused_at: pausedAt,
      paused_source: 'manual',
      paused_by_user_id: user?.id ?? null,
    })
    .eq('id', id)

  if (error) {
    console.error('PAUSE ENROLLMENT ERROR:', error)
    alert('Failed to pause — please try again')
    return
  }

  setCampaignContacts((prev) =>
    prev.map((item) =>
      item.id === id
        ? {
            ...item,
            status: 'paused',
            paused_at: pausedAt,
            paused_source: 'manual',
            paused_by_user_id: user?.id ?? null,
          }
        : item
    )
  )
}

const handleResumeContact = async (id: string) => {
  const { error } = await supabase
    .from('contact_campaigns')
    .update({
      status: 'active',
      paused_at: null,
      paused_source: null,
      paused_by_user_id: null,
    })
    .eq('id', id)

  if (error) {
    console.error('RESUME ENROLLMENT ERROR:', error)
    alert('Failed to resume — please try again')
    return
  }

  setCampaignContacts((prev) =>
    prev.map((item) =>
      item.id === id
        ? {
            ...item,
            status: 'active',
            paused_at: null,
            paused_source: null,
            paused_by_user_id: null,
          }
        : item
    )
  )
}

const handleRemoveContact = async (id: string) => {
  const { error } = await supabase
    .from('contact_campaigns')
    .delete()
    .eq('id', id)

  if (error) {
    console.error('REMOVE ENROLLMENT ERROR:', error)
    alert('Failed to remove — please try again')
    return
  }

  setCampaignContacts((prev) =>
    prev.filter((item) => item.id !== id)
  )
}
const handlePreview = async (sequence: Sequence) => {
  if (!agent || !account) return

  if (isNewsletterCampaign) {
    if (!isFcNewsletter) {
      // Another account's Monthly Issue: the same template and
      // system, rendered with THAT account's identity — its name,
      // info email, phone, hero image and the owner's photo. No FC
      // artwork or names anywhere.
      let ownerPhoto = ''
      if (account?.owner_user_id) {
        const { data: op } = await supabase
          .from('profiles')
          .select('agent_photo_url')
          .eq('id', account.owner_user_id)
          .single()
        ownerPhoto = op?.agent_photo_url || ''
      }
      const nlTeamName = account?.team_name || account?.name || ''
      const html = buildNewsletterEmail({
        content: sequence.body_html,
        firstName: 'John',
        headline: sequence.subject,
        teamName: nlTeamName,
        teamEmail: account?.info_email || '',
        teamPhone: account?.office_phone || '',
        brokerageName:
          account?.brokerage_name || 'RE/MAX HALLMARK FIRST GROUP REALTY LTD.',
        brokerageLogoUrl: account?.brokerage_logo_url || '',
        unsubscribeLink: `${process.env.NEXT_PUBLIC_SITE_URL}/api/unsubscribe?contact_id=test`,
        ctaLink: sequence.cta_link || null,
        ctaText: sequence.cta_text || null,
        heroImageUrl: account?.email_header_image_url || undefined,
        teamPhotoUrl: ownerPhoto || undefined,
        byline: `BY ${nlTeamName.toUpperCase()}`,
      })
      setPreviewHtml(html)
      setPreviewDisplayHtml(html)
      setPreviewSubject(sequence.subject)
      setPreviewOpen(true)
      return
    }

    // Preview the REAL newsletter design — the same template the
    // processor sends subscribers (Tim, 2026-10-22) — not the
    // standard drip wrapper. The design references its hero + team
    // photo as CID attachments; for on-screen display, swap those
    // for data URIs of the exact same files. previewHtml (what the
    // test-send posts) keeps the CID references, and the send-test
    // route attaches the files so the test matches the real send.
    try {
      if (!nlImagesRef.current.hero) {
        const t = await (await fetch('/email-hero.b64')).text()
        nlImagesRef.current.hero = `data:image/png;base64,${t.trim()}`
      }
      if (!nlImagesRef.current.team) {
        const t = await (await fetch('/team-photo.b64')).text()
        nlImagesRef.current.team = `data:image/jpeg;base64,${t.trim()}`
      }
    } catch {}

    const html = buildNewsletterEmail({
      content: sequence.body_html,
      firstName: 'John',
      headline: sequence.subject,
      teamName: 'Fennessey Comeau Group',
      teamEmail: 'info@thefcgroup.ca',
      teamPhone: '905 493-7355',
      brokerageName: 'RE/MAX HALLMARK FIRST GROUP REALTY LTD.',
      brokerageLogoUrl: account.brokerage_logo_url || '',
      unsubscribeLink: `${process.env.NEXT_PUBLIC_SITE_URL}/api/unsubscribe?contact_id=test`,
      ctaLink: sequence.cta_link || null,
      ctaText: sequence.cta_text || null,
    })

    setPreviewHtml(html)
    setPreviewDisplayHtml(
      html
        .replaceAll('cid:newsletter-hero', nlImagesRef.current.hero || '')
        .replaceAll('cid:team-photo', nlImagesRef.current.team || '')
    )
    setPreviewSubject(sequence.subject)
    setPreviewOpen(true)
    return
  }

  const html = buildEmailTemplate({
    content: sequence.body_html,
    firstName: 'John',
    agentName: agent.full_name || '',
    agentEmail: agent.email || '',
    agentPhone: agent.phone || '',
    agentPhoto: agent.agent_photo_url || '',
    teamLogo: account.team_logo_url || '',
    brokerageLogo: account.brokerage_logo_url || '',
    brokerageName: account.brokerage_name || '',
    unsubscribeLink: `${process.env.NEXT_PUBLIC_SITE_URL}/api/unsubscribe?contact_id=test`,
    ctaLink: sequence.cta_link || '',
    ctaText: sequence.cta_text || '',
    emailHeaderImage: account.email_header_image_url || '',
  })

  setPreviewHtml(html)
  setPreviewDisplayHtml(html)
  setPreviewSubject(sequence.subject)
  setPreviewOpen(true)
}
  if (loading) {
    return (
      <div className="text-center py-20 text-gray-500">
        Loading campaign...
      </div>
    )
  }

  if (!campaign) {
    return (
      <div className="text-center py-20">

        <h1 className="text-2xl font-bold mb-4">
          Campaign Not Found
        </h1>

        <Link
          href="/dashboard/campaigns"
          className="text-blue-600 hover:underline"
        >
          Back to Campaigns
        </Link>

      </div>
    )
  }

  const pendingIssue = issueStatus?.pending_issue || null

  // Newsletter campaign: show NEXT month's issue first (Tim,
  // 2026-10-22). Issues live at year-aware slots (Dec 2026 = 100,
  // Jan 2027 = 101, ... — see lib/newsletterIssue.ts issueStepFor);
  // the upcoming issue's row leads when it exists, then the current
  // issue's, with the archived 2026–27 steps (1–12) after the live
  // issues.
  const displaySequences = (() => {
    if (!isNewsletterCampaign) return sequences
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Toronto',
      year: 'numeric',
      month: 'numeric',
    }).formatToParts(new Date())
    const torontoYear = Number(
      parts.find((p) => p.type === 'year')?.value
    )
    const torontoMonth = Number(
      parts.find((p) => p.type === 'month')?.value
    )
    const issueStep = (y: number, m: number) =>
      100 + (y - 2026) * 12 + m - 12
    const nextYear = torontoMonth === 12 ? torontoYear + 1 : torontoYear
    const nextMonth = torontoMonth === 12 ? 1 : torontoMonth + 1
    for (const step of [
      issueStep(nextYear, nextMonth),
      issueStep(torontoYear, torontoMonth),
    ]) {
      const idx = sequences.findIndex((s) => s.step_number === step)
      if (idx > 0) {
        return [...sequences.slice(idx), ...sequences.slice(0, idx)]
      }
      if (idx === 0) return sequences
    }
    return sequences
  })()

  return (
    <div className="max-w-5xl mx-auto">

      {/* HEADER */}
      <div className="mb-10">

        <Link
          href="/dashboard/campaigns"
          className="text-sm text-gray-500 hover:text-black transition"
        >
          ← Back to Campaigns
        </Link>

        <div className="flex items-center justify-between mt-4">

  <div>

    <h1 className="text-4xl font-bold text-gray-900">
      {campaign.name}
    </h1>

  </div>

  <button
    onClick={() => {
      const nextStep =
        sequences.length + 1

      const newSequence: Sequence = {
        id: `new-${Date.now()}`,
        campaign_id: campaignId,
        step_number: nextStep,
        subject: '',
        body_html: '',
        delay_days: 0,
        cta_text: '',
        cta_link: '',
        created_at: new Date().toISOString(),
      }

      setEditingSequence(newSequence)
    }}
    className="bg-black text-white px-5 py-3 rounded-xl text-sm font-medium hover:opacity-90 transition"
  >
    Add Email
  </button>

</div>

      </div>

      {/* NEWSLETTER ISSUE PANEL */}
      {isNewsletterCampaign && (
        <div className="mb-10 bg-white border rounded-2xl shadow-sm px-8 py-6">
          <div className="text-xs uppercase tracking-wide text-gray-400 font-semibold mb-3">
            Monthly Issue — Approval Gate
          </div>

          {issueStatus ? (
            <div className="space-y-4">
              {issueStatus.missing_issue && (
                <div className="bg-red-50 border border-red-300 text-red-800 rounded-xl px-4 py-3">
                  <div className="font-semibold">
                    ⚠ No {issueStatus.missing_issue.month_name}{' '}
                    {issueStatus.missing_issue.year} issue has been drafted
                  </div>
                  <div className="text-sm mt-1">
                    Nothing can send for{' '}
                    {issueStatus.missing_issue.month_name} until an issue
                    is created — the sender never substitutes another
                    month&apos;s content.
                  </div>
                </div>
              )}
              {pendingIssue ? (
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div>
                    <div className="font-semibold text-gray-900">
                      {pendingIssue.month_name}{' '}
                      {pendingIssue.year} issue
                    </div>

                    <div className="text-sm text-gray-500">
                      {pendingIssue.subject || 'No content yet'}
                      {' • Enrolled: '}
                      {issueStatus.enrollments.total} (
                      {issueStatus.enrollments.active} active,{' '}
                      {issueStatus.enrollments.paused} paused)
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={function () {
                        handleApproveIssue(pendingIssue.key)
                      }}
                      disabled={approvingIssue !== null || skippingIssue !== null}
                      className="bg-black text-white px-4 py-2 rounded-xl text-sm hover:opacity-90 transition disabled:opacity-50"
                    >
                      {approvingIssue === pendingIssue.key
                        ? 'Approving…'
                        : `Approve ${pendingIssue.month_name} issue — start sending`}
                    </button>
                    <button
                      onClick={function () {
                        handleSkipIssue(pendingIssue.key)
                      }}
                      disabled={approvingIssue !== null || skippingIssue !== null}
                      className="border px-4 py-2 rounded-xl text-sm text-gray-600 hover:bg-gray-100 transition disabled:opacity-50"
                    >
                      {skippingIssue === pendingIssue.key
                        ? 'Skipping…'
                        : `Skip ${pendingIssue.month_name}`}
                    </button>
                  </div>
                </div>
              ) : issueStatus.queued_issue ? (
                <div>
                  <div className="font-semibold text-gray-900">
                    {issueStatus.queued_issue.month_name}{' '}
                    {issueStatus.queued_issue.year} issue
                  </div>

                  <div className="text-sm text-gray-500">
                    {issueStatus.queued_issue.subject || 'No content yet'}
                    {' • Approval opens '}
                    {issueStatus.pending_opens_on
                      ? new Date(
                          issueStatus.pending_opens_on + 'T12:00:00'
                        ).toLocaleDateString('en-CA', {
                          month: 'long',
                          day: 'numeric',
                        })
                      : ''}
                  </div>
                </div>
              ) : (
                <div className="text-sm text-gray-500">
                  Nothing is waiting on approval — every upcoming issue
                  has been approved or skipped.
                </div>
              )}

              <p className="text-xs text-gray-400">
                An issue can only send during its own month, only after it
                has been approved, and only to subscribers who have not
                received it yet this month. Approving also un-pauses all
                newsletter enrollments.
              </p>
            </div>
          ) : (
            <div className="text-sm text-gray-500">
              Loading issue status…
            </div>
          )}
        </div>
      )}

      {/* EMAILS */}
      <div className="space-y-6">

        {displaySequences.map((sequence, index) => (
          <div
            key={sequence.id}
            className="relative"
          >

            {index !== displaySequences.length - 1 && (
              <div
                className="absolute left-[31px] top-[76px] w-[2px] bg-gray-200"
                style={{ height: 'calc(100% + 24px)' }}
              />
            )}

            <div className="flex gap-6">

              {/* DAY */}
              <div className="relative z-10">

                <div className="h-16 w-16 rounded-full bg-black text-white flex items-center justify-center font-bold text-sm shadow-sm text-center leading-tight">
                   {campaign.name === 'Monthly Homeowner Newsletter' ? (
    <>
      Monthly
      <br />
      1st • 9AM
    </>
  ) : (
    <>
      Day
      <br />
      {sequence.delay_days}
    </>
  )}

</div>

              </div>

              {/* CARD */}
              <div className="flex-1 bg-white border rounded-2xl shadow-sm overflow-hidden">

                <div className="px-8 py-7">

                  <div className="flex items-start justify-between gap-4 mb-5">

                    <div>

                      <div className="text-xs uppercase tracking-wide text-gray-400 font-semibold mb-2">
                        Email {sequence.step_number}
                      </div>

                      <h2 className="text-2xl font-semibold text-gray-900 leading-tight">
                        {sequence.subject}
                      </h2>

                    </div>

                   <div className="flex items-center gap-3">

  <button
    onClick={() => handlePreview(sequence)}
    className="border px-4 py-2 rounded-xl text-sm hover:bg-gray-100 transition"
  >
    Preview
  </button>

  <button
    onClick={() => setEditingSequence(sequence)}
    className="bg-black text-white px-4 py-2 rounded-xl text-sm hover:opacity-90 transition"
  >
    Edit Email
  </button>

</div>

                  </div>

                  <div
                    className="text-gray-600 leading-7 text-[15px]"
                    dangerouslySetInnerHTML={{
                      __html:
                        sequence.body_html.length > 280
                          ? `${sequence.body_html.substring(0, 280)}...`
                          : sequence.body_html,
                    }}
                  />

                </div>

              </div>

            </div>

          </div>
        ))}
{/* ACTIVE CONTACTS */}
<div className="mt-16">

  <div className="flex items-center justify-between mb-6">

    <div>

      <h2 className="text-2xl font-bold text-gray-900">
        Active Campaign Contacts
      </h2>

      <p className="text-gray-500 mt-1">
        Contacts currently enrolled in this automation
      </p>

    </div>

    <div className="inline-flex items-center rounded-full bg-black text-white px-4 py-2 text-sm font-medium">
      {campaignContacts.length} Active
    </div>

  </div>

  <div className="bg-white border rounded-2xl shadow-sm overflow-hidden">

    {campaignContacts.length === 0 ? (
      <div className="p-10 text-center text-gray-500">
        No contacts enrolled in this campaign yet.
      </div>
    ) : (
      <table className="w-full">

        <thead className="bg-gray-50 border-b text-sm text-gray-500">
          <tr>

            <th className="text-left px-6 py-4 font-medium">
              Contact
            </th>

            <th className="text-left px-6 py-4 font-medium">
              Lifecycle
            </th>

            <th className="text-left px-6 py-4 font-medium">
              Current Step
            </th>

            <th className="text-left px-6 py-4 font-medium">
              Next Send
            </th>

            <th className="text-left px-6 py-4 font-medium">
              Status
            </th>
            <th className="text-right px-6 py-4 font-medium">
  Actions
</th>

          </tr>
        </thead>

        <tbody>

      {campaignContacts.map((item) => (

  <tr
    key={item.id}
    className="border-b last:border-b-0"
  >

    <td className="px-6 py-5">

      <div className="font-semibold text-gray-900">
        {item.contacts?.first_name} {item.contacts?.last_name}
      </div>

      <div className="text-sm text-gray-500 mt-1">
        {item.contacts?.email}
      </div>

    </td>

    <td className="px-6 py-5 text-sm text-gray-700">
      {item.contacts?.lifecycle_stage || '—'}
    </td>

    <td className="px-6 py-5">
      <div className="inline-flex items-center rounded-full bg-blue-100 text-blue-700 px-3 py-1 text-sm font-medium">
        {isNewsletterCampaign ? 'Monthly issue' : `Email ${item.current_step}`}
      </div>
    </td>

    <td className="px-6 py-5 text-sm text-gray-700">

      {isNewsletterCampaign ? (
        item.status === 'active' ? (
          outlooks[item.id] && outlooks[item.id].nextIssueMonth ? (
            `Next issue: ${outlooks[item.id].nextIssueMonth}`
          ) : (
            'Enrolled'
          )
        ) : (
          outlooks[item.id]?.stoppedLabel || newsletterStoppedLabel(item)
        )
      ) : item.status === 'paused' ? (
        <div>{outlooks[item.id]?.stoppedLabel || 'Paused'}</div>
      ) : (
        <>
          <div>
            {item.next_send_at &&
            (!outlooks[item.id] || outlooks[item.id].hasNextStep)
              ? new Date(item.next_send_at).toLocaleDateString()
              : 'Completed'}
          </div>
          {item.status === 'active' &&
            outlooks[item.id]?.following.map(f => (
              <div key={f.step} className="text-xs text-gray-500">
                Step {f.step} ~{fmtOutlookDay(f.dateIso)}
              </div>
            ))}
        </>
      )}

    </td>

    <td className="px-6 py-5">

      {item.status === 'active' ? (
        <div className="inline-flex items-center rounded-full bg-green-100 text-green-700 px-3 py-1 text-sm font-medium">
          Active
        </div>
      ) : item.status === 'paused' ? (
        <div className="inline-flex items-center rounded-full bg-yellow-100 text-yellow-700 px-3 py-1 text-sm font-medium">
          Paused
        </div>
      ) : (
        <div className="inline-flex items-center rounded-full bg-gray-200 text-gray-700 px-3 py-1 text-sm font-medium">
          {item.status}
        </div>
      )}

    </td>

    <td className="px-6 py-5">

      <div className="flex items-center justify-end gap-2">

        {item.status === 'active' ? (
          <button
            onClick={() => handlePauseContact(item.id)}
            className="border px-3 py-2 rounded-lg text-sm hover:bg-gray-100 transition"
          >
            Pause
          </button>
        ) : (
          <button
            onClick={() => handleResumeContact(item.id)}
            className="border px-3 py-2 rounded-lg text-sm hover:bg-gray-100 transition"
          >
            Resume
          </button>
        )}

        <button
          onClick={() => handleRemoveContact(item.id)}
          className="border border-red-200 text-red-600 px-3 py-2 rounded-lg text-sm hover:bg-red-50 transition"
        >
          Remove
        </button>

      </div>

    </td>

  </tr>

))}
        </tbody>

      </table>
    )}

  </div>

</div>
      </div>

      {/* EDIT MODAL */}
      {editingSequence && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6">

          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto">

            <div className="p-8 border-b">

              <div className="flex items-center justify-between">

                <h2 className="text-2xl font-bold">
                  Edit Campaign Email
                </h2>

                <button
                  onClick={() => setEditingSequence(null)}
                  className="text-2xl text-gray-400 hover:text-black"
                >
                  ×
                </button>

              </div>

            </div>

            <div className="p-8 space-y-6">

              <div>

                <label className="block text-sm font-medium mb-2">
                  Subject Line
                </label>

                <input
                  value={editingSequence.subject}
                  onChange={(e) =>
                    setEditingSequence({
                      ...editingSequence,
                      subject: e.target.value,
                    })
                  }
                  className="w-full border rounded-xl px-4 py-3"
                />

              </div>

              <div>

                <label className="block text-sm font-medium mb-2">
                  Delay Before Sending (Days)
                </label>

                <input
                  type="number"
                  value={editingSequence.delay_days}
                  onChange={(e) =>
                    setEditingSequence({
                      ...editingSequence,
                      delay_days: Number(e.target.value),
                    })
                  }
                  className="w-40 border rounded-xl px-4 py-3"
                />

              </div>

              <div className="space-y-4">

  <div className="flex items-center justify-between">

    <label className="block text-sm font-medium">
      Email Content
    </label>

    <div className="flex items-center gap-2 flex-wrap">

      <button
        type="button"
        onClick={() =>
          setEditingSequence({
            ...editingSequence,
            body_html:
              `${editingSequence.body_html} {{first_name}}`,
          })
        }
        className="text-xs border rounded-full px-3 py-1 hover:bg-gray-100 transition"
      >
        + First Name
      </button>

      <button
        type="button"
        onClick={() =>
          setEditingSequence({
            ...editingSequence,
            body_html:
              `${editingSequence.body_html}\n\n<p><strong>Market Insight:</strong></p>`,
          })
        }
        className="text-xs border rounded-full px-3 py-1 hover:bg-gray-100 transition"
      >
        + Market Section
      </button>

      <button
        type="button"
        onClick={() =>
          setEditingSequence({
            ...editingSequence,
            body_html:
              `${editingSequence.body_html}\n\n<p>Let me know if you'd like to schedule a quick call.</p>`,
          })
        }
        className="text-xs border rounded-full px-3 py-1 hover:bg-gray-100 transition"
      >
        + Consultation CTA
      </button>

    </div>

  </div>

  <div className="rounded-2xl border bg-gray-50 p-4 text-sm text-gray-600 leading-7">

    <div className="font-semibold text-gray-900 mb-2">
      Writing Guidelines
    </div>

    <ul className="space-y-1 list-disc pl-5">
      <li>Keep emails conversational and relationship-focused</li>
      <li>Avoid overly aggressive sales language</li>
      <li>Use short paragraphs for mobile readability</li>
      <li>Encourage replies and conversations</li>
      <li>Educational emails perform best</li>
    </ul>

  </div>

  <textarea
    value={editingSequence.body_html}
    onChange={(e) =>
      setEditingSequence({
        ...editingSequence,
        body_html: e.target.value,
      })
    }
    className="w-full border rounded-2xl px-5 py-5 min-h-[350px] leading-7"
  />

</div>
<div className="rounded-2xl border bg-blue-50 p-5">

  <div className="font-semibold text-blue-900 mb-2">
    CTA Best Practices
  </div>

  <div className="text-sm text-blue-800 leading-7">
    Use one clear action per email.
    Examples:
    book a consultation,
    request a valuation,
    browse listings,
    or reply directly to the agent.
  </div>

</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

                <div>

                  <label className="block text-sm font-medium mb-2">
                    CTA Button Text
                  </label>

                  <input
                    value={editingSequence.cta_text || ''}
                    onChange={(e) =>
                      setEditingSequence({
                        ...editingSequence,
                        cta_text: e.target.value,
                      })
                    }
                    className="w-full border rounded-xl px-4 py-3"
                  />

                </div>

                <div>

                  <label className="block text-sm font-medium mb-2">
                    CTA Link
                  </label>

                  <input
                    value={editingSequence.cta_link || ''}
                    onChange={(e) =>
                      setEditingSequence({
                        ...editingSequence,
                        cta_link: e.target.value,
                      })
                    }
                    className="w-full border rounded-xl px-4 py-3"
                  />

                </div>

              </div>

            </div>

            <div className="p-8 border-t flex items-center justify-end gap-4">

              <button
                onClick={() => setEditingSequence(null)}
                className="border px-6 py-3 rounded-xl hover:bg-gray-100 transition"
              >
                Cancel
              </button>

              <button
                onClick={handleSave}
                disabled={saving}
                className="bg-black text-white px-6 py-3 rounded-xl hover:opacity-90 transition disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>

            </div>

          </div>

        </div>
      )}

         {/* ENROLL CONTACTS MODAL */}
{showEnrollModal && (
  <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6">

    <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">

      <div className="p-8 border-b flex items-center justify-between">

        <div>

          <h2 className="text-2xl font-bold">
            Add Contacts To Campaign
          </h2>

          <p className="text-gray-500 mt-1">
            Enroll contacts into this automation workflow
          </p>

        </div>

        <button
          onClick={() => setShowEnrollModal(false)}
          className="text-2xl text-gray-400 hover:text-black"
        >
          ×
        </button>

      </div>

      <div className="p-8 border-b">

        <input
          placeholder="Search contacts..."
          value={contactSearch}
          onChange={(e) => setContactSearch(e.target.value)}
          className="w-full border rounded-2xl px-5 py-4"
        />

      </div>

      <div className="flex-1 overflow-y-auto">

        {availableContacts
          .filter((contact) => {
            const full =
              `${contact.first_name || ''} ${contact.last_name || ''} ${contact.email || ''}`.toLowerCase()

            return full.includes(contactSearch.toLowerCase())
          })
          .map((contact) => {

            const selected =
              selectedContactIds.includes(contact.id)

            return (
              <button
                key={contact.id}
                type="button"
                onClick={() => {
                  if (selected) {
                    setSelectedContactIds((prev) =>
                      prev.filter((id) => id !== contact.id)
                    )
                  } else {
                    setSelectedContactIds((prev) => [
                      ...prev,
                      contact.id,
                    ])
                  }
                }}
                className={`w-full text-left px-8 py-5 border-b hover:bg-gray-50 transition ${
                  selected ? 'bg-blue-50' : ''
                }`}
              >

                <div className="flex items-center justify-between">

                  <div>

                    <div className="font-semibold text-gray-900">
                      {contact.first_name} {contact.last_name}
                    </div>

                    <div className="text-sm text-gray-500 mt-1">
                      {contact.email}
                    </div>

                  </div>

                  <div className="flex items-center gap-3">

                    <div className="text-sm text-gray-500">
                      {contact.lifecycle_stage || '—'}
                    </div>

                    {selected && (
                      <div className="h-5 w-5 rounded-full bg-black text-white flex items-center justify-center text-xs">
                        ✓
                      </div>
                    )}

                  </div>

                </div>

              </button>
            )
          })}

      </div>

      <div className="p-8 border-t flex items-center justify-between">

        <div className="text-sm text-gray-500">
          {selectedContactIds.length} selected
        </div>

        <div className="flex items-center gap-4">

          <button
            onClick={() => setShowEnrollModal(false)}
            className="border px-6 py-3 rounded-xl hover:bg-gray-100 transition"
          >
            Cancel
          </button>

          <button
            onClick={handleEnrollContacts}
            disabled={enrolling}
            className="bg-black text-white px-6 py-3 rounded-xl hover:opacity-90 transition disabled:opacity-50"
          >
            {enrolling
              ? 'Adding Contacts...'
              : 'Add To Campaign'}
          </button>

        </div>

      </div>

    </div>

  </div>
)}

<EmailPreviewModal
  isOpen={previewOpen}
  onCloseAction={() => setPreviewOpen(false)}
  html={previewDisplayHtml}
  subject={previewSubject}
  bodyHtml={previewHtml}
  ctaText={null}
  ctaLink={null}
/>

    </div>
  )
}