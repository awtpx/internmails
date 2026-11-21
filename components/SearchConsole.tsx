'use client';

import {
  ArrowRight,
  Building2,
  CircleCheck,
  CircleDashed,
  CornerDownLeft,
  LoaderCircle,
  Search,
  TriangleAlert,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { getBrowserClient } from '@/lib/supabase';
import type { DiscoveryStep, StepState } from '@/lib/types';
import VaporizeTextCycle, { Tag } from '@/components/ui/vapour-text-effect';

export interface StepStatus {
  state: StepState;
  detail?: string;
}

export type StepMap = Record<DiscoveryStep, StepStatus>;

export const STEP_ORDER: { key: DiscoveryStep; label: string }[] = [
  { key: 'cache', label: 'Checking Supabase cache...' },
  { key: 'search', label: 'Querying web search & archives...' },
  { key: 'scrape', label: 'Crawling web sources & pages...' },
  { key: 'mx', label: 'Verifying MX DNS records...' },
  { key: 'persist', label: 'Saving to crowdsourced cache...' },
];

const QUICK_PICKS = ['Stripe', 'Vercel', 'Linear', 'Supabase', 'Cloudflare', 'Figma', 'Notion', 'Datadog'];

const HERO_TEXTS = [
  'Give your internship search',
  'the inbox access it deserves',
  'Discover every company email',
];
const HERO_FONT = {
  fontFamily: "'Space Grotesk', 'DM Sans', sans-serif",
  fontSize: '52px',
  fontWeight: 600,
};
const HERO_ANIMATION = {
  vaporizeDuration: 1.8,
  fadeInDuration: 0.9,
  waitDuration: 1.8,
};

interface Suggestion {
  id: string;
  name: string;
  domain: string | null;
  emailCount: number;
}

export function SearchConsole({
  onSearch,
  loading,
  steps,
  error,
  compact,
  darkHero = false,
  isLoggedIn = false,
  focusSignal = 0,
  canAutocomplete = true,
  externalQuery,
}: {
  onSearch: (query: string) => void;
  loading: boolean;
  steps: StepMap | null;
  error: string | null;
  compact: boolean;
  darkHero?: boolean;
  isLoggedIn?: boolean;
  focusSignal?: number;
  canAutocomplete?: boolean;
  externalQuery?: string | null;
}) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (focusSignal > 0) {
      inputRef.current?.focus();
    }
  }, [focusSignal]);

  useEffect(() => {
    if (externalQuery) {
      setQuery(externalQuery);
    }
  }, [externalQuery]);

  // Instant Supabase autocomplete (anon client, RLS-protected, trigram index).
  useEffect(() => {
    if (!canAutocomplete) {
      setSuggestions([]);
      return;
    }
    const client = getBrowserClient();
    const term = query.trim().toLowerCase().replace(/[%_,()]/g, '');
    if (!client || term.length < 1) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const { data, error: err } = await client
        .from('companies')
        .select('id, name, domain, company_emails(count)')
        .or(`normalized_name.ilike.%${term}%,domain.ilike.%${term}%`)
        .order('name')
        .limit(6);
      if (cancelled || err || !data) return;
      setSuggestions(
        data.map((row) => ({
          id: row.id,
          name: row.name,
          domain: row.domain,
          emailCount: (row.company_emails as unknown as { count: number }[] | null)?.[0]?.count ?? 0,
        })),
      );
      setActive(-1);
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query, canAutocomplete]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const submit = (value: string) => {
    const v = value.trim();
    if (loading) return;
    if (v.length < 2) {
      inputRef.current?.focus();
      return;
    }
    setQuery(v);
    setOpen(false);
    inputRef.current?.blur();
    onSearch(v);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && suggestions.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp' && suggestions.length) {
      e.preventDefault();
      setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      submit(open && active >= 0 && suggestions[active] ? suggestions[active].name : query);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const showDropdown = open && suggestions.length > 0 && query.trim().length > 0;

  return (
    <section className={compact ? 'pt-5' : 'pb-4 pt-10 sm:pt-14'}>
      {!compact && (
        <div className="mx-auto mb-7 max-w-3xl text-center">
          <Link
            href={isLoggedIn ? '#company-search-input' : '/signup'}
            onClick={(e) => {
              if (isLoggedIn) {
                e.preventDefault();
                inputRef.current?.focus();
              }
            }}
            className={`mb-5 inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-medium transition-colors ${
              darkHero
                ? 'border-glass-divider bg-dark-surface/90 text-on-dark-muted hover:border-glass-line hover:text-surface'
                : 'border-line bg-surface text-console hover:border-primary-focus hover:text-primary'
            }`}
          >
            <span>Live LinkedIn, Reddit &amp; web email discovery</span>
            <span className={darkHero ? 'text-surface' : 'text-primary'}>
              {isLoggedIn ? 'Search now' : 'Get started'} &rarr;
            </span>
          </Link>
          <div className="mx-auto h-16 w-full sm:h-20">
            <VaporizeTextCycle
              texts={HERO_TEXTS}
              font={HERO_FONT}
              color={darkHero ? 'rgb(255, 255, 255)' : 'rgb(18, 19, 23)'}
              spread={4}
              density={6}
              animation={HERO_ANIMATION}
              direction="left-to-right"
              alignment="center"
              tag={Tag.H1}
            />
          </div>
          <p
            className={`mx-auto mt-2 max-w-xl text-[15px] leading-6 ${
              darkHero ? 'text-on-dark-muted' : 'text-muted'
            }`}
          >
            Discover verified internship, careers, and direct contact emails across the internet, then launch a
            personalised Gmail draft in one click.
          </p>
        </div>
      )}

      <div ref={wrapperRef} className={`relative mx-auto ${compact ? 'max-w-none' : 'max-w-xl'}`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(query);
          }}
          className={`group flex items-center gap-2 rounded-xl border p-1.5 pl-4 transition-[border-color,box-shadow] ${
            darkHero
              ? 'border-glass-line bg-dark-surface/95 shadow-modal focus-within:border-surface/60'
              : 'border-input-line bg-surface shadow-card focus-within:border-primary focus-within:shadow-focus'
          }`}
        >
          <Search
            className={`size-[18px] shrink-0 ${
              darkHero
                ? 'text-on-dark-muted group-focus-within:text-surface'
                : 'text-placeholder group-focus-within:text-primary'
            }`}
          />
          <input
            id="company-search-input"
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder="Search a company or domain, e.g. Stripe or linear.app"
            className={`h-10 min-w-0 flex-1 bg-transparent text-[15px] outline-none ${
              darkHero ? 'text-surface placeholder:text-on-dark-muted' : 'text-ink'
            }`}
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            maxLength={80}
          />
          {!darkHero && (
            <kbd className="hidden items-center gap-1 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] text-muted sm:inline-flex">
              <CornerDownLeft className="size-3" /> Enter
            </kbd>
          )}
          <button
            type="submit"
            disabled={loading}
            className={`btn h-10 px-5 font-semibold ${
              darkHero
                ? 'rounded-lg border-0 bg-surface text-ink shadow-card hover:bg-on-dark'
                : 'btn-primary'
            }`}
          >
            {loading ? <LoaderCircle className="size-4 animate-spin" /> : null}
            <span>{loading ? 'Discovering' : darkHero ? 'Get started' : 'Discover'}</span>
            {!loading && !darkHero && <ArrowRight className="size-4" />}
          </button>
        </form>

        {showDropdown && (
          <ul
            id={listId}
            role="listbox"
            className="absolute inset-x-0 top-[calc(100%+6px)] z-30 animate-pop-in overflow-hidden rounded-lg border border-dropdown-line bg-popover py-1 shadow-popover"
          >
            <li className="px-3.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">In shared cache</li>
            {suggestions.map((s, i) => (
              <li
                key={s.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  submit(s.name);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center gap-3 px-3.5 py-2 text-sm ${i === active ? 'bg-primary-tint' : ''}`}
              >
                <span className="flex size-7 items-center justify-center rounded-md border border-line bg-panel">
                  <Building2 className="size-3.5 text-muted" />
                </span>
                <span className="font-medium text-ink">{s.name}</span>
                {s.domain && <span className="font-mono text-xs text-muted">{s.domain}</span>}
                <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success">
                  {s.emailCount} email{s.emailCount === 1 ? '' : 's'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!compact && (
        <div className="mx-auto mt-4 flex max-w-2xl flex-wrap items-center justify-center gap-2">
          <span className={`text-xs ${darkHero ? 'text-on-dark-muted' : 'text-muted'}`}>Popular:</span>
          {QUICK_PICKS.map((name) => (
            <button
              key={name}
              type="button"
              disabled={loading}
              onClick={() => submit(name)}
              className={`rounded-full border px-3 py-1 text-[13px] transition-colors disabled:opacity-50 ${
                darkHero
                  ? 'border-glass-divider bg-dark-surface/85 text-on-dark-muted hover:border-glass-line hover:text-surface'
                  : 'border-line bg-surface text-console hover:border-primary-focus hover:bg-primary-tint hover:text-primary'
              }`}
            >
              {name}
            </button>
          ))}
        </div>
      )}

      {steps && <DiscoverySteps steps={steps} compact={compact} />}

      {error && (
        <div
          role="alert"
          className={`mt-4 flex items-start gap-2.5 rounded-lg border border-strong-line bg-surface px-4 py-3 text-sm text-strong ${compact ? '' : 'mx-auto max-w-2xl'}`}
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-strong" />
          <span>{error}</span>
        </div>
      )}
    </section>
  );
}

function DiscoverySteps({ steps, compact }: { steps: StepMap; compact: boolean }) {
  const visibleSteps = STEP_ORDER.filter((s) => s.key !== 'cache');
  return (
    <ol
      className={`mt-4 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4 ${compact ? '' : 'mx-auto max-w-4xl'}`}
      aria-label="Discovery progress"
    >
      {visibleSteps.map(({ key, label }, i) => {
        const s = steps[key];
        const Icon =
          s.state === 'active' ? LoaderCircle : s.state === 'done' ? CircleCheck : CircleDashed;
        return (
          <li
            key={key}
            className={`flex items-start gap-2.5 bg-surface px-3.5 py-2.5 ${s.state === 'pending' || s.state === 'skipped' ? 'opacity-60' : ''}`}
          >
            <Icon
              className={`mt-px size-4 shrink-0 ${
                s.state === 'active'
                  ? 'animate-spin text-primary'
                  : s.state === 'done'
                    ? 'text-success'
                    : 'text-neutral-icon'
              }`}
            />
            <div className="min-w-0">
              <p className={`text-[12.5px] font-medium leading-5 ${s.state === 'active' ? 'text-primary' : 'text-ink'}`}>
                <span className="mr-1 font-mono text-[11px] text-muted">{i + 1}.</span>
                {label}
              </p>
              <p className="truncate text-[11.5px] leading-4 text-muted" title={s.detail}>
                {s.state === 'skipped' ? (s.detail ?? 'Skipped') : (s.detail ?? (s.state === 'pending' ? 'Waiting' : '\u00a0'))}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
