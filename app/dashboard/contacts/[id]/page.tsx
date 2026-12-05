'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import { getActiveMembership } from '@/lib/currentAccount'
import { properName } from '@/lib/nameCase'
import { ChevronDown } from 'lucide-react'
import {
  getEnrollmentOutlooks,
  fmtOutlookDay,
  newsletterStoppedLabel,
  type EnrollmentOutlook,
} from '@/lib/dripOutlook'

type Contact = {
  id: string
  first_name: string | null
  last_name: string | null
  preferred_name: string | null

  email: string | null
  secondary_email: string | null
  phone: string | null
  secondary_phone: string | null

  lifecycle_stage: string | null
  assigned_user_id: string

  birthday: string | null
  marriage_anniversary: string | null

  spouse_name: string | null
  children_names: string | null
  number_of_children: number | null
  pet_names: string | null

  address: string | null
  city: string | null
  province: string | null
  postal_code: string | null

  preferred_contact_method: string | null
  best_time_to_contact: string | null
  language_preference: string | null

  source: string | null
  referral_source: string | null
  campaign: string | null
  lead_capture_method: string | null

  last_contacted_at: string | null
  next_followup_date: string | null

  instagram: string | null
  facebook: string | null
  linkedin: string | null
  twitter: string | null

  tags: string[] | null
  created_at: string
}

type Profile = {
  id: string
  full_name: string
}

type Note = {
  id: string
  content: string
  created_at: string
}
type Activity = {
  id: string
  type: string
  metadata: any
  created_at: string
}
type Task = {
  id: string
  title: string
  description: string | null
  due_date: string | null
  due_time: string | null
  priority: string | null
  status: string
  completed_at: string | null
  lead_id: string | null
  contact_id: string | null
}
type Property = {
  id: string
  address: string | null
  city: string | null
  province: string | null
  role: string | null
}
type ContactCampaign = {
  id: string
  campaign_id: string
  status: string
  current_step: number
  next_send_at: string | null
  email_campaigns: {
    id: string
    name: string
    type: string | null
    audience: string | null
  }
}

type EmailCampaign = {
  id: string
  name: string
  type: string | null
}

type SectionKey =
  | 'personal'
  | 'crm'
  | 'social'

const LIFECYCLE_OPTIONS = [
  'Lead',
  'Active Buyer',
  'Active Seller',
  'Active Tenant',
  'Active Landlord',
  'Past Client',
  'Sphere',
  'Do Not Contact'
]

