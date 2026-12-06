'use client'

import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { getActiveMembership, resolveEffectiveUserId } from '@/lib/currentAccount'
import { useRouter } from 'next/navigation'

type Contact = {
  id: string
  first_name: string | null
  last_name: string | null
  preferred_name: string | null
  email: string | null
  phone: string | null
  lifecycle_stage: string | null
  assigned_user_id: string
  birthday: string | null
  home_purchase_date: string | null
  tags: string[] | null
  created_at: string
}

type SavedView = {
  id: string
  name: string
  search: string | null
  lifecycle_filter: string | null
  assigned_filter: string | null
  tag_filter: string | null
}

const LIFECYCLE_OPTIONS = [
  'New',
  'Prospect',
  'Active Buyer',
  'Active Seller',
  'Active Tenant',
  'Active Landlord',
  'Past Client',
  'Sphere',
  'Do Not Contact'
]

type SortKey = 'name' | 'email' | 'phone' | 'stage' | 'tags' | 'birthday' | 'anniversary' | 'assigned'

const textVal = (v: string | null | undefined) => (v || '').trim().toLowerCase()

// Name order (Tim, 2026-12-05): first name A–Z; contacts with a blank
// first name sink to the very bottom in both sort directions; equal
// first names break by last name A–Z, with a blank last name after a
// real one within the tie.
const compareByName = (a: Contact, b: Contact, dir: 1 | -1) => {
  const aFirst = textVal(a.first_name)
  const bFirst = textVal(b.first_name)
  const aLast = textVal(a.last_name)
  const bLast = textVal(b.last_name)
  if (!aFirst !== !bFirst) return aFirst ? -1 : 1
  const cmp =
    aFirst.localeCompare(bFirst) ||
    (aLast === bLast ? 0 : !aLast ? 1 : !bLast ? -1 : aLast.localeCompare(bLast))
  return dir * cmp
}

// Days from today until the next occurrence of an annual date, or
// null when there is no usable date. Only the month and day are used:
// stored years are inconsistent (real birth years mixed with
// occurrence placeholders), and the point of sorting by Birthday or
// Anniversary is "whose is coming up next".
const daysUntilNext = (dateString: string | null): number | null => {
  if (!dateString) return null
  const parts = dateString.split('-')
  if (parts.length !== 3) return null
  const month = parseInt(parts[1], 10)
  const day = parseInt(parts[2], 10)
  if (!month || !day || month < 1 || month > 12 || day < 1 || day > 31) return null
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let next = new Date(today.getFullYear(), month - 1, day)
  if (next.getTime() < today.getTime()) {
    next = new Date(today.getFullYear() + 1, month - 1, day)
  }
  return Math.round((next.getTime() - today.getTime()) / 86400000)
}

export default function ContactsPage() {
  const router = useRouter()

  const [contacts, setContacts] = useState<Contact[]>([])
  const [profiles, setProfiles] = useState<Record<string, string>>({})
  const [savedViews, setSavedViews] = useState<SavedView[]>([])
  const [loading, setLoading] = useState(true)

  const [search, setSearch] = useState('')
  const [lifecycleFilter, setLifecycleFilter] = useState('')
  const [assignedFilter, setAssignedFilter] = useState('')
  const [tagFilter, setTagFilter] = useState('')

  const [pageSize, setPageSize] = useState(25)
  const [currentPage, setCurrentPage] = useState(1)

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [isOwner, setIsOwner] = useState(false)

  // Contacts open sorted by first name A–Z, blank first names last
  // (Tim, 2026-12-05). Every column header is clickable: clicking a
  // new column sorts ascending by it; clicking the active column
  // flips direction. Birthday and Anniversary sort by next
  // occurrence (whose is coming up soonest), not the raw stored date.
  const [sortKey, setSortKey] = useState<SortKey>('name')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  const loadData = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      router.push('/')
      return
    }

    const membership = await getActiveMembership(supabase, user.id)

    if (!membership) return

    setIsOwner(membership.role === 'owner')

    let contactQuery = supabase
  .from('contacts')
  .select('*')
  .eq('account_id', membership.account_id)
  .eq('is_deleted', false)
if (membership.role !== 'owner') {
  contactQuery = contactQuery.eq('assigned_user_id', user.id)
}

