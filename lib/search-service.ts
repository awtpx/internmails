import 'server-only';
import { discoverCompany, type DiscoveryOutcome } from './discovery';
import type { ParsedCompanyQuery } from './normalize';
import { limiters } from './rate-limit';
import { persistDiscovery, sortEmails } from './repository';
import { getAdminClient } from './supabase';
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

function discoverOnce(q: ParsedCompanyQuery, emit: Emit): Promise<DiscoveryOutcome> {
  const key = q.domainHint ?? q.normalized;
  const existing = inflight.get(key);
  if (existing) {
    emit('search', 'active', 'Joining an identical search already in progress');
    return existing;
  }
  const promise = discoverCompany(q, emit, null).finally(() => inflight.delete(key));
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

/**
 * Live internet-only discovery pipeline:
 * Skips searching Supabase for company records and always searches the live
 * internet (LinkedIn, Reddit, web search, Hacker News, blogs, company sites),
 * verifies MX records, and optionally persists results for voting/stats.
 */
export async function runSearch(
  q: ParsedCompanyQuery,
  ip: string,
  emit: Emit,
  _onPartialResult: EmitPartial = () => {},
): Promise<SearchOutcome> {
  const started = Date.now();
  const admin = getAdminClient();

  emit('cache', 'skipped', 'Live internet search');

  // ---- Rate limit for live web scrapes -------------------------------------------
  const limit = limiters.liveScrape.consume(ip);
  if (!limit.allowed) {
    return {
      ok: false,
      status: 429,
      message: `Live discovery limit reached (${limit.limit} searches per ${
        Number.parseInt(process.env.LIVE_SCRAPE_WINDOW_MINUTES ?? '', 10) || 10
      } minutes). Try again in ${limit.retryAfter}s.`,
      retryAfter: limit.retryAfter,
    };
  }

  // ---- Live web discovery + extraction + MX verification -------------------------
  const outcome = await discoverOnce(q, emit);
  const liveEmailSet = new Set(outcome.emails.map((e) => e.email));

  // ---- Persist discovered rows (for stats & upvote/bounce IDs) -------------------
  emit('persist', 'active');
  const name = q.display;
  const hasSignal = Boolean(outcome.domain) && (outcome.emails.length > 0 || Boolean(outcome.careersUrl));

  if (admin && hasSignal) {
    try {
      const saved = await persistDiscovery(admin, {
        name,
        normalized: q.normalized,
        domain: outcome.domain,
        careersUrl: outcome.careersUrl,
        emails: outcome.emails,
        existing: null,
      });
      // Return only the emails found on this live internet search (exclude unrelated/old DB rows).
      const liveSavedEmails = saved.emails.filter((e) => liveEmailSet.has(e.email));
      emit('persist', 'done', 'Saved live findings');
      return {
        ok: true,
        data: {
          company: saved.company,
          emails: liveSavedEmails,
          source: 'live_discovery',
          engine: outcome.engine,
          persisted: true,
          durationMs: Date.now() - started,
        },
      };
    } catch (err) {
      console.error('[search] persistence error', err);
      emit('persist', 'done', 'Could not save to database (results shown below)');
    }
  } else {
    emit(
      'persist',
      'skipped',
      !admin ? 'Service role key not set - results shown directly' : 'Nothing reliable to save',
    );
  }

  return {
    ok: true,
    data: {
      company: {
        id: null,
        name,
        normalized_name: q.normalized,
        domain: outcome.domain,
        careers_url: outcome.careersUrl,
        last_scraped_at: new Date().toISOString(),
      },
      emails: ephemeralEmails(outcome),
      source: 'live_discovery',
      engine: outcome.engine,
      persisted: false,
      durationMs: Date.now() - started,
      notice: !outcome.domain
        ? 'Could not confidently identify this company\'s website. Try searching by domain, e.g. "acme.com".'
        : undefined,
    },
  };
}
