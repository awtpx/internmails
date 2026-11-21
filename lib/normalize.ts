/** Query + domain normalization helpers (pure, safe on client and server). */

const MULTI_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'ltd.uk', 'plc.uk',
  'com.au', 'net.au', 'org.au', 'edu.au',
  'co.in', 'net.in', 'org.in', 'firm.in', 'gen.in', 'ind.in',
  'co.jp', 'ne.jp', 'or.jp', 'co.kr', 'or.kr',
  'com.br', 'com.mx', 'com.ar', 'com.co', 'com.sg', 'com.my', 'com.hk', 'com.tw', 'com.cn', 'com.tr', 'com.pk', 'com.ng', 'com.eg',
  'co.nz', 'co.za', 'co.il', 'co.id', 'co.th', 'com.ph', 'com.vn',
]);

const COMPANY_SUFFIXES = /\b(inc|incorporated|llc|ltd|limited|corp|corporation|gmbh|plc|pvt)\b\.?/g;

const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export function isValidDomain(value: string): boolean {
  return value.length <= 253 && DOMAIN_RE.test(value);
}

/** Lowercases and strips protocol, `www.`, port, path, query from a URL or host. */
export function hostFromInput(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^www\d?\./, '')
    .split(/[/?#:]/)[0]
    .replace(/\.$/, '');
}

/** Best-effort registrable domain (eTLD+1) without shipping the full public suffix list. */
export function registrableDomain(host: string): string {
  const clean = host.toLowerCase().replace(/^www\d?\./, '').replace(/\.$/, '');
  const parts = clean.split('.');
  if (parts.length <= 2) return clean;
  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_PART_SUFFIXES.has(lastTwo)) return parts.slice(-3).join('.');
  return lastTwo;
}

/** The brand label of a domain, e.g. `careers.stripe.com` -> `stripe`. */
export function brandLabel(host: string): string {
  return registrableDomain(host).split('.')[0] ?? '';
}

export function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export interface ParsedCompanyQuery {
  /** Human-friendly display name ("Stripe"). */
  display: string;
  /** Cache key stored in `companies.normalized_name` ("stripe"). */
  normalized: string;
  /** Alphanumeric-only slug used to match domains ("stripe"). */
  slug: string;
  /** Present when the user typed a domain or URL ("stripe.com"). */
  domainHint: string | null;
}

export type ParseResult = { ok: true; value: ParsedCompanyQuery } | { ok: false; error: string };

export function parseCompanyQuery(raw: unknown): ParseResult {
  if (typeof raw !== 'string') return { ok: false, error: 'Query must be a string.' };
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (trimmed.length < 2) return { ok: false, error: 'Enter at least 2 characters.' };
  if (trimmed.length > 80) return { ok: false, error: 'Query is too long (max 80 characters).' };
  if (!/[a-z0-9]/i.test(trimmed)) return { ok: false, error: 'Query must contain letters or numbers.' };

  const host = hostFromInput(trimmed);
  if (!trimmed.includes(' ') && host.includes('.') && isValidDomain(host)) {
    const label = brandLabel(host);
    const normalized = label.replace(/[^a-z0-9-]/g, '');
    if (normalized.length >= 2) {
      return {
        ok: true,
        value: {
          display: titleCase(label.replace(/-/g, ' ')),
          normalized,
          slug: slugify(normalized),
          domainHint: registrableDomain(host),
        },
      };
    }
  }

  const normalized = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9&+.\- ]/g, ' ')
    .replace(COMPANY_SUFFIXES, ' ')
    .replace(/[.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const slug = slugify(normalized);
  if (slug.length < 2) return { ok: false, error: 'Enter a company name, e.g. "Stripe" or "stripe.com".' };

  const hasUpper = /[A-Z]/.test(trimmed);
  const displayBase = trimmed.replace(/[,.]?\s+(inc|llc|ltd|corp|corporation|gmbh|plc)\.?$/i, '');
  return {
    ok: true,
    value: {
      display: hasUpper ? displayBase : titleCase(displayBase),
      normalized,
      slug,
      domainHint: null,
    },
  };
}
