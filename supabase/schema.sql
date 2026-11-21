-- =====================================================================
-- InternMail - Supabase schema (PostgreSQL 15+)
-- Run this whole file once in Supabase Dashboard -> SQL Editor -> Run.
-- It is idempotent: re-running it is safe.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Extensions
-- ---------------------------------------------------------------------
create extension if not exists pg_trgm;   -- trigram similarity for fast autocomplete
create extension if not exists pgcrypto;  -- gen_random_uuid() (built in on PG13+, kept for safety)

-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------
create table if not exists public.companies (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(name) between 1 and 120),
  normalized_name  text not null unique check (normalized_name = lower(normalized_name)),
  domain           text check (domain is null or domain = lower(domain)),
  careers_url      text check (careers_url is null or careers_url ~* '^https?://'),
  last_scraped_at  timestamptz,
  created_at       timestamptz not null default now()
);

create table if not exists public.company_emails (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies (id) on delete cascade,
  email           text not null unique check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'),
  role_tag        text not null default 'General'
                  check (role_tag in ('Internship / Campus', 'Careers / Talent', 'HR / People', 'Direct Contact', 'General')),
  priority_score  smallint not null default 3 check (priority_score between 1 and 10),
  source_url      text,
  verified_mx     boolean not null default false,
  upvotes         integer not null default 0 check (upvotes >= 0),
  bounce_reports  integer not null default 0 check (bounce_reports >= 0),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------
-- Trigram GIN index: powers `ilike '%query%'` autocomplete in ~1ms.
create index if not exists companies_normalized_name_trgm_idx
  on public.companies using gin (normalized_name gin_trgm_ops);

-- Full-text GIN index on display name (for `textSearch` / websearch queries).
create index if not exists companies_name_fts_idx
  on public.companies using gin (to_tsvector('simple', name));

create index if not exists companies_domain_idx
  on public.companies (domain);

-- Cache-hit read path: active emails for a company ordered by priority.
create index if not exists company_emails_company_priority_idx
  on public.company_emails (company_id, priority_score desc, upvotes desc)
  where is_active;

-- ---------------------------------------------------------------------
-- 3. Auto-deactivate emails after 3 bounce reports
-- ---------------------------------------------------------------------
create or replace function public.company_emails_enforce_bounce_limit()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.bounce_reports >= 3 then
    new.is_active := false;
  end if;
  return new;
end;
$$;

drop trigger if exists company_emails_bounce_limit on public.company_emails;
create trigger company_emails_bounce_limit
  before insert or update of bounce_reports on public.company_emails
  for each row execute function public.company_emails_enforce_bounce_limit();

-- ---------------------------------------------------------------------
-- 4. Row Level Security
-- ---------------------------------------------------------------------
alter table public.companies       enable row level security;
alter table public.company_emails  enable row level security;

-- Public read access (anon + signed-in users).
drop policy if exists "companies_public_read" on public.companies;
create policy "companies_public_read"
  on public.companies
  for select
  to anon, authenticated
  using (true);

drop policy if exists "company_emails_public_read_active" on public.company_emails;
create policy "company_emails_public_read_active"
  on public.company_emails
  for select
  to anon, authenticated
  using (is_active = true);

-- No INSERT / UPDATE / DELETE policies exist for anon/authenticated, so RLS
-- denies those writes. Only `service_role` (which bypasses RLS and is used
-- exclusively inside Next.js route handlers) can write. Defense in depth:
revoke insert, update, delete, truncate on public.companies      from anon, authenticated;
revoke insert, update, delete, truncate on public.company_emails from anon, authenticated;
grant  select on public.companies      to anon, authenticated;
grant  select on public.company_emails to anon, authenticated;
grant  all    on public.companies      to service_role;
grant  all    on public.company_emails to service_role;

-- ---------------------------------------------------------------------
-- 5. Safe voting RPC
--    The only write path available to the public. It can increment exactly
--    one counter on one active row - nothing else.
-- ---------------------------------------------------------------------
drop function if exists public.increment_email_vote(uuid, text);

create function public.increment_email_vote(email_id uuid, vote_type text)
returns table (id uuid, upvotes integer, bounce_reports integer, is_active boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if vote_type is null or vote_type not in ('upvote', 'bounce') then
    raise exception 'vote_type must be ''upvote'' or ''bounce''' using errcode = '22023';
  end if;

  if vote_type = 'upvote' then
    return query
      update public.company_emails ce
         set upvotes = ce.upvotes + 1
       where ce.id = email_id
         and ce.is_active = true
      returning ce.id, ce.upvotes, ce.bounce_reports, ce.is_active;
  else
    -- The bounce-limit trigger flips is_active to false at >= 3 reports.
    return query
      update public.company_emails ce
         set bounce_reports = ce.bounce_reports + 1
       where ce.id = email_id
         and ce.is_active = true
      returning ce.id, ce.upvotes, ce.bounce_reports, ce.is_active;
  end if;
end;
$$;

revoke all on function public.increment_email_vote(uuid, text) from public;
grant execute on function public.increment_email_vote(uuid, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. Seed data (5 companies) so the first local boot shows cache hits.
--    NOTE: seed addresses are illustrative sample data for testing the UI.
--    They are marked with source_url = 'seed://sample-data'. The bounce
--    reporting flow will deactivate any that stop working, or delete them:
--      delete from public.company_emails where source_url = 'seed://sample-data';
-- ---------------------------------------------------------------------
insert into public.companies (name, normalized_name, domain, careers_url, last_scraped_at)
values
  ('Vercel',     'vercel',     'vercel.com',     'https://vercel.com/careers',          now()),
  ('Stripe',     'stripe',     'stripe.com',     'https://stripe.com/jobs',             now()),
  ('Linear',     'linear',     'linear.app',     'https://linear.app/careers',          now()),
  ('Supabase',   'supabase',   'supabase.com',   'https://supabase.com/careers',        now()),
  ('Cloudflare', 'cloudflare', 'cloudflare.com', 'https://www.cloudflare.com/careers/', now())
on conflict (normalized_name) do nothing;

insert into public.company_emails (company_id, email, role_tag, priority_score, source_url, verified_mx)
select c.id, v.email, v.role_tag, v.priority_score, 'seed://sample-data', true
from (
  values
    ('vercel',     'careers@vercel.com',         'Careers / Talent',    9),
    ('vercel',     'recruiting@vercel.com',      'Careers / Talent',    9),
    ('stripe',     'university@stripe.com',      'Internship / Campus', 10),
    ('stripe',     'jobs@stripe.com',            'HR / People',         8),
    ('linear',     'careers@linear.app',         'Careers / Talent',    9),
    ('linear',     'hello@linear.app',           'General',             3),
    ('supabase',   'careers@supabase.com',       'Careers / Talent',    9),
    ('supabase',   'hello@supabase.com',         'General',             3),
    ('cloudflare', 'university@cloudflare.com',  'Internship / Campus', 10),
    ('cloudflare', 'recruiting@cloudflare.com',  'Careers / Talent',    9)
) as v (normalized_name, email, role_tag, priority_score)
join public.companies c on c.normalized_name = v.normalized_name
on conflict (email) do nothing;
