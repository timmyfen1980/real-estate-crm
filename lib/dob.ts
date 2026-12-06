// Date-of-birth hygiene for contacts.
//
// contacts.birthday does double duty: for some contacts it holds a real
// date of birth (from driver's licence extraction or manual entry); for
// others only the month/day is known — sources like Facebook expose just
// the NEXT occurrence of a birthday, never the birth year. Those are
// stored with the sentinel year 1900 (1900-MM-DD) so they can never be
// mistaken for a real birth year.
//
// plausibleDob() returns the ISO date only when it is safe to use AS a
// date of birth; a sentinel or implausibly recent year returns ''.

export function plausibleDob(iso: unknown): string {
  const s = typeof iso === 'string' ? iso.slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const year = parseInt(s.slice(0, 4), 10);
  if (year === 1900) return '';
  if (year >= 2020 || year > new Date().getFullYear() - 10) return '';
  return s;
}

// Convert a next-occurrence date (e.g. 2027-03-13 from a Facebook pull)
// to its sentinel form (1900-03-13), preserving month/day. Input that
// doesn't start with an ISO date is returned unchanged.
export function toSentinelBirthday(iso: unknown): string {
  const s = typeof iso === 'string' ? iso : '';
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s;
  return `1900-${s.slice(5, 10)}`;
}
