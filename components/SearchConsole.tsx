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
import { useEffect, useId, useRef, useState } from 'react';
import { getBrowserClient } from '@/lib/supabase';
import type { DiscoveryStep, StepState } from '@/lib/types';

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
  canAutocomplete = true,
  externalQuery,
}: {
  onSearch: (query: string) => void;
  loading: boolean;
  steps: StepMap | null;
  error: string | null;
  compact: boolean;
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
    if (v.length < 2 || loading) return;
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
    <section className={compact ? 'pt-5' : 'pb-4 pt-12 sm:pt-20'}>
      {!compact && (
        <div className="mx-auto mb-7 max-w-2xl text-center">
          <span className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-console">
            <span className="size-1.5 rounded-full bg-success" />
            Free forever &middot; Crowdsourced &middot; MX-verified
          </span>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-[40px] sm:leading-[48px]">
            Find the right inbox for your internship pitch
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-[15px] leading-6 text-muted">
            Search any company to surface public careers, campus and HR emails, verified against live DNS
            records, then launch a personalised Gmail draft in one click.
          </p>
        </div>
      )}

      <div ref={wrapperRef} className={`relative mx-auto ${compact ? 'max-w-none' : 'max-w-2xl'}`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(query);
          }}
          className="group flex items-center gap-2 rounded-lg border border-input-line bg-surface p-1.5 pl-3.5 shadow-card transition-[border-color,box-shadow] focus-within:border-primary focus-within:shadow-focus"
        >
          <Search className="size-[18px] shrink-0 text-placeholder group-focus-within:text-primary" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder="Search a company or domain, e.g. Stripe or linear.app"
            className="h-9 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none"
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            maxLength={80}
          />
          <kbd className="hidden items-center gap-1 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] text-muted sm:inline-flex">
            <CornerDownLeft className="size-3" /> Enter
          </kbd>
          <button type="submit" disabled={loading || query.trim().length < 2} className="btn btn-primary h-9">
            {loading ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
            <span className="hidden sm:inline">{loading ? 'Discovering' : 'Discover'}</span>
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
          <span className="text-xs text-muted">Popular:</span>
          {QUICK_PICKS.map((name) => (
            <button
              key={name}
              type="button"
              disabled={loading}
              onClick={() => submit(name)}
              className="rounded-full border border-line bg-surface px-3 py-1 text-[13px] text-console transition-colors hover:border-primary-focus hover:bg-primary-tint hover:text-primary disabled:opacity-50"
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
