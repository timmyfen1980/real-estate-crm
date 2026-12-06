'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { getActiveMembership, resolveEffectiveUserId } from '@/lib/currentAccount'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import TaskModal from '@/app/components/TaskModal'
import FollowUpModal from '@/app/components/FollowUpModal'
import { MailWarning } from 'lucide-react'

type Task = {
  id: string
  title: string
  due_date: string
  priority: string
  status: string
  assigned_user_id: string
  completed_at: string | null
  source: string
  lead_id: string | null
}

export default function TasksPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [tasks, setTasks] = useState<Task[]>([])
  const [profiles, setProfiles] = useState<Record<string, string>>({})
  const [isOwner, setIsOwner] = useState(false)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [effectiveUserId, setEffectiveUserId] = useState<string | null>(null)
  const [taskModalOpen, setTaskModalOpen] = useState(false)
  const [taskMode, setTaskMode] = useState<'create' | 'edit'>('create')
  const [selectedTask, setSelectedTask] = useState<Task | null>(null)
  const [newsletterTask, setNewsletterTask] = useState<string | null>(null)
  const [newsletterMissing, setNewsletterMissing] = useState<{
    month: string
    year: number
    campaignId: string
  } | null>(null)
  const [showAllCompleted, setShowAllCompleted] = useState(false)
  const [viewScope, setViewScope] = useState<'mine' | 'team'>('mine')
  const [showScopeToggle, setShowScopeToggle] = useState(false)
  const [followUpLeadId, setFollowUpLeadId] = useState<string | null>(null)

  const loadTasks = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      router.push('/')
      return
    }

    const membership = await getActiveMembership(supabase, user.id)

    if (!membership) return

    const accountId = membership.account_id
    const owner = membership.role === 'owner'
    setIsOwner(owner)

    // Mine/Team toggle only exists where a team does: the account
    // must have team_enabled AND more than one member. Solo accounts
    // (e.g. Joan Rogers') never render it — the view is simply their
    // tasks. Same team_enabled/member-count pattern as the layout's
    // Team Production bar gate.
    try {
      const { data: acctRow } = await supabase
        .from('accounts')
        .select('team_enabled')
        .eq('id', accountId)
        .maybeSingle()
      const { count: memberTotal } = await supabase
        .from('account_users')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId)
      setShowScopeToggle(!!acctRow?.team_enabled && (memberTotal || 0) > 1)
    } catch {
      setShowScopeToggle(false)
    }
    setCurrentUserId(user.id)
    // Display scoping follows the account owner when switched into a
    // non-home account, so the view matches the owner's own session.
    setEffectiveUserId(await resolveEffectiveUserId(supabase, user.id, membership))

    // Smart task: an unapproved newsletter issue pins a task for the owner.
    // Driven purely by the live approval state — no task row is stored,
    // and any failure here must never break the page.
    if (owner) {
      try {
        const res = await fetch('/api/admin/newsletter-issue')
        if (res.ok) {
          const issueData = await res.json()
          // The pinned approval task exists only while an
          // undecided issue is inside its approval window (opens
          // the 20th of the month before the issue — Tim,
          // 2026-10-23). pending_issue is exactly that issue.
          const pending = issueData?.pending_issue
          if (
            pending &&
            typeof pending.approved === 'boolean' &&
            typeof pending.month_name === 'string' &&
            !pending.approval_error
          ) {
            setNewsletterTask(pending.month_name)
          }
          // Loud flag (Tim, 2026-12-05): an upcoming month with NO
          // drafted issue pins a red alert — nothing can send for
          // that month until an issue exists, and the sender never
          // substitutes another month's content.
          const missing = issueData?.missing_issue
          if (
            missing &&
            typeof missing.month_name === 'string' &&
            typeof missing.year === 'number' &&
            typeof issueData?.campaign_id === 'string'
          ) {
            setNewsletterMissing({
              month: missing.month_name,
              year: missing.year,
              campaignId: issueData.campaign_id,
            })
          }
        }
      } catch {
        // Fail quiet: the page renders exactly as before.
      }
    }

    const taskQuery = supabase
      .from('tasks')
      .select('*')
      .eq('account_id', accountId)
      .order('due_date', { ascending: true })

    const scopedTaskQuery = owner
      ? taskQuery
      : taskQuery.eq('assigned_user_id', user.id)

    const { data: taskData } = await scopedTaskQuery
    setTasks(taskData || [])

    // Assignee names so the list shows whose task each one is.
    const assigneeIds = [
      ...new Set((taskData || []).map((t: Task) => t.assigned_user_id).filter(Boolean)),
    ] as string[]
    if (assigneeIds.length > 0) {
      const { data: profileData } = await supabase
        .from('profiles')
        .select('id, full_name')
        .in('id', assigneeIds)
      const profileMap: Record<string, string> = {}
      profileData?.forEach(p => {
        profileMap[p.id] = p.full_name
      })
      setProfiles(profileMap)
    }

    setLoading(false)

    // Every task mutation on this page funnels through loadTasks()
    // afterwards — tell the sidebar to recount right away so its
    // Tasks pill matches without a page refresh.
    window.dispatchEvent(new Event('rea:counts-refresh'))
  }

  useEffect(() => {
    loadTasks()
  }, [])

  const completeTask = async (task: Task) => {
    const { error } = await supabase
      .from('tasks')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
      })
      .eq('id', task.id)

    if (error) {
      console.error('COMPLETE TASK ERROR:', error)
      alert('Failed to complete task — please try again')
      return
    }

    if (task.lead_id) {
      await supabase.from('lead_activity').insert({
        lead_id: task.lead_id,
        user_id: currentUserId,
        type: 'task_completed',
        metadata: {
          title: task.title,
        },
      })
    }

    loadTasks()
  }

  // STOP FOLLOW-UPS (Tim, 2026-11-10): from a follow-up task, stop all
  // future outreach to that lead's contact in one tap — sets the
  // contact's do_not_contact flag, clears the lead's other open
  // follow-up tasks, and pauses their drips.
  const stopFollowupsForTask = async (task: Task) => {
    if (!task.lead_id) return

    const { data: leadRow } = await supabase
      .from('leads')
      .select('contact_id, account_id')
      .eq('id', task.lead_id)
      .maybeSingle()

    if (!leadRow?.contact_id) {
      alert(
        'This lead has no linked contact, so the stop could not be saved. Open the lead page instead.'
      )
      return
    }

    const { error } = await supabase
      .from('contacts')
      .update({ do_not_contact: true })
      .eq('id', leadRow.contact_id)

    if (error) {
      alert('Could not save — please try again.')
      return
    }

    await supabase
      .from('tasks')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
      })
      .eq('lead_id', task.lead_id)
      .in('source', ['lead_followup', 'drip_checkin'])
      .eq('status', 'pending')

    // Pause provenance (Tim, 2026-12-05): a team member did this.
    await supabase
      .from('contact_campaigns')
      .update({
        status: 'paused',
        paused_at: new Date().toISOString(),
        paused_source: 'manual',
        paused_by_user_id: currentUserId,
      })
      .eq('contact_id', leadRow.contact_id)
      .eq('status', 'active')

    await supabase.from('lead_activity').insert({
      lead_id: task.lead_id,
      account_id: leadRow.account_id,
      user_id: currentUserId,
      type: 'followups_stopped',
      metadata: { via: 'tasks_page', title: task.title },
    })

    window.dispatchEvent(new Event('rea:counts-refresh'))
    loadTasks()
  }

  const reopenTask = async (task: Task) => {
    const { error } = await supabase
      .from('tasks')
      .update({
        status: 'pending',
        completed_at: null,
      })
      .eq('id', task.id)

    if (error) {
      console.error('REOPEN TASK ERROR:', error)
      alert('Failed to reopen task — please try again')
      return
    }

    loadTasks()
  }

  const openCreate = function () {
    setTaskMode('create')
    setSelectedTask(null)
    setTaskModalOpen(true)
  }

  const closeModal = function () {
    setTaskModalOpen(false)
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        Loading tasks...
      </div>
    )
  }

  // Whose tasks are on screen: 'mine' by default for everyone. The
  // owner can flip to 'team' to see everybody's list (names are shown).
  const visibleTasks =
    isOwner && viewScope === 'mine'
      ? tasks.filter(function (t) {
          return t.assigned_user_id === effectiveUserId
        })
      : tasks

  // Pending: due date ascending — overdue first, then today, then upcoming.
  const pendingTasks = visibleTasks
    .filter(function (t) {
      return t.status === 'pending'
    })
    .slice()
    .sort(function (a, b) {
      return (a.due_date || '').localeCompare(b.due_date || '')
    })
  // Completed: most recently completed first; the list is capped at 5
  // until "Show all" expands it.
  const completedTasks = visibleTasks
    .filter(function (t) {
      return t.status === 'completed'
    })
    .slice()
    .sort(function (a, b) {
      return (b.completed_at || '').localeCompare(a.completed_at || '')
    })
  const visibleCompletedTasks = showAllCompleted
    ? completedTasks
    : completedTasks.slice(0, 5)
  const toggleShowAllCompleted = function () {
    setShowAllCompleted(function (prev) {
      return !prev
    })
  }
  // Tim's rule (2026-10-21): the counted list is tasks due within the
  // next 3 days or overdue. Anything further out is "Upcoming" — shown
  // below, but never counted, so the number stays actionable.
  const _tp = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const _tg = (t: string) => _tp.find(p => p.type === t)?.value || ''
  const _todayStr = `${_tg('year')}-${_tg('month')}-${_tg('day')}`
  const _cutoffDate = new Date(_todayStr + 'T12:00:00')
  _cutoffDate.setDate(_cutoffDate.getDate() + 3)
  const _dueCutoffStr = `${_cutoffDate.getFullYear()}-${String(
    _cutoffDate.getMonth() + 1
  ).padStart(2, '0')}-${String(_cutoffDate.getDate()).padStart(2, '0')}`
  const dueTasks = pendingTasks.filter(function (t) {
    return (t.due_date || '') <= _dueCutoffStr
  })
  const upcomingTasks = pendingTasks.filter(function (t) {
    return (t.due_date || '') > _dueCutoffStr
  })
  const pendingTasksCount = dueTasks.length
  const tasksDisplayCount =
    pendingTasksCount + (newsletterTask ? 1 : 0) + (newsletterMissing ? 1 : 0)
  const overdueTasksCount = pendingTasks.filter(function (t) {
    return (t.due_date || '') < _todayStr
  }).length

  function renderPendingTask(task: Task) {
    // Parse the date at noon so a date-only value doesn't render as
    // the day before in Toronto time.
    const due = new Date(String(task.due_date).slice(0, 10) + 'T12:00:00')
    const isOverdue = String(task.due_date).slice(0, 10) < _todayStr
    const formattedDate = due.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })

    const priorityColor =
      task.priority === 'high'
        ? 'bg-red-100 text-red-700'
        : task.priority === 'medium'
        ? 'bg-amber-100 text-amber-700'
        : 'bg-gray-100 text-gray-600'

    const onEdit = function () {
      setTaskMode('edit')
      setSelectedTask(task)
      setTaskModalOpen(true)
    }

    const onComplete = function () {
      completeTask(task)
    }

    return (
      <div
        key={task.id}
        className="py-4 flex justify-between items-center hover:bg-gray-50 transition"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            {task.lead_id ? (
              <Link
                href={`/dashboard/leads/${task.lead_id}`}
                className="font-medium text-gray-900 hover:underline"
              >
                {task.title}
              </Link>
            ) : (
              <span className="font-medium text-gray-900">{task.title}</span>
            )}

            <span className={`text-xs px-2 py-1 rounded-full ${priorityColor}`}>
              {task.priority}
            </span>

            {isOverdue && (
              <span className="text-xs px-2 py-1 rounded-full bg-red-600 text-white">
                OVERDUE
              </span>
            )}
          </div>

          <div className="text-sm text-gray-500">
            Due {formattedDate}
            {task.assigned_user_id && profiles[task.assigned_user_id]
              ? ` · ${profiles[task.assigned_user_id]}`
              : ''}
          </div>
        </div>

        <div className="flex gap-2 items-center">
          {task.lead_id && (
            <button
              onClick={function () {
                setFollowUpLeadId(task.lead_id)
              }}
              className="text-sm px-3 py-1 rounded-lg bg-[#0f2a44] text-white hover:opacity-90 transition whitespace-nowrap"
            >
              ✉ Follow up
            </button>
          )}

          {task.lead_id &&
            (task.source === 'lead_followup' ||
              task.source === 'drip_checkin') && (
              <button
                onClick={function () {
                  stopFollowupsForTask(task)
                }}
                title="Stop all future follow-ups for this person"
                className="text-sm px-3 py-1 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 transition whitespace-nowrap"
              >
                🛑 Stop
              </button>
            )}

          <button
            onClick={onEdit}
            className="text-sm px-3 py-1 rounded-lg border border-gray-300 hover:bg-gray-100 transition"
          >
            Edit
          </button>

          <button
            onClick={onComplete}
            className="text-sm px-3 py-1 rounded-lg bg-green-600 text-white hover:bg-green-700 transition"
          >
            Complete
          </button>
        </div>
      </div>
    )
  }

  function renderCompletedTask(task: Task) {
    const formattedCompleted = task.completed_at
      ? new Date(task.completed_at).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : ''

    const onReopen = function () {
      reopenTask(task)
    }

    return (
      <div
        key={task.id}
        className="py-4 flex justify-between items-center hover:bg-gray-50 transition"
      >
        <div className="space-y-1">
          <div className="font-medium text-gray-500 line-through">
            {task.title}
          </div>
          <div className="text-sm text-gray-400">
            Completed {formattedCompleted}
          </div>
        </div>

        <button
          onClick={onReopen}
          className="text-sm px-3 py-1 rounded-lg border border-gray-300 hover:bg-gray-100 transition"
        >
          Reopen
        </button>
      </div>
    )
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-md p-6">
      <div className="max-w-7xl mx-auto space-y-8">
        <div
          className={`bg-white rounded-xl shadow-sm p-6 border-l-4 ${
            overdueTasksCount > 0
              ? 'border-red-500'
              : pendingTasksCount > 0
              ? 'border-amber-400'
              : 'border-green-500'
          }`}
        >
          <div className="flex justify-between items-center mb-6">
            <div className="text-lg font-semibold flex items-center gap-2">
              Tasks
              <span className="text-sm text-gray-500 font-normal">
                ({tasksDisplayCount})
              </span>
            </div>

            <div className="flex items-center gap-3">
              {isOwner && showScopeToggle && (
                <div className="flex border border-gray-300 rounded-lg overflow-hidden">
                  <button
                    onClick={() => setViewScope('mine')}
                    className={`px-3 py-2 text-sm transition ${
                      viewScope === 'mine'
                        ? 'bg-black text-white'
                        : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Mine
                  </button>
                  <button
                    onClick={() => setViewScope('team')}
                    className={`px-3 py-2 text-sm transition ${
                      viewScope === 'team'
                        ? 'bg-black text-white'
                        : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Team
                  </button>
                </div>
              )}

              <button
                onClick={openCreate}
                className="px-4 py-2 bg-black text-white rounded-lg text-sm hover:bg-gray-900 transition"
              >
                + New Task
              </button>
            </div>
          </div>

          {tasksDisplayCount === 0 ? (
            <div className="text-gray-500 text-sm py-4">
              {"You're clear for now."}
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {newsletterMissing && (
                <Link
                  href={`/dashboard/campaigns/${newsletterMissing.campaignId}`}
                  className="py-4 flex justify-between items-center gap-4 hover:bg-red-50 transition"
                >
                  <div className="flex items-start gap-3">
                    <MailWarning
                      size={20}
                      className="text-red-500 mt-0.5 shrink-0"
                    />
                    <div className="space-y-1">
                      <div className="font-medium text-gray-900">
                        No {newsletterMissing.month} {newsletterMissing.year}{' '}
                        newsletter issue drafted
                      </div>
                      <div className="text-sm text-gray-500">
                        Nothing will send for {newsletterMissing.month} until
                        an issue is created.
                      </div>
                    </div>
                  </div>
                  <span className="text-sm font-medium text-red-700 whitespace-nowrap">
                    View newsletter {'→'}
                  </span>
                </Link>
              )}
              {newsletterTask && (
                <Link
                  href="/dashboard/campaigns/bb0b2174-639b-43fc-9f03-2bb289210de2"
                  className="py-4 flex justify-between items-center gap-4 hover:bg-amber-50 transition"
                >
                  <div className="flex items-start gap-3">
                    <MailWarning
                      size={20}
                      className="text-amber-500 mt-0.5 shrink-0"
                    />
                    <div className="space-y-1">
                      <div className="font-medium text-gray-900">
                        Approve the {newsletterTask} newsletter issue
                      </div>
                      <div className="text-sm text-gray-500">
                        Nothing sends until you approve it.
                      </div>
                    </div>
                  </div>
                  <span className="text-sm font-medium text-[#0f2a44] whitespace-nowrap">
                    Review &amp; approve {'→'}
                  </span>
                </Link>
              )}
              {dueTasks.map(renderPendingTask)}
            </div>
          )}
        </div>

        {upcomingTasks.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm p-6 border-l-4 border-gray-200">
            <div className="text-lg font-semibold mb-2">Upcoming</div>
            <p className="text-sm text-gray-400 mb-2">
              Further out — not counted above. They move up automatically as
              their dates get close.
            </p>
            <div className="divide-y divide-gray-100">
              {upcomingTasks.map(renderPendingTask)}
            </div>
          </div>
        )}

        {completedTasks.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm p-6 border-l-4 border-gray-200">
            <div className="flex justify-between items-center mb-6">
              <div className="text-lg font-semibold">
                Completed
                <span className="text-sm text-gray-500 font-normal">
                  {' '}
                  ({completedTasks.length})
                </span>
              </div>

              {completedTasks.length > 5 && (
                <button
                  onClick={toggleShowAllCompleted}
                  className="text-sm px-3 py-1 rounded-lg border border-gray-300 hover:bg-gray-100 transition"
                >
                  {showAllCompleted
                    ? 'Show less'
                    : 'Show all (' + completedTasks.length + ')'}
                </button>
              )}
            </div>

            <div className="divide-y divide-gray-100">
              {visibleCompletedTasks.map(renderCompletedTask)}
            </div>
          </div>
        )}

        {followUpLeadId && (
          <FollowUpModal
            leadId={followUpLeadId}
            onClose={() => setFollowUpLeadId(null)}
            onSent={() => {
              setFollowUpLeadId(null)
              loadTasks()
            }}
          />
        )}

        {taskModalOpen && (
          <TaskModal
            mode={taskMode}
            task={selectedTask}
            onClose={closeModal}
            onSaved={loadTasks}
            currentUserId={effectiveUserId}
            isOwner={isOwner}
            leadId={null}
          />
        )}
      </div>
    </div>
  )
}
