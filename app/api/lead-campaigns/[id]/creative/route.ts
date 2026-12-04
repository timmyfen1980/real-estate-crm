/* eslint-disable @typescript-eslint/no-explicit-any */
// Lead Campaigns, layer 3 — creative actions (session auth; any
// account member; Rea may also call with the agent secret). POST /api/lead-campaigns/[id]/creative
//   JSON { action: 'fetch_photos' }              → (re)fetch photos
//   JSON { action: 'generate', hero_url? }       → (re)build the
//        designed graphic; hero_url (must be one of the campaign's
//        photos) becomes the new hero first. On a non-listing
//        campaign (no photos) it (re)builds the 4-slide set instead.
//   multipart form (field "file")                → upload a photo into
//        account-assets/campaign-creatives/<id>/ and record it; if the
//        campaign has no designed graphic yet, generate one fail-soft
//
// Same access pattern as /api/lead-campaigns (service role after the
// session + membership check — RLS on lead_campaigns has no
// authenticated policies).

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  CAMPAIGN_SELECT,
  isUuid,
  publicErrorMessage,
  requireLeadCampaignAccess,
} from '@/lib/leadCampaigns';
import {
  CREATIVE_BUCKET,
  addUploadedPhoto,
  fetchCampaignPhotos,
  generateCampaignCreative,
  generateCampaignGraphic,
  parseCreative,
} from '@/lib/leadCampaignCreative';


// Rea (agent secret) access — lets Rea regenerate campaign creative
// after design-standard changes without a dashboard session. Resolves
// to the account owner's context — of the account that OWNS the
// campaign in the route id, so the secret works for any account's
// campaigns, not just whichever owner row comes first.
async function agentContext(
  req: NextRequest,
  campaignId: string
): Promise<any | null> {
  const auth = req.headers.get('authorization') || '';
  if (
    !process.env.REA_AGENT_SECRET ||
    auth !== `Bearer ${process.env.REA_AGENT_SECRET}`
  ) {
    return null;
  }
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
  let accountId: string | null = null;
  if (isUuid(campaignId)) {
    const { data: camp } = await supabase
      .from('lead_campaigns')
      .select('account_id')
      .eq('id', campaignId)
      .maybeSingle();
    accountId = camp?.account_id || null;
  }
  const owners = supabase
    .from('account_users')
    .select('account_id, user_id')
    .eq('role', 'owner');
  const { data } = await (accountId
    ? owners.eq('account_id', accountId)
    : owners
  )
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return {
    userId: data.user_id,
    accountId: data.account_id,
    role: 'owner',
    supabase,
  };
}

export const runtime = 'nodejs';
export const maxDuration = 60;

async function loadCampaign(
  supabase: any,
  accountId: string,
  id: string
): Promise<any | null> {
  const { data } = await supabase
    .from('lead_campaigns')
    .select(CAMPAIGN_SELECT)
    .eq('id', id)
    .eq('account_id', accountId)
    .maybeSingle();
  return data || null;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const agentCtx = await agentContext(req, id);
    const auth = agentCtx
      ? { ok: true as const, ctx: agentCtx }
      : await requireLeadCampaignAccess();
    if (!auth.ok) return auth.response;
    const { ctx } = auth;
    const supabase = ctx.supabase;
    if (!isUuid(id)) {
      return NextResponse.json(
        { error: 'Invalid campaign id.' },
        { status: 400 }
      );
    }

    const campaign = await loadCampaign(supabase, ctx.accountId, id);
    if (!campaign) {
      return NextResponse.json(
        { error: 'Campaign not found.' },
        { status: 404 }
      );
    }

    const contentType = req.headers.get('content-type') || '';

    // ---- upload ------------------------------------------------------------
    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: 'No file uploaded.' },
          { status: 400 }
        );
      }
      if (!file.type.startsWith('image/')) {
        return NextResponse.json(
          { error: 'That file is not an image.' },
          { status: 400 }
        );
      }
      if (file.size > 12 * 1024 * 1024) {
        return NextResponse.json(
          { error: 'Image is too large (12 MB max).' },
          { status: 400 }
        );
      }
      const safeName = file.name
        .toLowerCase()
        .replace(/[^a-z0-9.]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(-60) || 'photo.jpg';
      const path = `campaign-creatives/${campaign.id}/${Date.now()}-${safeName}`;
      const buf = Buffer.from(await file.arrayBuffer());
      const { error: upError } = await supabase.storage
        .from(CREATIVE_BUCKET)
        .upload(path, buf, { contentType: file.type, upsert: true });
      if (upError) throw upError;
      const { data: pub } = supabase.storage
        .from(CREATIVE_BUCKET)
        .getPublicUrl(path);

      let creative = await addUploadedPhoto(supabase, campaign, pub.publicUrl);
      // First photo and no design yet → build the graphic too.
      if (!creative.designed_url) {
        try {
          creative = await generateCampaignGraphic(
            supabase,
            { ...campaign, creative },
            null
          );
        } catch {
          // photo is saved either way; generation can be retried
        }
      }
      const fresh = await loadCampaign(supabase, ctx.accountId, id);
      return NextResponse.json({
        campaign: fresh,
        creative: parseCreative(fresh?.creative),
      });
    }

    // ---- JSON actions --------------------------------------------------------
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action : '';

    if (action === 'fetch_photos') {
      const creative = await fetchCampaignPhotos(supabase, campaign);
      const fresh = await loadCampaign(supabase, ctx.accountId, id);
      return NextResponse.json({ campaign: fresh, creative });
    }

    if (action === 'generate') {
      const heroUrl =
        typeof body?.hero_url === 'string' ? body.hero_url : null;
      const current = parseCreative(campaign.creative);
      // The hero rule applies to photo campaigns; a slides campaign
      // ignores hero_url (its "generate" rebuilds the slide set).
      if (
        heroUrl &&
        !current.slides.length &&
        !current.photo_urls.includes(heroUrl)
      ) {
        return NextResponse.json(
          { error: 'That photo is not on this campaign.' },
          { status: 400 }
        );
      }
      // Unified entry: photo campaigns rebuild the designed graphic,
      // non-listing campaigns (re)build their 4-slide set, and a
      // slide failure comes back as creative.error on a 200 so the
      // card can show it with a retry.
      const creative = await generateCampaignCreative(
        supabase,
        campaign,
        heroUrl
      );
      const fresh = await loadCampaign(supabase, ctx.accountId, id);
      return NextResponse.json({ campaign: fresh, creative });
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: publicErrorMessage(err) },
      { status: 500 }
    );
  }
}
