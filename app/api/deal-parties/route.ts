/* eslint-disable @typescript-eslint/no-explicit-any */
// Deal Parties — API for the professionals directory + per-deal parties.
// Auth: a signed-in team member (session cookie + account membership), or
// Rea with the agent secret (used by the SkySlope sync / backfill so
// hand-entered people are never overwritten — syncs only upsert rows whose
// source is 'skyslope').
//
// GET  /api/deal-parties?client_file_id=… | ?deal_id=… | ?firm_id=…
//      → { parties, firms, people } (firm_id mode returns the parties that
//        reference the firm, i.e. its deal history)
// POST /api/deal-parties { action: 'upsert_party' | 'delete_party' |
//                          'upsert_firm' | 'upsert_person' |
//                          'delete_firm' | 'delete_person', … }

import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { FC_ACCOUNT_ID } from '@/lib/contractorHours';

function serviceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

async function authorize(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  if (
    process.env.REA_AGENT_SECRET &&
    authHeader === `Bearer ${process.env.REA_AGENT_SECRET}`
  ) {
    return { ok: true as const, supabase: serviceClient() };
  }
  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { get(name: string) { return cookieStore.get(name)?.value; } } }
  );
  const {
    data: { user },
  } = await supabaseAuth.auth.getUser();
  if (!user) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'Not authenticated.' }, { status: 401 }),
    };
  }
  const supabase = serviceClient();
  const { data: membership } = await supabase
    .from('account_users')
    .select('account_id')
    .eq('user_id', user.id)
    .eq('account_id', FC_ACCOUNT_ID)
    .single();
  if (!membership) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'No access to this account.' }, { status: 403 }),
    };
  }
  return { ok: true as const, supabase };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authorize(req);
    if (!auth.ok) return auth.response;
    const { supabase } = auth;
    const sp = req.nextUrl.searchParams;
    const clientFileId = sp.get('client_file_id');
    const dealId = sp.get('deal_id');
    const firmId = sp.get('firm_id');
    const personId = sp.get('person_id');

    let query = supabase
      .from('deal_parties')
      .select('*')
      .eq('account_id', FC_ACCOUNT_ID)
      .order('created_at', { ascending: true });
    if (clientFileId) query = query.eq('client_file_id', clientFileId);
    else if (dealId) query = query.eq('deal_id', dealId);
    else if (firmId) query = query.eq('firm_id', firmId);
    else if (personId) query = query.eq('person_id', personId);

    const [{ data: parties, error }, { data: firms }, { data: people }] =
      await Promise.all([
        query,
        supabase.from('professional_firms').select('*').eq('account_id', FC_ACCOUNT_ID).order('firm_name'),
        supabase.from('professional_people').select('*').eq('account_id', FC_ACCOUNT_ID).order('full_name'),
      ]);
    if (error) throw error;
    return NextResponse.json({ parties: parties || [], firms: firms || [], people: people || [] });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await authorize(req);
    if (!auth.ok) return auth.response;
    const { supabase } = auth;
    const body = await req.json();
    const action = String(body.action || '');
    const now = new Date().toISOString();

    if (action === 'upsert_firm') {
      const row: Record<string, any> = {
        account_id: FC_ACCOUNT_ID,
        firm_name: String(body.firm_name || '').trim(),
        firm_type: body.firm_type || 'law_firm',
        phone: body.phone || null,
        email: body.email || null,
        address: body.address || null,
        notes: body.notes || null,
        updated_at: now,
      };
      if (!row.firm_name) return NextResponse.json({ error: 'Firm name is required.' }, { status: 400 });
      const q = body.id
        ? supabase.from('professional_firms').update(row).eq('id', body.id).select('*').single()
        : supabase.from('professional_firms').insert([row]).select('*').single();
      const { data, error } = await q;
      if (error) throw error;
      return NextResponse.json({ ok: true, firm: data });
    }

    if (action === 'upsert_person') {
      const row: Record<string, any> = {
        account_id: FC_ACCOUNT_ID,
        firm_id: body.firm_id || null,
        full_name: String(body.full_name || '').trim(),
        role: body.role || 'lawyer',
        email: body.email || null,
        phone: body.phone || null,
        notes: body.notes || null,
        updated_at: now,
      };
      if (!row.full_name) return NextResponse.json({ error: 'Person name is required.' }, { status: 400 });
      const q = body.id
        ? supabase.from('professional_people').update(row).eq('id', body.id).select('*').single()
        : supabase.from('professional_people').insert([row]).select('*').single();
      const { data, error } = await q;
      if (error) throw error;
      return NextResponse.json({ ok: true, person: data });
    }

    if (action === 'upsert_party') {
      const row: Record<string, any> = {
        account_id: FC_ACCOUNT_ID,
        deal_id: body.deal_id || null,
        client_file_id: body.client_file_id || null,
        side: body.side || 'our_client',
        party_role: body.party_role || 'lawyer',
        firm_id: body.firm_id || null,
        person_id: body.person_id || null,
        name_snapshot: body.name_snapshot || null,
        firm_snapshot: body.firm_snapshot || null,
        email: body.email || null,
        phone: body.phone || null,
        brokerage: body.brokerage || null,
        source: body.source || 'manual',
        notes: body.notes || null,
        updated_at: now,
      };
      if (!row.deal_id && !row.client_file_id) {
        return NextResponse.json({ error: 'A party must belong to a deal or a client file.' }, { status: 400 });
      }
      const q = body.id
        ? supabase.from('deal_parties').update(row).eq('id', body.id).select('*').single()
        : supabase.from('deal_parties').insert([row]).select('*').single();
      const { data, error } = await q;
      if (error) throw error;
      return NextResponse.json({ ok: true, party: data });
    }

    if (action === 'delete_party' || action === 'delete_firm' || action === 'delete_person') {
      const table =
        action === 'delete_party'
          ? 'deal_parties'
          : action === 'delete_firm'
            ? 'professional_firms'
            : 'professional_people';
      if (!body.id) return NextResponse.json({ error: 'id is required.' }, { status: 400 });
      const { error } = await supabase.from(table).delete().eq('id', body.id);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
