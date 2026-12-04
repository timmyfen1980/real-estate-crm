'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import {
  PLATFORM_ACCOUNT_ID,
  getActiveMembership,
} from '@/lib/currentAccount';
import {
  SOCIAL_TEMPLATES,
  type SocialTemplate,
} from '@/lib/socialTemplates';

interface Member {
  id: string;
  full_name: string | null;
  email: string | null;
  agent_photo_url: string | null;
}

// Shrink a picked photo in the browser before uploading it. Phone photos are
// several MB and the upload endpoint rejects bodies that large (the old page
// failed with "Request Entity Too Large"); a signature photo never needs to
// be bigger than this, so uploads stay small and always go through.
async function resizeForUpload(file: File, kind: 'hero' | 'headshot'): Promise<Blob> {
  try {
    const url = URL.createObjectURL(file);
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not read that image.'));
      img.src = url;
    });
    const maxDim = kind === 'hero' ? 1200 : 600;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(url);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85)
    );
    return blob || file;
  } catch {
    return file;
  }
}

async function postUpload(imageId: string, blob: Blob) {
  const formData = new FormData();
  formData.append('image', blob, 'upload.jpg');
  formData.append('imageId', imageId);
  const res = await fetch('/api/brand-images/upload', {
    method: 'POST',
    body: formData,
  });
  // Read as text first: a platform-level rejection is plain text, not JSON,
  // and parsing it as JSON is what produced the old cryptic error.
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* not JSON — handled below */
  }
  if (!res.ok) {
    throw new Error((data && data.error) || text.slice(0, 140) || 'Upload failed');
  }
  return data || {};
}

const STORAGE_PUBLIC =
  'https://zftihampsyucluajcnmo.supabase.co/storage/v1/object/public/account-assets';

// Template masters are account-scoped: the FC account's masters
// predate per-account storage folders and live in the shared brand/
// folder, so the FC account keeps reading them there; every other
// account reads templates from its OWN folder (missing files hide
// their card — see the img onError below).
function templateBaseFor(accountId: string | null): string {
  if (!accountId || accountId === PLATFORM_ACCOUNT_ID) {
    return `${STORAGE_PUBLIC}/brand/social-templates`;
  }
  return `${STORAGE_PUBLIC}/${accountId}/brand/social-templates`;
}

