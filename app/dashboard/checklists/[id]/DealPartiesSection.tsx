'use client';

/* eslint-disable @typescript-eslint/no-explicit-any */
// Lawyers & Other Side — the deal_parties section on a client file.
// Shows who acted on this deal: our client's lawyer, the other side's
// lawyer, the other side's agent, plus the firm people (handler / admin)
// linked through the professionals directory. Rows can be added, edited
// and removed here; new firms/people typed in are added to the directory
// so the next file can pick them instead of re-typing.

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import {
  DealParty,
  FC_ACCOUNT_ID,
  ProfessionalFirm,
  ProfessionalPerson,
  ROLE_LABELS,
  SIDE_LABELS,
  partyDisplayFirm,
  partyDisplayName,
} from '@/lib/dealParties';

interface Props {
  fileId: string;
  dealId: string | null;
}

interface Draft {
  id?: string;
  side: string;
  party_role: string;
  person_id: string;
  firm_id: string;
  name_snapshot: string;
  firm_snapshot: string;
  email: string;
  phone: string;
  brokerage: string;
  notes: string;
}

const EMPTY_DRAFT: Draft = {
  side: 'our_client',
  party_role: 'lawyer',
  person_id: '',
  firm_id: '',
  name_snapshot: '',
  firm_snapshot: '',
  email: '',
  phone: '',
  brokerage: '',
  notes: '',
};

