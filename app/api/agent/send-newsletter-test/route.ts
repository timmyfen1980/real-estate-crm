import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { buildNewsletterEmail } from '@/lib/emailTemplates';
import { readFileSync } from 'fs';
import { join } from 'path';

// GET /api/agent/send-newsletter-test?step=<n> — renders one Monthly Homeowner
// Newsletter step through the EXACT production template (same buildNewsletterEmail
// call, same hero, same agent/account blocks, same from-address logic as
// app/api/email/processor) and sends it to tim@thefcgroup.ca so Tim can review
// precisely what subscribers will see. Bearer-gated with REA_AGENT_SECRET.
// Nothing is logged to email_logs and no contact is touched.
const NEWSLETTER_CAMPAIGN_ID = 'bb0b2174-639b-43fc-9f03-2bb289210de2';
const TEST_RECIPIENT = 'tim@thefcgroup.ca';

const resend = new Resend(process.env.RESEND_API_KEY);

export async function GET(request: NextRequest) {
  const auth = request.headers.get('authorization') || '';
  const secret = process.env.REA_AGENT_SECRET;
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const stepNumber = parseInt(
    request.nextUrl.searchParams.get('step') || '',
    10
  );
  if (!stepNumber) {
    return NextResponse.json(
      { error: 'pass ?step=<step_number>' },
      { status: 400 }
    );
  }

  // Hero variants (2026-12-06, Tim's inbox): the clean <img> hero
  // ('C') is the template's production default — Tim's verdict on
  // the desktop test was "C is perfect, lock this in," so a request
  // with no ?variant renders C, exactly as production sends do.
  // ?variant=A (cell-background banner) and ?variant=B (old
  // December-standard capped <img>) remain only as explicit
  // opt-outs; ?marker=<text> prints a small test-only label above
  // the hero. None of this is stored anywhere — it lives only in
  // this request's render.
  const variantParam = (
    request.nextUrl.searchParams.get('variant') || ''
  ).toUpperCase();
  const heroVariant =
    variantParam === 'A'
      ? 'A'
      : variantParam === 'B'
        ? 'B'
        : variantParam === 'C'
          ? 'C'
          : undefined;
  const testMarker = request.nextUrl.searchParams.get('marker') || undefined;

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { data: sequence, error: seqError } = await supabase
    .from('email_sequences')
    .select('id, step_number, subject, body_html, cta_text, cta_link')
    .eq('campaign_id', NEWSLETTER_CAMPAIGN_ID)
    .eq('step_number', stepNumber)
    .single();

  if (seqError || !sequence) {
    return NextResponse.json({ error: 'step not found' }, { status: 404 });
  }

  const { data: campaign } = await supabase
    .from('email_campaigns')
    .select('account_id')
    .eq('id', NEWSLETTER_CAMPAIGN_ID)
    .single();
  const accountId = campaign?.account_id;

  const { data: account } = accountId
    ? await supabase
        .from('accounts')
        .select(
          'team_logo_url, brokerage_logo_url, brokerage_name, owner_user_id, email_header_image_url'
        )
        .eq('id', accountId)
        .single()
    : { data: null as any };

  // Agent block: Tim's own profile (he is the sender on real sends).
  let agent: any = null;
  {
    const { data } = await supabase
      .from('profiles')
      .select('full_name, email, phone, agent_photo_url')
      .eq('email', TEST_RECIPIENT)
      .maybeSingle();
    agent = data;
  }
  if (!agent && account?.owner_user_id) {
    const { data } = await supabase
      .from('profiles')
      .select('full_name, email, phone, agent_photo_url')
      .eq('id', account.owner_user_id)
      .single();
    agent = data;
  }

  const siteOrigin = new URL(request.url).origin;
  // Same merge-tag handling as the processor (template also replaces
  // {{first_name}} / {{agent_name}} internally).
  const rawContent = (sequence.body_html || '').replace(
    '{{first_name}}',
    'Tim'
  );

  // The C construction (production default, and explicit
  // ?variant=C) attaches the 1200x400 hero file; the A and B
  // opt-outs attach the standard 600x200 file.
  const heroB64 = readFileSync(
    join(
      process.cwd(),
      'public',
      heroVariant === 'A' || heroVariant === 'B'
        ? 'email-hero.b64'
        : 'email-hero-1200.b64'
    ),
    'utf8'
  ).trim();
  const teamPhotoB64 = readFileSync(join(process.cwd(), 'public', 'team-photo.b64'), 'utf8').trim();

  // Only the A opt-out's background hero needs a hosted URL (a CID
  // can't paint a cell background). Prefer the account's canonical
  // account-assets file (a static object — the most reliable thing
  // for a mail client to fetch); fall back to the account's
  // configured header image URL.
  const heroBgUrl =
    (accountId
      ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/account-assets/${accountId}/brand/email-hero.jpg`
      : undefined) ||
    (account as any)?.email_header_image_url ||
    undefined;

  const html = buildNewsletterEmail({
    content: rawContent,
    firstName: 'Tim',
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
    unsubscribeLink: `${siteOrigin}/api/unsubscribe?contact_id=test`,
    ctaLink: sequence.cta_link || null,
    ctaText: sequence.cta_text || null,
    heroVariant,
    heroBgUrl,
    testMarker,
  });

  let fromEmail = 'The FC Group <info@thefcgroup.ca>';
  if (accountId) {
    const { data: sender } = await supabase
      .from('email_addresses')
      .select('name, email')
      .eq('account_id', accountId)
      .eq('is_default', true)
      .single();
    if (sender) fromEmail = `${sender.name} <${sender.email}>`;
  }

  const send = await resend.emails.send({
    from: fromEmail,
    to: TEST_RECIPIENT,
    subject: "Test Newsletter",
    html,
    attachments: [
      { filename: 'hero.png', content: heroB64, contentType: 'image/png', contentId: 'newsletter-hero' },
      { filename: 'team-photo.jpg', content: teamPhotoB64, contentType: 'image/jpeg', contentId: 'team-photo' },
    ],
  });

  return NextResponse.json({
    success: true,
    resend_id: (send as any)?.data?.id || null,
    subject: "Test Newsletter",
    step: stepNumber,
    variant: heroVariant || 'C (default)',
    marker: testMarker || null,
    hero_bg_url: heroVariant === 'A' ? heroBgUrl : null,
    hero_img_file:
      heroVariant === 'A'
        ? null
        : heroVariant === 'B'
          ? 'email-hero.b64 (600x200)'
          : 'email-hero-1200.b64 (1200x400)',
  });
}
