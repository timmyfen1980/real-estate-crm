import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { PLATFORM_ACCOUNT_ID, resolveActiveMembership } from '@/lib/currentAccount';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Team documents belong to the platform (FC) account — uploads
// require a signed-in session whose ACTIVE account is the platform
// account.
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

export async function POST(request: NextRequest) {
  try {
    const denied = await requirePlatformAccount();
    if (denied) return denied;
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const storagePath = formData.get('path') as string; // e.g. team-docs/buyer/filename.pdf

    if (!file || !storagePath) {
      return NextResponse.json({ error: 'Missing file or path' }, { status: 400 });
    }

    // Validate path is within team-docs
    if (!storagePath.startsWith('team-docs/')) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
    }

    const buf = Buffer.from(await file.arrayBuffer());

    const { error } = await supabase.storage
      .from('client-documents')
      .upload(storagePath, buf, {
        contentType: file.type || 'application/octet-stream',
        upsert: true, // Overwrite if exists (for Replace)
      });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, path: storagePath });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
