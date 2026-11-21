import 'server-only';
import { discoverCompany, type DiscoveryOutcome } from './discovery';
import type { ParsedCompanyQuery } from './normalize';
import { limiters } from './rate-limit';
import { getCachedCompany, persistDiscovery, sortEmails, type CachedCompany } from './repository';
import { getAdminClient, getServerAnonClient } from './supabase';
import type { DiscoveryStep, EmailRecord, SearchResult, StepState } from './types';

export type Emit = (step: DiscoveryStep, state: Exclude<StepState, 'pending'>, detail?: string) => void;

export type SearchOutcome =
  | { ok: true; data: SearchResult }
  | { ok: false; status: number; message: string; retryAfter?: number };

const CACHE_TTL_MS = (Number.parseInt(process.env.CACHE_TTL_DAYS ?? '', 10) || 30) * 24 * 60 * 60_000;
const EMPTY_CACHE_TTL_MS = 10 * 60_000;

function isFresh(lastScrapedAt: string | null, emailCount: number): boolean {
  if (!lastScrapedAt) return false;
  const t = Date.parse(lastScrapedAt);
  const ttl = emailCount > 0 ? CACHE_TTL_MS : EMPTY_CACHE_TTL_MS;
  return Number.isFinite(t) && Date.now() - t < ttl;
}

// Concurrent searches for the same company share one in-flight scrape.
const inflightStore = globalThis as unknown as { __internmailInflight?: Map<string, Promise<DiscoveryOutcome>> };
const inflight = inflightStore.__internmailInflight ?? new Map<string, Promise<DiscoveryOutcome>>();
inflightStore.__internmailInflight = inflight;

function discoverOnce(q: ParsedCompanyQuery, emit: Emit): Promise<DiscoveryOutcome> {
  const key = q.domainHint ?? q.normalized;
  const existing = inflight.get(key);
  if (existing) {
    emit('search', 'active', 'Joining an identical search already in progress');
    return existing;
  }
  const promise = discoverCompany(q, emit).finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

function ephemeralEmails(outcome: DiscoveryOutcome): EmailRecord[] {
  return sortEmails(
    outcome.emails.map((e, i) => ({
      id: `tmp-${i}-${e.email}`,
      email: e.email,
      role_tag: e.role_tag,
      priority_score: e.priority_score,
      source_url: e.source_url,
      verified_mx: true,
      upvotes: 0,
      bounce_reports: 0,
    })),
  );
}

/** Cache-first waterfall: Supabase cache -> free web discovery -> MX validation -> persistence. */
export async function runSearch(q: ParsedCompanyQuery, ip: string, emit: Emit): Promise<SearchOutcome> {
  const started = Date.now();
  const admin = getAdminClient();
  const reader = admin ?? getServerAnonClient();

  // ---- Step 1: Supabase cache lookup -------------------------------------------
  emit('cache', 'active');
  let cached: CachedCompany | null = null;
  let cacheError = false;
  if (reader) {
    try {
      cached = await getCachedCompany(reader, q.normalized, q.domainHint);
    } catch (err) {
      cacheError = true;
      console.error('[search] cache lookup error', err);
    }
  }

  if (cached && isFresh(cached.company.last_scraped_at, cached.emails.length)) {
    emit('cache', 'done', `Cache hit - ${cached.emails.length} verified email${cached.emails.length === 1 ? '' : 's'}`);
    for (const s of ['search', 'scrape', 'mx', 'persist'] as const) emit(s, 'skipped');
    return {
      ok: true,
      data: {
        company: cached.company,
        emails: cached.emails,
        source: 'database_cache',
        engine: 'cache',
        persisted: true,
        durationMs: Date.now() - started,
      },
    };
  }

  emit(
    'cache',
    'done',
    !reader
      ? 'Supabase not configured - skipping cache'
      : cacheError
        ? 'Cache unavailable'
        : cached
          ? cached.emails.length === 0
            ? 'Previous scan had 0 emails - re-crawling wider web'
            : 'Cache stale (> 30 days) - refreshing'
          : 'Cache miss',
  );

  // ---- Rate limit only applies to live scrapes -----------------------------------
  const limit = limiters.liveScrape.consume(ip);
  if (!limit.allowed) {
    if (cached) {
      // Serve stale data rather than failing.
      for (const s of ['search', 'scrape', 'mx', 'persist'] as const) emit(s, 'skipped');
      return {
        ok: true,
        data: {
          company: cached.company,
          emails: cached.emails,
          source: 'database_cache',
          engine: 'cache',
          persisted: true,
          durationMs: Date.now() - started,
          notice: 'Live refresh limit reached - showing the most recent cached results.',
        },
      };
    }
    return {
      ok: false,
      status: 429,
      message: `Live discovery limit reached (${limit.limit} new companies per ${Math.round(
        (Number.parseInt(process.env.LIVE_SCRAPE_WINDOW_MINUTES ?? '', 10) || 10),
      )} minutes). Cached companies remain unlimited. Try again in ${limit.retryAfter}s.`,
      retryAfter: limit.retryAfter,
    };
  }

  // ---- Steps 2-3: free web discovery + extraction + MX ---------------------------
  const outcome = await discoverOnce(q, emit);

  // ---- Step 4: crowdsourced persistence -------------------------------------------
  emit('persist', 'active');
  const name = cached?.company.name ?? q.display;
  const hasSignal = Boolean(outcome.domain) && (outcome.emails.length > 0 || Boolean(outcome.careersUrl));

  if (admin && hasSignal) {
    try {
      const saved = await persistDiscovery(admin, {
        name,
        normalized: q.normalized,
        domain: outcome.domain,
        careersUrl: outcome.careersUrl,
        emails: outcome.emails,
        existing: cached?.company ?? null,
      });
      emit('persist', 'done', 'Saved to the shared cache for every future user');
      return {
        ok: true,
        data: {
          company: saved.company,
          emails: saved.emails,
          source: 'live_discovery',
          engine: outcome.engine,
          persisted: true,
          durationMs: Date.now() - started,
        },
      };
    } catch (err) {
      console.error('[search] persistence error', err);
      emit('persist', 'done', 'Could not save to cache (results shown below)');
    }
  } else {
    emit(
      'persist',
      'skipped',
      !admin ? 'Service role key not set - results not cached' : 'Nothing reliable to cache',
    );
  }

  return {
    ok: true,
    data: {
      company: {
        id: cached?.company.id ?? null,
        name,
        normalized_name: q.normalized,
        domain: outcome.domain ?? cached?.company.domain ?? null,
        careers_url: outcome.careersUrl ?? cached?.company.careers_url ?? null,
        last_scraped_at: new Date().toISOString(),
      },
      emails: outcome.emails.length ? ephemeralEmails(outcome) : (cached?.emails ?? []),
      source: 'live_discovery',
      engine: outcome.engine,
      persisted: !outcome.emails.length && Boolean(cached?.emails.length),
      durationMs: Date.now() - started,
      notice: !admin
        ? 'Add SUPABASE_SERVICE_ROLE_KEY to .env.local to cache discoveries for all users.'
        : !outcome.domain
          ? 'Could not confidently identify this company\'s website. Try searching by domain, e.g. "acme.com".'
          : undefined,
    },
  };
}
