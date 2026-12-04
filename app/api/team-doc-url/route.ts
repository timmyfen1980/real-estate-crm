import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { PLATFORM_ACCOUNT_ID, resolveActiveMembership } from '@/lib/currentAccount';

// Team documents belong to the platform (FC) account — a signed-in
// session whose ACTIVE account is the platform account is required.
async function requirePlatformAccount(): Promise<NextResponse | null> {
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
    return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });
  }
  const membership = await resolveActiveMembership(
    supabaseAuth,
    user.id,
    cookieStore.get('fc_active_account_id')?.value
  );
  if (!membership || membership.account_id !== PLATFORM_ACCOUNT_ID) {
    return NextResponse.json(
      { error: 'Team documents are only available in the Fennessey Comeau Group account.' },
      { status: 403 }
    );
  }
  return null;
}

// GET /api/team-doc-url?path=team-docs/buyer/foo.pdf&download=1
// Returns a long-lived signed URL for a team document in the private bucket.
// Restricted to the team-docs/ prefix so this can't sign arbitrary bucket paths.
export async function GET(request: NextRequest) {
  const denied = await requirePlatformAccount();
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const path = searchParams.get('path') || '';
  const download = searchParams.get('download') === '1';

  if (!path.startsWith('team-docs/') || path.includes('..')) {
    return NextResponse.json(
      { error: 'path must be inside team-docs/' },
      { status: 400 }
    );
  }

  const filename = path.split('/').pop() || 'document.pdf';
  const { data, error } = await supabaseAdmin.storage
    .from('client-documents')
    .createSignedUrl(
      path,
      60 * 60 * 24 * 365, // 1 year, same convention as checklist file links
      download ? { download: filename } : undefined
    );

  if (error || !data?.signedUrl) {
    return NextResponse.json(
      { error: error?.message || 'could not sign url' },
      { status: 500 }
    );
  }
  return NextResponse.json({ url: data.signedUrl });
}
