import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { buildNewsletterEmail } from '@/lib/emailTemplates';
import { readFileSync } from 'fs';
import { join } from 'path';

// POST /api/agent/send-fundraiser-email — sends the holiday fundraiser
// email through the EXACT production newsletter template
// (buildNewsletterEmail, same hero + team-photo CID attachments as real
// sends, so images display without a "download images" click).
// The one-pager graphic rides as a third CID attachment (cid:fundraiser),
// fetched from Supabase storage. Single-recipient sends only (test +
// screening); the database broadcast is a separate, logged step.
// Bearer-gated with REA_AGENT_SECRET. Nothing is logged to email_logs
// and no contact is touched.
const ACCOUNT_ID = 'a540905b-7cd7-4dd6-bba0-162c07978bd6';
const IMAGE_URL =
  'https://zftihampsyucluajcnmo.supabase.co/storage/v1/object/public/account-assets/website/fundraiser-onepager.png';
const WISHLIST = 'https://www.amazon.ca/registries/gl/guest-view/NMOFK0XPQ0WS';
const DONATE = 'https://www.thefcgroup.ca/donate';
const DEFAULT_TO = 'tim@thefcgroup.ca';
const DEFAULT_SUBJECT = 'Help Us Make the Holidays for a Durham Family';

const resend = new Resend(process.env.RESEND_API_KEY);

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
  const to = typeof body.to === 'string' && body.to.includes('@') ? body.to : DEFAULT_TO;
  const firstName = typeof body.firstName === 'string' && body.firstName ? body.firstName : 'Tim';
  const subject = typeof body.subject === 'string' && body.subject ? body.subject : DEFAULT_SUBJECT;
  const contactId =
    typeof body.contactId === 'string' && body.contactId
      ? body.contactId
      : typeof body.contact_id === 'string' && body.contact_id
        ? body.contact_id
        : 'test';

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { data: account } = await supabase
    .from('accounts')
    .select('team_logo_url, brokerage_logo_url, brokerage_name, owner_user_id')
    .eq('id', ACCOUNT_ID)
    .single();

  // Fundraiser graphic -> base64 for the CID attachment.
  const imgRes = await fetch(IMAGE_URL);
  if (!imgRes.ok) {
    return NextResponse.json(
      { error: 'fundraiser image fetch failed', status: imgRes.status },
      { status: 502 }
    );
  }
  const fundraiserB64 = Buffer.from(await imgRes.arrayBuffer()).toString('base64');

  const heroB64 = readFileSync(join(process.cwd(), 'public', 'email-hero.b64'), 'utf8').trim();
  const teamPhotoB64 = readFileSync(join(process.cwd(), 'public', 'team-photo.b64'), 'utf8').trim();

  const siteOrigin = new URL(request.url).origin;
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
    unsubscribeLink: `${siteOrigin}/api/unsubscribe?contact_id=${contactId}`,
    ctaLink: WISHLIST,
    ctaText: 'Shop the Amazon Wishlist',
  });

  let fromEmail = 'The FC Group <info@thefcgroup.ca>';
  const { data: sender } = await supabase
    .from('email_addresses')
    .select('name, email')
    .eq('account_id', ACCOUNT_ID)
    .eq('is_default', true)
    .single();
  if (sender) fromEmail = `${sender.name} <${sender.email}>`;

  const send = await resend.emails.send({
    from: fromEmail,
    to,
    replyTo: 'donate@thefcgroup.ca',
    subject,
    html,
    attachments: [
      { filename: 'hero.png', content: heroB64, contentType: 'image/png', contentId: 'newsletter-hero' },
      { filename: 'team-photo.jpg', content: teamPhotoB64, contentType: 'image/jpeg', contentId: 'team-photo' },
      { filename: 'fundraiser.png', content: fundraiserB64, contentType: 'image/png', contentId: 'fundraiser' },
    ],
  });

  if ((send as any)?.error) {
    return NextResponse.json(
      { error: 'resend send failed', detail: String((send as any).error?.message || (send as any).error) },
      { status: 502 }
    );
  }

  return NextResponse.json({
    success: true,
    resend_id: (send as any)?.data?.id || null,
    to,
    subject,
  });
}
