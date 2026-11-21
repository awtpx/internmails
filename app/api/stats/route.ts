import { NextResponse } from 'next/server';
import { getAdminClient, getServerAnonClient } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Stats = { configured: boolean; companies: number; verifiedEmails: number };

const cacheStore = globalThis as unknown as { __internmailStats?: { value: Stats; exp: number } };

/** GET /api/stats - live database stats for the navbar pill (cached 30s per instance). */
export async function GET(req: Request) {
  const fresh = new URL(req.url).searchParams.has('fresh');
  const cached = cacheStore.__internmailStats;
  if (!fresh && cached && cached.exp > Date.now()) return NextResponse.json(cached.value);

  const client = getAdminClient() ?? getServerAnonClient();
  if (!client) return NextResponse.json({ configured: false, companies: 0, verifiedEmails: 0 } satisfies Stats);

  const [companies, emails] = await Promise.all([
    client.from('companies').select('id', { count: 'exact', head: true }),
    client.from('company_emails').select('id', { count: 'exact', head: true }).eq('is_active', true).eq('verified_mx', true),
  ]);

  if (companies.error || emails.error) {
    console.error('[api/stats]', companies.error ?? emails.error);
    return NextResponse.json({ configured: true, companies: 0, verifiedEmails: 0, error: 'Stats unavailable' }, { status: 503 });
  }

  const value: Stats = { configured: true, companies: companies.count ?? 0, verifiedEmails: emails.count ?? 0 };
  cacheStore.__internmailStats = { value, exp: Date.now() + 30_000 };
  return NextResponse.json(value);
}
