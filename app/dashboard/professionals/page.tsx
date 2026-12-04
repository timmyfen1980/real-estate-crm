'use client';

/* eslint-disable @typescript-eslint/no-explicit-any */
// Professionals — the directory of firms and people who act on the team's
// deals (law firms, their lawyers / clerks / administrators, other-side
// brokerages and agents). Open a firm to see its people and every deal it
// has touched, for us or against us — the cross-reference view.

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { PLATFORM_ACCOUNT_ID, getActiveMembership } from '@/lib/currentAccount';
import {
  DealParty,
  FC_ACCOUNT_ID,
  FIRM_TYPE_LABELS,
  PERSON_ROLE_LABELS,
  ProfessionalFirm,
  ProfessionalPerson,
  ROLE_LABELS,
  SIDE_LABELS,
} from '@/lib/dealParties';

interface DealLite {
  id: string;
  deal_type: string | null;
  status: string | null;
  closing_date: string | null;
  property_id: string | null;
}
interface FileLite {
  id: string;
  property_address: string | null;
  deal_dates: { closing_date?: string } | null;
}

export default function ProfessionalsPage() {
  const [firms, setFirms] = useState<ProfessionalFirm[]>([]);
  const [people, setPeople] = useState<ProfessionalPerson[]>([]);
  const [parties, setParties] = useState<DealParty[]>([]);
  const [deals, setDeals] = useState<Record<string, DealLite>>({});
  const [files, setFiles] = useState<Record<string, FileLite>>({});
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedFirmId, setSelectedFirmId] = useState<string | null>(null);
  const [newFirmName, setNewFirmName] = useState('');
  const [newFirmType, setNewFirmType] = useState('law_firm');
  const [newPerson, setNewPerson] = useState({ full_name: '', role: 'lawyer', email: '', phone: '' });
  const [busy, setBusy] = useState(false);
  const [accountChecked, setAccountChecked] = useState(false);
  const [isPlatformAccount, setIsPlatformAccount] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: firmRows, error: e1 }, { data: peopleRows }, { data: partyRows }] =
      await Promise.all([
        supabase.from('professional_firms').select('*').eq('account_id', FC_ACCOUNT_ID).order('firm_name'),
        supabase.from('professional_people').select('*').eq('account_id', FC_ACCOUNT_ID).order('full_name'),
        supabase.from('deal_parties').select('*').eq('account_id', FC_ACCOUNT_ID).order('created_at', { ascending: false }),
      ]);
    if (e1) {
      setError(e1.message);
      setLoading(false);
      return;
    }
    const partyList = (partyRows || []) as DealParty[];
    setFirms((firmRows || []) as ProfessionalFirm[]);
    setPeople((peopleRows || []) as ProfessionalPerson[]);
    setParties(partyList);

    // Resolve addresses/dates for the deal history rows.
    const dealIds = Array.from(new Set(partyList.map((p) => p.deal_id).filter(Boolean))) as string[];
    const fileIds = Array.from(new Set(partyList.map((p) => p.client_file_id).filter(Boolean))) as string[];
    if (dealIds.length) {
      const { data: dealRows } = await supabase
        .from('deals')
        .select('id, deal_type, status, closing_date, property_id')
        .in('id', dealIds);
      const map: Record<string, DealLite> = {};
      (dealRows || []).forEach((d: any) => { map[d.id] = d as DealLite; });
      setDeals(map);
      const propIds = Array.from(new Set((dealRows || []).map((d: any) => d.property_id).filter(Boolean))) as string[];
      if (propIds.length) {
        const { data: propRows } = await supabase.from('properties').select('id, address').in('id', propIds);
        const amap: Record<string, string> = {};
        (propRows || []).forEach((p: any) => { amap[p.id] = p.address; });
        setAddresses(amap);
      }
    }
    if (fileIds.length) {
      const { data: fileRows } = await supabase
        .from('client_files')
        .select('id, property_address, deal_dates')
        .in('id', fileIds);
      const fmap: Record<string, FileLite> = {};
      (fileRows || []).forEach((f: any) => { fmap[f.id] = f as FileLite; });
      setFiles(fmap);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const membership = user ? await getActiveMembership(supabase, user.id) : null;
      const isFc = membership?.account_id === PLATFORM_ACCOUNT_ID;
      setIsPlatformAccount(isFc);
      setAccountChecked(true);
      if (isFc) {
        load();
      } else {
        setLoading(false);
      }
    })();
  }, [load]);

  const firmDealCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of parties) {
      if (p.firm_id) counts[p.firm_id] = (counts[p.firm_id] || 0) + 1;
    }
    return counts;
  }, [parties]);

  const visibleFirms = firms.filter((f) =>
    f.firm_name.toLowerCase().includes(search.trim().toLowerCase())
  );
  const selectedFirm = firms.find((f) => f.id === selectedFirmId) || null;
  const selectedPeople = selectedFirm ? people.filter((p) => p.firm_id === selectedFirm.id) : [];
  const selectedParties = selectedFirm ? parties.filter((p) => p.firm_id === selectedFirm.id) : [];

  const addFirm = async () => {
    const name = newFirmName.trim();
    if (!name) return;
    setBusy(true);
    const { data, error: err } = await supabase
      .from('professional_firms')
      .insert([{ account_id: FC_ACCOUNT_ID, firm_name: name, firm_type: newFirmType }])
      .select('*')
      .single();
    setBusy(false);
    if (err) {
      window.alert(`Could not add the firm: ${err.message}`);
      return;
    }
    setNewFirmName('');
    await load();
    setSelectedFirmId(data.id);
  };

  const addPerson = async () => {
    if (!selectedFirm || !newPerson.full_name.trim()) return;
    setBusy(true);
    const { error: err } = await supabase.from('professional_people').insert([{
      account_id: FC_ACCOUNT_ID,
      firm_id: selectedFirm.id,
      full_name: newPerson.full_name.trim(),
      role: newPerson.role,
      email: newPerson.email.trim() || null,
      phone: newPerson.phone.trim() || null,
    }]);
    setBusy(false);
    if (err) {
      window.alert(`Could not add the person: ${err.message}`);
      return;
    }
    setNewPerson({ full_name: '', role: 'lawyer', email: '', phone: '' });
    await load();
  };

  const partyAddress = (p: DealParty): string => {
    if (p.client_file_id && files[p.client_file_id]?.property_address) return files[p.client_file_id].property_address!;
    if (p.deal_id && deals[p.deal_id]?.property_id && addresses[deals[p.deal_id].property_id!]) {
      return addresses[deals[p.deal_id].property_id!];
    }
    return 'Deal';
  };
  const partyDate = (p: DealParty): string => {
    if (p.deal_id && deals[p.deal_id]?.closing_date) return deals[p.deal_id].closing_date!;
    if (p.client_file_id && files[p.client_file_id]?.deal_dates?.closing_date) {
      return files[p.client_file_id].deal_dates!.closing_date!;
    }
    return '';
  };
  const partyPersonName = (p: DealParty): string => {
    const person = p.person_id ? people.find((x) => x.id === p.person_id) : null;
    return person?.full_name || p.name_snapshot || '';
  };

  const inputCls = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';
  const labelCls = 'block text-xs font-medium text-gray-600 mb-1';

  if (accountChecked && !isPlatformAccount) {
    return (
      <div className="max-w-6xl mx-auto p-6">
        <h1 className="text-2xl font-semibold text-gray-900">Professionals</h1>
        <p className="text-sm text-gray-500 mt-1">
          The professionals directory is not available in this account.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto p-6">
      <h1 className="text-2xl font-semibold text-gray-900">Professionals</h1>
      <p className="text-sm text-gray-500 mt-1 mb-6">
        Law firms, their people, and the other-side brokerages and agents on the team&apos;s deals.
        Open a firm to see every deal it has touched — for us or against us.
      </p>

      {loading ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : error ? (
        <p className="text-sm text-red-600">Could not load: {error}</p>
      ) : (
        <div className="grid md:grid-cols-5 gap-6">
          <div className="md:col-span-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search firms…"
              className={`${inputCls} mb-3`}
            />
            <div className="space-y-2">
              {visibleFirms.map((firm) => (
                <button
                  key={firm.id}
                  onClick={() => setSelectedFirmId(firm.id)}
                  className={`w-full text-left px-4 py-3 rounded-xl border text-sm ${
                    firm.id === selectedFirmId
                      ? 'border-purple-400 bg-purple-50'
                      : 'border-gray-200 bg-white hover:border-purple-300'
                  }`}
                >
                  <span className="font-medium block">{firm.firm_name}</span>
                  <span className="text-xs text-gray-500">
                    {FIRM_TYPE_LABELS[firm.firm_type]}
                    {firmDealCounts[firm.id] ? ` · ${firmDealCounts[firm.id]} deal${firmDealCounts[firm.id] === 1 ? '' : 's'}` : ''}
                    {` · ${people.filter((p) => p.firm_id === firm.id).length} people`}
                  </span>
                </button>
              ))}
              {visibleFirms.length === 0 && (
                <p className="text-sm text-gray-400 italic">No firms yet — add the first one below.</p>
              )}
            </div>
            <div className="mt-4 border border-gray-200 rounded-xl p-4 bg-white">
              <p className="text-sm font-medium mb-2">Add a firm</p>
              <div className="space-y-2">
                <input value={newFirmName} onChange={(e) => setNewFirmName(e.target.value)} placeholder="Firm name" className={inputCls} />
                <select value={newFirmType} onChange={(e) => setNewFirmType(e.target.value)} className={inputCls}>
                  <option value="law_firm">Law firm</option>
                  <option value="brokerage">Brokerage</option>
                  <option value="lender">Lender</option>
                  <option value="other">Other</option>
                </select>
                <button onClick={addFirm} disabled={busy || !newFirmName.trim()} className="px-4 py-2 rounded-lg bg-purple-700 text-white text-sm font-medium disabled:opacity-50">
                  Add firm
                </button>
              </div>
            </div>
          </div>

          <div className="md:col-span-3">
            {!selectedFirm ? (
              <div className="border border-dashed border-gray-300 rounded-xl p-8 text-center text-sm text-gray-400">
                Pick a firm on the left to see its people and deal history.
              </div>
            ) : (
              <div className="space-y-6">
                <div className="bg-white border border-gray-200 rounded-xl p-5">
                  <h2 className="text-lg font-semibold">{selectedFirm.firm_name}</h2>
                  <p className="text-xs text-gray-500">{FIRM_TYPE_LABELS[selectedFirm.firm_type]}</p>
                  {(selectedFirm.phone || selectedFirm.email || selectedFirm.address) && (
                    <p className="text-sm text-gray-600 mt-2">
                      {[selectedFirm.phone, selectedFirm.email, selectedFirm.address].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  {selectedFirm.notes && <p className="text-sm text-gray-500 italic mt-1">{selectedFirm.notes}</p>}
                </div>

                <div className="bg-white border border-gray-200 rounded-xl p-5">
                  <h3 className="font-semibold mb-3">People</h3>
                  {selectedPeople.length === 0 ? (
                    <p className="text-sm text-gray-400 italic">No people recorded yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedPeople.map((person) => (
                        <div key={person.id} className="text-sm border border-gray-100 rounded-lg px-3 py-2">
                          <p className="font-medium">
                            {person.full_name}
                            <span className="ml-2 text-xs font-normal text-gray-500">{PERSON_ROLE_LABELS[person.role]}</span>
                          </p>
                          {(person.email || person.phone) && (
                            <p className="text-gray-500">{[person.email, person.phone].filter(Boolean).join(' · ')}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 mt-4">
                    <div>
                      <label className={labelCls}>Name</label>
                      <input value={newPerson.full_name} onChange={(e) => setNewPerson({ ...newPerson, full_name: e.target.value })} className={inputCls} placeholder="e.g. Sarah Duff" />
                    </div>
                    <div>
                      <label className={labelCls}>Role</label>
                      <select value={newPerson.role} onChange={(e) => setNewPerson({ ...newPerson, role: e.target.value })} className={inputCls}>
                        <option value="lawyer">Lawyer</option>
                        <option value="law_clerk">Law clerk</option>
                        <option value="administrator">Administrator</option>
                        <option value="agent">Agent</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Email</label>
                      <input value={newPerson.email} onChange={(e) => setNewPerson({ ...newPerson, email: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>Phone</label>
                      <input value={newPerson.phone} onChange={(e) => setNewPerson({ ...newPerson, phone: e.target.value })} className={inputCls} />
                    </div>
                  </div>
                  <button onClick={addPerson} disabled={busy || !newPerson.full_name.trim()} className="mt-3 px-4 py-2 rounded-lg bg-purple-700 text-white text-sm font-medium disabled:opacity-50">
                    Add person
                  </button>
                </div>

                <div className="bg-white border border-gray-200 rounded-xl p-5">
                  <h3 className="font-semibold mb-3">Deal history</h3>
                  {selectedParties.length === 0 ? (
                    <p className="text-sm text-gray-400 italic">No deals linked yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedParties.map((p) => (
                        <div key={p.id} className="text-sm border border-gray-100 rounded-lg px-3 py-2 flex items-start justify-between gap-3">
                          <div>
                            <p className="font-medium">{partyAddress(p)}</p>
                            <p className="text-gray-500">
                              {SIDE_LABELS[p.side]} · {ROLE_LABELS[p.party_role]}
                              {partyPersonName(p) ? ` · ${partyPersonName(p)}` : ''}
                              {partyDate(p) ? ` · closed ${partyDate(p)}` : ''}
                            </p>
                            {p.notes && <p className="text-gray-500 italic">{p.notes}</p>}
                          </div>
                          {p.client_file_id && (
                            <Link href={`/dashboard/checklists/${p.client_file_id}`} className="text-xs font-medium text-purple-700 hover:text-purple-900 shrink-0">
                              Open file →
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
