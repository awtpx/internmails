'use client';

import {
  Briefcase,
  Building2,
  ClipboardList,
  Database,
  LayoutDashboard,
  Mail,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { DbStats } from './Navbar';

const SAMPLE_PIPELINE = [
  { company: 'Stripe', email: 'university@stripe.com', tag: 'Internship', score: '10/10' },
  { company: 'Vercel', email: 'careers@vercel.com', tag: 'Job & Careers', score: '9/10' },
  { company: 'Cloudflare', email: 'recruiting@cloudflare.com', tag: 'Job & Careers', score: '9/10' },
  { company: 'Linear', email: 'hello@linear.app', tag: 'Other Emails', score: '3/10' },
];

export function LandingDashboardPreview({
  stats,
  onFocusSearch,
  onQuickSearch,
}: {
  stats: DbStats | null;
  onFocusSearch: () => void;
  onQuickSearch: (company: string) => void;
}) {
  const companiesLabel = stats?.configured ? String(stats.companies) : '2,847';
  const emailsLabel = stats?.configured ? String(stats.verifiedEmails) : '14,320';

  return (
    <div className="relative mx-auto mt-10 max-w-5xl">
      {/* Ambient horizon glow behind the preview card using root.css blue tokens */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 inset-x-10 h-44 rounded-full blur-3xl"
        style={{
          background:
            'radial-gradient(ellipse 70% 60% at 50% 65%, color-mix(in srgb, var(--color-41) 34%, transparent), color-mix(in srgb, var(--color-10) 16%, transparent) 55%, transparent 80%)',
        }}
      />

      <div className="relative overflow-hidden rounded-t-2xl border border-b-0 border-glass-line bg-dark-surface shadow-modal">
        <div className="grid md:grid-cols-[210px_1fr]">
          {/* Left preview sidebar */}
          <aside className="hidden border-r border-glass-divider bg-deep/90 p-4 md:flex md:flex-col">
            <div className="mb-5 flex items-center gap-2 px-1">
              <span className="flex size-6 items-center justify-center rounded-md bg-primary text-surface">
                <Mail className="size-3.5" />
              </span>
              <span className="font-display text-xs font-semibold tracking-tight text-surface">
                InternMail Studio
              </span>
            </div>

            <button
              type="button"
              onClick={onFocusSearch}
              className="mb-3 flex items-center gap-2 rounded-md border border-glass-divider bg-dark-surface px-2.5 py-1.5 text-left text-xs font-medium text-surface"
            >
              <LayoutDashboard className="size-3.5 text-accent" />
              <span>Dashboard</span>
            </button>

            <ul className="space-y-1 text-xs text-on-dark-muted">
              <li className="flex items-center gap-2 rounded-md px-2.5 py-1.5 hover:bg-glass-divider/40">
                <Database className="size-3.5" />
                <span>All Emails</span>
              </li>
              <li className="flex items-center gap-2 rounded-md px-2.5 py-1.5 hover:bg-glass-divider/40">
                <Sparkles className="size-3.5" />
                <span>Internship</span>
              </li>
              <li className="flex items-center gap-2 rounded-md px-2.5 py-1.5 hover:bg-glass-divider/40">
                <Briefcase className="size-3.5" />
                <span>Job &amp; Careers</span>
              </li>
              <li className="flex items-center gap-2 rounded-md px-2.5 py-1.5 hover:bg-glass-divider/40">
                <Send className="size-3.5" />
                <span>Gmail Composer</span>
              </li>
              <li className="flex items-center gap-2 rounded-md px-2.5 py-1.5 hover:bg-glass-divider/40">
                <ClipboardList className="size-3.5" />
                <span>Applications</span>
              </li>
            </ul>
          </aside>

          {/* Main preview body */}
          <div className="bg-dark-surface p-4 sm:p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-surface sm:text-base">Dashboard</h2>
                <p className="text-[11.5px] text-on-dark-muted">
                  Live LinkedIn, Reddit &amp; web email discovery across every company source.
                </p>
              </div>
              <button
                type="button"
                onClick={onFocusSearch}
                className="flex items-center gap-2 rounded-md border border-glass-divider bg-deep px-3 py-1.5 text-xs text-on-dark-muted transition-colors hover:border-glass-line hover:text-surface"
              >
                <Search className="size-3.5" />
                <span>Search any company...</span>
              </button>
            </div>

            {/* 4 KPI tiles */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile
                label="Companies Indexed"
                value={companiesLabel}
                delta="Live web crawl"
                tone="text-success"
                icon={<Building2 className="size-3.5 text-on-dark-muted" />}
              />
              <StatTile
                label="Verified Emails"
                value={emailsLabel}
                delta="MX DNS checked"
                tone="text-success"
                icon={<Mail className="size-3.5 text-success" />}
              />
              <StatTile
                label="Sources Scanned"
                value="5+ Engines"
                delta="LinkedIn, Reddit, Web"
                tone="text-accent"
                icon={<ShieldCheck className="size-3.5 text-accent" />}
              />
              <StatTile
                label="Gmail One-Click"
                value="100% Free"
                delta="All emails in To:"
                tone="text-on-dark"
                icon={<Send className="size-3.5 text-surface" />}
              />
            </div>

            {/* 2 Bottom preview cards */}
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-glass-divider bg-deep/75 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-surface">Discovery Coverage</span>
                  <span className="rounded border border-glass-divider bg-dark-surface px-2 py-0.5 font-mono text-[10.5px] text-on-dark-muted">
                    3 Categories
                  </span>
                </div>
                <svg viewBox="0 0 320 96" className="h-24 w-full" aria-hidden="true">
                  <defs>
                    <linearGradient id="preview-area" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-41)" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="var(--color-41)" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0 78 C40 72, 65 56, 105 60 C145 64, 170 36, 215 40 C255 44, 285 20, 320 14 L320 96 L0 96 Z"
                    fill="url(#preview-area)"
                  />
                  <path
                    d="M0 78 C40 72, 65 56, 105 60 C145 64, 170 36, 215 40 C255 44, 285 20, 320 14"
                    fill="none"
                    stroke="var(--color-41)"
                    strokeWidth="2"
                  />
                  <circle cx="105" cy="60" r="3" fill="var(--color-3)" />
                  <circle cx="215" cy="40" r="3" fill="var(--color-3)" />
                  <circle cx="320" cy="14" r="3" fill="var(--color-22)" />
                </svg>
                <div className="mt-2 flex items-center justify-between text-[11px] text-on-dark-muted">
                  <span>All Emails</span>
                  <span>Internship</span>
                  <span>Job &amp; Careers</span>
                  <span>Other Emails</span>
                </div>
              </div>

              <div className="rounded-xl border border-glass-divider bg-deep/75 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-surface">Outreach Pipeline</span>
                  <span className="text-[11px] text-accent">Click a company to run</span>
                </div>
                <div className="space-y-2">
                  {SAMPLE_PIPELINE.map((item) => (
                    <button
                      key={item.email}
                      type="button"
                      onClick={() => onQuickSearch(item.company)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-glass-divider bg-dark-surface/80 px-3 py-1.5 text-left transition-colors hover:border-glass-line hover:bg-charcoal/70"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[11.5px] font-medium text-surface">{item.email}</p>
                        <p className="text-[10.5px] text-on-dark-muted">
                          {item.company} &middot; {item.tag}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-success/15 px-2 py-0.5 font-mono text-[10.5px] font-medium text-success">
                        MX OK &bull; {item.score}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatTile({
  label,
  value,
  delta,
  tone,
  icon,
}: {
  label: string;
  value: string;
  delta: string;
  tone: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-glass-divider bg-deep/80 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-on-dark-muted">{label}</span>
        <span className="flex size-6 items-center justify-center rounded-md border border-glass-divider bg-dark-surface">
          {icon}
        </span>
      </div>
      <p className="mt-2 font-display text-lg font-semibold tracking-tight text-surface">{value}</p>
      <p className={`mt-0.5 text-[10.5px] ${tone}`}>{delta}</p>
    </div>
  );
}