const { data: contactData } = await contactQuery
  .order('last_name', { ascending: true })
  .order('first_name', { ascending: true })

    

   
    const effectiveUserId = await resolveEffectiveUserId(supabase, user.id, membership)
    const { data: views } = await supabase
      .from('saved_contact_views')
      .select('*')
      .eq('user_id', effectiveUserId)
      .order('created_at', { ascending: false })

    setSavedViews(views || [])

const contactsList = contactData || []

let map: Record<string, string> = {}

try {
  const res = await fetch(`/api/team-members?accountId=${membership.account_id}`)
  const teamMembers = await res.json()

  teamMembers?.forEach((member: any) => {
    if (member?.id && member?.full_name) {
      map[member.id] = member.full_name
    }
  })
} catch (err) {
  console.error('TEAM MEMBERS LOAD ERROR:', err)
}

// 🔥 SET BOTH TOGETHER (UNCHANGED)
setProfiles(map)
setContacts(contactsList)
setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [])

  const filtered = useMemo(() => {
    const dir: 1 | -1 = sortDir === 'asc' ? 1 : -1
    // Blank values stay at the bottom in both directions; only the
    // value comparison flips with the direction.
    const byText = (av: string, bv: string) =>
      !av !== !bv ? (av ? -1 : 1) : dir * av.localeCompare(bv)
    const byAnnual = (av: number | null, bv: number | null) =>
      av === null || bv === null
        ? av === bv
          ? 0
          : av === null
            ? 1
            : -1
        : dir * (av - bv)

    const sorted = [...contacts].sort((a, b) => {
      let cmp = 0
      switch (sortKey) {
        case 'email':
          cmp = byText(textVal(a.email), textVal(b.email))
          break
        case 'phone':
          cmp = byText(textVal(a.phone), textVal(b.phone))
          break
        case 'stage':
          cmp = byText(textVal(a.lifecycle_stage), textVal(b.lifecycle_stage))
          break
        case 'assigned':
          cmp = byText(textVal(profiles[a.assigned_user_id]), textVal(profiles[b.assigned_user_id]))
          break
        case 'tags':
          cmp = byText(textVal(a.tags?.[0]), textVal(b.tags?.[0]))
          break
        case 'birthday':
          cmp = byAnnual(daysUntilNext(a.birthday), daysUntilNext(b.birthday))
          break
        case 'anniversary':
          cmp = byAnnual(daysUntilNext(a.home_purchase_date), daysUntilNext(b.home_purchase_date))
          break
        default:
          cmp = compareByName(a, b, dir)
      }
      // Deterministic finish: name order (ascending), then id.
      if (cmp === 0 && sortKey !== 'name') cmp = compareByName(a, b, 1)
      return cmp || a.id.localeCompare(b.id)
    })
    return sorted.filter(c => {
      const fullName = `${c.first_name || ''} ${c.last_name || ''}`.toLowerCase()
      const email = (c.email || '').toLowerCase()
      const phone = (c.phone || '').toLowerCase()

      const matchesSearch =
        fullName.includes(search.toLowerCase()) ||
        email.includes(search.toLowerCase()) ||
        phone.includes(search.toLowerCase())

      const matchesLifecycle =
        !lifecycleFilter || c.lifecycle_stage === lifecycleFilter

      const matchesAssigned =
        !assignedFilter || c.assigned_user_id === assignedFilter

      const matchesTag =
        !tagFilter || (c.tags && c.tags.includes(tagFilter))

      return matchesSearch && matchesLifecycle && matchesAssigned && matchesTag
    })
  }, [contacts, search, lifecycleFilter, assignedFilter, tagFilter, sortKey, sortDir, profiles])

  const totalPages = Math.ceil(filtered.length / pageSize)

  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, currentPage, pageSize])

  useEffect(() => {
    setCurrentPage(1)
  }, [search, lifecycleFilter, assignedFilter, tagFilter, pageSize, sortKey, sortDir])

  const toggleSelect = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id)
        ? prev.filter(i => i !== id)
        : [...prev, id]
    )
  }

  const bulkLifecycleUpdate = async (stage: string) => {
    if (!selectedIds.length) return
    const { error } = await supabase
      .from('contacts')
      .update({ lifecycle_stage: stage })
      .in('id', selectedIds)

    if (error) {
      console.error('BULK STAGE UPDATE ERROR:', error)
      alert('Failed to update contacts — please try again')
      return
    }

    loadData()
    setSelectedIds([])
  }
