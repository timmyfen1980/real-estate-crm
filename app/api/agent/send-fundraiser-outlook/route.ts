import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { buildNewsletterEmail } from '@/lib/emailTemplates';
import { msGraphSendMail, msRefreshTokens } from '@/lib/microsoft';
import { readFileSync } from 'fs';
import { join } from 'path';

// POST /api/agent/send-fundraiser-outlook — sends the holiday fundraiser
// email ONE RECIPIENT AT A TIME from the account owner's own Outlook
// mailbox via Microsoft Graph (never Resend — Tim's explicit direction,
// Dec 2, 2026). Same content + CID-embedded images as the screened test
// email. Graph sends save to the owner's Sent Items. There is NO Resend
// fallback in this route: if the Outlook connection cannot send, the
// call fails loudly instead of silently switching channels.
// Bearer-gated with REA_AGENT_SECRET. Body:
//   { recipients: [{ email, firstName?, contactId? }], subject? }
// At most 8 recipients per call; the caller paces the calls.
const ACCOUNT_ID = 'a540905b-7cd7-4dd6-bba0-162c07978bd6';
const IMAGE_URL =
  'https://zftihampsyucluajcnmo.supabase.co/storage/v1/object/public/account-assets/website/fundraiser-onepager.png';
const WISHLIST = 'https://www.amazon.ca/registries/gl/guest-view/NMOFK0XPQ0WS';
const DONATE = 'https://www.thefcgroup.ca/donate';
const DEFAULT_SUBJECT = 'Help Us Make the Holidays for a Durham Family';
const MAX_PER_CALL = 8;

const CONTENT = `
<p style="margin:0 0 16px; font-size:20px; line-height:1.8;">Hi {{first_name}},</p>
<p style="margin:0 0 18px; font-size:20px; line-height:1.8;">This holiday season our team is sponsoring a Durham family in need, and we are asking our clients and community to help us give them an unforgettable holiday.</p>
<p style="margin:0 0 20px; font-size:20px; line-height:1.8;">This one became personal. Our team set out to sponsor a local family this year, and we asked our local church if they knew of a family in need. The family they connected us with turned out to be someone I have known for years — we spent over 15 summers working together at a camp for underprivileged children. When we spoke, he told me he just wants to <strong>FORGET THESE HOLIDAYS</strong>. I want to make them <strong>UNFORGETTABLE</strong> for him and his kids instead — and with your help, we can.</p>
<a href="${DONATE}"><img src="cid:fundraiser" alt="Help Us Make the Holidays — the three things we are looking for" style="width:100%; height:auto; display:block; border:0;" /></a>
<p style="margin:22px 0 8px; font-size:20px; line-height:1.8;"><strong>Here are the links:</strong></p>
<p style="margin:0 0 6px; font-size:20px; line-height:1.8;">🎁 <a href="${WISHLIST}" style="color:#B3232A; font-weight:700;">Shop the Amazon wishlist</a></p>
<p style="margin:0 0 6px; font-size:20px; line-height:1.8;">💸 E-transfer: <strong>donate@thefcgroup.ca</strong></p>
<p style="margin:0 0 6px; font-size:20px; line-height:1.8;">🧺 <a href="${DONATE}" style="color:#B3232A; font-weight:700;">Grocery cards, food bags and all the details</a></p>
<p style="margin:16px 0 0; font-size:20px; line-height:1.8;">Questions? Call or text Tim at <strong>905 493-7355</strong>. We are collecting until <strong>Saturday, December 19</strong>.</p>
<p style="margin:16px 0 0; font-size:20px; line-height:1.8;">Thank you for helping us do this,<br/>Tim, Aidan &amp; Beth</p>`;

