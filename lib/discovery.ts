import 'server-only';
import { load, type CheerioAPI } from 'cheerio';
import { resolveMx } from 'node:dns/promises';
import { brandLabel, isValidDomain, registrableDomain, type ParsedCompanyQuery } from './normalize';
import type { DiscoveryStep, RoleTag, SearchEngine, StepState } from './types';

/* =====================================================================
   Zero-cost Multi-Source Internet Discovery Engine
   1. (cache lookup happens in lib/search-service.ts)
   2. Wide internet search: Serper.dev -> DuckDuckGo HTML/Lite -> Bing HTML
      + Hacker News Algolia API + DuckDuckGo Instant Answer domain lookup
   3. Multi-source crawl (third-party web pages, GitHub/HN/Reddit/blogs/edu,
      company site pages + inline hydration JSON) + priority scoring + DNS MX
   ===================================================================== */

export type ProgressFn = (step: DiscoveryStep, state: Exclude<StepState, 'pending'>, detail?: string) => void;

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
}

export interface ScoredEmail {
  email: string;
  role_tag: RoleTag;
  priority_score: number;
  source_url: string | null;
}

export interface DiscoveryOutcome {
  domain: string | null;
  careersUrl: string | null;
  emails: ScoredEmail[];
  engine: SearchEngine;
  hitsCount: number;
  pagesScanned: number;
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const PAGE_TIMEOUT_MS = 3000;
const SEARCH_TIMEOUT_MS = 4000;
const MX_TIMEOUT_MS = 2500;
const MAX_BODY_BYTES = 1_500_000;
const MAX_EMAILS = 150;
const MAX_EXTERNAL_PAGES = 20;

export const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

/* ---------------------------------------------------------------------
   HTTP helpers
   --------------------------------------------------------------------- */

interface FetchedPage {
  url: string;
  status: number;
  contentType: string;
  body: string;
}

/**
 * `fetch` with a hard AbortController deadline covering headers and streaming,
 * plus a body size cap so large pages cannot exhaust serverless memory.
 */
async function fetchText(url: string, init: RequestInit = {}, timeoutMs = PAGE_TIMEOUT_MS): Promise<FetchedPage | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      cache: 'no-store',
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
        'Accept-Language': 'en-US,en;q=0.9',
        ...(init.headers ?? {}),
      },
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType && !/text\/|json|xml/i.test(contentType)) {
      controller.abort();
      return { url: res.url || url, status: res.status, contentType, body: '' };
    }
    if (!res.body) return { url: res.url || url, status: res.status, contentType, body: '' };

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let received = 0;
    let body = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      body += decoder.decode(value, { stream: true });
      if (received >= MAX_BODY_BYTES) {
        controller.abort();
        break;
      }
    }
    body += decoder.decode();
    return { url: res.url || url, status: res.status, contentType, body };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------------------------------------------------------------
   Step 2a - Serper.dev (free tier: 2,500 queries)
   --------------------------------------------------------------------- */

const serperState = globalThis as unknown as { __internmailSerperDisabledUntil?: number };

class SerperUnavailableError extends Error {}

async function searchSerper(query: string, apiKey: string): Promise<SearchHit[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  try {
    const res = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, num: 10 }),
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      if ([400, 401, 402, 403, 429].includes(res.status)) {
        serperState.__internmailSerperDisabledUntil = Date.now() + 30 * 60_000;
      }
      throw new SerperUnavailableError(`Serper responded ${res.status}`);
    }
    const json = (await res.json()) as { organic?: { link?: string; title?: string; snippet?: string }[] };
    return (json.organic ?? [])
      .filter((r) => typeof r.link === 'string')
      .map((r) => ({ url: r.link as string, title: r.title ?? '', snippet: r.snippet ?? '' }));
  } catch (err) {
    if (err instanceof SerperUnavailableError) throw err;
    throw new SerperUnavailableError(err instanceof Error ? err.message : 'Serper request failed');
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------------------------------------------------------------
   Step 2b - Zero-key web search (DuckDuckGo HTML/Lite + Bing HTML + HN)
   --------------------------------------------------------------------- */

function decodeDuckDuckGoHref(href: string | undefined): string | null {
  if (!href) return null;
  try {
    const absolute = new URL(href, 'https://duckduckgo.com');
    if (absolute.hostname.endsWith('duckduckgo.com')) {
      if (absolute.pathname.startsWith('/y.js')) return null;
      const target = absolute.searchParams.get('uddg');
      return target ? decodeURIComponent(target) : null;
    }
    return absolute.toString();
  } catch {
    return null;
  }
}

async function searchDuckDuckGoHtml(query: string): Promise<SearchHit[]> {
  const page = await fetchText(
    'https://html.duckduckgo.com/html/',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: 'https://html.duckduckgo.com/',
        Origin: 'https://html.duckduckgo.com',
      },
      body: new URLSearchParams({ q: query, kl: 'us-en' }).toString(),
    },
    SEARCH_TIMEOUT_MS,
  );
  if (!page || page.status !== 200 || !page.body) return [];

  const $ = load(page.body);
  const hits: SearchHit[] = [];
  $('.result').each((_, el) => {
    const node = $(el);
    if (node.hasClass('result--ad')) return;
    const anchor = node.find('a.result__a').first();
    const url = decodeDuckDuckGoHref(anchor.attr('href'));
    if (!url) return;
    hits.push({ url, title: anchor.text().trim(), snippet: node.find('.result__snippet').text().trim() });
  });
  return hits;
}

