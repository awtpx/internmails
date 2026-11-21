import 'server-only';
import type { TypedSupabaseClient } from './supabase';
import type { CompanyRecord, EmailRecord, RoleTag } from './types';
import type { ScoredEmail } from './discovery';

const ROLE_TAGS: RoleTag[] = ['Internship / Campus', 'Careers / Talent', 'HR / People', 'Direct Contact', 'General'];

function asRoleTag(value: string): RoleTag {
  return (ROLE_TAGS as string[]).includes(value) ? (value as RoleTag) : 'General';
}

type EmailRow = {
  id: string;
  email: string;
  role_tag: string;
  priority_score: number;
  source_url: string | null;
  verified_mx: boolean;
  upvotes: number;
  bounce_reports: number;
};

export function sortEmails<T extends { priority_score: number; upvotes: number; email: string }>(emails: T[]): T[] {
  return [...emails].sort(
    (a, b) => b.priority_score - a.priority_score || b.upvotes - a.upvotes || a.email.localeCompare(b.email),
  );
}

function toEmailRecord(row: EmailRow): EmailRecord {
  return { ...row, role_tag: asRoleTag(row.role_tag) };
}

export interface CachedCompany {
  company: CompanyRecord;
  emails: EmailRecord[];
}

/** Step 1 - cache lookup by normalized name (and by domain when the user typed one). */
export async function getCachedCompany(
  client: TypedSupabaseClient,
  normalized: string,
  domainHint: string | null,
): Promise<CachedCompany | null> {
  const select =
    'id, name, normalized_name, domain, careers_url, last_scraped_at, company_emails(id, email, role_tag, priority_score, source_url, verified_mx, upvotes, bounce_reports, is_active)';

  let query = client.from('companies').select(select).eq('company_emails.is_active', true).limit(1);
  query = domainHint ? query.or(`normalized_name.eq.${normalized},domain.eq.${domainHint}`) : query.eq('normalized_name', normalized);

  const { data, error } = await query;
  if (error) throw new Error(`Cache lookup failed: ${error.message}`);
  const row = data?.[0];
  if (!row) return null;

  const { company_emails, ...company } = row;
  const emails = sortEmails((company_emails ?? []).map(({ is_active: _ignored, ...e }) => toEmailRecord(e)));
  return { company, emails };
}

/** Step 4 - crowdsourced persistence via the service role (bypasses RLS). */
export async function persistDiscovery(
  client: TypedSupabaseClient,
  input: {
    name: string;
    normalized: string;
    domain: string | null;
    careersUrl: string | null;
    emails: ScoredEmail[];
    existing: CompanyRecord | null;
  },
): Promise<CachedCompany> {
  const row: {
    name: string;
    normalized_name: string;
    last_scraped_at: string;
    domain?: string;
    careers_url?: string;
  } = {
    name: input.existing?.name ?? input.name,
    normalized_name: input.existing?.normalized_name ?? input.normalized,
    last_scraped_at: new Date().toISOString(),
  };
  if (input.domain) row.domain = input.domain;
  if (input.careersUrl) row.careers_url = input.careersUrl;

  const { data: company, error } = await client
    .from('companies')
    .upsert(row, { onConflict: 'normalized_name' })
    .select('id, name, normalized_name, domain, careers_url, last_scraped_at')
    .single();
  if (error || !company) throw new Error(`Company upsert failed: ${error?.message ?? 'no row returned'}`);

  if (input.emails.length > 0) {
    // upvotes / bounce_reports / is_active are intentionally omitted so
    // re-scrapes never reset community signals.
    const { error: emailError } = await client.from('company_emails').upsert(
      input.emails.map((e) => ({
        company_id: company.id,
        email: e.email,
        role_tag: e.role_tag,
        priority_score: e.priority_score,
        source_url: e.source_url,
        verified_mx: true,
      })),
      { onConflict: 'email' },
    );
    if (emailError) throw new Error(`Email upsert failed: ${emailError.message}`);
  }

  const { data: emails, error: readError } = await client
    .from('company_emails')
    .select('id, email, role_tag, priority_score, source_url, verified_mx, upvotes, bounce_reports')
    .eq('company_id', company.id)
    .eq('is_active', true)
    .order('priority_score', { ascending: false })
    .limit(200);
  if (readError) throw new Error(`Email read-back failed: ${readError.message}`);

  return { company, emails: sortEmails((emails ?? []).map(toEmailRecord)) };
}