export async function POST(request: NextRequest) {
  const auth = request.headers.get('authorization') || '';
  const secret = process.env.REA_AGENT_SECRET;
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const recipients: any[] = Array.isArray(body.recipients)
    ? body.recipients.filter(
        (r: any) => r && typeof r.email === 'string' && r.email.includes('@')
      )
    : [];
  if (!recipients.length) {
    return NextResponse.json({ error: 'no recipients' }, { status: 400 });
  }
  if (recipients.length > MAX_PER_CALL) {
    return NextResponse.json(
      { error: `too many recipients (max ${MAX_PER_CALL} per call)` },
      { status: 400 }
    );
  }
  const subject =
    typeof body.subject === 'string' && body.subject ? body.subject : DEFAULT_SUBJECT;

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  // The account owner's Outlook connection — Graph only, no fallback.
  const { data: owner } = await supabase
    .from('account_users')
    .select('user_id')
    .eq('account_id', ACCOUNT_ID)
    .eq('role', 'owner')
    .maybeSingle();
  if (!owner?.user_id) {
    return NextResponse.json({ error: 'account owner not found' }, { status: 500 });
  }
  const { data: conn } = await supabase
    .from('user_mail_connections')
    .select('id, email, refresh_token, access_token, access_expires_at, scopes, status')
    .eq('user_id', owner.user_id)
    .eq('provider', 'microsoft')
    .maybeSingle();
  if (!conn || conn.status !== 'connected' || !conn.refresh_token) {
    return NextResponse.json(
      { error: 'owner Outlook connection not available — nothing sent' },
      { status: 412 }
    );
  }
  if (conn.scopes && !String(conn.scopes).split(/\s+/).includes('Mail.Send')) {
    return NextResponse.json(
      { error: 'Mail.Send not consented on the owner connection — nothing sent' },
      { status: 412 }
    );
  }
  // Non-null alias: narrowing on `conn` does not carry into the closure
  // below under strict TS, so capture the checked connection once here.
  const connOk = conn;

  async function freshToken(): Promise<string> {
    const tokens = await msRefreshTokens(connOk.refresh_token);
    await supabase
      .from('user_mail_connections')
      .update({
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken || connOk.refresh_token,
        access_expires_at: tokens.expiresAt,
        updated_at: new Date().toISOString(),
      })
      .eq('id', connOk.id);
    return tokens.accessToken;
  }

  let token: string;
  const expiresAt = conn.access_expires_at
    ? new Date(conn.access_expires_at).getTime()
    : 0;
  if (conn.access_token && expiresAt > Date.now() + 120_000) {
    token = conn.access_token;
  } else {
    token = await freshToken();
  }

  const { data: account } = await supabase
    .from('accounts')
    .select('team_logo_url, brokerage_logo_url, brokerage_name, owner_user_id')
    .eq('id', ACCOUNT_ID)
    .single();

  const imgRes = await fetch(IMAGE_URL);
  if (!imgRes.ok) {
    return NextResponse.json(
      { error: 'fundraiser image fetch failed', status: imgRes.status },
      { status: 502 }
    );
  }
  const fundraiserB64 = Buffer.from(await imgRes.arrayBuffer()).toString('base64');
  const heroB64 = readFileSync(join(process.cwd(), 'public', 'email-hero.b64'), 'utf8').trim();
  const teamPhotoB64 = readFileSync(
    join(process.cwd(), 'public', 'team-photo.b64'),
    'utf8'
  ).trim();
  const attachments = [
    { name: 'hero.png', contentType: 'image/png', contentBytes: heroB64, contentId: 'newsletter-hero' },
    { name: 'team-photo.jpg', contentType: 'image/jpeg', contentBytes: teamPhotoB64, contentId: 'team-photo' },
    { name: 'fundraiser.png', contentType: 'image/png', contentBytes: fundraiserB64, contentId: 'fundraiser' },
  ];

  const siteOrigin = new URL(request.url).origin;
  const sent: string[] = [];
  const failed: { email: string; error: string }[] = [];

  for (const r of recipients) {
    const firstName =
      typeof r.firstName === 'string' && r.firstName.trim() ? r.firstName.trim() : 'there';
    const html = buildNewsletterEmail({
      content: CONTENT,
      firstName,
      headline:
        'Help Us Make the Holidays<br/><span style="font-size:23px; font-weight:700;">For a Local Family in Need</span>',
      teamName: 'Fennessey Comeau Group',
      teamEmail: 'info@thefcgroup.ca',
      teamPhone: '905 493-7355',
      brokerageName: 'RE/MAX HALLMARK FIRST GROUP REALTY LTD.',
      brokerageLogoUrl: account?.brokerage_logo_url,
      unsubscribeLink: r.contactId
        ? `${siteOrigin}/api/unsubscribe?contact_id=${r.contactId}`
        : `${siteOrigin}/api/unsubscribe`,
      ctaLink: WISHLIST,
      ctaText: 'Shop the Amazon Wishlist',
    });
    try {
      await msGraphSendMail(token, { to: r.email, subject, html, attachments });
      sent.push(r.email);
    } catch (e: any) {
      if (e?.status === 401) {
        // Cached token rejected — refresh once and retry this recipient.
        try {
          token = await freshToken();
          await msGraphSendMail(token, { to: r.email, subject, html, attachments });
          sent.push(r.email);
          continue;
        } catch (e2: any) {
          failed.push({ email: r.email, error: String(e2?.message || e2).slice(0, 300) });
          continue;
        }
      }
      failed.push({ email: r.email, error: String(e?.message || e).slice(0, 300) });
    }
  }

  return NextResponse.json({
    success: failed.length === 0,
    channel: 'outlook',
    from: conn.email,
    sent,
    failed,
  });
}