async function searchDuckDuckGoLite(query: string): Promise<SearchHit[]> {
  const page = await fetchText(
    'https://lite.duckduckgo.com/lite/',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: 'https://lite.duckduckgo.com/',
      },
      body: new URLSearchParams({ q: query, kl: 'us-en' }).toString(),
    },
    SEARCH_TIMEOUT_MS,
  );
  if (!page || page.status !== 200 || !page.body) return [];

  const $ = load(page.body);
  const snippets = $('td.result-snippet')
    .map((_, el) => $(el).text().trim())
    .get();
  const hits: SearchHit[] = [];
  $('a.result-link').each((i, el) => {
    const url = decodeDuckDuckGoHref($(el).attr('href'));
    if (!url) return;
    hits.push({ url, title: $(el).text().trim(), snippet: snippets[i] ?? '' });
  });
  return hits;
}

async function searchBingHtml(query: string): Promise<SearchHit[]> {
  const page = await fetchText(
    `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=10`,
    {
      headers: { Referer: 'https://www.bing.com/' },
    },
    SEARCH_TIMEOUT_MS,
  );
  if (!page || page.status !== 200 || !page.body) return [];

  const $ = load(page.body);
  const hits: SearchHit[] = [];
  $('li.b_algo').each((_, el) => {
    const node = $(el);
    const anchor = node.find('h2 a').first();
    const href = anchor.attr('href');
    if (!href || !/^https?:\/\//i.test(href)) return;
    const snippet = node.find('.b_caption p, p').first().text().trim();
    hits.push({ url: href, title: anchor.text().trim(), snippet });
  });
  return hits;
}

async function searchDuckDuckGoOrBing(query: string): Promise<SearchHit[]> {
  const html = await searchDuckDuckGoHtml(query);
  if (html.length > 0) return html;
  const lite = await searchDuckDuckGoLite(query);
  if (lite.length > 0) return lite;
  return searchBingHtml(query);
}

/**
 * Free Hacker News Algolia API: founders & recruiters regularly post real
 * `@company.com` hiring/internship emails in "Who is hiring" and Show HN threads.
 */
async function searchHackerNews(term: string): Promise<{ hits: SearchHit[]; texts: { text: string; url: string }[] }> {
  const page = await fetchText(
    `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(term)}&hitsPerPage=20`,
    {},
    PAGE_TIMEOUT_MS,
  );
  if (!page || page.status !== 200 || !page.body) return { hits: [], texts: [] };
  try {
    const json = JSON.parse(page.body) as {
      hits?: { objectID?: string; title?: string; url?: string; comment_text?: string; story_text?: string }[];
    };
    const hits: SearchHit[] = [];
    const texts: { text: string; url: string }[] = [];
    for (const h of json.hits ?? []) {
      const hnUrl = h.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : 'https://news.ycombinator.com';
      const combined = `${h.title ?? ''} ${h.comment_text ?? ''} ${h.story_text ?? ''}`
        .replace(/<[^>]+>/g, ' ')
        .replace(/&#x2F;/g, '/')
        .replace(/&#64;|&commat;/gi, '@');
      if (combined.includes('@')) texts.push({ text: combined, url: hnUrl });
      if (h.url && /^https?:\/\//i.test(h.url)) {
        hits.push({ url: h.url, title: h.title ?? '', snippet: combined.slice(0, 300) });
      }
    }
    return { hits, texts };
  } catch {
    return { hits: [], texts: [] };
  }
}

/** Fast zero-key lookup for a company's official domain + public email via DuckDuckGo Instant Answer & GitHub Orgs API. */
async function lookupCompanyHints(
  companyName: string,
  slug: string,
): Promise<{ domain: string | null; emails: { email: string; url: string }[] }> {
  const [ddgPage, ghPage] = await Promise.all([
    fetchText(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(companyName)}&format=json&no_html=1&skip_disambig=1`,
      {},
      3000,
    ),
    slug.length >= 2
      ? fetchText(
          `https://api.github.com/orgs/${encodeURIComponent(slug)}`,
          { headers: { Accept: 'application/vnd.github+json' } },
          2500,
        )
      : Promise.resolve(null),
  ]);

  let domain: string | null = null;
  const emails: { email: string; url: string }[] = [];

  if (ghPage && ghPage.status === 200 && ghPage.body) {
    try {
      const gh = JSON.parse(ghPage.body) as { email?: string | null; blog?: string | null; html_url?: string };
      if (gh.email) {
        const clean = cleanEmail(gh.email);
        if (clean) emails.push({ email: clean, url: gh.html_url || `https://github.com/${slug}` });
      }
      if (gh.blog) {
        const host = hostOf(gh.blog.startsWith('http') ? gh.blog : `https://${gh.blog}`);
        if (host && !isSocialOrSearchWall(host)) domain = registrableDomain(host);
      }
    } catch {
      // ignore invalid JSON
    }
  }

  if (!domain && ddgPage && ddgPage.status === 200 && ddgPage.body) {
    try {
      const json = JSON.parse(ddgPage.body) as {
        Results?: { FirstURL?: string }[];
        AbstractURL?: string;
      };
      const candidates = [
        ...(json.Results ?? []).map((r) => r.FirstURL).filter((u): u is string => Boolean(u)),
        json.AbstractURL,
      ].filter((u): u is string => Boolean(u));

      for (const u of candidates) {
        const host = hostOf(u);
        if (host && !isSocialOrSearchWall(host) && !host.endsWith('wikipedia.org')) {
          domain = registrableDomain(host);
          break;
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }

  return { domain, emails };
}

/** Runs all queries through Serper when available, otherwise DuckDuckGo/Bing. */
export async function webSearch(queries: string[]): Promise<{ engine: SearchEngine; hits: SearchHit[] }> {
  const apiKey = process.env.SERPER_API_KEY?.trim();
  const serperPaused = (serperState.__internmailSerperDisabledUntil ?? 0) > Date.now();

  if (apiKey && !serperPaused) {
    try {
      const results = await Promise.all(queries.map((q) => searchSerper(q, apiKey)));
      const hits = dedupeHits(results.flat());
      if (hits.length > 0) return { engine: 'serper', hits };
    } catch {
      // Quota exhausted / network error: fall through to zero-key fallback.
    }
  }

  const results = await Promise.all(queries.map((q) => searchDuckDuckGoOrBing(q)));
  const hits = dedupeHits(results.flat());
  return { engine: hits.length > 0 ? 'duckduckgo' : 'none', hits };
}

function dedupeHits(hits: SearchHit[]): SearchHit[] {
  const seen = new Set<string>();
  const out: SearchHit[] = [];
  for (const hit of hits) {
    try {
      const u = new URL(hit.url);
      if (!/^https?:$/.test(u.protocol)) continue;
      const key = `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(hit);
    } catch {
      continue;
    }
  }
  return out;
}

/* ---------------------------------------------------------------------
   Domain + careers URL resolution
   --------------------------------------------------------------------- */

// Only skip login-walled social apps and search engines themselves when fetching full HTML.
// Public web sources (GitHub, Reddit, Hacker News, Medium, directories, .edu, press) ARE scraped.
const UNSCRAPABLE_WALLS = [
  'linkedin.com', 'facebook.com', 'twitter.com', 'x.com', 'instagram.com', 'youtube.com', 'tiktok.com',
  'pinterest.com', 'threads.net', 'glassdoor.com', 'glassdoor.co.in', 'indeed.com',
  'duckduckgo.com', 'google.com', 'bing.com', 'yahoo.com',
];

const NON_COMPANY_HOSTS = [
  ...UNSCRAPABLE_WALLS,
  'wikipedia.org', 'github.com', 'gist.github.com', 'reddit.com', 'medium.com', 'substack.com',
  'news.ycombinator.com', 'crunchbase.com', 'wellfound.com', 'ycombinator.com',
];

const ATS_HOSTS = [
  'greenhouse.io', 'lever.co', 'ashbyhq.com', 'myworkdayjobs.com', 'workable.com', 'smartrecruiters.com',
  'bamboohr.com', 'recruitee.com', 'breezy.hr', 'jobvite.com', 'icims.com', 'teamtailor.com', 'personio.de',
  'personio.com', 'wellfound.com', 'ycombinator.com',
];

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\d?\./, '');
  } catch {
    return null;
  }
}

function hostMatches(host: string, list: string[]): boolean {
  return list.some((d) => host === d || host.endsWith(`.${d}`));
}

function isSocialOrSearchWall(host: string): boolean {
  return hostMatches(host, UNSCRAPABLE_WALLS);
}

function labelMatchesSlug(label: string, slug: string): number {
  if (!label || !slug) return 0;
  const l = label.replace(/-/g, '');
  if (l === slug) return 3;
  if (slug.length >= 4 && (l.startsWith(slug) || slug.startsWith(l)) && Math.min(l.length, slug.length) >= 4) return 2;
  if (slug.length >= 4 && l.includes(slug)) return 1;
  return 0;
}

const mxCache = (globalThis as unknown as { __internmailMx?: Map<string, { ok: boolean; exp: number }> }).__internmailMx ??
  new Map<string, { ok: boolean; exp: number }>();
(globalThis as unknown as { __internmailMx?: Map<string, { ok: boolean; exp: number }> }).__internmailMx = mxCache;

/** DNS MX validation via Node's resolver. Null MX (RFC 7505) and timeouts count as invalid. */
export async function hasMxRecords(domain: string): Promise<boolean> {
  const key = domain.toLowerCase();
  const cached = mxCache.get(key);
  if (cached && cached.exp > Date.now()) return cached.ok;

  let ok = false;
  try {
    const records = await Promise.race([
      resolveMx(key),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('MX timeout')), MX_TIMEOUT_MS)),
    ]);
    ok = records.some((r) => r.exchange && r.exchange !== '.');
  } catch {
    ok = false;
  }
  mxCache.set(key, { ok, exp: Date.now() + (ok ? 6 : 1) * 60 * 60_000 });
  if (mxCache.size > 5000) {
    const now = Date.now();
    for (const [k, v] of mxCache) if (v.exp <= now) mxCache.delete(k);
  }
  return ok;
}

async function resolveCompanyDomain(
  q: ParsedCompanyQuery,
  hits: SearchHit[],
  snippetEmails: string[],
  instantDomain: string | null,
): Promise<string | null> {
  if (q.domainHint) return q.domainHint;

  // 1. Search-result hosts whose brand label matches the company slug.
  let best: { domain: string; score: number; index: number } | null = null;
  hits.forEach((hit, index) => {
    const host = hostOf(hit.url);
    if (!host || hostMatches(host, NON_COMPANY_HOSTS) || hostMatches(host, ATS_HOSTS)) return;
    const score = labelMatchesSlug(brandLabel(host), q.slug);
    if (score > 0 && (!best || score > best.score || (score === best.score && index < best.index))) {
      best = { domain: registrableDomain(host), score, index };
    }
  });
  if (best) return (best as { domain: string }).domain;

  // 2. Email domains seen in search snippets.
  for (const email of snippetEmails) {
    const domain = email.split('@')[1];
    if (domain && labelMatchesSlug(brandLabel(domain), q.slug) >= 2) return registrableDomain(domain);
  }

  // 3. Instant Answer official website result.
  if (instantDomain && labelMatchesSlug(brandLabel(instantDomain), q.slug) >= 1) {
    return instantDomain;
  }

  // 4. Guess common TLDs, accepting the first with real mail servers.
  if (q.slug.length >= 3) {
    const candidates = ['com', 'io', 'ai', 'co', 'app', 'dev'].map((tld) => `${q.slug}.${tld}`);
    const checks = await Promise.all(candidates.map((d) => hasMxRecords(d)));
    const idx = checks.findIndex(Boolean);
    if (idx >= 0) return candidates[idx];
  }
  return instantDomain;
}

const CAREERS_PATH_RE = /\/(careers?|jobs?|join(-us)?|work-with-us|hiring|open-positions|opportunities|students?|university|internships?)(\/|$|\?|#|\.html?)/i;

function scoreCareersUrl(url: string, domain: string | null, slug: string): number {
  const host = hostOf(url);
  if (!host) return 0;
  const onCompany = domain ? host === domain || host.endsWith(`.${domain}`) : labelMatchesSlug(brandLabel(host), slug) >= 2;
  if (onCompany) {
    if (/^(careers?|jobs)\./.test(host)) return 5;
    if (CAREERS_PATH_RE.test(new URL(url).pathname + '/')) return 4;
    return 0;
  }
  if (hostMatches(host, ATS_HOSTS) && url.toLowerCase().includes(slug.slice(0, Math.max(4, Math.min(slug.length, 8))))) {
    return 3;
  }
  return 0;
}

/* ---------------------------------------------------------------------
   Step 3 - Email extraction, filtering & scoring
   --------------------------------------------------------------------- */

const FILE_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif', 'ico', 'bmp', 'tif', 'tiff', 'css', 'js', 'mjs', 'json', 'map',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp4', 'webm', 'mp3', 'pdf', 'zip', 'gz', 'php', 'html', 'htm',
]);

// Only filter automated/non-deliverable/fake placeholder addresses so real company emails
// (careers, internships, support, press, security, partnerships, team, personal) are all kept.
const JUNK_LOCALS = new Set([
  'noreply', 'no-reply', 'no_reply', 'donotreply', 'do-not-reply', 'do_not_reply', 'mailer-daemon', 'bounce',
  'bounces', 'unsubscribe', 'notifications', 'notification', 'alerts', 'postmaster', 'webmaster', 'hostmaster',
  'sentry', 'abuse', 'dmca', 'example', 'test', 'user', 'username', 'email', 'name', 'yourname', 'firstname',
  'first.last', 'john.doe', 'jane.doe', 'johndoe', 'janedoe', 'placeholder',
]);

const JUNK_DOMAINS = [
  'example.com', 'example.org', 'example.net', 'domain.com', 'email.com', 'yourcompany.com', 'company.com',
  'yourdomain.com', 'sentry.io', 'sentry-next.wixpress.com', 'wixpress.com', 'mysite.com', 'test.com',
];

function cleanEmail(raw: string): string | null {
  let email = raw.trim().toLowerCase();
  let [local, domain] = email.split('@');
  if (!local || !domain) return null;

  local = local.replace(/^(%[0-9a-f]{2})+/i, '').replace(/^u00[0-9a-f]{2}/i, '').replace(/^[._+-]+/, '');
  domain = domain.replace(/\.+$/, '');
  email = `${local}@${domain}`;

  if (local.length < 1 || local.length > 64 || local.endsWith('.') || local.includes('..')) return null;
  if (!isValidDomain(domain)) return null;

  const tld = domain.split('.').pop() ?? '';
  if (FILE_EXTENSIONS.has(tld)) return null;
  if (/@\d+x\./.test(email) || /\.(png|jpe?g|gif|svg|webp)$/i.test(local)) return null;
  if (hostMatches(domain, JUNK_DOMAINS) || domain.includes('sentry')) return null;
  if (/^[a-f0-9]{16,}$/.test(local)) return null;

  const firstToken = local.split(/[._+-]/)[0];
  if (JUNK_LOCALS.has(local) || JUNK_LOCALS.has(firstToken)) return null;
  return email;
}

/** Extracts candidate emails from free text (deobfuscating `[at]` / `(dot)` / HTML entities). */
export function extractEmailsFromText(text: string): string[] {
  const deobfuscated = text
    .replace(/&#64;|&commat;|\\u0040/gi, '@')
    .replace(/&#46;|\\u002e/gi, '.')
    .replace(/\s*[[({]\s*at\s*[\])}]\s*/gi, '@')
    .replace(/\s*[[({]\s*dot\s*[\])}]\s*/gi, '.');
  const matches = deobfuscated.match(EMAIL_REGEX) ?? [];
  const out = new Set<string>();
  for (const m of matches) {
    const clean = cleanEmail(m);
    if (clean) out.add(clean);
  }
  return [...out];
}

function extractFromHtml($: CheerioAPI, rawHtml: string, domain: string | null): { emails: string[]; links: string[] } {
  const mailto: string[] = [];
  const links: string[] = [];
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') ?? '').trim();
    if (/^mailto:/i.test(href)) {
      try {
        const addr = decodeURIComponent(href.slice(7).split('?')[0]);
        mailto.push(...addr.split(/[,;]/));
      } catch {
        return;
      }
    } else if (/^https?:\/\//i.test(href)) {
      links.push(href);
    }
  });

  // Check common email attributes and JSON/hydration script payloads.
  const attrEmails: string[] = [];
  $('[data-email], meta[content*="@"]').each((_, el) => {
    const v = $(el).attr('data-email') ?? $(el).attr('content') ?? '';
    if (v.includes('@')) attrEmails.push(...extractEmailsFromText(v));
  });

  $('style, svg, noscript, iframe').remove();
  const visibleText = `${$('title').text()} ${$('body').text()} ${$('script[type="application/ld+json"]').text()}`;
  const emails = new Set<string>([...extractEmailsFromText(visibleText), ...attrEmails]);

  // Also scan raw HTML (including Next.js/SPA hydration scripts) specifically for `@domain` matches
  // so client-rendered pages still surface their embedded email addresses.
  if (domain) {
    for (const candidate of extractEmailsFromText(rawHtml)) {
      const host = candidate.split('@')[1];
      if (host === domain || host.endsWith(`.${domain}`)) emails.add(candidate);
    }
  }

  for (const m of mailto) {
    const clean = cleanEmail(m);
    if (clean) emails.add(clean);
  }
  return { emails: [...emails], links };
}

/** Priority scoring engine (1-10). */
export function scoreEmail(email: string): { score: number; tag: RoleTag } {
  const local = email.split('@')[0];
  const tokens = local.split(/[._+-]/).filter(Boolean);
  const has = (re: RegExp) => tokens.some((t) => re.test(t)) || re.test(local);

  if (
    has(/^(internships?|interns?|campus|university|universities|students?|graduates?|grads?|earlycareers?)$/) ||
    /internship|campusrecruit|universityrecruit|earlycareer|campushiring/.test(local)
  ) {
    return { score: 10, tag: 'Internship / Campus' };
  }
  if (has(/^(careers?|talent|recruiting|recruitment|recruiters?|hiring|talentacquisition)$/) || /recruit|talent|career/.test(local)) {
    return { score: 9, tag: 'Careers / Talent' };
  }
  if (has(/^(hr|people|jobs?|humanresources|peopleops|peopleteam)$/)) {
    return { score: 8, tag: 'HR / People' };
  }
  if (
    has(
      /^(hello|hi|hey|contact|info|team|office|general|enquiries|inquiries|mail|community|events|founders?|business|press|media|partners?|sales|security|help|feedback)$/,
    )
  ) {
    return { score: 3, tag: 'General' };
  }
  if (/^[a-z]+([._-][a-z]+){0,2}$/.test(local) && local.length <= 32) {
    return { score: 6, tag: 'Direct Contact' };
  }
  return { score: 3, tag: 'General' };
}

const VENDOR_DOMAINS = [
  'sentry.io', 'wixpress.com', 'squarespace.com', 'shopify.com', 'hubspot.com', 'zendesk.com',
  'intercom.io', 'freshdesk.com', 'salesforce.com', 'marketo.com', 'mailchimp.com', 'cloudflare.com',
  'wordpress.org', 'wordpress.com', 'webflow.com', 'typeform.com', 'calendly.com', 'greenhouse.io',
  'lever.co', 'ashbyhq.com', 'myworkdayjobs.com', 'workable.com', 'google.com', 'apple.com',
];

function belongsToCompany(email: string, domain: string | null, slug: string, fromOwnSite = false): boolean {
  const emailDomain = email.split('@')[1] ?? '';
  if (domain && (emailDomain === domain || emailDomain.endsWith(`.${domain}`))) return true;
  if (labelMatchesSlug(brandLabel(emailDomain), slug) >= 2) return true;
  // Keep direct contact emails published on the company's own official site (e.g. a startup's gmail/alias),
  // excluding third-party SaaS vendor domains.
  if (fromOwnSite && !hostMatches(emailDomain, VENDOR_DOMAINS)) return true;
  return false;
}

/** Rewrites Reddit URLs to old.reddit.com for clean server-rendered HTML extraction. */
function toCrawlableUrl(url: string): string {
  try {
    const u = new URL(url);
    if (/^(www\.)?reddit\.com$/i.test(u.hostname)) {
      u.hostname = 'old.reddit.com';
      return u.toString();
    }
    return url;
  } catch {
    return url;
  }
}

/** Fetches sitemap.xml (best-effort) to surface contact/team/about/press/blog/career URLs. */
async function discoverSitemapUrls(domain: string): Promise<string[]> {
  const page = await fetchText(`https://${domain}/sitemap.xml`, {}, 2500);
  if (!page || page.status >= 400 || !page.body) return [];
  const matches = page.body.match(/<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi) ?? [];
  const relevant: string[] = [];
  for (const tag of matches.slice(0, 600)) {
    const url = tag.replace(/<\/?loc>/gi, '').trim();
    if (/\/(contact|about|team|people|leadership|careers?|jobs?|intern|press|media|support|help|legal|privacy|blog)/i.test(url)) {
      relevant.push(url);
      if (relevant.length >= 6) break;
    }
  }
  return relevant;
}

/** Selects up to `limit` diverse URLs across different hosts so one site doesn't crowd out other web sources. */
function selectDiverseUrls(hits: SearchHit[], limit: number): string[] {
  const byHost = new Map<string, string[]>();
  for (const h of hits) {
    const host = hostOf(h.url);
    if (!host || isSocialOrSearchWall(host) || /\.(pdf|docx?|xlsx?|pptx?|zip)$/i.test(h.url)) continue;
    const list = byHost.get(host) ?? [];
    list.push(h.url);
    byHost.set(host, list);
  }
  const picked: string[] = [];
  let round = 0;
  while (picked.length < limit) {
    let added = false;
    for (const urls of byHost.values()) {
      if (urls[round]) {
        picked.push(urls[round]);
        added = true;
        if (picked.length >= limit) break;
      }
    }
    if (!added) break;
    round += 1;
  }
  return picked;
}

/* ---------------------------------------------------------------------
   Orchestrator
   --------------------------------------------------------------------- */

export function buildSearchQueries(q: ParsedCompanyQuery, domain?: string | null): string[] {
  const name = q.display;
  if (domain) {
    // Ordered intentionally: targeted LinkedIn & Reddit searches FIRST, then general web, blogs/repos, and site pages.
    return [
      `site:linkedin.com "@${domain}"`,
      `site:reddit.com "@${domain}"`,
      `"@${domain}"`,
      `(site:github.com OR site:news.ycombinator.com OR site:medium.com OR site:substack.com OR site:dev.to) "@${domain}"`,
      `site:${domain} "@"`,
    ];
  }
  return [
    `site:linkedin.com "${name}" "@"`,
    `site:reddit.com "${name}" "@"`,
    `"${name}" email "@"`,
    `"${name}" (contact OR careers OR internship OR support OR team OR press) "@"`,
  ];
}

export async function discoverCompany(
  q: ParsedCompanyQuery,
  onProgress: ProgressFn = () => {},
  knownDomain: string | null = null,
): Promise<DiscoveryOutcome> {
  // ---- Step 2: Targeted LinkedIn/Reddit + multi-source internet search -----------
  onProgress('search', 'active', 'Searching LinkedIn, Reddit, web & community archives');

  const seededDomain = q.domainHint ?? knownDomain ?? null;
  const [wave1, hints, hnWave1] = await Promise.all([
    webSearch(buildSearchQueries(q, seededDomain)),
    seededDomain ? Promise.resolve({ domain: seededDomain, emails: [] }) : lookupCompanyHints(q.display, q.slug),
    searchHackerNews(seededDomain ?? q.display),
  ]);

  const found = new Map<string, { source: string | null; fromOwnSite: boolean }>();
  const addFound = (email: string, source: string | null, fromOwnSite = false) => {
    const prev = found.get(email);
    if (!prev) found.set(email, { source, fromOwnSite });
    else if (fromOwnSite && !prev.fromOwnSite) found.set(email, { source: prev.source ?? source, fromOwnSite: true });
  };

  const snippetEmails: string[] = [];
  const ingestText = (text: string, url: string) => {
    for (const email of extractEmailsFromText(text)) {
      snippetEmails.push(email);
      addFound(email, url, false);
    }
  };

  for (const item of hints.emails) {
    snippetEmails.push(item.email);
    addFound(item.email, item.url, false);
  }
  for (const hit of [...wave1.hits, ...hnWave1.hits]) ingestText(`${hit.title} ${hit.snippet}`, hit.url);
  for (const entry of hnWave1.texts) ingestText(entry.text, entry.url);

  const domain = seededDomain ?? (await resolveCompanyDomain(q, wave1.hits, snippetEmails, hints.domain));

  // Wave 2: if we resolved the domain after Wave 1, run targeted LinkedIn, Reddit,
  // blogs, repositories, and site-wide `@domain` searches across the internet.
  let allHits = [...wave1.hits, ...hnWave1.hits];
  let engine: SearchEngine = wave1.engine;
  if (domain && !seededDomain) {
    onProgress('search', 'active', `Searching LinkedIn, Reddit & web for @${domain}`);
    const [wave2, hnWave2] = await Promise.all([
      webSearch(buildSearchQueries(q, domain)),
      searchHackerNews(domain),
    ]);
    if (engine === 'none' && wave2.engine !== 'none') engine = wave2.engine;
    for (const hit of [...wave2.hits, ...hnWave2.hits]) ingestText(`${hit.title} ${hit.snippet}`, hit.url);
    for (const entry of hnWave2.texts) ingestText(entry.text, entry.url);
    allHits = dedupeHits([...allHits, ...wave2.hits, ...hnWave2.hits]);
  }

  onProgress(
    'search',
    'done',
    engine === 'none'
      ? `${allHits.length} archive hits (crawling direct domain)`
      : `${allHits.length} sources via ${engine === 'serper' ? 'Serper.dev' : 'DuckDuckGo/Bing'} & HN`,
  );

  // ---- Step 3a: Crawl diverse web sources (Reddit, blogs, directories, company site)
  onProgress('scrape', 'active', domain ? `Crawling web sources, blogs & ${domain}` : 'Crawling discovered pages');

  const externalTargets = selectDiverseUrls(allHits, MAX_EXTERNAL_PAGES);
  const companyPages = domain
    ? [
        `https://${domain}`,
        `https://${domain}/contact`,
        `https://${domain}/contact-us`,
        `https://${domain}/about`,
        `https://${domain}/about-us`,
        `https://${domain}/team`,
        `https://${domain}/careers`,
        `https://${domain}/jobs`,
        `https://${domain}/press`,
        `https://${domain}/support`,
        `https://${domain}/blog`,
      ]
    : [];
  const targetPairs = [...new Set([...externalTargets, ...companyPages])].map((orig) => ({
    orig,
    crawl: toCrawlableUrl(orig),
  }));

  const careersCandidates: { url: string; score: number }[] = [];
  for (const hit of allHits) {
    const score = scoreCareersUrl(hit.url, domain, q.slug);
    if (score > 0) careersCandidates.push({ url: hit.url, score });
  }

  const [pages, sitemapUrls] = await Promise.all([
    Promise.all(targetPairs.map((t) => fetchText(t.crawl))),
    domain ? discoverSitemapUrls(domain) : Promise.resolve([] as string[]),
  ]);
  let pagesScanned = 0;
  const followUpLinks = new Set<string>(sitemapUrls.filter((u) => !targetPairs.some((t) => t.orig === u)));

  pages.forEach((page, i) => {
    if (!page || page.status >= 400 || !page.body) return;
    pagesScanned += 1;
    const origUrl = targetPairs[i].orig;
    const isOwnPage = Boolean(
      domain && (() => {
        const h = hostOf(page.url || origUrl);
        return h === domain || h?.endsWith(`.${domain}`);
      })(),
    );
    const $ = load(page.body);
    const { emails, links } = extractFromHtml($, page.body, domain);
    for (const email of emails) addFound(email, origUrl, isOwnPage);

    const finalUrl = page.url || origUrl;
    if (companyPages.includes(origUrl) && /\/(careers|jobs)$/.test(origUrl)) {
      careersCandidates.push({ url: finalUrl, score: 4.5 });
    }
    for (const link of links.slice(0, 500)) {
      const score = scoreCareersUrl(link, domain, q.slug);
      if (score > 0) careersCandidates.push({ url: link, score: score - 0.5 });

      const linkHost = hostOf(link);
      const onCompany = Boolean(domain && linkHost && (linkHost === domain || linkHost.endsWith(`.${domain}`)));
      if (
        onCompany &&
        !targetPairs.some((t) => t.orig === link) &&
        followUpLinks.size < 8 &&
        /\/(contact|about|team|people|leadership|careers?|jobs?|intern|press|media|support|help|legal|privacy|blog)/i.test(link)
      ) {
        followUpLinks.add(link);
      }
    }
  });

  // Follow up to 8 newly discovered internal links on the company's domain/subdomains.
  if (followUpLinks.size > 0) {
    const subPages = await Promise.all([...followUpLinks].map((url) => fetchText(url, {}, 3000)));
    for (const page of subPages) {
      if (!page || page.status >= 400 || !page.body) continue;
      pagesScanned += 1;
      const $ = load(page.body);
      const { emails } = extractFromHtml($, page.body, domain);
      for (const email of emails) addFound(email, page.url, true);
    }
  }

  onProgress('scrape', 'done', `${pagesScanned} page${pagesScanned === 1 ? '' : 's'} crawled, ${found.size} raw addresses`);

  // ---- Step 3b: Relevance filter + scoring --------------------------------------
  const scored: ScoredEmail[] = [];
  for (const [email, meta] of found) {
    if (!belongsToCompany(email, domain, q.slug, meta.fromOwnSite)) continue;
    const { score, tag } = scoreEmail(email);
    scored.push({ email, role_tag: tag, priority_score: score, source_url: meta.source });
  }

  // ---- Step 3c: DNS MX verification ---------------------------------------------
  onProgress('mx', 'active', scored.length ? `Checking ${new Set(scored.map((e) => e.email.split('@')[1])).size} domain(s)` : undefined);
  const domains = [...new Set(scored.map((e) => e.email.split('@')[1]))];
  const mxResults = new Map<string, boolean>();
  await Promise.all(domains.map(async (d) => mxResults.set(d, await hasMxRecords(d))));
  const verified = scored
    .filter((e) => mxResults.get(e.email.split('@')[1]) === true)
    .sort((a, b) => b.priority_score - a.priority_score || a.email.localeCompare(b.email))
    .slice(0, MAX_EMAILS);
  onProgress('mx', 'done', `${verified.length} MX-verified of ${scored.length}`);

  careersCandidates.sort((a, b) => b.score - a.score);
  const careersUrl = careersCandidates[0]?.url ?? null;

  return { domain, careersUrl: sanitizeUrl(careersUrl), emails: verified, engine, hitsCount: allHits.length, pagesScanned };
}

function sanitizeUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = '';
    return u.toString().slice(0, 500);
  } catch {
    return null;
  }
}