const bulkDelete = async () => {
  if (!selectedIds.length) return

  const confirmDelete = confirm('Delete selected contacts?')
  if (!confirmDelete) return

  const { error } = await supabase
    .from('contacts')
    .update({ is_deleted: true })
    .in('id', selectedIds)

  if (error) {
    alert(error.message)
    return
  }

  // Deleting contacts ends all of their active campaign enrollments,
  // so no drip or newsletter email is ever sent to them again.
  await supabase
    .from('contact_campaigns')
    .update({ status: 'completed', completed_at: new Date().toISOString() })
    .in('contact_id', selectedIds)
    .eq('status', 'active')

  loadData()
  setSelectedIds([])
}
  const bulkReassign = async (userId: string) => {
    if (!selectedIds.length || !isOwner) return
    const { error } = await supabase
      .from('contacts')
      .update({ assigned_user_id: userId })
      .in('id', selectedIds)

    if (error) {
      console.error('BULK REASSIGN ERROR:', error)
      alert('Failed to reassign contacts — please try again')
      return
    }

    loadData()
    setSelectedIds([])
  }

  const isUpcoming = (dateString: string | null) => {
    if (!dateString) return false
    const today = new Date()
    const date = new Date(dateString)
    date.setFullYear(today.getFullYear())
    const diff = (date.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
    return diff >= 0 && diff <= 30
  }

  // Contacts list shows the ACTUAL birthday (Tim, 2026-12-06): the full
  // date including the year when the stored year is a plausible real
  // birth year, and month + day only when the year is unknown — the
  // 1900 month/day-only sentinel, a year >= 2020, or a year within the
  // last 10 years (next-occurrence placeholders written by imports).
  // Same plausibility test as the dob helper, inlined for this display.
  const formatBirthday = (dateString: string | null) => {
    if (!dateString) return ''
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const parts = dateString.split('-')
    if (parts.length !== 3) return dateString
    const year = parseInt(parts[0], 10)
    const month = parseInt(parts[1], 10)
    const day = parseInt(parts[2], 10)
    if (!month || month < 1 || month > 12 || !day) return dateString
    const currentYear = new Date().getFullYear()
    const yearUnknown = !year || year === 1900 || year >= 2020 || year > currentYear - 10
    if (yearUnknown) return `${months[month - 1]} ${day}`
    return `${months[month - 1]} ${day}, ${year}`
  }

  if (loading) {
    return <div className="flex items-center justify-center min-h-screen">Loading...</div>
  }

  const uniqueAssigned = [...new Set(contacts.map(c => c.assigned_user_id))]
  const allTags = Array.from(new Set(
    contacts.flatMap(c => c.tags || [])
  ))

  return (
    <div className="min-h-screen bg-gray-50 p-10">
      <div className="max-w-7xl mx-auto bg-white rounded-2xl shadow overflow-hidden">

        <div className="p-8 border-b space-y-6">
          <div className="flex items-center justify-between mb-6">
  <div>
    <h1 className="text-2xl font-semibold">Contacts</h1>
    <p className="text-sm text-gray-500 mt-1">
      Everyone the team knows. A client&apos;s paperwork lives in their Client File — see Client Files in the sidebar.
    </p>
  </div>

  <div className="flex gap-3">
    <button
      onClick={() => router.push('/dashboard/contacts/import')}
      className="border border-gray-300 bg-white px-4 py-2 rounded-md hover:bg-gray-50 transition text-sm font-medium"
    >
      Import Contacts
    </button>

    <button
      onClick={() => router.push('/dashboard/contacts/new')}
      className="bg-black text-white px-4 py-2 rounded-md hover:bg-gray-800 transition text-sm"
    >
      + Add Contact
    </button>
  </div>
</div>

          <div className="grid md:grid-cols-4 gap-4">
            <input
              placeholder="Search by name, email, or phone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="border rounded px-4 py-2"
            />

            <select
              value={lifecycleFilter}
              onChange={(e) => setLifecycleFilter(e.target.value)}
              className="border rounded px-4 py-2"
            >
              <option value="">All Stages</option>
              {LIFECYCLE_OPTIONS.map(stage => (
                <option key={stage}>{stage}</option>
              ))}
            </select>

            <select
              value={assignedFilter}
              onChange={(e) => setAssignedFilter(e.target.value)}
              className="border rounded px-4 py-2"
            >
              <option value="">All Assigned</option>
              {uniqueAssigned.map(id => (
                <option key={id} value={id}>
                  {profiles[id] || 'Unknown'}
                </option>
              ))}
            </select>

            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="border rounded px-4 py-2"
            >
              <option value="">All Tags</option>
              {allTags.map(tag => (
                <option key={tag}>{tag}</option>
              ))}
            </select>
          </div>

          {selectedIds.length > 0 && (
  <div className="flex gap-4 items-center">
    <select
      onChange={(e) => bulkLifecycleUpdate(e.target.value)}
      className="border rounded px-3 py-2"
    >
      <option>Bulk Update Stage</option>
      {LIFECYCLE_OPTIONS.map(stage => (
        <option key={stage}>{stage}</option>
      ))}
    </select>

    {isOwner && (
      <select
        onChange={(e) => bulkReassign(e.target.value)}
        className="border rounded px-3 py-2"
      >
        <option>Bulk Reassign</option>
        {uniqueAssigned.map(id => (
          <option key={id} value={id}>
            {profiles[id]}
          </option>
        ))}
      </select>
    )}

    <button
      onClick={bulkDelete}
      className="bg-red-600 text-white px-4 py-2 rounded hover:bg-red-700"
    >
      Delete Selected
    </button>
  </div>
)}
        </div>

        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="p-4"></th>
              {(
                [
                  ['name', 'Name'],
                  ['email', 'Email'],
                  ['phone', 'Phone'],
                  ['stage', 'Stage'],
                  ['tags', 'Tags'],
                  ['birthday', 'Birthday'],
                  ['anniversary', 'Anniversary'],
                  ['assigned', 'Assigned'],
                ] as [SortKey, string][]
              ).map(([key, label]) => (
                <th
                  key={key}
                  onClick={() => toggleSort(key)}
                  className="cursor-pointer select-none"
                  title={`Sort by ${label}`}
                >
                  {label}
                  {sortKey === key ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paginated.map(c => (
              <tr
                key={c.id}
                className="border-b hover:bg-gray-50 cursor-pointer"
                onClick={() => router.push(`/dashboard/contacts/${c.id}`)}
              >
                <td className="p-4" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(c.id)}
                    onChange={() => toggleSelect(c.id)}
                  />
                </td>
                <td>
                  {c.preferred_name || c.first_name} {c.last_name}
                </td>
                <td>{c.email}</td>
                <td>{c.phone}</td>
                <td>{c.lifecycle_stage}</td>
                <td>
                  {c.tags?.map(tag => (
                    <span key={tag} className="px-2 py-1 bg-gray-100 rounded mr-1 text-xs">
                      {tag}
                    </span>
                  ))}
                </td>
                <td className={isUpcoming(c.birthday) ? 'text-green-600 font-semibold' : ''}>
                  {formatBirthday(c.birthday)}
                </td>
                <td className={isUpcoming(c.home_purchase_date) ? 'text-blue-600 font-semibold' : ''}>
                  {c.home_purchase_date}
                </td>
                <td>
  {profiles[c.assigned_user_id] || ''}
</td>
              </tr>
            ))}
          </tbody>
        </table>

        {paginated.length === 0 && (
          <p className="text-center text-sm text-gray-500 py-8">
            No contacts match — try a different search, or clear the filters above.
          </p>
        )}

        <div className="flex justify-center gap-4 p-6">
          <button
            disabled={currentPage === 1}
            onClick={() => setCurrentPage(p => p - 1)}
            className="px-4 py-2 border rounded disabled:opacity-40"
          >
            Previous
          </button>

          <span>
            Page {currentPage} of {totalPages || 1}
          </span>

          <button
            disabled={currentPage === totalPages}
            onClick={() => setCurrentPage(p => p + 1)}
            className="px-4 py-2 border rounded disabled:opacity-40"
          >
            Next
          </button>
        </div>

      </div>
    </div>
  )
}