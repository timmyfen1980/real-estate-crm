import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { Resend } from 'resend'
import { buildEmailTemplate } from '@/lib/emailTemplates'
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  PLATFORM_ACCOUNT_ID,
  resolveActiveMembership,
} from '@/lib/currentAccount'

const resend = new Resend(process.env.RESEND_API_KEY)

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const { subject, body_html, cta_text, cta_link } = body

    const cookieStore = await cookies()
    
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll()
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          },
        },
      }
    )

    const { data: { user }, error: userError } = await supabase.auth.getUser()

    if (userError || !user || !user.email) {
      return NextResponse.json({ error: 'Unauthorized - please log in again' }, { status: 401 })
    }

    // Sender resolution (both branches below send as the ACTIVE
    // account): the account's default email_addresses row wins; the
    // FC fallback belongs to the FC account only; any other account
    // without a sender row is not configured to send.
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
    const activeMembership = await resolveActiveMembership(
      adminClient,
      user.id,
      cookieStore.get('fc_active_account_id')?.value
    )
    const activeAccountId = activeMembership?.account_id || null

    const { data: activeSender } = activeAccountId
      ? await adminClient
          .from('email_addresses')
          .select('*')
          .eq('account_id', activeAccountId)
          .eq('is_default', true)
          .single()
      : { data: null }

    const fromEmail = activeSender
      ? `${activeSender.name} <${activeSender.email}>`
      : activeAccountId === PLATFORM_ACCOUNT_ID
        ? 'The FC Group <info@thefcgroup.ca>'
        : null

    if (!fromEmail) {
      return NextResponse.json(
        { error: 'Sending is not configured for this account' },
        { status: 400 }
      )
    }

    let html: string;
    let attachments: any[] = [];

    // Check if body_html is already a fully-rendered email (from preview)
    // If so, send it directly without re-wrapping
    const isAlreadyRendered = body_html && (
      body_html.includes('max-width:600px') ||
      body_html.includes('background:#e5e7eb') ||
      body_html.includes('<!-- EMAIL CARD -->')
    );

    if (isAlreadyRendered) {
      // Already a full email - send as-is
      html = body_html;
      // Newsletter-design emails reference their hero + team photo
      // as CID attachments (the same files the production processor
      // attaches) — attach them here too, so the test renders in
      // the recipient's inbox exactly like the real send.
      try {
        // The CID hero/team-photo files are the FC account's own
        // assets — only attach them for the FC account.
        if (activeAccountId === PLATFORM_ACCOUNT_ID && html.includes('cid:newsletter-hero')) {
          attachments.push({
            filename: 'hero.png',
            content: readFileSync(join(process.cwd(), 'public', 'email-hero.b64'), 'utf8').trim(),
            contentType: 'image/png',
            contentId: 'newsletter-hero',
          });
        }
        if (activeAccountId === PLATFORM_ACCOUNT_ID && html.includes('cid:team-photo')) {
          attachments.push({
            filename: 'team-photo.jpg',
            content: readFileSync(join(process.cwd(), 'public', 'team-photo.b64'), 'utf8').trim(),
            contentType: 'image/jpeg',
            contentId: 'team-photo',
          });
        }
      } catch {
        attachments = [];
      }
    } else {
      // Raw content - build the template
      const admin = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!
      )

      const membership = await resolveActiveMembership(
        admin,
        user.id,
        cookieStore.get('fc_active_account_id')?.value
      )

      const { data: account } = await admin
        .from('accounts')
        .select('*')
        .eq('id', membership?.account_id)
        .single()

      const { data: profile } = await admin
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single()

      html = buildEmailTemplate({
        content: body_html,
        firstName: 'John',
        agentName: profile?.full_name || '',
        agentEmail: user.email,
        agentPhone: profile?.phone || '',
        agentPhoto: profile?.agent_photo_url || '',
        teamLogo: account?.team_logo_url || '',
        brokerageLogo: account?.brokerage_logo_url || '',
        brokerageName: account?.brokerage_name || '',
        unsubscribeLink: `${process.env.NEXT_PUBLIC_SITE_URL}/api/unsubscribe?contact_id=test`,
        ctaLink: cta_link,
        ctaText: cta_text,
        emailHeaderImage: account?.email_header_image_url || undefined,
      })
    }

    const response = await resend.emails.send({
      from: fromEmail,
      to: user.email,
      subject,
      html,
      ...(attachments.length ? { attachments } : {}),
    })

    return NextResponse.json({
      success: true,
      resend_id: response?.data?.id || null,
    })

  } catch (err: any) {
    console.error('Send test failed:', err)
    return NextResponse.json(
      { error: 'Send failed', details: err?.message || String(err) },
      { status: 500 }
    )
  }
}
