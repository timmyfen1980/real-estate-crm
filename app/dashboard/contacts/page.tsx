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

  // Contacts open in alphabetical order (Tim, 2026-12-04): by last
  // name, then first name. Clicking the Name header flips A-Z / Z-A.
  const [nameSortDir, setNameSortDir] = useState<'asc' | 'desc'>('asc')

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
    const byName = [...contacts].sort((a, b) => {
      const aFirst = (a.first_name || '').trim().toLowerCase()
      const bFirst = (b.first_name || '').trim().toLowerCase()
      const aLast = (a.last_name || '').trim().toLowerCase()
      const bLast = (b.last_name || '').trim().toLowerCase()
      // Sort by first name A–Z (Tim, 2026-12-05). Contacts with a
      // blank first name sink to the very bottom of the list in both
      // sort directions; equal first names break by last name A–Z,
      // with a blank last name after a real one within the tie.
      if (!aFirst !== !bFirst) return aFirst ? -1 : 1
      const cmp =
        aFirst.localeCompare(bFirst) ||
        (aLast === bLast ? 0 : !aLast ? 1 : !bLast ? -1 : aLast.localeCompare(bLast))
      return nameSortDir === 'asc' ? cmp : -cmp
    })
    return byName.filter(c => {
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
  }, [contacts, search, lifecycleFilter, assignedFilter, tagFilter, nameSortDir])

  const totalPages = Math.ceil(filtered.length / pageSize)

  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, currentPage, pageSize])

  useEffect(() => {
    setCurrentPage(1)
  }, [search, lifecycleFilter, assignedFilter, tagFilter, pageSize, nameSortDir])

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

  // Contacts list shows birthdays as month + day only (Tim, 2026-12-05) —
  // the stored year is inconsistent (real DOBs vs occurrence placeholders),
  // and the full birthdate lives on the contact detail page.
  const formatMonthDay = (dateString: string | null) => {
    if (!dateString) return ''
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const parts = dateString.split('-')
    if (parts.length !== 3) return dateString
    const month = parseInt(parts[1], 10)
    const day = parseInt(parts[2], 10)
    if (!month || month < 1 || month > 12 || !day) return dateString
    return `${months[month - 1]} ${day}`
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
              <th
                onClick={() => setNameSortDir(d => (d === 'asc' ? 'desc' : 'asc'))}
                className="cursor-pointer select-none"
                title="Sort by name"
              >
                Name {nameSortDir === 'asc' ? '↑' : '↓'}
              </th>
              <th>Email</th>
              <th>Phone</th>
              <th>Stage</th>
              <th>Tags</th>
              <th>Birthday</th>
              <th>Anniversary</th>
              <th>Assigned</th>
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
                  {formatMonthDay(c.birthday)}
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