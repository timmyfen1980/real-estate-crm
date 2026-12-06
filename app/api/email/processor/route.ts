/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { buildEmailTemplate, buildNewsletterEmail } from '@/lib/emailTemplates'
import { properName } from '@/lib/nameCase'
import { sendFollowupEmail } from '@/lib/outlookSend'
import {
  torontoYearMonth,
  issueKeyFor,
  issueStepFor,
  torontoMonthWindow,
  isIssueApproved,
  getNewsletterCampaignIds,
} from '@/lib/newsletterIssue'
import { readFileSync } from 'fs'
import { join } from 'path'
import { PLATFORM_ACCOUNT_ID } from '@/lib/currentAccount'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const resend = new Resend(process.env.RESEND_API_KEY)

const NEWSLETTER_CAMPAIGN_ID =
  'bb0b2174-639b-43fc-9f03-2bb289210de2'

const MAX_EMAILS_PER_DAY = 96

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization')

  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response('Unauthorized', { status: 401 })
  }

  try {
    // =====================================
    // DAILY SEND CAP
    // =====================================

    const startOfDay = new Date()
    startOfDay.setHours(0, 0, 0, 0)

    const { count: sentToday } = await supabase
      .from('email_logs')
      .select('*', {
        count: 'exact',
        head: true,
      })
      .eq('status', 'sent')
      .gte('sent_at', startOfDay.toISOString())

    const remainingQuota =
      MAX_EMAILS_PER_DAY - (sentToday || 0)

    if (remainingQuota <= 0) {
      return NextResponse.json({
        success: true,
        message: 'Daily email cap reached',
      })
    }

    // =====================================
    // NEWSLETTER - MONTHLY ISSUE MODEL
    // Only the CURRENT month+year's issue may send, only when that
    // issue (YYYY-MM) is approved, and only to active enrollments
    // that have not already received it this month (email_logs
    // check). The issue's content lives at the year-aware slot
    // issueStepFor(year, month): a month with no row there has NO
    // issue — it is blocked loudly below and NEVER falls back to
    // another month's or year's content (Tim, 2026-12-05). The
    // newsletter's current_step / next_send_at are never used or
    // advanced here.
    // =====================================

    let newsletterSent = 0
    // All accounts' newsletter campaign ids — the drip pass below
    // excludes every one of them (the Monthly Issue block owns them).
    let newsletterCampaignIds: string[] = [NEWSLETTER_CAMPAIGN_ID]

    {
      const now = new Date()
      const { year, month } = torontoYearMonth(now)
      const issueKey = issueKeyFor(year, month)
      const issueStep = issueStepFor(year, month)
      // Every account's Monthly Issue campaign (audience 'newsletter')
      // runs the same model with ITS OWN approval, identity, hero and
      // sender. The FC campaign's run is unchanged: plain issue keys,
      // FC identity, CID artwork.
      newsletterCampaignIds = await getNewsletterCampaignIds(supabase)

      // FC newsletter artwork (CID attachments) — loaded lazily, only
      // when the FC campaign actually sends.
      let fcAttachments: any[] | null = null
      const getFcAttachments = () => {
        if (!fcAttachments) {
          const heroB64 = readFileSync(
            join(process.cwd(), 'public', 'email-hero.b64'),
            'utf8'
          ).trim()
          const teamPhotoB64 = readFileSync(
            join(process.cwd(), 'public', 'team-photo.b64'),
            'utf8'
          ).trim()
          fcAttachments = [
            {
              filename: 'hero.png',
              content: heroB64,
              contentType: 'image/png',
              contentId: 'newsletter-hero',
            },
            {
              filename: 'team-photo.jpg',
              content: teamPhotoB64,
              contentType: 'image/jpeg',
              contentId: 'team-photo',
            },
          ]
        }
        return fcAttachments
      }

      for (const nlCampaignId of newsletterCampaignIds) {
        if (newsletterSent >= remainingQuota) break
        const isFcNewsletter = nlCampaignId === NEWSLETTER_CAMPAIGN_ID
        const approved = await isIssueApproved(supabase, issueKey, nlCampaignId)

        if (!approved) {
          console.log(
            `Newsletter issue ${issueKey} is not approved for campaign ${nlCampaignId} - skipping`
          )
          continue
        }

        const { data: nlCampaign } = await supabase
          .from('email_campaigns')
          .select('account_id')
          .eq('id', nlCampaignId)
          .single()
        const nlAccountId = nlCampaign?.account_id as string | undefined
        if (!nlAccountId) continue

        const { data: nlAccount } = await supabase
          .from('accounts')
          .select(
            'name, team_name, info_email, office_phone, brokerage_name, brokerage_logo_url, email_header_image_url, owner_user_id'
          )
          .eq('id', nlAccountId)
          .single()

        // The account owner's photo stands in for the team photo in
        // the signature card of a non-FC newsletter.
        let nlOwnerPhoto: string | null = null
        if (!isFcNewsletter && nlAccount?.owner_user_id) {
          const { data: ownerProfile } = await supabase
            .from('profiles')
            .select('agent_photo_url')
            .eq('id', nlAccount.owner_user_id)
            .single()
          nlOwnerPhoto = ownerProfile?.agent_photo_url || null
        }

        const { data: issueSequence } = await supabase
          .from('email_sequences')
          .select('*')
          .eq('campaign_id', nlCampaignId)
          .eq('step_number', issueStep)
          .single()

        if (!issueSequence) {
          // LOUD by design (Tim, 2026-12-05): a missing issue must
          // never be papered over by sending another month's or
          // year's content. Nothing sends; the gap is equally
          // visible in the issue status (missing_issue) on the
          // newsletter panel and the Tasks page.
          console.error(
            `NEWSLETTER BLOCKED: no issue drafted for ${issueKey} (campaign ${nlCampaignId}, slot ${issueStep}) — nothing sent for this issue.`
          )
          continue
        }

        // Contacts who already received this issue this month.
        // Issue-level, not sequence-level: exactly one issue sends
        // per campaign per month, so any 'sent' log for this
        // campaign inside the month window means this issue was
        // received — regardless of which content row delivered it.
        const window = torontoMonthWindow(now)
        const { data: sentLogs } = await supabase
          .from('email_logs')
          .select('contact_id')
          .eq('campaign_id', nlCampaignId)
          .eq('status', 'sent')
          .gte('sent_at', window.startIso)
          .lt('sent_at', window.endIso)
          .limit(10000)

        const received = new Set(
          (sentLogs || []).map((l: any) => l.contact_id)
        )

        // Active enrollments, oldest first (stable order)
        let enrollments: any[] = []
        const ordered = await supabase
          .from('contact_campaigns')
          .select('id, contact_id, created_at')
          .eq('campaign_id', nlCampaignId)
          .eq('status', 'active')
          .order('created_at', { ascending: true })
          .limit(10000)
        if (ordered.error) {
          const fallback = await supabase
            .from('contact_campaigns')
            .select('id, contact_id')
            .eq('campaign_id', nlCampaignId)
            .eq('status', 'active')
            .limit(10000)
          enrollments = fallback.data || []
        } else {
          enrollments = ordered.data || []
        }

        const nlAttachments = isFcNewsletter ? getFcAttachments() : []

        let campaignSent = 0
        for (const enr of enrollments) {
          if (newsletterSent >= remainingQuota) break
          if (received.has(enr.contact_id)) continue

          const { data: contact } = await supabase
            .from('contacts')
            .select(
              'id, email, first_name, assigned_user_id, account_id'
            )
            .eq('id', enr.contact_id)
            .single()

          if (!contact || !contact.email) continue

          // Consent flags (newsletter path): never send to
          // do-not-contact or opted-out contacts.
          const { data: flags } = await supabase
            .from('contacts')
            .select('do_not_contact, email_opt_in, is_deleted')
            .eq('id', enr.contact_id)
            .single()

          if (flags?.do_not_contact || flags?.email_opt_in === false || flags?.is_deleted) {
            console.log(
              `Newsletter: skipping ${contact.email} (do not contact / opted out)`
            )
            continue
          }

          const { data: sub } = await supabase
            .from('contact_subscriptions')
            .select('unsubscribed')
            .eq('contact_id', enr.contact_id)
            .single()

          if (sub?.unsubscribed) continue

          const siteOrigin = new URL(req.url).origin
          const unsubscribeLink = `${siteOrigin}/api/unsubscribe?contact_id=${enr.contact_id}`

          const rawContent = issueSequence.body_html.replace(
            '{{first_name}}',
            properName(contact.first_name || '')
          )

          const body = isFcNewsletter
            ? buildNewsletterEmail({
                content: rawContent,
                firstName: contact.first_name,
                headline: issueSequence.subject,
                teamName: 'Fennessey Comeau Group',
                teamEmail: 'info@thefcgroup.ca',
                teamPhone: '905 493-7355',
                footerPeople: [
                  { name: 'Tim Fennessey', title: 'Broker', email: 'tim@thefcgroup.ca', phone: '905 493-7355' },
                  { name: 'Aidan Comeau', title: 'Sales Representative', email: 'aidan@thefcgroup.ca', phone: '289 388-6386' },
                  { name: 'Beth Nickle', title: 'Client Care Coordinator', email: 'beth@thefcgroup.ca', phone: '905 668-3800' },
                ],
                brokerageName:
                  'RE/MAX HALLMARK FIRST GROUP REALTY LTD.',
                brokerageLogoUrl: nlAccount?.brokerage_logo_url,
                unsubscribeLink,
                ctaLink: issueSequence.cta_link || null,
                ctaText: issueSequence.cta_text || null,
                // Background hero (production default 'A') paints from
                // the account's canonical hosted hero file.
                heroBgUrl: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/account-assets/${PLATFORM_ACCOUNT_ID}/brand/email-hero.jpg`,
              })
            : buildNewsletterEmail({
                content: rawContent,
                firstName: contact.first_name,
                headline: issueSequence.subject,
                teamName: nlAccount?.team_name || nlAccount?.name || '',
                teamEmail: nlAccount?.info_email || '',
                teamPhone: nlAccount?.office_phone || '',
                brokerageName:
                  nlAccount?.brokerage_name ||
                  'RE/MAX HALLMARK FIRST GROUP REALTY LTD.',
                brokerageLogoUrl: nlAccount?.brokerage_logo_url,
                unsubscribeLink,
                ctaLink: issueSequence.cta_link || null,
                ctaText: issueSequence.cta_text || null,
                heroImageUrl: nlAccount?.email_header_image_url || undefined,
                teamPhotoUrl: nlOwnerPhoto || undefined,
                byline: `BY ${(nlAccount?.team_name || nlAccount?.name || '').toUpperCase()}`,
              })

          const { data: sender } = await supabase
            .from('email_addresses')
            .select('*')
            .eq('account_id', contact.account_id)
            .eq('is_default', true)
            .single()

          // Sender: the account's own default sender row wins. The
          // FC fallback belongs to the FC account only — any other
          // account without a sender row is not configured to send
          // and is skipped (never sent under FC's name).
          const fromEmail = sender
            ? `${sender.name} <${sender.email}>`
            : contact.account_id === PLATFORM_ACCOUNT_ID
              ? 'The FC Group <info@thefcgroup.ca>'
              : null

          if (!fromEmail) {
            console.error(
              `Newsletter skipped for contact ${contact.id}: sending is not configured for this account (no default sender in email_addresses).`
            )
            continue
          }

          console.log(
            `Sending newsletter "${issueSequence.subject}" to ${contact.email}`
          )
          const send = await resend.emails.send({
            from: fromEmail,
            to: contact.email,
            subject: issueSequence.subject,
            html: body,
            attachments: nlAttachments,
          })

          await supabase.from('email_logs').insert({
            account_id: contact.account_id,
            contact_id: enr.contact_id,
            campaign_id: nlCampaignId,
            sequence_id: issueSequence.id,
            subject: issueSequence.subject,
            body_html: body,
            sent_at: new Date().toISOString(),
            status: send?.error ? 'failed' : 'sent',
            resend_id: send?.data?.id,
          })

          received.add(enr.contact_id)
          newsletterSent++
          campaignSent++
        }

        console.log(
          `Newsletter issue ${issueKey} (campaign ${nlCampaignId}): sent ${campaignSent}`
        )
      }
    }

    // =====================================
    // FETCH DUE CAMPAIGNS
    // (Newsletter excluded - handled by the Monthly Issue model above)
    // =====================================

    const { data: campaigns, error } = await supabase
      .from('contact_campaigns')
      .select(`
        id,
        contact_id,
        campaign_id,
        current_step,
        next_send_at
      `)
      .eq('status', 'active')
      .not('campaign_id', 'in', `(${newsletterCampaignIds.join(',')})`)
      .lte('next_send_at', new Date().toISOString())
      .order('next_send_at', { ascending: true })

    if (error) throw error
    console.log(`Found ${(campaigns || []).length} due campaigns`)

    for (
      const [index, c] of (campaigns || []).entries()
    ) {
      console.log(
  `Campaign: ${c.campaign_id} | Contact: ${c.contact_id} | Step: ${c.current_step}`
)
      // =====================================
      // STOP AT DAILY CAP
      // =====================================

      if (index >= remainingQuota - newsletterSent) {
        break
      }

      const {
  data: sequence,
  error: sequenceError,
} = await supabase
  .from('email_sequences')
  .select('*')
  .eq('campaign_id', c.campaign_id)
  .eq('step_number', c.current_step)
  .single()

if (sequenceError || !sequence) {
  // Never let one enrollment's missing step crash the whole run
  // (2026-11-06: a single bad record must not stop everyone's email).
  // Skip it and leave it due so a fixed sequence can pick it up later.
  console.log(
    `Skipping enrollment ${c.id}: no sequence for campaign ${c.campaign_id} step ${c.current_step}`
  )
  continue
}

console.log(`Sequence found: ${sequence.subject}`)

      const {
  data: contact,
  error: contactError,
} = await supabase
  .from('contacts')
  .select(
    'email, first_name, assigned_user_id, account_id, is_deleted'
  )
  .eq('id', c.contact_id)
  .single()

if (contactError || !contact || contact.is_deleted) {
  // The contact is gone (hard-deleted) or deleted in the CRM: retire
  // this enrollment and move on. Throwing here is what let one
  // orphaned enrollment crash every processor run on 2026-11-05/06.
  console.log(
    `Retiring enrollment ${c.id}: contact ${c.contact_id} missing or deleted`
  )
  await supabase
    .from('contact_campaigns')
    .update({
      status: 'completed',
      completed_at: new Date().toISOString(),
    })
    .eq('id', c.id)
  continue
}

if (!contact.email) {
  console.log(
    `Skipping contact with no email: ${c.contact_id}`
  )
  continue
}

console.log(`Contact email: ${contact.email}`)

      // =====================================
      // UNSUBSCRIBE CHECK
      // =====================================

      const { data: sub } = await supabase
        .from('contact_subscriptions')
        .select('unsubscribed')
        .eq('contact_id', c.contact_id)
        .single()

      if (sub?.unsubscribed) {
  console.log(`${contact.email} is unsubscribed`)
  continue
}

      // =====================================
      // AGENT
      // =====================================

      const { data: agent } = await supabase
        .from('profiles')
        .select(
          'full_name, email, phone, agent_photo_url'
        )
        .eq('id', contact.assigned_user_id)
        .single()

      // =====================================
      // ACCOUNT
      // =====================================

      const { data: account } = await supabase
        .from('accounts')
        .select(
          'team_logo_url, brokerage_logo_url, brokerage_name, team_name, email_header_image_url'
        )
        .eq('id', contact.account_id)
        .single()

      // =====================================
      // CTA
      // =====================================

      const ctaLink = sequence.cta_link || null
      const ctaText = sequence.cta_text || null

      // =====================================
      // UNSUBSCRIBE LINK
      // =====================================

      const siteOrigin = new URL(req.url).origin
      const unsubscribeLink = `${siteOrigin}/api/unsubscribe?contact_id=${c.contact_id}`

      // =====================================
      // CONTENT
      // =====================================

      const rawContent = sequence.body_html.replace(
        '{{first_name}}',
        properName(contact.first_name || '')
      )

      const isNewsletter = c.campaign_id === NEWSLETTER_CAMPAIGN_ID
      let body: string
      let attachments: any[] = []
      if (isNewsletter) {
        // Team-branded newsletter: hero + team photo embedded via CID so they
        // always render (no dependency on NEXT_PUBLIC_SITE_URL).
        const heroB64 = readFileSync(join(process.cwd(), 'public', 'email-hero.b64'), 'utf8').trim()
        const teamPhotoB64 = readFileSync(join(process.cwd(), 'public', 'team-photo.b64'), 'utf8').trim()
        attachments = [
          { filename: 'hero.png', content: heroB64, contentType: 'image/png', contentId: 'newsletter-hero' },
          { filename: 'team-photo.jpg', content: teamPhotoB64, contentType: 'image/jpeg', contentId: 'team-photo' },
        ]
        body = buildNewsletterEmail({
          content: rawContent,
          firstName: contact.first_name,
          headline: sequence.subject,
          teamName: 'Fennessey Comeau Group',
          teamEmail: 'info@thefcgroup.ca',
          teamPhone: '905 493-7355',
          footerPeople: [
            { name: 'Tim Fennessey', title: 'Broker', email: 'tim@thefcgroup.ca', phone: '905 493-7355' },
            { name: 'Aidan Comeau', title: 'Sales Representative', email: 'aidan@thefcgroup.ca', phone: '289 388-6386' },
            { name: 'Beth Nickle', title: 'Client Care Coordinator', email: 'beth@thefcgroup.ca', phone: '905 668-3800' },
          ],
          brokerageName: 'RE/MAX HALLMARK FIRST GROUP REALTY LTD.',
          brokerageLogoUrl: account?.brokerage_logo_url,
          unsubscribeLink,
          ctaLink,
          ctaText,
          // Background hero (production default 'A') paints from
          // the account's canonical hosted hero file.
          heroBgUrl: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/account-assets/${PLATFORM_ACCOUNT_ID}/brand/email-hero.jpg`,
        })
      } else {
        body = buildEmailTemplate({
          content: rawContent,
          firstName: contact.first_name,
          agentName: agent?.full_name,
          agentEmail: agent?.email,
          agentPhone: agent?.phone,
          agentPhoto: agent?.agent_photo_url,
          teamLogo: account?.team_logo_url,
          brokerageLogo: account?.brokerage_logo_url,
          brokerageName: account?.brokerage_name,
          unsubscribeLink,
          ctaLink,
          ctaText,
          // Hero: the SENDING account's own header image. Null means
          // no hero at all — never another account's hero route.
          emailHeaderImage: account?.email_header_image_url || undefined,
        })
      }
console.log('Email template built successfully')
      const accountId = contact.account_id

      // =====================================
      // FROM EMAIL
      // =====================================

      const { data: sender } = await supabase
        .from('email_addresses')
        .select('*')
        .eq('account_id', accountId)
        .eq('is_default', true)
        .single()

      // Sender: the account's own default sender row wins. The FC
      // fallback belongs to the FC account only — any other account
      // without a sender row is not configured to send; skip the
      // enrollment (it stays due) rather than send under FC's name.
      const fromEmail = sender
        ? `${sender.name} <${sender.email}>`
        : accountId === PLATFORM_ACCOUNT_ID
          ? 'The FC Group <info@thefcgroup.ca>'
          : null

      if (!fromEmail) {
        console.error(
          `Drip skipped for enrollment ${c.id}: sending is not configured for this account (no default sender in email_addresses).`
        )
        continue
      }

      // =====================================
      // SEND EMAIL
      // Drip/follow-up steps send from the contact's assigned user's
      // own Outlook when that user is connected (Resend fallback via
      // the account default sender otherwise). The newsletter block
      // above does NOT use this — it stays on Resend as the team.
      // =====================================
      console.log(
  `Sending "${sequence.subject}" to ${contact.email}`
)
      const followup = await sendFollowupEmail({
        supabase,
        accountId,
        senderUserId: contact.assigned_user_id || null,
        to: contact.email,
        subject: sequence.subject,
        html: body,
        fallbackFrom: fromEmail,
        ...(attachments.length ? { attachments } : {}),
      })
      const send = followup.error
        ? { error: followup.error, data: null }
        : { error: null, data: { id: followup.resendId } }
console.log(`Sent via ${followup.channel} from ${followup.from}:`, send)
      // =====================================
      // LOG EMAIL
      // =====================================

      await supabase.from('email_logs').insert({
        account_id: accountId,
        contact_id: c.contact_id,
        campaign_id: c.campaign_id,
        sequence_id: sequence.id,
        subject: sequence.subject,
        body_html: body,
        sent_at: new Date().toISOString(),
        status: send?.error ? 'failed' : 'sent',
        resend_id: send?.data?.id,
      })

      const nextStep = c.current_step + 1

      const { data: nextSequence } = await supabase
        .from('email_sequences')
        .select('*')
        .eq('campaign_id', c.campaign_id)
        .eq('step_number', nextStep)
        .single()

      // =====================================
      // COMPLETE CAMPAIGN
      // =====================================

      if (!nextSequence) {
        await supabase
          .from('contact_campaigns')
          .update({
            status: 'completed',
            completed_at: new Date().toISOString(),
          })
          .eq('id', c.id)
      } else {
        let nextDate = new Date()

       // =====================================
// MONTHLY NEWSLETTER LOGIC
// =====================================

if (
  c.campaign_id ===
  NEWSLETTER_CAMPAIGN_ID
) {
  // Look up this contact's newsletter batch
  const { data: campaignRow } = await supabase
    .from('contact_campaigns')
    .select('newsletter_batch')
    .eq('id', c.id)
    .single()

  const batch = campaignRow?.newsletter_batch || 1

  nextDate = new Date()

  // Send on the same day every month as the batch number
  nextDate.setMonth(nextDate.getMonth() + 1)
  nextDate.setDate(batch)
  nextDate.setHours(9, 0, 0, 0)
} else {
          // =====================================
          // NORMAL DRIP CAMPAIGNS
          // =====================================

          nextDate = new Date()

          nextDate.setDate(
            nextDate.getDate() +
              nextSequence.delay_days
          )
        }

        await supabase
          .from('contact_campaigns')
          .update({
            current_step: nextStep,
            next_send_at: nextDate.toISOString(),
          })
          .eq('id', c.id)
      }
    }

    return NextResponse.json({
  success: true,
  campaignsFound: campaigns?.length ?? 0,
})
  }catch (err: any) {
  console.error('EMAIL PROCESSOR FAILED')
  console.error(err)

  return NextResponse.json(
    {
      error: err.message,
    },
    { status: 500 }
  )
}
}