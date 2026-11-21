import 'server-only';
import { discoverCompany, type DiscoveryOutcome } from './discovery';
import type { ParsedCompanyQuery } from './normalize';
import { limiters } from './rate-limit';
import { getCachedCompany, persistDiscovery, sortEmails, type CachedCompany } from './repository';
import { getAdminClient, getServerAnonClient } from './supabase';
import type { DiscoveryStep, EmailRecord, SearchResult, StepState } from './types';

export type Emit = (step: DiscoveryStep, state: Exclude<StepState, 'pending'>, detail?: string) => void;
export type EmitPartial = (data: SearchResult) => void;

export type SearchOutcome =
  | { ok: true; data: SearchResult }
  | { ok: false; status: number; message: string; retryAfter?: number };

// Concurrent searches for the same company share one in-flight scrape.
const inflightStore = globalThis as unknown as { __internmailInflight?: Map<string, Promise<DiscoveryOutcome>> };
const inflight = inflightStore.__internmailInflight ?? new Map<string, Promise<DiscoveryOutcome>>();
inflightStore.__internmailInflight = inflight;

function discoverOnce(q: ParsedCompanyQuery, emit: Emit, knownDomain: string | null): Promise<DiscoveryOutcome> {
  const key = q.domainHint ?? knownDomain ?? q.normalized;
  const existing = inflight.get(key);
  if (existing) {
    emit('search', 'active', 'Joining an identical search already in progress');
    return existing;
  }
  const promise = discoverCompany(q, emit, knownDomain).finally(() => inflight.delete(key));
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

function mergeWithCached(cached: EmailRecord[], fresh: EmailRecord[]): EmailRecord[] {
  const seen = new Set(cached.map((e) => e.email));
  const merged = [...cached];
  for (const e of fresh) {
    if (!seen.has(e.email)) {
      seen.add(e.email);
      merged.push(e);
    }
  }
  return sortEmails(merged);
}

/**
 * Stale-while-revalidate discovery pipeline:
 * 1. Always checks Supabase cache first; if present, immediately streams cached
 *    records to the UI so the user sees them in <100ms.
 * 2. Always proceeds to live web discovery (unless rate-limited) to find any
 *    brand-new emails on the internet, upserts them into Supabase, and streams
 *    the merged final result.
 */
export async function runSearch(
  q: ParsedCompanyQuery,
  ip: string,
  emit: Emit,
  onPartialResult: EmitPartial = () => {},
): Promise<SearchOutcome> {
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

  if (cached) {
    emit(
      'cache',
      'done',
      `Loaded ${cached.emails.length} cached email${cached.emails.length === 1 ? '' : 's'} — scanning web for updates`,
    );
    onPartialResult({
      company: cached.company,
      emails: cached.emails,
      source: 'database_cache',
      engine: 'cache',
      persisted: true,
      durationMs: Date.now() - started,
      notice: 'Showing cached records while checking the internet for newly added emails...',
    });
  } else {
    emit(
      'cache',
      'done',
      !reader ? 'Supabase not configured - skipping cache' : cacheError ? 'Cache unavailable' : 'Cache miss',
    );
  }

  // ---- Rate limit only applies to live web scrapes -------------------------------
  const limit = limiters.liveScrape.consume(ip);
  if (!limit.allowed) {
    if (cached) {
      for (const s of ['search', 'scrape', 'mx', 'persist'] as const) {
        emit(s, 'skipped', 'Rate limit reached - using cache');
      }
      return {
        ok: true,
        data: {
          company: cached.company,
          emails: cached.emails,
          source: 'database_cache',
          engine: 'cache',
          persisted: true,
          durationMs: Date.now() - started,
          notice: 'Live refresh limit reached — showing all cached records.',
        },
      };
    }
    return {
      ok: false,
      status: 429,
      message: `Live discovery limit reached (${limit.limit} searches per ${
        Number.parseInt(process.env.LIVE_SCRAPE_WINDOW_MINUTES ?? '', 10) || 10
      } minutes). Try again in ${limit.retryAfter}s.`,
      retryAfter: limit.retryAfter,
    };
  }

  // ---- Steps 2-3: live web discovery + extraction + MX ---------------------------
  const knownDomain = cached?.company.domain ?? null;
  const outcome = await discoverOnce(q, emit, knownDomain);
  const existingEmailSet = new Set((cached?.emails ?? []).map((e) => e.email));

  // ---- Step 4: crowdsourced persistence ------------------------------------------
  emit('persist', 'active');
  const name = cached?.company.name ?? q.display;
  const hasSignal = Boolean(outcome.domain) && (outcome.emails.length > 0 || Boolean(outcome.careersUrl));

  if (admin && (hasSignal || cached)) {
    try {
      const saved = await persistDiscovery(admin, {
        name,
        normalized: q.normalized,
        domain: outcome.domain ?? knownDomain,
        careersUrl: outcome.careersUrl ?? cached?.company.careers_url ?? null,
        emails: outcome.emails,
        existing: cached?.company ?? null,
      });
      const newEmailsCount = saved.emails.filter((e) => !existingEmailSet.has(e.email)).length;
      emit(
        'persist',
        'done',
        cached
          ? newEmailsCount > 0
            ? `Added +${newEmailsCount} new email${newEmailsCount === 1 ? '' : 's'} to cache`
            : 'Cache verified up to date'
          : 'Saved to the shared cache for every future user',
      );
      return {
        ok: true,
        data: {
          company: saved.company,
          emails: saved.emails,
          source: !cached || newEmailsCount > 0 ? 'live_discovery' : 'database_cache',
          engine: outcome.engine,
          persisted: true,
          durationMs: Date.now() - started,
          newEmailsCount: cached ? newEmailsCount : undefined,
          notice:
            cached && newEmailsCount > 0
              ? `Found +${newEmailsCount} new email${newEmailsCount === 1 ? '' : 's'} on the web and updated the database.`
              : cached
                ? 'Live web check complete — all cached records are up to date.'
                : undefined,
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

  const freshEphemeral = ephemeralEmails(outcome);
  const merged = cached ? mergeWithCached(cached.emails, freshEphemeral) : freshEphemeral;
  const newEmailsCount = cached ? merged.filter((e) => !existingEmailSet.has(e.email)).length : undefined;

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
      emails: merged,
      source: !cached || (newEmailsCount ?? 0) > 0 ? 'live_discovery' : 'database_cache',
      engine: outcome.engine,
      persisted: Boolean(cached) && freshEphemeral.length === 0,
      durationMs: Date.now() - started,
      newEmailsCount,
      notice: !admin
        ? 'Add SUPABASE_SERVICE_ROLE_KEY to .env.local to cache discoveries for all users.'
        : !outcome.domain && !cached?.company.domain
          ? 'Could not confidently identify this company\'s website. Try searching by domain, e.g. "acme.com".'
          : undefined,
    },
  };
}
