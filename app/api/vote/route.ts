import { NextResponse, type NextRequest } from 'next/server';
import { requireAuthenticatedUser } from '@/lib/auth-server';
import { getClientIp, isDuplicateVote, limiters } from '@/lib/rate-limit';
import { getAdminClient, getServerAnonClient } from '@/lib/supabase';
import type { VoteResponse, VoteType } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** POST /api/vote { "emailId": "<uuid>", "voteType": "upvote" | "bounce" } */
export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req.headers);
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });

  let body: { emailId?: unknown; voteType?: unknown };
  try {
    body = (await req.json()) ?? {};
  } catch {
    return NextResponse.json({ error: 'Request body must be JSON.' }, { status: 400 });
  }

  const emailId = typeof body.emailId === 'string' ? body.emailId : '';
  const voteType = body.voteType;
  if (!UUID_RE.test(emailId)) return NextResponse.json({ error: 'Invalid emailId.' }, { status: 400 });
  if (voteType !== 'upvote' && voteType !== 'bounce') {
    return NextResponse.json({ error: "voteType must be 'upvote' or 'bounce'." }, { status: 400 });
  }

  const client = getAdminClient() ?? getServerAnonClient();
  if (!client) {
    return NextResponse.json({ error: 'Voting requires Supabase to be configured.' }, { status: 503 });
  }

  const ip = getClientIp(req.headers);
  const limit = limiters.votes.consume(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `Too many votes. Try again in ${limit.retryAfter}s.` },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } },
    );
  }
  if (isDuplicateVote(`${ip}:${emailId}:${voteType as VoteType}`)) {
    return NextResponse.json({ error: 'You already submitted this vote.' }, { status: 409 });
  }

  const { data, error } = await client.rpc('increment_email_vote', { email_id: emailId, vote_type: voteType });
  if (error) {
    console.error('[api/vote] rpc error', error);
    return NextResponse.json({ error: 'Could not record vote.' }, { status: 500 });
  }
  const row = (data as VoteResponse[] | null)?.[0];
  if (!row) return NextResponse.json({ error: 'Email not found or already deactivated.' }, { status: 404 });

  return NextResponse.json(row satisfies VoteResponse, { headers: { 'Cache-Control': 'no-store' } });
}