export default function ContactDetailPage() {

  const params = useParams()
  const router = useRouter()
  const contactId = params.id as string

  const [contact, setContact] = useState<Contact | null>(null)
  const [teamMembers, setTeamMembers] = useState<Profile[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [activities, setActivities] = useState<Activity[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [properties, setProperties] = useState<Property[]>([])
  const [showPropertyModal, setShowPropertyModal] = useState(false)
  const [propertySearch, setPropertySearch] = useState('')
  const [propertyResults, setPropertyResults] = useState<any[]>([])
  const [selectedPropertyRole, setSelectedPropertyRole] = useState('buyer')
  
  const [deals, setDeals] = useState<any[]>([])
  const [extractingId, setExtractingId] = useState(false)
  const [idExtractError, setIdExtractError] = useState('')
  const [checklistFiles, setChecklistFiles] = useState<any[]>([]);
const [newTask, setNewTask] = useState('')
  const [newNote, setNewNote] = useState('')
const [noteError, setNoteError] = useState<string | null>(null)
const [dncSaving, setDncSaving] = useState(false)
const [taskError, setTaskError] = useState<string | null>(null)

  const [isOwner, setIsOwner] = useState(false)
  const [loading, setLoading] = useState(true)
  const [campaigns, setCampaigns] = useState<any[]>([])
const [contactCampaigns, setContactCampaigns] = useState<any[]>([])
const [outlooks, setOutlooks] = useState<Record<string, EnrollmentOutlook>>({})

// What will ACTUALLY go out next per enrollment (shared logic in
// lib/dripOutlook.ts — the newsletter's frozen next_send_at must
// never be printed; Tim, 2026-12-05). Recomputed whenever the
// enrollment list changes (load, pause/resume, add/remove).
useEffect(() => {
  if (!contactId || contactCampaigns.length === 0) {
    setOutlooks({})
    return
  }
  let cancelled = false
  const audience: Record<string, string | null> = {}
  const rows = contactCampaigns.map((c: any) => {
    const camp = Array.isArray(c.email_campaigns)
      ? c.email_campaigns[0]
      : c.email_campaigns
    audience[c.campaign_id] = camp?.audience || null
    return {
      id: c.id,
      contact_id: contactId,
      campaign_id: c.campaign_id,
      status: c.status,
      current_step: c.current_step,
      next_send_at: c.next_send_at,
      completed_at: c.completed_at,
      paused_at: c.paused_at,
      paused_source: c.paused_source,
      paused_by_user_id: c.paused_by_user_id,
    }
  })
  getEnrollmentOutlooks(supabase, rows as any, audience).then(r => {
    if (!cancelled) setOutlooks(r)
  })
  return () => {
    cancelled = true
  }
}, [contactCampaigns, contactId])
const [showCampaignModal, setShowCampaignModal] = useState(false)
const [selectedCampaign, setSelectedCampaign] = useState<string | null>(null)
  const [isEditing, setIsEditing] = useState(false)
const [formData, setFormData] = useState<any>(null) 

  const [openSections, setOpenSections] = useState({
    personal: false,
    crm: false,
    social: false
  })

  const toggleSection = (section: SectionKey) => {
    setOpenSections(prev => ({
      ...prev,
      [section]: !prev[section]
    }))
  }

  const loadData = async () => {

    const { data: { user } } = await supabase.auth.getUser()

    if (!user) return

    const membership = await getActiveMembership(supabase, user.id)

    if (!membership) return

    setIsOwner(membership.role === 'owner')

    const { data: contactData } = await supabase
      .from('contacts')
      .select('*')
      .eq('id', contactId)
      .single()

    if (!contactData) {
      router.push('/dashboard/contacts')
      return
    }

    setContact(contactData)
  setFormData(contactData)
    if (membership) {
  const res = await fetch(`/api/team-members?accountId=${membership.account_id}`)
  const data = await res.json()
  setTeamMembers(data || [])
}

    const { data: notesData } = await supabase
      .from('notes')
      .select('*')
      .eq('contact_id', contactId)
      .order('created_at', { ascending: false })

    setNotes(notesData || [])

const { data: taskData } = await supabase
  .from('tasks')
  .select('id, title, description, due_date, due_time, priority, status, completed_at, lead_id, contact_id')
  .eq('contact_id', contactId)
  .order('created_at', { ascending: false })

setTasks(taskData || [])

const { data: activityData } = await supabase
  .from('lead_activity')
  .select('id, type, metadata, created_at')
  .eq('contact_id', contactId)
  .order('created_at', { ascending: false })

setActivities(activityData || [])
const { data: propertyData } = await supabase
  .from('property_contacts')
  .select(`
    role,
    properties (
      id,
      address,
      city,
      province
    )
  `)
  .eq('contact_id', contactId)

const parsedProperties =
  propertyData
    ?.map((row: any) => {
      const prop = row.properties

      if (!prop) return null

      const p = Array.isArray(prop) ? prop[0] : prop
      return { ...p, role: row.role || null }
    })
    .filter(Boolean) || []

setProperties(parsedProperties)
const { data: dealData } = await supabase
  .from('deals')
  .select('id, status, deal_type, property_id')
  .eq('contact_id', contactId)

// Fetch property addresses separately (FK join not configured)
let propMap: Record<string, string> = {}
const propIds = [...new Set((dealData || []).map((d: any) => d.property_id).filter(Boolean))]
if (propIds.length > 0) {
  const { data: propData } = await supabase
    .from('properties')
    .select('id, address, city')
    .in('id', propIds)
  ;(propData || []).forEach((p: any) => {
    propMap[p.id] = [p.address, p.city].filter(Boolean).join(', ')
  })
}

const parsedDeals =
  (dealData || []).map((d: any) => ({
    ...d,
    address: propMap[d.property_id] || null
  }))

setDeals(parsedDeals)

// Load linked checklist files
const { data: checklistData } = await supabase
  .from('client_files')
  .select('id, client_names, property_address, checklist_types, created_at')
  .eq('crm_contact_id', contactId)
  .order('created_at', { ascending: false });

if (checklistData && checklistData.length > 0) {
  // Get progress for each file
  const fileIds = checklistData.map((f: any) => f.id);
  const { data: docsData } = await supabase
    .from('client_documents')
    .select('client_file_id, status, document')
    .in('client_file_id', fileIds);

  const progressMap: Record<string, { total: number; received: number; idOk: boolean; f630: boolean; f635: boolean; repExists: boolean; repOk: boolean }> = {};
  (docsData || []).forEach((d: any) => {
    if (!progressMap[d.client_file_id]) progressMap[d.client_file_id] = { total: 0, received: 0, idOk: false, f630: false, f635: false, repExists: false, repOk: false };
    progressMap[d.client_file_id].total += 1;
    const done = ['received', 'waived', 'na'].includes(d.status);
    if (done) progressMap[d.client_file_id].received += 1;
    const dn = (d.document || '').toLowerCase();
    if (done && (dn.includes('licence') || dn.includes('license') || dn.includes('photo id') || dn.includes('identification'))) progressMap[d.client_file_id].idOk = true;
    if (done && dn.includes('fintrac') && dn.includes('630')) progressMap[d.client_file_id].f630 = true;
    if (done && dn.includes('fintrac') && dn.includes('635')) progressMap[d.client_file_id].f635 = true;
    if (dn.includes('representation agreement')) {
      progressMap[d.client_file_id].repExists = true;
      if (done) progressMap[d.client_file_id].repOk = true;
    }
  });

  setChecklistFiles(
    checklistData.map((f: any) => ({
      ...f,
      progress: progressMap[f.id] || { total: 0, received: 0 },
    }))
  );
}
// =========================
// LOAD EMAIL CAMPAIGNS
// =========================

// get account id from membership (already fetched above)


const acctId = membership.account_id

const { data: campaignsData } = await supabase
  .from('email_campaigns')
  .select('*')
  .eq('account_id', acctId)

setCampaigns(campaignsData || [])

const { data: assignedCampaigns } = await supabase
  .from('contact_campaigns')
  .select(`
    id,
    campaign_id,
    status,
    current_step,
    next_send_at,
    completed_at,
    paused_at,
    paused_source,
    paused_by_user_id,
    email_campaigns (
      id,
      name,
      type,
      audience
    )
  `)
  .eq('contact_id', contactId)

setContactCampaigns(assignedCampaigns || [])
    setLoading(false)
  }

  useEffect(() => {
    if (contactId) loadData()
  }, [contactId])

  const searchProperties = async (query: string) => {
    setPropertySearch(query)
    if (!query || query.length < 2) {
      setPropertyResults([])
      return
    }
    const { data } = await supabase
      .from('properties')
      .select('id, address, city, province')
      .or(`address.ilike.%${query}%,city.ilike.%${query}%`)
      .limit(10)
    // Filter out already-linked properties
    const linkedIds = new Set(properties.map(p => p.id))
    setPropertyResults((data || []).filter((p: any) => !linkedIds.has(p.id)))
  }

  const linkProperty = async (property: any) => {
    const { error } = await supabase
      .from('property_contacts')
      .insert({
        property_id: property.id,
        contact_id: contactId,
        role: selectedPropertyRole,
      })
    if (error) {
      alert('Failed to link property')
      return
    }
    setProperties(prev => [...prev, { ...property, role: selectedPropertyRole }])
    setShowPropertyModal(false)
    setPropertySearch('')
    setPropertyResults([])
  }

  const unlinkProperty = async (propertyId: string) => {
    if (!confirm('Remove this property link?')) return
    const { error } = await supabase
      .from('property_contacts')
      .delete()
      .eq('contact_id', contactId)
      .eq('property_id', propertyId)
    if (error) {
      alert('Failed to remove link')
      return
    }
    setProperties(prev => prev.filter(p => p.id !== propertyId))
  }
const enrollContactInCampaign = async () => {

  if (!selectedCampaign) return

  const existing = contactCampaigns.find(
    (c) =>
      c.campaign_id === selectedCampaign
  )

  if (existing) {
    alert('Contact already enrolled')
    return
  }

  const { error } = await supabase
    .from('contact_campaigns')
    .insert([
      {
        contact_id: contactId,
        campaign_id: selectedCampaign,
        current_step: 1,
        status: 'active',
        next_send_at: new Date().toISOString(),
      },
    ])

  if (!error) {
    setShowCampaignModal(false)
    setSelectedCampaign(null)
    loadData()
  }
}

const pauseCampaign = async (
  campaignRowId: string,
  currentStatus: string
) => {

  const nextStatus =
    currentStatus === 'paused'
      ? 'active'
      : 'paused'

  // Pause provenance (Tim, 2026-12-05): stamp when + who on pause;
  // clear the stamp on resume.
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const pausedAt = new Date().toISOString()
  const stamp =
    nextStatus === 'paused'
      ? {
          paused_at: pausedAt,
          paused_source: 'manual',
          paused_by_user_id: user?.id ?? null,
        }
      : { paused_at: null, paused_source: null, paused_by_user_id: null }

  const { error } = await supabase
    .from('contact_campaigns')
    .update({
      status: nextStatus,
      ...stamp,
    })
    .eq('id', campaignRowId)

  if (error) {
    alert('Could not update campaign: ' + error.message)
    return
  }

  setContactCampaigns((prev: any[]) =>
    prev.map((c) => c.id === campaignRowId ? { ...c, status: nextStatus, ...stamp } : c)
  )
}

const removeCampaign = async (
  campaignRowId: string
) => {

  const confirmed = window.confirm(
    'Remove this contact from the campaign?'
  )

  if (!confirmed) return

  const { error } = await supabase
    .from('contact_campaigns')
    .delete()
    .eq('id', campaignRowId)

  if (error) {
    alert('Could not remove from campaign: ' + error.message)
    return
  }

  setContactCampaigns((prev: any[]) => prev.filter((c) => c.id !== campaignRowId))
}
  const updateField = (field: string, value: any) => {
  if (!formData) return

  setFormData({
    ...formData,
    [field]: value
  })
}

  // STOP / RESUME FOLLOW-UPS (Tim, 2026-11-10): sets this contact's
  // do_not_contact flag. Stopping completes open follow-up / check-in
  // tasks for every lead on this contact and pauses active drips; the
  // daily task engine then never creates another one.
  const toggleStopFollowups = async () => {
    if (!contact || dncSaving) return
    const stop = !formData?.do_not_contact
    setDncSaving(true)
    try {
      const { error } = await supabase
        .from('contacts')
        .update({ do_not_contact: stop })
        .eq('id', contact.id)
      if (error) {
        alert('Could not save — please try again.')
        return
      }

      if (stop) {
        const { data: contactLeads } = await supabase
          .from('leads')
          .select('id')
          .eq('contact_id', contact.id)
        const leadIds = (contactLeads || []).map(l => l.id)
        if (leadIds.length > 0) {
          await supabase
            .from('tasks')
            .update({
              status: 'completed',
              completed_at: new Date().toISOString(),
            })
            .in('lead_id', leadIds)
            .in('source', ['lead_followup', 'drip_checkin'])
            .eq('status', 'pending')
        }
        await supabase
          .from('tasks')
          .update({
            status: 'completed',
            completed_at: new Date().toISOString(),
          })
          .eq('contact_id', contact.id)
          .in('source', ['lead_followup', 'drip_checkin'])
          .eq('status', 'pending')
        // Pause provenance (Tim, 2026-12-05): a team member stopped
        // these — stamp who, so the stop never reads as an
        // unsubscribe.
        const { data: stopUserData } = await supabase.auth.getUser()
        await supabase
          .from('contact_campaigns')
          .update({
            status: 'paused',
            paused_at: new Date().toISOString(),
            paused_source: 'manual',
            paused_by_user_id: stopUserData.user?.id ?? null,
          })
          .eq('contact_id', contact.id)
          .eq('status', 'active')
      }

      // Leave a note on the file so the change is visible later.
      const { data: userData } = await supabase.auth.getUser()
      if (userData.user) {
        const membership = await getActiveMembership(supabase, userData.user.id)
        if (membership) {
          const { data: noteRow } = await supabase
            .from('notes')
            .insert([
              {
                contact_id: contactId,
                user_id: userData.user.id,
                content: stop
                  ? 'Follow-ups stopped — no more outreach tasks, check-ins or drip emails for this contact.'
                  : 'Follow-ups resumed — outreach tasks and check-ins can be created again. Paused drips stay paused until resumed.',
              },
            ])
            .select()
            .single()
          if (noteRow) setNotes(prev => [noteRow, ...prev])
        }
      }

      setFormData({ ...formData, do_not_contact: stop })
      setContact({ ...contact, do_not_contact: stop } as any)
      window.dispatchEvent(new Event('rea:counts-refresh'))
    } finally {
      setDncSaving(false)
    }
  }

  const addNote = async () => {
    if (!newNote.trim()) return

    const { data: userData } = await supabase.auth.getUser()
    if (!userData.user) return

    const membership = await getActiveMembership(supabase, userData.user.id)

    if (!membership) return

    const { data, error } = await supabase
      .from('notes')
      .insert([
        {
          contact_id: contactId,
          user_id: userData.user.id,
          content: newNote
        }
      ])
      .select()
      .single()

    if (error) {
      setNoteError('Could not save your note. Please try again.')
      return
    }

    if (data) {
      setNoteError(null)
      setNotes(prev => [data, ...prev])
      setNewNote('')
    }
  }
const addTask = async () => {

  if (!newTask.trim()) return

  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) return

  const membership = await getActiveMembership(supabase, userData.user.id)

  if (!membership) return

  const { data, error: insertError } = await supabase
    .from('tasks')
    .insert([
      {
        account_id: membership.account_id,
        contact_id: contactId,
        assigned_user_id: userData.user.id,
        created_by: userData.user.id,
        title: newTask,
        status: 'pending'
      }
    ])
    .select()
    .single()

  if (insertError) {
    setTaskError('Could not save your task. Please try again.')
    return
  }

  if (data) {
    setTaskError(null)
    setTasks(prev => [data, ...prev])
    setNewTask('')
  }

}
const completeTask = async (taskId: string) => {

  const now = new Date().toISOString()

  const { data: task } = await supabase
    .from('tasks')
    .update({
      status: 'completed',
      completed_at: now
    })
    .eq('id', taskId)
    .select()
    .single()

  if (!task) return

  setTasks(prev =>
    prev.map(t =>
      t.id === taskId
        ? { ...t, status: 'completed', completed_at: now }
        : t
    )
  )

  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) return

  const membership = await getActiveMembership(supabase, userData.user.id)

  if (!membership) return

  await supabase
    .from('lead_activity')
    .insert([
      {
        account_id: membership.account_id,
        contact_id: task.contact_id,
        lead_id: task.lead_id,
        user_id: userData.user.id,
        type: 'task_completed',
        metadata: {
          task_title: task.title
        }
      }
    ])

}
const handleCancel = () => {
  if (!contact) return
  setFormData(contact)
  setIsEditing(false)
}
const handleDelete = async () => {
  const confirmDelete = confirm('Are you sure you want to delete this contact?')
  if (!confirmDelete) return

  const { error } = await supabase
    .from('contacts')
    .update({ is_deleted: true })
    .eq('id', contactId)

  if (error) {
    alert(error.message)
    return
  }

  // Deleting a contact ends all of its active campaign enrollments,
  // so no drip or newsletter email is ever sent to it again.
  await supabase
    .from('contact_campaigns')
    .update({ status: 'completed', completed_at: new Date().toISOString() })
    .eq('contact_id', contactId)
    .eq('status', 'active')

  router.push('/dashboard/contacts')
}
const assignCampaign = async () => {
  if (!selectedCampaign) return

  // Prevent duplicates
  const { data: existing } = await supabase
    .from('contact_campaigns')
    .select('id')
    .eq('contact_id', contactId)
    .eq('campaign_id', selectedCampaign)
    .maybeSingle()

  if (existing) {
    alert('Campaign already assigned')
    return
  }

  let newsletterBatch: number | null = null

  // Find selected campaign
  const campaign = campaigns.find(
    (c: any) => c.id === selectedCampaign
  )

  const isNewsletter =
    campaign?.name === 'Monthly Homeowner Newsletter'

  // Only calculate batches for the newsletter
  if (isNewsletter) {

    const { data: batchRows, error: batchError } = await supabase
      .from('contact_campaigns')
      .select('newsletter_batch')
      .eq('campaign_id', selectedCampaign)
      .not('newsletter_batch', 'is', null)

    if (batchError) {
      console.error(batchError)
      alert(batchError.message)
      return
    }

    const counts: Record<number, number> = {}

    ;(batchRows || []).forEach((row: any) => {
      counts[row.newsletter_batch] =
        (counts[row.newsletter_batch] || 0) + 1
    })

    if (Object.keys(counts).length === 0) {

      newsletterBatch = 1

    } else {

      const highestBatch = Math.max(
        ...Object.keys(counts).map(Number)
      )

      for (let batch = 1; batch <= highestBatch; batch++) {

        if ((counts[batch] || 0) < 50) {
          newsletterBatch = batch
          break
        }

      }

      if (newsletterBatch === null) {
        newsletterBatch = highestBatch + 1
      }

    }

  }

  const { error } = await supabase
    .from('contact_campaigns')
    .insert([
      {
  contact_id: contactId,
  campaign_id: selectedCampaign,

  status: 'active',

  current_step: isNewsletter ? 5 : 1,

  next_send_at: isNewsletter
    ? `2026-10-${String(newsletterBatch).padStart(2, '0')}T09:00:00`
    : new Date().toISOString(),

  newsletter_batch: newsletterBatch,
}
    ])

  if (error) {
    console.error(error)
    alert(error.message)
    return
  }

  setShowCampaignModal(false)
  setSelectedCampaign(null)

  const { data: assignedCampaigns } = await supabase
    .from('contact_campaigns')
    .select(`
      id,
      campaign_id,
      status,
      current_step,
      next_send_at,
      completed_at,
      email_campaigns (
        id,
        name,
        type,
        audience
      )
    `)
    .eq('contact_id', contactId)

  setContactCampaigns(assignedCampaigns || [])
}
const handleSave = async () => {
  if (!formData || !contact) return

  // Capture-time name casing (Tim, 2026-11-03): names saved from
  // the edit form are stored properly cased too.
  const casedFormData = {
    ...formData,
    first_name: properName(formData.first_name || ''),
    last_name: properName(formData.last_name || ''),
  }

  const { error } = await supabase
    .from('contacts')
    .update(casedFormData)
    .eq('id', contact.id)

  if (error) {
    alert('Error saving changes')
    return
  }

  setContact(casedFormData)
  setIsEditing(false)
  alert('Saved successfully')
}
  if (loading || !contact) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        Loading...
      </div>
    )
  }

  return (

    <div className="min-h-screen bg-gray-50 p-8">

      <div className="max-w-7xl mx-auto space-y-6">

        {/* HEADER */}

<div className="bg-white rounded-xl shadow p-6 flex justify-between">

  <div>
    <h1 className="text-3xl font-bold">
      {formData?.preferred_name || formData?.first_name} {formData?.last_name}
    </h1>

    <p className="text-sm text-gray-500">
      Created {new Date(formData.created_at).toLocaleDateString()}
    </p>
  </div>

  <div className="flex items-start gap-4">

    <div className="space-y-3 text-right">

      <div>

        <label className="text-xs text-gray-500 block mb-1">
          Lifecycle Stage
        </label>

        <select
          disabled={!isEditing}
          value={formData?.lifecycle_stage || ''}
          onChange={(e) =>
            updateField('lifecycle_stage', e.target.value)
          }
          className="border rounded px-3 py-2"
        >
          {LIFECYCLE_OPTIONS.map(stage => (
            <option key={stage}>{stage}</option>
          ))}
        </select>

      </div>

      {isOwner && (

        <div>

          <label className="text-xs text-gray-500 block mb-1">
            Assigned Agent
          </label>

          <select
            disabled={!isEditing}
            value={formData?.assigned_user_id}
            onChange={(e) =>
              updateField('assigned_user_id', e.target.value)
            }
            className="border rounded px-3 py-2"
          >
            {teamMembers.map(member => (
  <option key={member.id} value={member.id}>
    {member.full_name}
  </option>
))}
          </select>

        </div>

      )}

    </div>

    <div className="flex gap-2">
  <button
    onClick={toggleStopFollowups}
    disabled={dncSaving}
    className={
      formData?.do_not_contact
        ? 'bg-green-700 text-white px-4 py-2 rounded hover:bg-green-800 disabled:opacity-60'
        : 'bg-white text-red-600 border border-red-600 px-4 py-2 rounded hover:bg-red-50 disabled:opacity-60'
    }
  >
    {dncSaving
      ? 'Saving...'
      : formData?.do_not_contact
        ? 'Resume follow-ups'
        : '🛑 Stop follow-ups'}
  </button>

  <button
    onClick={() => setIsEditing(true)}
    className="bg-black text-white px-4 py-2 rounded"
  >
    Edit
  </button>

  <button
    onClick={handleDelete}
    className="bg-red-600 text-white px-4 py-2 rounded hover:bg-red-700"
  >
    Delete
  </button>
</div>

  </div>

</div>
{formData?.do_not_contact && (
  <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-800">
    <strong>Follow-ups are OFF for this contact.</strong> No outreach
    tasks, check-ins or drip emails; newsletters and broadcasts skip
    them too.
  </div>
)}

{/* CONTACT + ADDRESS */}

<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

  {/* CONTACT */}

  <div className="bg-white rounded-xl shadow p-6 space-y-4">

    <div className="flex items-center justify-between">
      <h3 className="font-semibold">Contact Information</h3>
      <label className="cursor-pointer text-xs px-3 py-1.5 bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100 font-medium border border-blue-200">
        {extractingId ? 'Reading ID…' : 'Upload ID'}
        <input
          type="file"
          accept="image/*"
          className="hidden"
          disabled={extractingId}
          onChange={async (e) => {
            const files = e.target.files;
            if (!files || files.length === 0) return;
            setExtractingId(true);
            setIdExtractError('');
            try {
              const uploadData = new FormData();
              uploadData.append('file', files[0]);
              const res = await fetch('/api/extract-id', {
                method: 'POST',
                body: uploadData,
              });
              const data = await res.json();
              if (!res.ok) {
                throw new Error(data.error || 'Extraction failed');
              }
              const ext = data.extracted;
              // Only fill empty fields - don't overwrite existing data
              const updates: any = {};
              if (ext.first_name && !formData?.first_name) updates.first_name = ext.first_name;
              if (ext.last_name && !formData?.last_name) updates.last_name = ext.last_name;
              if (ext.date_of_birth && !formData?.date_of_birth) updates.date_of_birth = ext.date_of_birth;
              if (ext.address && !formData?.address) updates.address = ext.address;
              if (ext.city && !formData?.city) updates.city = ext.city;
              if (ext.province && !formData?.province) updates.province = ext.province;
              if (ext.postal_code && !formData?.postal_code) updates.postal_code = ext.postal_code;
              if (ext.licence_number && !formData?.licence_number) updates.licence_number = ext.licence_number;
              if (ext.expiry_date && !formData?.licence_expiry) updates.licence_expiry = ext.expiry_date;
              if (ext.issue_date && !formData?.licence_issue_date) updates.licence_issue_date = ext.issue_date;
              
              // Apply updates
              for (const [key, value] of Object.entries(updates)) {
                updateField(key, value as string);
              }
              
              const filled = Object.keys(updates).length;
              if (filled === 0) {
                setIdExtractError('No new information found (fields already filled).');
              }
              // Enable editing so Beth can review
              if (filled > 0 && !isEditing) setIsEditing(true);
            } catch (err: any) {
              setIdExtractError(err.message || 'Failed to read ID. Try again.');
            } finally {
              setExtractingId(false);
              e.target.value = '';
            }
          }}
        />
      </label>
    </div>
    {idExtractError && (
      <p className="text-xs text-red-600">{idExtractError}</p>
    )}

    <div>
      <label className="text-xs text-gray-500">First Name</label>
      <input value={formData?.first_name || ''} disabled={!isEditing}
        onChange={(e) => updateField('first_name', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">Last Name</label>
      <input value={formData?.last_name || ''} disabled={!isEditing}
        onChange={(e) => updateField('last_name', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">Preferred Name</label>
      <input value={formData?.preferred_name || ''} disabled={!isEditing}
        onChange={(e) => updateField('preferred_name', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">Cell Phone</label>
      <input value={formData?.phone || ''} disabled={!isEditing}
        onChange={(e) => updateField('phone', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">Home Phone</label>
      <input value={formData?.secondary_phone || ''} disabled={!isEditing}
        onChange={(e) => updateField('secondary_phone', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">Email</label>
      <input value={formData?.email || ''} disabled={!isEditing}
        onChange={(e) => updateField('email', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">Secondary Email</label>
      <input value={formData?.secondary_email || ''} disabled={!isEditing}
        onChange={(e) => updateField('secondary_email', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">Preferred Contact Method</label>
      <input value={formData?.preferred_contact_method || ''} disabled={!isEditing}
        onChange={(e) => updateField('preferred_contact_method', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">Best Time To Contact</label>
      <input value={formData?.best_time_to_contact || ''} disabled={!isEditing}
        onChange={(e) => updateField('best_time_to_contact', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

  </div>

  {/* ADDRESS */}

  <div className="bg-white rounded-xl shadow p-6 space-y-4">

    <h3 className="font-semibold">Address</h3>

    <div>
      <label className="text-xs text-gray-500">Street Address</label>
      <input value={formData?.address || ''} disabled={!isEditing}
        onChange={(e) => updateField('address', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">City</label>
      <input value={formData?.city || ''} disabled={!isEditing}
        onChange={(e) => updateField('city', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">Province</label>
      <input value={formData?.province || ''} disabled={!isEditing}
        onChange={(e) => updateField('province', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

    <div>
      <label className="text-xs text-gray-500">Postal Code</label>
      <input value={formData?.postal_code || ''} disabled={!isEditing}
        onChange={(e) => updateField('postal_code', e.target.value)}
        className="w-full border rounded p-2" />
    </div>

  </div>

</div>

{/* DRIVER'S LICENCE - for FINTRAC */}
<div className="bg-white rounded-xl shadow p-6 space-y-4">
  <div className="flex items-center justify-between">
    <h3 className="font-semibold">Driver's Licence <span className="text-xs font-normal text-gray-500">(for FINTRAC)</span></h3>
    <div className="flex gap-2">
      <button
        onClick={async () => {
          if (!confirm('Generate FINTRAC Form 630 from licence info?')) return;
          try {
            const res = await fetch('/api/generate-fintrac-630', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ contact_id: contactId }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Generation failed');
            alert('FINTRAC Form 630 generated and saved to documents.');
            loadData();
          } catch (err: any) {
            alert(err.message || 'Failed to generate form.');
          }
        }}
        className="text-xs px-3 py-1.5 bg-green-50 text-green-700 rounded-lg hover:bg-green-100 font-medium border border-green-200"
      >
        Generate 630
      </button>
      <button
        onClick={async () => {
          const amount = prompt('Funds amount (e.g. 25000):');
          if (!amount) return;
          const method = prompt('Method (electronic, in_person, or mail):', 'electronic');
          if (!method) return;
          try {
            const res = await fetch('/api/generate-fintrac-635', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contact_id: contactId,
                funds_amount: amount,
                funds_method: method,
                funds_date: new Date().toISOString().split('T')[0],
              }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Generation failed');
            alert('FINTRAC Form 635 generated and saved to documents.');
            loadData();
          } catch (err: any) {
            alert(err.message || 'Failed to generate form.');
          }
        }}
        className="text-xs px-3 py-1.5 bg-green-50 text-green-700 rounded-lg hover:bg-green-100 font-medium border border-green-200"
      >
        Generate 635
      </button>
    </div>
  </div>
  <p className="text-xs text-gray-500">Fill manually or use Upload ID above to auto-fill from a licence photo.</p>
  <div className="grid grid-cols-2 gap-4">
    <div>
      <label className="text-xs text-gray-500">Licence Number</label>
      <input value={formData?.licence_number || ''} disabled={!isEditing}
        onChange={(e) => updateField('licence_number', e.target.value)}
        className="w-full border rounded p-2" placeholder="e.g. F1234-56789-01234" />
    </div>
    <div>
      <label className="text-xs text-gray-500">Province</label>
      <input value={formData?.licence_province || 'Ontario'} disabled={!isEditing}
        onChange={(e) => updateField('licence_province', e.target.value)}
        className="w-full border rounded p-2" />
    </div>
    <div>
      <label className="text-xs text-gray-500">Issue Date</label>
      <input type="date" value={formData?.licence_issue_date || ''} disabled={!isEditing}
        onChange={(e) => updateField('licence_issue_date', e.target.value)}
        className="w-full border rounded p-2" />
    </div>
    <div>
      <label className="text-xs text-gray-500">Expiry Date</label>
      <input type="date" value={formData?.licence_expiry || ''} disabled={!isEditing}
        onChange={(e) => updateField('licence_expiry', e.target.value)}
        className="w-full border rounded p-2" />
    </div>
    <div className="col-span-2">
      <label className="text-xs text-gray-500">Occupation <span className="text-red-500">*</span> <span className="text-gray-400">(required for FINTRAC)</span></label>
      <input value={formData?.occupation || ''} disabled={!isEditing}
        onChange={(e) => updateField('occupation', e.target.value)}
        className="w-full border rounded p-2" placeholder="e.g. Teacher, Engineer, Business Owner" />
    </div>
  </div>
</div>

{/* PERSONAL DETAILS */}

<div className="bg-white rounded-xl shadow">

  <button
    onClick={() => toggleSection('personal')}
    className="w-full flex items-center justify-between p-5 hover:bg-gray-50 transition border-b cursor-pointer"
  >
    <span className="font-semibold text-gray-800">Personal Details</span>
    <ChevronDown className={`h-5 w-5 text-gray-400 transition-transform ${openSections.personal ? 'rotate-180' : ''}`} />
  </button>

  {openSections.personal && (

    <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">

      <div>
        <label className="text-xs text-gray-500">Spouse Name</label>
        <input value={formData?.spouse_name || ''} disabled={!isEditing}
          onChange={(e) => updateField('spouse_name', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

      <div>
        <label className="text-xs text-gray-500">Pet Names</label>
        <input value={formData?.pet_names || ''} disabled={!isEditing}
          onChange={(e) => updateField('pet_names', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

      <div>
        <label className="text-xs text-gray-500">Children Names</label>
        <input value={formData?.children_names || ''} disabled={!isEditing}
          onChange={(e) => updateField('children_names', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

      <div>
        <label className="text-xs text-gray-500">Number of Children</label>
        <input type="number" value={formData?.number_of_children ?? ''} disabled={!isEditing}
          onChange={(e) => updateField('number_of_children', Number(e.target.value))}
          className="w-full border rounded p-2" />
      </div>

      <div>
        <label className="text-xs text-gray-500">Birthday</label>
        <input type="date" value={formData?.birthday || ''} disabled={!isEditing}
          onChange={(e) => updateField('birthday', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

      <div>
        <label className="text-xs text-gray-500">House Anniversary</label>
        <input type="date" value={formData?.marriage_anniversary || ''} disabled={!isEditing}
          onChange={(e) => updateField('marriage_anniversary', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

    </div>

  )}

</div>

{/* CRM DETAILS */}

<div className="bg-white rounded-xl shadow">

  <button
    onClick={() => toggleSection('crm')}
    className="w-full flex items-center justify-between p-5 hover:bg-gray-50 transition border-b cursor-pointer"
  >
    <span className="font-semibold text-gray-800">CRM Details</span>
    <ChevronDown className={`h-5 w-5 text-gray-400 transition-transform ${openSections.crm ? 'rotate-180' : ''}`} />
  </button>

  {openSections.crm && (

    <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">

      <div>
        <label className="text-xs text-gray-500">Source</label>
        <input value={formData?.source || ''} disabled={!isEditing}
          onChange={(e) => updateField('source', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

      <div>
        <label className="text-xs text-gray-500">Referral Source</label>
        <input value={formData?.referral_source || ''} disabled={!isEditing}
          onChange={(e) => updateField('referral_source', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

      <div>
        <label className="text-xs text-gray-500">Campaign</label>
        <input value={formData?.campaign || ''} disabled={!isEditing}
          onChange={(e) => updateField('campaign', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

      <div>
        <label className="text-xs text-gray-500">Lead Capture Method</label>
        <input value={formData?.lead_capture_method || ''} disabled={!isEditing}
          onChange={(e) => updateField('lead_capture_method', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

      <div>
        <label className="text-xs text-gray-500">Last Contacted</label>
        <input type="date" value={formData?.last_contacted_at || ''} disabled={!isEditing}
          onChange={(e) => updateField('last_contacted_at', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

      <div>
        <label className="text-xs text-gray-500">Next Follow-Up</label>
        <input type="date" value={formData?.next_followup_date || ''} disabled={!isEditing}
          onChange={(e) => updateField('next_followup_date', e.target.value)}
          className="w-full border rounded p-2" />
      </div>

    </div>

  )}

</div>

        {/* SOCIAL PROFILES */}

<div className="bg-white rounded-xl shadow">

  <button
    onClick={() => toggleSection('social')}
    className="w-full flex items-center justify-between p-5 hover:bg-gray-50 transition border-b cursor-pointer"
  >

    <span className="font-semibold text-gray-800">
      Social Profiles
    </span>

    <ChevronDown
      className={`h-5 w-5 text-gray-400 transition-transform ${
        openSections.social ? 'rotate-180' : ''
      }`}
    />

  </button>

  {openSections.social && (

    <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">

      <div>
        <label className="text-xs text-gray-500">
          Instagram
        </label>
        <input
          value={formData?.instagram || ''}
          disabled={!isEditing}
          onChange={(e) =>
            updateField('instagram', e.target.value)
          }
          className="w-full border rounded p-2"
        />
      </div>

      <div>
        <label className="text-xs text-gray-500">
          Facebook
        </label>
        <input
          value={formData?.facebook || ''}
          disabled={!isEditing}
          onChange={(e) =>
            updateField('facebook', e.target.value)
          }
          className="w-full border rounded p-2"
        />
      </div>

      <div>
        <label className="text-xs text-gray-500">
          LinkedIn
        </label>
        <input
          value={formData?.linkedin || ''}
          disabled={!isEditing}
          onChange={(e) =>
            updateField('linkedin', e.target.value)
          }
          className="w-full border rounded p-2"
        />
      </div>

      <div>
        <label className="text-xs text-gray-500">
          Twitter
        </label>
        <input
          value={formData?.twitter || ''}
          disabled={!isEditing}
          onChange={(e) =>
            updateField('twitter', e.target.value)
          }
          className="w-full border rounded p-2"
        />
      </div>

    </div>

  )}

</div>
        
        {/* TASKS */}

<div className="bg-white rounded-xl shadow p-6">

  <h3 className="font-semibold mb-4">Tasks</h3>

  <div className="flex gap-2 mb-4">

    <input
      value={newTask}
      onChange={(e) => setNewTask(e.target.value)}
      placeholder="Add a task..."
      className="flex-1 border rounded p-2"
    />

    <button
      onClick={addTask}
      className="bg-black text-white px-4 py-2 rounded"
    >
      Add
    </button>

  </div>

  {taskError && (
    <p className="text-sm text-red-600 mb-4">{taskError}</p>
  )}

  {tasks.length === 0 && (
    <p className="text-sm text-gray-500">
      No tasks yet.
    </p>
  )}

  <div className="space-y-3">

    {tasks.map(task => (

      <div
        key={task.id}
        className="flex items-center justify-between border rounded p-3 bg-gray-50"
      >

        <div>

          <p className={`text-sm ${task.status === 'completed' ? 'line-through text-gray-400' : ''}`}>
            {task.title}
          </p>

          {task.due_date && (
            <p className="text-xs text-gray-500">
              Due {new Date(task.due_date).toLocaleDateString()}
            </p>
          )}

        </div>

        {task.status !== 'completed' && (
          <button
            onClick={() => completeTask(task.id)}
            className="text-xs bg-green-600 text-white px-3 py-1 rounded"
          >
            Complete
          </button>
        )}

      </div>

    ))}

  </div>

</div>
        {/* ACTIVITY TIMELINE */}

<div className="bg-white rounded-xl shadow p-6">

  <h3 className="font-semibold mb-4">Activity</h3>

  {activities.length === 0 && (
    <p className="text-sm text-gray-500">
      No activity yet.
    </p>
  )}

  <div className="space-y-4">

    {activities.map(activity => (

      <div
        key={activity.id}
        className="border rounded p-4 bg-gray-50"
      >

        <p className="text-sm font-medium">
          {activity.type.replaceAll('_', ' ')}
        </p>

        {activity.metadata && (
          <p className="text-sm text-gray-600 mt-1">
            {JSON.stringify(activity.metadata)}
          </p>
        )}

        <p className="text-xs text-gray-500 mt-2">
          {new Date(activity.created_at).toLocaleString()}
        </p>

      </div>

    ))}

  </div>

</div>
{/* DEALS */}

<div className="bg-white rounded-xl shadow p-6">

  <h3 className="font-semibold mb-4">Deals</h3>

  {deals.length === 0 && (
    <p className="text-sm text-gray-500">
      No deals for this contact.
    </p>
  )}

  <div className="space-y-3">

    {deals.map(deal => (

      <div
        key={deal.id}
        className="flex items-center justify-between border rounded p-3 bg-gray-50"
      >

        <div>

          <p className="text-sm font-medium">
            {deal.address || 'Property'}
          </p>

          <p className="text-xs text-gray-500">
            {deal.deal_type} • {deal.status}
          </p>

        </div>

        <button
          onClick={() =>
            router.push(`/dashboard/deals/${deal.id}`)
          }
          className="text-sm text-blue-600 hover:underline"
        >
          View
        </button>

      </div>

    ))}

  </div>

</div>
{/* PAPERWORK / CHECKLISTS */}
      <div className="bg-white rounded-xl shadow p-6">
        <h3 className="font-semibold mb-4">Paperwork</h3>
        {checklistFiles.length === 0 ? (
          <p className="text-sm text-gray-500">
            No checklist files for this contact.
          </p>
        ) : (
          <div className="space-y-3">
            {checklistFiles.map((f: any) => {
              const pct = f.progress.total > 0
                ? Math.round((f.progress.received / f.progress.total) * 100)
                : 0;
              return (
                <a
                  key={f.id}
                  href={`/dashboard/checklists/${f.id}`}
                  className="block border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-medium">{f.client_names}</p>
                      {f.property_address && (
                        <p className="text-sm text-gray-500">{f.property_address}</p>
                      )}
                    </div>
                    <span className="text-xs text-gray-500">{pct}%</span>
                  </div>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {(f.checklist_types || []).map((t: string) => (
                      <span
                        key={t}
                        className="text-xs bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full capitalize"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    {f.progress.received} of {f.progress.total} documents
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {([
                      ['Photo ID', f.progress.idOk],
                      ['FINTRAC 630', f.progress.f630],
                      ['FINTRAC 635', f.progress.f635],
                      ...(f.progress.repExists ? [['Representation agreement', f.progress.repOk] as [string, boolean]] : []),
                    ] as [string, boolean][]).map(([label, ok]) => (
                      <span
                        key={label}
                        className={
                          ok
                            ? 'text-[11px] px-2 py-0.5 rounded-full border bg-green-50 border-green-300 text-green-800 font-medium'
                            : 'text-[11px] px-2 py-0.5 rounded-full border bg-amber-50 border-amber-300 text-amber-800'
                        }
                      >
                        {ok ? '✓ ' : '○ '}
                        {label}
                      </span>
                    ))}
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </div>

      {/* PROPERTIES */}

<div className="bg-white rounded-xl shadow p-6">

  <div className="flex items-center justify-between mb-4">
    <h3 className="font-semibold">Properties</h3>
    <button
      onClick={() => setShowPropertyModal(true)}
      className="bg-black text-white px-4 py-2 rounded-lg text-sm hover:opacity-90"
    >
      Link Property
    </button>
  </div>

  {properties.length === 0 && (
    <p className="text-sm text-gray-500">
      This contact is not linked to any properties.
    </p>
  )}

  <div className="space-y-3">

    {properties.map(property => (

      <div
        key={property.id}
        className="flex items-center justify-between border rounded p-3 bg-gray-50"
      >

        <div>

          <p className="text-sm font-medium">
            {property.address || 'Property'}
            {property.role && (
              <span className="ml-2 px-2 py-0.5 rounded text-xs font-semibold bg-blue-100 text-blue-800 capitalize">
                {property.role}
              </span>
            )}
          </p>

          <p className="text-xs text-gray-500">
            {property.city} {property.province}
          </p>

        </div>

        <div className="flex gap-3 items-center">
          <button
            onClick={() =>
              router.push(`/dashboard/properties/${property.id}`)
            }
            className="text-sm text-blue-600 hover:underline"
          >
            View
          </button>
          <button
            onClick={() => unlinkProperty(property.id)}
            className="text-sm text-red-600 hover:underline"
          >
            Remove
          </button>
        </div>

      </div>

    ))}

  </div>

</div>

{/* LINK PROPERTY MODAL */}
{showPropertyModal && (
  <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
    <div className="bg-white rounded-xl p-6 max-w-md w-full">
      <h3 className="font-semibold text-lg mb-4">Link Property</h3>

      <label className="text-xs text-gray-500 block mb-1">Role</label>
      <select
        value={selectedPropertyRole}
        onChange={(e) => setSelectedPropertyRole(e.target.value)}
        className="w-full border rounded p-2 mb-4"
      >
        <option value="buyer">Buyer</option>
        <option value="seller">Seller</option>
        <option value="owner">Owner</option>
        <option value="tenant">Tenant</option>
        <option value="landlord">Landlord</option>
      </select>

      <label className="text-xs text-gray-500 block mb-1">Search properties</label>
      <input
        value={propertySearch}
        onChange={(e) => searchProperties(e.target.value)}
        placeholder="Type address or city..."
        className="w-full border rounded p-2 mb-4"
        autoFocus
      />

      <div className="space-y-2 max-h-60 overflow-y-auto mb-4">
        {propertyResults.map((p: any) => (
          <button
            key={p.id}
            onClick={() => linkProperty(p)}
            className="w-full text-left border rounded p-3 hover:bg-gray-50"
          >
            <p className="text-sm font-medium">{p.address || 'Property'}</p>
            <p className="text-xs text-gray-500">{p.city} {p.province}</p>
          </button>
        ))}
        {propertySearch.length >= 2 && propertyResults.length === 0 && (
          <p className="text-sm text-gray-500 text-center py-4">No properties found</p>
        )}
      </div>

      <button
        onClick={() => {
          setShowPropertyModal(false)
          setPropertySearch('')
          setPropertyResults([])
        }}
        className="w-full border rounded p-2 text-gray-600 hover:bg-gray-50"
      >
        Cancel
      </button>
    </div>
  </div>
)}
{/* EMAIL AUTOMATIONS */}

<div className="bg-white rounded-2xl shadow p-6">

  <div className="flex items-center justify-between mb-6">

    <div>

      <h3 className="text-xl font-semibold text-gray-900">
        Email Automations
      </h3>

      <p className="text-sm text-gray-500 mt-1">
        Manage nurture campaigns and automated follow-up.
      </p>

    </div>

    <button
      onClick={() => setShowCampaignModal(true)}
      className="bg-black text-white px-5 py-2.5 rounded-xl hover:opacity-90 transition"
    >
      Add To Campaign
    </button>

  </div>

  {contactCampaigns.length === 0 ? (

  <div className="border rounded-2xl p-10 text-center bg-gray-50">

    <p className="text-gray-500">
      This contact is not enrolled in any campaigns.
    </p>

  </div>

) : (

  <div className="space-y-4">

    {contactCampaigns.map((c: any) => {

      const campaign =
        Array.isArray(c.email_campaigns)
          ? c.email_campaigns[0]
          : c.email_campaigns

      const outlook = outlooks[c.id]
      const isNewsletter =
        campaign?.audience === 'newsletter' || outlook?.isNewsletter

      return (

        <div
          key={c.id}
          className="border rounded-2xl p-5 bg-gray-50"
        >

          <div className="flex items-start justify-between gap-4">

            <div>

              <div className="flex items-center gap-3">

                <h4 className="font-semibold text-gray-900">
                  {campaign?.name || 'Campaign'}
                </h4>

                {c.status === 'active' ? (
                  <div className="inline-flex items-center rounded-full bg-green-100 text-green-700 px-3 py-1 text-xs font-medium">
                    Active
                  </div>
                ) : (
                  <div className="inline-flex items-center rounded-full bg-yellow-100 text-yellow-700 px-3 py-1 text-xs font-medium">
                    Paused
                  </div>
                )}

              </div>

              <div className="flex items-center gap-4 mt-3 text-sm text-gray-500">

                {isNewsletter ? (

                  <div>
                    {c.status === 'active'
                      ? outlook && outlook.nextIssueMonth
                        ? `Next issue: ${outlook.nextIssueMonth}`
                        : 'Enrolled'
                      : outlook?.stoppedLabel || newsletterStoppedLabel(c)}
                  </div>

                ) : c.status === 'paused' ? (

                  <div>
                    {outlook?.stoppedLabel || 'Paused'}
                  </div>

                ) : (

                  <>

                    <div>
                      Step {c.current_step}
                    </div>

                    <div>
                      •
                    </div>

                    <div>
                      {c.next_send_at && (!outlook || outlook.hasNextStep)
                        ? `Next Email ${new Date(c.next_send_at).toLocaleDateString()}`
                        : 'Sequence Complete'}
                      {c.status === 'active' && outlook
                        ? outlook.following
                            .map(
                              f =>
                                ` · Step ${f.step} ~${fmtOutlookDay(f.dateIso)}`
                            )
                            .join('')
                        : ''}
                    </div>

                  </>

                )}

              </div>

            </div>

            <div className="flex items-center gap-2">

              <button
                onClick={() =>
                  pauseCampaign(c.id, c.status)
                }
                className="border px-4 py-2 rounded-xl text-sm hover:bg-gray-100 transition"
              >
                {c.status === 'paused'
                  ? 'Resume'
                  : 'Pause'}
              </button>

              <button
                onClick={() =>
                  removeCampaign(c.id)
                }
                className="border border-red-200 text-red-600 px-4 py-2 rounded-xl text-sm hover:bg-red-50 transition"
              >
                Remove
              </button>

            </div>

          </div>

        </div>

      )
    })}

  </div>

)}


</div>
                {/* NOTES */}

        <div className="bg-white rounded-xl shadow p-6">

          <h3 className="font-semibold mb-4">Notes</h3>

          <textarea
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            className="w-full border rounded p-3 mb-3"
            placeholder="Add a note..."
          />

          <button
            onClick={addNote}
            className="bg-black text-white px-4 py-2 rounded"
          >
            Add Note
          </button>

          {noteError && (
            <p className="text-sm text-red-600 mt-3">{noteError}</p>
          )}

          <div className="mt-6 space-y-4">

            {notes.map(note => (

              <div
                key={note.id}
                className="border rounded p-4 bg-gray-50"
              >

                <p className="text-sm">
                  {note.content}
                </p>

                <p className="text-xs text-gray-500 mt-2">
                  {new Date(note.created_at).toLocaleString()}
                </p>

              </div>

            ))}

          </div>

        </div>

      </div>
{isEditing && (
  <div className="fixed bottom-0 left-0 right-0 bg-white border-t shadow-lg p-4 flex justify-between items-center z-50">

    <span className="text-sm text-gray-600">
      Editing contact
    </span>

    <div className="flex gap-3">

      <button
        onClick={handleCancel}
        className="px-6 py-2 rounded border"
      >
        Cancel
      </button>

      <button
        onClick={handleSave}
        className="bg-black text-white px-6 py-2 rounded"
      >
        Save Changes
      </button>

    </div>

  </div>
)}

{showCampaignModal && (
  <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">

    <div className="bg-white p-6 rounded-lg w-full max-w-md">

      <h2 className="text-lg font-semibold mb-4">
        Assign Campaign
      </h2>

      <select
        className="w-full border p-2 mb-4"
        value={selectedCampaign || ''}
        onChange={(e) => setSelectedCampaign(e.target.value)}
      >
        <option value="">Select campaign</option>

        {campaigns.map((c: any) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>

      <div className="flex justify-end gap-2">

        <button
          onClick={() => setShowCampaignModal(false)}
          className="px-4 py-2 border rounded"
        >
          Cancel
        </button>

        <button
          onClick={assignCampaign}
          className="px-4 py-2 bg-black text-white rounded"
        >
          Assign
        </button>

      </div>

    </div>

  </div>
)}
    </div>

  )

}