import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const contactId = searchParams.get('contact_id')

  if (!contactId) {
    return new Response('Invalid unsubscribe link', { status: 400 })
  }

  await supabase
    .from('contact_subscriptions')
    .upsert({
      contact_id: contactId,
      unsubscribed: true,
    })

  // Pause the contact's active enrollments too, stamped as an
  // unsubscribe (Tim, 2026-12-05): the surfaces can then show the
  // stop was the contact's own doing — "Stopped <date> · unsubscribed"
  // — instead of looking like the team turned it off. The send
  // pipeline already skipped unsubscribed contacts via
  // contact_subscriptions; this makes the same stop visible on the
  // enrollment itself.
  await supabase
    .from('contact_campaigns')
    .update({
      status: 'paused',
      paused_at: new Date().toISOString(),
      paused_source: 'unsubscribe',
      paused_by_user_id: null,
    })
    .eq('contact_id', contactId)
    .eq('status', 'active')

  return new Response('You have been unsubscribed.', { status: 200 })
}