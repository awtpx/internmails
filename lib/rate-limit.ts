/**
 * In-memory sliding-window rate limiter (no Redis required).
 * State lives on globalThis so it survives Next.js dev hot-reloads. On
 * serverless, each warm instance keeps its own window, which is sufficient to
 * protect free-tier search quotas from casual abuse.
 */
export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  /** Seconds until the oldest hit leaves the window. */
  retryAfter: number;
}

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  private prune(key: string, now: number): number[] {
    const windowStart = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > windowStart);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }

  private sweep(now: number) {
    if (this.hits.size < 10_000) return;
    for (const key of [...this.hits.keys()]) this.prune(key, now);
  }

  check(key: string): RateLimitResult {
    const now = Date.now();
    const list = this.prune(key, now);
    const allowed = list.length < this.limit;
    const retryAfter = allowed ? 0 : Math.max(1, Math.ceil((list[0] + this.windowMs - now) / 1000));
    return { allowed, remaining: Math.max(0, this.limit - list.length), limit: this.limit, retryAfter };
  }

  consume(key: string): RateLimitResult {
    const now = Date.now();
    this.sweep(now);
    const result = this.check(key);
    if (!result.allowed) return result;
    const list = this.hits.get(key) ?? [];
    list.push(now);
    this.hits.set(key, list);
    return { ...result, remaining: Math.max(0, result.remaining - 1) };
  }
}

function intFromEnv(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

type LimiterStore = {
  __internmailLimiters?: {
    liveScrape: SlidingWindowLimiter;
    votes: SlidingWindowLimiter;
    signup: SlidingWindowLimiter;
    voteDedupe: Map<string, number>;
  };
};

const store = globalThis as unknown as LimiterStore;

if (!store.__internmailLimiters) {
  store.__internmailLimiters = {
    // Live web scrapes: default 12 per IP per 10 minutes. Cached lookups are unlimited.
    liveScrape: new SlidingWindowLimiter(
      intFromEnv('LIVE_SCRAPES_PER_WINDOW', 12),
      intFromEnv('LIVE_SCRAPE_WINDOW_MINUTES', 10) * 60_000,
    ),
    votes: new SlidingWindowLimiter(30, 10 * 60_000),
    signup: new SlidingWindowLimiter(10, 10 * 60_000),
    voteDedupe: new Map<string, number>(),
  };
} else if (!store.__internmailLimiters.signup) {
  store.__internmailLimiters.signup = new SlidingWindowLimiter(10, 10 * 60_000);
}

export const limiters = store.__internmailLimiters;

/** Returns true if this (ip, email, vote type) combination was already counted in the last 24h. */
export function isDuplicateVote(key: string): boolean {
  const now = Date.now();
  const dedupe = limiters.voteDedupe;
  if (dedupe.size > 20_000) {
    for (const [k, exp] of dedupe) if (exp <= now) dedupe.delete(k);
  }
  const exp = dedupe.get(key);
  if (exp && exp > now) return true;
  dedupe.set(key, now + 24 * 60 * 60_000);
  return false;
}

/** Best-effort client IP from proxy headers (Vercel, Coolify/Traefik, Cloudflare, nginx). */
export function getClientIp(headers: Headers): string {
  const candidates = [
    headers.get('cf-connecting-ip'),
    headers.get('x-real-ip'),
    headers.get('x-forwarded-for')?.split(',')[0],
    headers.get('x-vercel-forwarded-for')?.split(',')[0],
  ];
  for (const c of candidates) {
    const v = c?.trim();
    if (v) return v.slice(0, 64);
  }
  return 'local';
}
