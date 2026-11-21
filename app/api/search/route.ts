import { NextResponse, type NextRequest } from 'next/server';
import { requireAuthenticatedUser } from '@/lib/auth-server';
import { parseCompanyQuery } from '@/lib/normalize';
import { getClientIp } from '@/lib/rate-limit';
import { runSearch, type SearchOutcome } from '@/lib/search-service';
import type { StreamEvent } from '@/lib/types';

export const runtime = 'nodejs'; // needs node:dns + cheerio
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function toJsonResponse(outcome: SearchOutcome) {
  if (outcome.ok) {
    return NextResponse.json(outcome.data, { headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json(
    { error: outcome.message, retryAfter: outcome.retryAfter },
    {
      status: outcome.status,
      headers: outcome.retryAfter ? { 'Retry-After': String(outcome.retryAfter) } : undefined,
    },
  );
}

/** GET /api/search?q=stripe - plain JSON (requires Bearer token). */
export async function GET(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req.headers);
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });

  const parsed = parseCompanyQuery(req.nextUrl.searchParams.get('q'));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const outcome = await runSearch(parsed.value, getClientIp(req.headers), () => {});
    return toJsonResponse(outcome);
  } catch (err) {
    console.error('[api/search] GET failed', err);
    return NextResponse.json({ error: 'Search failed unexpectedly. Please try again.' }, { status: 500 });
  }
}

/**
 * POST /api/search  { "query": "Stripe", "stream": true } (requires Bearer token)
 * With `stream: true` the response is NDJSON: live `step` events followed by a
 * final `result` or `error` event, which drives the UI's discovery status steps.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req.headers);
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be JSON.' }, { status: 400 });
  }
  const payload = (body ?? {}) as { query?: unknown; stream?: unknown };
  const parsed = parseCompanyQuery(payload.query);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const ip = getClientIp(req.headers);

  if (payload.stream !== true) {
    try {
      return toJsonResponse(await runSearch(parsed.value, ip, () => {}));
    } catch (err) {
      console.error('[api/search] POST failed', err);
      return NextResponse.json({ error: 'Search failed unexpectedly. Please try again.' }, { status: 500 });
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: StreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          closed = true;
        }
      };
      try {
        const outcome = await runSearch(
          parsed.value,
          ip,
          (step, state, detail) => send({ type: 'step', step, state, detail }),
          (data) => send({ type: 'result', data, partial: true }),
        );
        if (outcome.ok) send({ type: 'result', data: outcome.data });
        else send({ type: 'error', status: outcome.status, message: outcome.message, retryAfter: outcome.retryAfter });
      } catch (err) {
        console.error('[api/search] stream failed', err);
        send({ type: 'error', status: 500, message: 'Search failed unexpectedly. Please try again.' });
      } finally {
        closed = true;
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
