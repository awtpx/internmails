'use client';

import type { User } from '@supabase/supabase-js';
import { ClipboardList, Database, LogIn, LogOut, UserPlus, UserRound } from 'lucide-react';
import Link from 'next/link';
import { Logo } from './Logo';

export interface DbStats {
  configured: boolean;
  companies: number;
  verifiedEmails: number;
}

const fmt = (n: number) => new Intl.NumberFormat('en-US', { notation: n > 9999 ? 'compact' : 'standard' }).format(n);

export function Navbar({
  stats,
  trackerCount,
  profileComplete,
  user,
  authLoading,
  dark = false,
  onLogoClick,
  onSignOut,
  onOpenProfile,
  onOpenTracker,
}: {
  stats: DbStats | null;
  trackerCount: number;
  profileComplete: boolean;
  user: User | null;
  authLoading: boolean;
  dark?: boolean;
  onLogoClick?: () => void;
  onSignOut: () => void;
  onOpenProfile: () => void;
  onOpenTracker: () => void;
}) {
  const displayName =
    (user?.user_metadata as { full_name?: string } | undefined)?.full_name || user?.email || '';
  return (
    <header
      className={`sticky top-0 z-40 border-b backdrop-blur-md backdrop-saturate-150 ${
        dark ? 'border-glass-divider bg-deep/85 text-surface' : 'border-line bg-glass'
      }`}
    >
      <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-3 px-4 sm:px-6">
        <a
          href="/"
          onClick={(e) => {
            if (onLogoClick) {
              e.preventDefault();
              onLogoClick();
            }
          }}
          className="flex items-center gap-2.5"
          aria-label="InternMail home"
        >
          <Logo />
          <span className={`font-display text-[17px] font-semibold tracking-tight ${dark ? 'text-surface' : 'text-ink'}`}>
            Intern<span className={dark ? 'text-accent' : 'text-primary'}>Mail</span>
          </span>
          <span
            className={`hidden rounded border px-1.5 py-px font-mono text-[10.5px] font-medium uppercase tracking-wider md:inline ${
              dark ? 'border-glass-divider bg-dark-surface text-on-dark-muted' : 'border-line bg-panel text-muted'
            }`}
          >
            Console
          </span>
        </a>

        <div className="ml-2 hidden items-center lg:flex">
          {stats === null ? (
            <span className={`h-7 w-64 animate-pulse rounded-full ${dark ? 'bg-glass-divider' : 'bg-hover-tint'}`} />
          ) : stats.configured ? (
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${
                dark
                  ? 'border-glass-divider bg-dark-surface text-on-dark-muted'
                  : 'border-line bg-surface text-console'
              }`}
            >
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-40" />
                <span className="relative inline-flex size-2 rounded-full bg-success" />
              </span>
              <Database className={`size-3.5 ${dark ? 'text-on-dark-muted' : 'text-muted'}`} />
              <span>
                <strong className={`font-semibold ${dark ? 'text-surface' : 'text-ink'}`}>{fmt(stats.companies)}</strong>{' '}
                Companies Cached
              </span>
              <span className={dark ? 'text-glass-line' : 'text-input-line'}>&bull;</span>
              <span>
                <strong className={`font-semibold ${dark ? 'text-surface' : 'text-ink'}`}>
                  {fmt(stats.verifiedEmails)}
                </strong>{' '}
                Verified Emails
              </span>
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${
                dark
                  ? 'border-glass-divider bg-dark-surface text-on-dark-muted'
                  : 'border-line bg-panel text-muted'
              }`}
              title="Add Supabase keys to .env.local to enable the shared cache"
            >
              <Database className="size-3.5" />
              Live web discovery ready
            </span>
          )}
        </div>

        <nav className="ml-auto flex items-center gap-1.5">
          {user && (
            <>
              <button
                type="button"
                onClick={onOpenTracker}
                className={`btn px-2.5 sm:px-3 ${
                  dark ? 'text-on-dark hover:bg-glass-divider' : 'btn-ghost'
                }`}
              >
                <ClipboardList className="size-4" />
                <span className="hidden sm:inline">Applications</span>
                {trackerCount > 0 && (
                  <span className="rounded-full bg-primary-tint px-1.5 text-[11px] font-semibold leading-[18px] text-primary">
                    {trackerCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={onOpenProfile}
                className={`btn relative px-2.5 sm:px-3 ${
                  dark
                    ? 'border border-glass-line bg-dark-surface text-surface hover:bg-charcoal'
                    : 'btn-secondary'
                }`}
              >
                <UserRound className="size-4" />
                <span className="hidden sm:inline">My Profile Defaults</span>
                {!profileComplete && (
                  <span
                    className={`absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 bg-primary ${
                      dark ? 'border-deep' : 'border-surface'
                    }`}
                    aria-label="Profile incomplete"
                  />
                )}
              </button>
            </>
          )}
          {!authLoading &&
            (user ? (
              <div
                className={`ml-1 flex items-center gap-1.5 border-l pl-2 ${
                  dark ? 'border-glass-divider' : 'border-line'
                }`}
              >
                <span
                  className={`hidden max-w-[140px] truncate text-xs font-medium md:inline ${
                    dark ? 'text-surface' : 'text-ink'
                  }`}
                  title={user.email ?? displayName}
                >
                  {displayName}
                </span>
                <button
                  type="button"
                  onClick={onSignOut}
                  className={`btn px-2.5 text-xs ${
                    dark ? 'text-on-dark-muted hover:bg-glass-divider hover:text-surface' : 'btn-ghost'
                  }`}
                  title="Sign out"
                >
                  <LogOut className="size-3.5" />
                  <span className="hidden sm:inline">Sign out</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <Link
                  href="/login"
                  className={`btn px-2.5 text-xs sm:px-3 ${
                    dark ? 'text-on-dark hover:bg-glass-divider hover:text-surface' : 'btn-ghost'
                  }`}
                >
                  <LogIn className="size-3.5" />
                  <span>Log in</span>
                </Link>
                <Link
                  href="/signup"
                  className={`btn px-3 text-xs ${
                    dark ? 'bg-surface text-ink hover:bg-on-dark' : 'btn-primary'
                  }`}
                >
                  <UserPlus className="size-3.5" />
                  <span className="hidden sm:inline">Sign up</span>
                </Link>
              </div>
            ))}
        </nav>
      </div>
    </header>
  );
}
