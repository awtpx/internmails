'use client';

import {
  Briefcase,
  Check,
  Copy,
  Database,
  ExternalLink,
  Flag,
  Globe,
  Info,
  ShieldCheck,
  ThumbsUp,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { EmailRecord, SearchResult, VoteType } from '@/lib/types';

type EmailCategory = 'all' | 'internship' | 'careers' | 'other';
type SortKey = 'priority' | 'upvotes' | 'alpha';

const CATEGORY_TABS: { key: EmailCategory; label: string }[] = [
  { key: 'all', label: 'All Emails' },
  { key: 'internship', label: 'Internship' },
  { key: 'careers', label: 'Job & Careers' },
  { key: 'other', label: 'Other Emails' },
];

function categorizeEmail(e: EmailRecord): Exclude<EmailCategory, 'all'> {
  if (e.role_tag === 'Internship / Campus') return 'internship';
  if (e.role_tag === 'Careers / Talent' || e.role_tag === 'HR / People') return 'careers';
  return 'other';
}

const TAG_STYLES: Record<string, string> = {
  'Internship / Campus': 'bg-success/10 text-success border-success/20',
  'Careers / Talent': 'bg-primary-tint text-primary border-primary-focus',
  'HR / People': 'bg-chip text-console border-divider-2',
  'Direct Contact': 'bg-badge text-ink border-line',
  General: 'bg-panel text-muted border-line',
};

function PriorityBadge({ score }: { score: number }) {
  const tone =
    score >= 10 ? 'text-success' : score >= 8 ? 'text-primary' : score >= 6 ? 'text-console' : 'text-muted';
  const bar = score >= 10 ? 'bg-success' : score >= 8 ? 'bg-primary' : score >= 6 ? 'bg-console' : 'bg-input-line';
  return (
    <span className="inline-flex items-center gap-2" title={`Priority ${score} of 10`}>
      <span className="relative h-1.5 w-10 overflow-hidden rounded-full bg-line">
        <span className={`absolute inset-y-0 left-0 rounded-full ${bar}`} style={{ width: `${score * 10}%` }} />
      </span>
      <span className={`font-mono text-xs font-semibold tabular-nums ${tone}`}>{score}/10</span>
    </span>
  );
}

function SourceBadge({ source }: { source: SearchResult['source'] }) {
  return source === 'database_cache' ? (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-success/25 bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success">
      <Database className="size-3" /> Instant Cache
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-focus bg-primary-tint px-2.5 py-0.5 text-xs font-medium text-primary">
      <Zap className="size-3" /> Live Web Discovery
    </span>
  );
}

function hostLabel(url: string | null): string {
  if (!url) return '';
  if (url.startsWith('seed://')) return 'Seed data';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function EmailResultsTable({
  result,
  selected,
  onToggle,
  onToggleAll,
  onVote,
  votes,
  votingId,
  onCopy,
}: {
  result: SearchResult;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onToggleAll: (checked: boolean, ids?: string[], replace?: boolean) => void;
  onVote: (email: EmailRecord, type: VoteType) => void;
  votes: Record<string, VoteType[]>;
  votingId: string | null;
  onCopy: (text: string, label: string) => void;
}) {
  const { company, emails, source, engine, durationMs, persisted, notice } = result;
  const [activeTab, setActiveTab] = useState<EmailCategory>('all');
  const [sortBy, setSortBy] = useState<SortKey>('priority');

  useEffect(() => {
    setActiveTab('all');
  }, [company.normalized_name]);

  const counts = useMemo(() => {
    const map: Record<EmailCategory, number> = { all: emails.length, internship: 0, careers: 0, other: 0 };
    for (const e of emails) map[categorizeEmail(e)] += 1;
    return map;
  }, [emails]);

  const visibleEmails = useMemo(() => {
    const filtered = activeTab === 'all' ? emails : emails.filter((e) => categorizeEmail(e) === activeTab);
    return [...filtered].sort((a, b) => {
      if (sortBy === 'upvotes') {
        return b.upvotes - a.upvotes || b.priority_score - a.priority_score || a.email.localeCompare(b.email);
      }
      if (sortBy === 'alpha') {
        return a.email.localeCompare(b.email);
      }
      return b.priority_score - a.priority_score || b.upvotes - a.upvotes || a.email.localeCompare(b.email);
    });
  }, [emails, activeTab, sortBy]);

  const visibleIds = useMemo(() => visibleEmails.map((e) => e.id), [visibleEmails]);
  const allVisibleSelected = visibleEmails.length > 0 && visibleEmails.every((e) => selected.has(e.id));
  const someVisibleSelected = visibleEmails.some((e) => selected.has(e.id));

  return (
    <div className="card overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold tracking-tight text-ink">{company.name}</h2>
            <SourceBadge source={source} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            {company.domain && (
              <a
                href={`https://${company.domain}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-console hover:text-primary"
              >
                <Globe className="size-3.5" />
                {company.domain}
              </a>
            )}
            <span>
              {emails.length} verified email{emails.length === 1 ? '' : 's'} found
            </span>
            <span className="font-mono">
              {durationMs < 1000 ? `${durationMs}ms` : `${(durationMs / 1000).toFixed(1)}s`}
              {engine !== 'cache' && engine !== 'none' && ` via ${engine === 'serper' ? 'Serper.dev' : 'Web Search & HN'}`}
            </span>
            {company.last_scraped_at && source === 'database_cache' && (
              <span>Indexed {new Date(company.last_scraped_at).toLocaleDateString()}</span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {company.careers_url && (
            <a href={company.careers_url} target="_blank" rel="noopener noreferrer" className="btn btn-secondary text-[13px]">
              <Briefcase className="size-4" /> Careers portal <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex items-start gap-2 border-b border-line bg-panel px-5 py-2.5 text-[13px] text-console">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" />
          {notice}
        </div>
      )}

      {emails.length === 0 ? (
        <CareersFallback careersUrl={company.careers_url} companyName={company.name} domain={company.domain} />
      ) : (
        <>
          {/* Category tabs + sort + one-click select/drop controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel/60 px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Email categories">
              {CATEGORY_TABS.map((tab) => {
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.key)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-primary bg-primary-tint text-primary'
                        : 'border-line bg-surface text-console hover:bg-panel'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] opacity-80">{counts[tab.key]}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-muted">
                <span>Sort:</span>
                <select
                  aria-label="Sort emails"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="rounded-md border border-input-line bg-surface px-2 py-1 text-xs font-medium text-ink outline-none focus:border-primary"
                >
                  <option value="priority">Priority</option>
                  <option value="upvotes">Most Upvoted</option>
                  <option value="alpha">Email A–Z</option>
                </select>
              </label>

              {visibleEmails.length > 0 && (
                <>
                  {activeTab !== 'all' ? (
                    <button
                      type="button"
                      onClick={() => onToggleAll(true, visibleIds, true)}
                      className="btn btn-primary h-7 px-2.5 text-xs"
                      title="Replace To: field with only emails from this category"
                    >
                      Use Only {CATEGORY_TABS.find((t) => t.key === activeTab)?.label} ({visibleEmails.length})
                    </button>
                  ) : (
                    !allVisibleSelected && (
                      <button
                        type="button"
                        onClick={() => onToggleAll(true, visibleIds, true)}
                        className="btn btn-primary h-7 px-2.5 text-xs"
                      >
                        Select All ({visibleEmails.length})
                      </button>
                    )
                  )}
                  {someVisibleSelected && (
                    <button
                      type="button"
                      onClick={() => onToggleAll(false, visibleIds, false)}
                      className="btn btn-secondary h-7 px-2.5 text-xs"
                      title="Remove all emails in this view from To:"
                    >
                      Drop All
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {visibleEmails.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-medium text-ink">
                No emails found in {CATEGORY_TABS.find((t) => t.key === activeTab)?.label}.
              </p>
              <p className="mt-1 text-xs text-muted">
                Try the <strong>All Emails</strong> tab to view and select the other {emails.length} discovered address
                {emails.length === 1 ? '' : 'es'}.
              </p>
              <button type="button" onClick={() => setActiveTab('all')} className="btn btn-secondary mt-3 text-xs">
                Show All Emails ({emails.length})
              </button>
            </div>
          ) : (
            <div className="scrollbar-thin overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-panel text-[11.5px] font-medium uppercase tracking-wider text-muted">
                    <th className="w-10 py-2.5 pl-5 pr-2">
                      <input
                        type="checkbox"
                        aria-label="Select all visible emails"
                        checked={allVisibleSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = someVisibleSelected && !allVisibleSelected;
                        }}
                        onChange={(e) => onToggleAll(e.target.checked, visibleIds, false)}
                        className="size-4 accent-primary"
                      />
                    </th>
                    <th className="px-2 py-2.5">Email</th>
                    <th className="px-2 py-2.5">Category / Role</th>
                    <th className="px-2 py-2.5">Priority</th>
                    <th className="px-2 py-2.5">MX</th>
                    <th className="px-2 py-2.5 pr-5 text-right">Community</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEmails.map((e) => {
                    const isSelected = selected.has(e.id);
                    const myVotes = votes[e.id] ?? [];
                    const canVote = persisted && !e.id.startsWith('tmp-');
                    return (
                      <tr
                        key={e.id}
                        onClick={() => onToggle(e.id)}
                        className={`group cursor-pointer border-b border-line transition-colors last:border-b-0 ${
                          isSelected ? 'bg-primary-tint/60' : 'hover:bg-row-hover'
                        }`}
                      >
                        <td className="py-3 pl-5 pr-2" onClick={(ev) => ev.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${e.email}`}
                            checked={isSelected}
                            onChange={() => onToggle(e.id)}
                            className="size-4 accent-primary"
                          />
                        </td>
                        <td className="px-2 py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[13px] font-medium text-ink">{e.email}</span>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                onCopy(e.email, 'Email copied');
                              }}
                              className="icon-btn size-6 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                              aria-label={`Copy ${e.email}`}
                            >
                              <Copy className="size-3.5" />
                            </button>
                          </div>
                          {e.source_url && (
                            <span className="mt-0.5 block text-[11.5px] text-muted">
                              {e.source_url.startsWith('http') ? (
                                <a
                                  href={e.source_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(ev) => ev.stopPropagation()}
                                  className="inline-flex items-center gap-1 hover:text-primary"
                                >
                                  Found on {hostLabel(e.source_url)} <ExternalLink className="size-3" />
                                </a>
                              ) : (
                                hostLabel(e.source_url)
                              )}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-3">
                          <span
                            className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px] font-medium ${
                              TAG_STYLES[e.role_tag] ?? TAG_STYLES.General
                            }`}
                          >
                            {e.role_tag}
                          </span>
                        </td>
                        <td className="px-2 py-3">
                          <PriorityBadge score={e.priority_score} />
                        </td>
                        <td className="px-2 py-3">
                          {e.verified_mx ? (
                            <span
                              className="inline-flex items-center gap-1 font-mono text-[11.5px] font-medium text-success"
                              title="Domain has valid MX mail servers"
                            >
                              <ShieldCheck className="size-4" /> MX OK
                            </span>
                          ) : (
                            <span className="font-mono text-[11.5px] text-muted">Unverified</span>
                          )}
                        </td>
                        <td className="px-2 py-3 pr-5" onClick={(ev) => ev.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              disabled={!canVote || myVotes.includes('upvote') || votingId === e.id}
                              onClick={() => onVote(e, 'upvote')}
                              className={`inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs transition-colors disabled:cursor-not-allowed ${
                                myVotes.includes('upvote')
                                  ? 'border-success/30 bg-success/10 text-success'
                                  : 'border-line text-console hover:border-success/30 hover:bg-success/10 hover:text-success disabled:opacity-50'
                              }`}
                              title={canVote ? 'This email worked for me' : 'Voting needs the shared cache'}
                              aria-label={`Upvote ${e.email}`}
                            >
                              {myVotes.includes('upvote') ? <Check className="size-3.5" /> : <ThumbsUp className="size-3.5" />}
                              <span className="font-mono tabular-nums">{e.upvotes}</span>
                            </button>
                            <button
                              type="button"
                              disabled={!canVote || myVotes.includes('bounce') || votingId === e.id}
                              onClick={() => onVote(e, 'bounce')}
                              className={`inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs transition-colors disabled:cursor-not-allowed ${
                                myVotes.includes('bounce')
                                  ? 'border-strong-line bg-hover-tint text-strong'
                                  : 'border-line text-muted hover:border-strong-line hover:bg-hover-tint hover:text-strong disabled:opacity-50'
                              }`}
                              title="Report a bounce (3 reports deactivate the address)"
                              aria-label={`Report bounce for ${e.email}`}
                            >
                              <Flag className="size-3.5" />
                              <span className="hidden font-mono tabular-nums sm:inline">{e.bounce_reports}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {emails.length > 0 && company.careers_url && (
        <div className="flex items-center justify-between gap-3 border-t border-line bg-panel px-5 py-2.5 text-xs text-muted">
          <span>Tip: apply via the official portal too, then send a follow-up email.</span>
          <a href={company.careers_url} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
            Open portal
          </a>
        </div>
      )}
    </div>
  );
}

function CareersFallback({ careersUrl, companyName, domain }: { careersUrl: string | null; companyName: string; domain: string | null }) {
  const searchUrl = `https://duckduckgo.com/?q=${encodeURIComponent(`${companyName} email "@"`)}`;
  return (
    <div className="px-5 py-10 text-center">
      <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-line bg-panel">
        <Briefcase className="size-5 text-primary" />
      </div>
      <h3 className="mt-4 font-display text-base font-semibold text-ink">No public emails found yet</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-muted">
        {companyName} may route outreach exclusively through an applicant tracking portal or block automated crawlers.
        Apply through their careers page or add any contact email directly in the composer.
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {careersUrl ? (
          <a href={careersUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
            Apply via Official Careers Portal <ExternalLink className="size-4" />
          </a>
        ) : (
          <a href={searchUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
            Search the web manually <ExternalLink className="size-4" />
          </a>
        )}
        {domain && (
          <a href={`https://${domain}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
            Visit {domain}
          </a>
        )}
      </div>
    </div>
  );
}