export default function BrandImagesPage() {
  const router = useRouter();
  const [members, setMembers] = useState<Member[]>([]);
  const [membersError, setMembersError] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [heroUrl, setHeroUrl] = useState('');
  const [uploading, setUploading] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [startingKey, setStartingKey] = useState<string | null>(null);
  // Non-platform accounts: which of the shared template files exist
  // in THIS account's own storage folder (null = not probed yet).
  // The board shows only an account's own templates — never the FC
  // account's — and stays hidden until at least one of its own
  // masters exists.
  const [ownFiles, setOwnFiles] = useState<string[] | null>(null);

  // The hero preview is the ACTIVE account's own header image —
  // never the FC account's hero route.
  useEffect(() => {
    (async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;
        const membership = await getActiveMembership(supabase, user.id);
        if (!membership?.account_id) return;
        setAccountId(membership.account_id);
        const { data: acct } = await supabase
          .from('accounts')
          .select('email_header_image_url')
          .eq('id', membership.account_id)
          .single();
        setHeroUrl(acct?.email_header_image_url || '');
      } catch {
        /* hero preview is best-effort */
      }
    })();
  }, []);

  // Probe this account's own template masters (non-platform accounts
  // only — the platform account's board is unconditional).
  useEffect(() => {
    if (!accountId || accountId === PLATFORM_ACCOUNT_ID) return;
    let cancelled = false;
    (async () => {
      const base = templateBaseFor(accountId);
      const checks = await Promise.all(
        SOCIAL_TEMPLATES.map(async (t) => {
          try {
            const r = await fetch(`${base}/${t.file}`, { method: 'HEAD' });
            return r.ok ? t.file : null;
          } catch {
            return null;
          }
        })
      );
      if (!cancelled) {
        setOwnFiles(
          checks.filter((f): f is string => typeof f === 'string')
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/brand-images/members');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load the team list.');
        setMembers(data.members || []);
      } catch (err: any) {
        setMembersError(err.message || 'Could not load the team list.');
      }
    })();
  }, []);

  const handleUpload = async (id: string, kind: 'hero' | 'headshot', file: File) => {
    setUploading(id);
    setMessage('');
    try {
      const blob = await resizeForUpload(file, kind);
      const data = await postUpload(id, blob);
      if (id === 'hero') {
        // The upload route stores the hero in the ACTIVE account's
        // own folder — preview it from there.
        if (accountId) {
          setHeroUrl(
            `${STORAGE_PUBLIC}/${accountId}/brand/email-hero.jpg?v=${Date.now()}`
          );
        }
        setMessage('Email hero updated successfully!');
      } else {
        const fresh = (data.agent_photo_url || '') + '?v=' + Date.now();
        setMembers((prev) =>
          prev.map((m) => (m.id === id ? { ...m, agent_photo_url: fresh } : m))
        );
        setMessage('Photo updated successfully!');
      }
    } catch (err: any) {
      setMessage(`Error: ${err.message}`);
    } finally {
      setUploading(null);
    }
  };

  // Start a draft lead campaign from a template: the create route
  // records the design seed (creative.template) and the draft is born
  // paused / not_sent / $0 — a click here can never publish or spend.
  // Lands on the campaigns board with the new card expanded.
  const startCampaign = async (t: SocialTemplate) => {
    setStartingKey(t.key);
    setMessage('');
    try {
      const res = await fetch('/api/lead-campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: t.name,
          goal: t.goal,
          capture_type: t.captureType,
          status: 'paused',
          template_key: t.key,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.campaign?.id) {
        throw new Error(data.error || 'Could not start the campaign.');
      }
      router.push(`/dashboard/lead-campaigns?created=${data.campaign.id}`);
    } catch (err: any) {
      setMessage(`Error: ${err.message}`);
      setStartingKey(null);
    }
  };

  const firstName = (m: Member) => (m.full_name || 'Team member').split(' ')[0];

  const isPlatformAccount = accountId === PLATFORM_ACCOUNT_ID;
  const visibleTemplates = isPlatformAccount
    ? SOCIAL_TEMPLATES
    : SOCIAL_TEMPLATES.filter((t) => (ownFiles ?? []).includes(t.file));
  const showTemplateBoard =
    accountId !== null && (isPlatformAccount || visibleTemplates.length > 0);

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <h1 className="text-3xl font-bold mb-2">Brand Images</h1>
      <p className="text-gray-600 mb-8">
        The email hero, plus a signature photo for everyone on the team. Add or replace a
        photo and it updates everywhere it is used, instantly. New team members show up
        here automatically.
      </p>

      {message && (
        <div className={`p-4 rounded-lg mb-6 ${message.startsWith('Error') ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800'}`}>
          {message}
        </div>
      )}

      <div className="grid gap-8">
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <div className="flex justify-between items-start mb-4">
            <div>
              <h2 className="text-xl font-semibold">Email Hero</h2>
              <p className="text-gray-600 text-sm">600×200 banner at the top of every email</p>
              <p className="text-gray-500 text-xs mt-1">Used in: All emails (newsletter + drip campaigns)</p>
            </div>
            <label className="cursor-pointer bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 text-sm">
              {uploading === 'hero' ? 'Uploading...' : 'Replace'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading === 'hero'}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUpload('hero', 'hero', file);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <div className="bg-gray-50 rounded-lg p-4 flex items-center justify-center min-h-[120px]">
            {heroUrl ? (
              <img src={heroUrl} alt="Email Hero" className="max-w-full h-auto rounded" style={{ maxHeight: '120px' }} />
            ) : (
              <p className="text-gray-400 text-sm">No email hero yet — add one here and it will top this account&apos;s emails.</p>
            )}
          </div>
        </div>

        {membersError && (
          <div className="p-4 rounded-lg bg-red-100 text-red-800">{membersError}</div>
        )}

        {members.map((m) => (
          <div key={m.id} className="bg-white rounded-xl border border-gray-200 p-6">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h2 className="text-xl font-semibold">{firstName(m)}&apos;s Headshot</h2>
                <p className="text-gray-600 text-sm">
                  Signature photo for {m.full_name || 'this team member'}
                  {m.email ? ` (${m.email})` : ''}
                </p>
                <p className="text-gray-500 text-xs mt-1">Used in: Email signature (follow-ups, campaigns, newsletters)</p>
              </div>
              <label className="cursor-pointer bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 text-sm">
                {uploading === m.id ? 'Uploading...' : m.agent_photo_url ? 'Replace' : 'Add photo'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploading === m.id}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleUpload(m.id, 'headshot', file);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            <div className="bg-gray-50 rounded-lg p-4 flex items-center justify-center min-h-[120px]">
              {m.agent_photo_url ? (
                <img src={m.agent_photo_url} alt={`${firstName(m)}'s headshot`} className="max-w-full h-auto rounded" style={{ maxHeight: '150px' }} />
              ) : (
                <p className="text-gray-400 text-sm">No photo yet — add one and it will appear in {firstName(m)}&apos;s email signature.</p>
              )}
            </div>
          </div>
        ))}
      </div>

      {showTemplateBoard && (
      <div className="mt-8 bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="text-xl font-semibold">Social Media Templates</h2>
        <p className="text-gray-600 text-sm mt-1 mb-1">
          Every social post is built from one of these fixed templates, in the dark
          charcoal style. The listing photos and details change — the layout, logo
          position, team placement and footer never do, so every post looks like ours.
        </p>
        <p className="text-gray-500 text-xs mb-5">
          {accountId === PLATFORM_ACCOUNT_ID
            ? 'Rea builds posts from these templates. Samples below use 8 Calais Street. '
            : ''}
          All templates are 1080×1350 (Instagram portrait).
        </p>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleTemplates.map((t) => (
            <div key={t.file} className="rounded-lg border border-gray-200 overflow-hidden">
              <img
                src={`${templateBaseFor(accountId)}/${t.file}`}
                alt={t.name}
                className="w-full block"
                style={{ aspectRatio: '4 / 5', objectFit: 'cover' }}
                onError={(e) => {
                  // No template file in this account's folder yet —
                  // hide the card instead of showing a broken image.
                  const card = (e.currentTarget as HTMLImageElement).closest('div');
                  if (card) (card as HTMLElement).style.display = 'none';
                }}
              />
              <div className="p-3">
                <p className="font-semibold text-sm">{t.name}</p>
                <p className="text-xs font-medium text-red-700 mt-0.5">{t.format}</p>
                <p className="text-xs text-gray-600 mt-1 leading-5">{t.use}</p>
                <button
                  type="button"
                  onClick={() => startCampaign(t)}
                  disabled={startingKey !== null}
                  className="mt-3 w-full bg-blue-600 text-white text-xs font-semibold px-3 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-60"
                >
                  {startingKey === t.key
                    ? 'Starting…'
                    : 'Start a campaign with this template'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
      )}

      <div className="mt-8 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
        <p className="text-sm text-yellow-800">
          <strong>Note:</strong> The hero image is used in ALL emails. Changing it will affect the newsletter and all drip campaigns. Headshots are used in each person&apos;s email signature. Photos are automatically shrunk to a sensible size when you upload them, so big phone photos are fine.
        </p>
      </div>
    </div>
  );
}