export default function DealPartiesSection({ fileId, dealId }: Props) {
  const [parties, setParties] = useState<DealParty[]>([]);
  const [firms, setFirms] = useState<ProfessionalFirm[]>([]);
  const [people, setPeople] = useState<ProfessionalPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const partyQuery = supabase
      .from('deal_parties')
      .select('*')
      .eq('account_id', FC_ACCOUNT_ID)
      .order('created_at', { ascending: true });
    const [{ data: byFile, error: e1 }, { data: firmRows }, { data: peopleRows }] =
      await Promise.all([
        partyQuery.eq('client_file_id', fileId),
        supabase.from('professional_firms').select('*').eq('account_id', FC_ACCOUNT_ID).order('firm_name'),
        supabase.from('professional_people').select('*').eq('account_id', FC_ACCOUNT_ID).order('full_name'),
      ]);
    if (e1) {
      setLoadError(e1.message);
      setLoading(false);
      return;
    }
    let rows = (byFile || []) as DealParty[];
    if (dealId) {
      const { data: byDeal } = await supabase
        .from('deal_parties')
        .select('*')
        .eq('account_id', FC_ACCOUNT_ID)
        .eq('deal_id', dealId)
        .order('created_at', { ascending: true });
      const seen = new Set(rows.map((r) => r.id));
      rows = rows.concat(((byDeal || []) as DealParty[]).filter((r) => !seen.has(r.id)));
    }
    setParties(rows);
    setFirms((firmRows || []) as ProfessionalFirm[]);
    setPeople((peopleRows || []) as ProfessionalPerson[]);
    setLoading(false);
  }, [fileId, dealId]);

  useEffect(() => {
    load();
  }, [load]);

  const startEdit = (party?: DealParty) => {
    setSaveError('');
    if (!party) {
      setDraft({ ...EMPTY_DRAFT });
      return;
    }
    setDraft({
      id: party.id,
      side: party.side,
      party_role: party.party_role,
      person_id: party.person_id || '',
      firm_id: party.firm_id || '',
      name_snapshot: party.name_snapshot || '',
      firm_snapshot: party.firm_snapshot || '',
      email: party.email || '',
      phone: party.phone || '',
      brokerage: party.brokerage || '',
      notes: party.notes || '',
    });
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setSaveError('');
    try {
      let firmId = draft.firm_id || null;
      let personId = draft.person_id || null;

      // Free-typed firm → find or create the directory firm.
      if (!firmId && draft.firm_snapshot.trim()) {
        const name = draft.firm_snapshot.trim();
        const existing = firms.find((f) => f.firm_name.toLowerCase() === name.toLowerCase());
        if (existing) {
          firmId = existing.id;
        } else {
          const { data, error } = await supabase
            .from('professional_firms')
            .insert([{ account_id: FC_ACCOUNT_ID, firm_name: name, firm_type: draft.party_role === 'other_agent' ? 'brokerage' : 'law_firm' }])
            .select('*')
            .single();
          if (error) throw error;
          firmId = data.id;
        }
      }
      // Free-typed person → add to the directory under the chosen firm.
      if (!personId && draft.name_snapshot.trim()) {
        const name = draft.name_snapshot.trim();
        const existing = people.find(
          (p) => p.full_name.toLowerCase() === name.toLowerCase() && (p.firm_id || null) === (firmId || null)
        );
        if (existing) {
          personId = existing.id;
        } else {
          const { data, error } = await supabase
            .from('professional_people')
            .insert([{
              account_id: FC_ACCOUNT_ID,
              firm_id: firmId,
              full_name: name,
              role: draft.party_role === 'other_agent' ? 'agent' : 'lawyer',
              email: draft.email || null,
              phone: draft.phone || null,
            }])
            .select('*')
            .single();
          if (error) throw error;
          personId = data.id;
        }
      }

      const row: Record<string, any> = {
        account_id: FC_ACCOUNT_ID,
        deal_id: dealId,
        client_file_id: fileId,
        side: draft.side,
        party_role: draft.party_role,
        firm_id: firmId,
        person_id: personId,
        name_snapshot: draft.name_snapshot.trim() || null,
        firm_snapshot: draft.firm_snapshot.trim() || null,
        email: draft.email.trim() || null,
        phone: draft.phone.trim() || null,
        brokerage: draft.brokerage.trim() || null,
        source: 'manual',
        notes: draft.notes.trim() || null,
        updated_at: new Date().toISOString(),
      };
      if (draft.id) {
        const { error } = await supabase.from('deal_parties').update(row).eq('id', draft.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('deal_parties').insert([row]);
        if (error) throw error;
      }
      setDraft(null);
      await load();
    } catch (err: any) {
      setSaveError(err.message || 'Could not save. Please try again.');
    }
    setSaving(false);
  };

  const remove = async (party: DealParty) => {
    if (!window.confirm(`Remove ${partyDisplayName(party, people, firms)} from this file?`)) return;
    const { error } = await supabase.from('deal_parties').delete().eq('id', party.id);
    if (error) {
      window.alert(`Could not remove: ${error.message}`);
      return;
    }
    await load();
  };

  const firmPeople = draft?.firm_id ? people.filter((p) => p.firm_id === draft.firm_id) : people;
  const inputCls = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';
  const labelCls = 'block text-xs font-medium text-gray-600 mb-1';

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 mt-6">
      <div className="flex items-center justify-between mb-1">
        <h3 className="text-base font-semibold text-gray-900">Lawyers &amp; Other Side</h3>
        {!draft && (
          <button
            onClick={() => startEdit()}
            className="text-sm font-medium text-purple-700 hover:text-purple-900"
          >
            + Add
          </button>
        )}
      </div>
      <p className="text-xs text-gray-500 mb-4">
        Who acted on this deal — our client&apos;s lawyer, the other side&apos;s lawyer and agent,
        and the firm people who handled it. Entries feed the Professionals directory.
      </p>

      {loading ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : loadError ? (
        <p className="text-sm text-red-600">Could not load: {loadError}</p>
      ) : parties.length === 0 && !draft ? (
        <p className="text-sm text-gray-400 italic">No lawyers or other-side contacts on file yet.</p>
      ) : (
        <div className="space-y-3">
          {parties.map((party) => {
            const person = party.person_id ? people.find((p) => p.id === party.person_id) : null;
            return (
              <div key={party.id} className="flex items-start justify-between gap-3 border border-gray-100 rounded-lg px-3 py-2">
                <div className="text-sm">
                  <p className="font-medium">
                    {partyDisplayName(party, people, firms)}
                    <span className="ml-2 text-xs font-normal text-gray-500">
                      {SIDE_LABELS[party.side]} · {ROLE_LABELS[party.party_role]}
                      {person && person.role !== 'lawyer' && party.party_role === 'lawyer'
                        ? ` · ${person.role.replace('_', ' ')}`
                        : ''}
                    </span>
                  </p>
                  <p className="text-gray-600">
                    {partyDisplayFirm(party, firms) || ''}
                    {party.brokerage && party.party_role === 'other_agent' ? party.brokerage : ''}
                  </p>
                  {(party.email || person?.email) && <p className="text-gray-500">{party.email || person?.email}</p>}
                  {(party.phone || person?.phone) && <p className="text-gray-500">{party.phone || person?.phone}</p>}
                  {party.notes && <p className="text-gray-500 italic">{party.notes}</p>}
                </div>
                <div className="flex gap-2 shrink-0">
                  <button onClick={() => startEdit(party)} className="text-xs font-medium text-purple-700 hover:text-purple-900">Edit</button>
                  <button onClick={() => remove(party)} className="text-xs font-medium text-red-600 hover:text-red-800">Remove</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {draft && (
        <div className="mt-4 border border-purple-200 rounded-lg p-4 bg-purple-50/40">
          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Side</label>
              <select value={draft.side} onChange={(e) => setDraft({ ...draft, side: e.target.value })} className={inputCls}>
                <option value="our_client">Our client</option>
                <option value="other_side">Other side</option>
                <option value="both">Both sides</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Role</label>
              <select value={draft.party_role} onChange={(e) => setDraft({ ...draft, party_role: e.target.value })} className={inputCls}>
                <option value="lawyer">Lawyer</option>
                <option value="other_agent">Agent</option>
                <option value="lender">Lender</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Firm (from directory)</label>
              <select
                value={draft.firm_id}
                onChange={(e) => setDraft({ ...draft, firm_id: e.target.value, person_id: '' })}
                className={inputCls}
              >
                <option value="">— None / type below —</option>
                {firms.map((f) => (
                  <option key={f.id} value={f.id}>{f.firm_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Firm name (if new)</label>
              <input value={draft.firm_snapshot} onChange={(e) => setDraft({ ...draft, firm_snapshot: e.target.value })} className={inputCls} placeholder="e.g. Griffiths Professional Corporation" />
            </div>
            <div>
              <label className={labelCls}>Person (from directory)</label>
              <select value={draft.person_id} onChange={(e) => setDraft({ ...draft, person_id: e.target.value })} className={inputCls}>
                <option value="">— None / type below —</option>
                {firmPeople.map((p) => (
                  <option key={p.id} value={p.id}>{p.full_name} ({p.role.replace('_', ' ')})</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Person name (if new)</label>
              <input value={draft.name_snapshot} onChange={(e) => setDraft({ ...draft, name_snapshot: e.target.value })} className={inputCls} placeholder="e.g. Sarah Duff" />
            </div>
            <div>
              <label className={labelCls}>Email</label>
              <input value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Brokerage (for agents)</label>
              <input value={draft.brokerage} onChange={(e) => setDraft({ ...draft, brokerage: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Notes</label>
              <input value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} className={inputCls} placeholder="e.g. Handled the file; admin is Veronica Butler" />
            </div>
          </div>
          {saveError && <p className="text-sm text-red-600 mt-3">{saveError}</p>}
          <div className="flex gap-2 mt-4">
            <button
              onClick={save}
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-purple-700 text-white text-sm font-medium disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button onClick={() => setDraft(null)} className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
