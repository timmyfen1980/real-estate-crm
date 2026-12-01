// Deal Parties — shared types and labels for the professionals directory
// (professional_firms / professional_people) and the per-deal party links
// (deal_parties). See deal-parties-setup.sql for the tables.
// This module is client-safe (no server imports) so both the API route and
// the browser components can use it.

export const FC_ACCOUNT_ID = 'a540905b-7cd7-4dd6-bba0-162c07978bd6';

export type PartySide = 'our_client' | 'other_side' | 'both';
export type PartyRole = 'lawyer' | 'other_agent' | 'lender' | 'other';
export type FirmType = 'law_firm' | 'brokerage' | 'lender' | 'other';
export type PersonRole = 'lawyer' | 'law_clerk' | 'administrator' | 'agent' | 'other';
export type PartySource = 'skyslope' | 'email' | 'manual';

export interface ProfessionalFirm {
  id: string;
  account_id: string;
  firm_name: string;
  firm_type: FirmType;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProfessionalPerson {
  id: string;
  account_id: string;
  firm_id: string | null;
  full_name: string;
  role: PersonRole;
  email: string | null;
  phone: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DealParty {
  id: string;
  account_id: string;
  deal_id: string | null;
  client_file_id: string | null;
  side: PartySide;
  party_role: PartyRole;
  firm_id: string | null;
  person_id: string | null;
  name_snapshot: string | null;
  firm_snapshot: string | null;
  email: string | null;
  phone: string | null;
  brokerage: string | null;
  source: PartySource;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export const SIDE_LABELS: Record<PartySide, string> = {
  our_client: 'Our client',
  other_side: 'Other side',
  both: 'Both sides',
};

export const ROLE_LABELS: Record<PartyRole, string> = {
  lawyer: 'Lawyer',
  other_agent: 'Agent',
  lender: 'Lender',
  other: 'Other',
};

export const PERSON_ROLE_LABELS: Record<PersonRole, string> = {
  lawyer: 'Lawyer',
  law_clerk: 'Law clerk',
  administrator: 'Administrator',
  agent: 'Agent',
  other: 'Other',
};

export const FIRM_TYPE_LABELS: Record<FirmType, string> = {
  law_firm: 'Law firm',
  brokerage: 'Brokerage',
  lender: 'Lender',
  other: 'Other',
};

// Display name for a party row: directory person wins, then the snapshot.
export function partyDisplayName(
  party: DealParty,
  people: ProfessionalPerson[],
  firms: ProfessionalFirm[]
): string {
  const person = party.person_id ? people.find((p) => p.id === party.person_id) : null;
  if (person) return person.full_name;
  return party.name_snapshot || 'Unnamed';
}

export function partyDisplayFirm(
  party: DealParty,
  firms: ProfessionalFirm[]
): string | null {
  const firm = party.firm_id ? firms.find((f) => f.id === party.firm_id) : null;
  if (firm) return firm.firm_name;
  return party.firm_snapshot || party.brokerage || null;
}
