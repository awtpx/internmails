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
  onSignOut,
  onOpenProfile,
  onOpenTracker,
}: {
  stats: DbStats | null;
  trackerCount: number;
  profileComplete: boolean;
  user: User | null;
  authLoading: boolean;
  onSignOut: () => void;
  onOpenProfile: () => void;
  onOpenTracker: () => void;
}) {
  const displayName =
    (user?.user_metadata as { full_name?: string } | undefined)?.full_name || user?.email || '';
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-glass backdrop-blur-md backdrop-saturate-150">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-3 px-4 sm:px-6">
        <a href="/" className="flex items-center gap-2.5" aria-label="InternMail home">
          <Logo />
          <span className="font-display text-[17px] font-semibold tracking-tight text-ink">
            Intern<span className="text-primary">Mail</span>
          </span>
          <span className="hidden rounded border border-line bg-panel px-1.5 py-px font-mono text-[10.5px] font-medium uppercase tracking-wider text-muted md:inline">
            Console
          </span>
        </a>

        <div className="ml-2 hidden items-center lg:flex">
          {stats === null ? (
            <span className="h-7 w-64 animate-pulse rounded-full bg-hover-tint" />
          ) : stats.configured ? (
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs text-console">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-40" />
                <span className="relative inline-flex size-2 rounded-full bg-success" />
              </span>
              <Database className="size-3.5 text-muted" />
              <span>
                <strong className="font-semibold text-ink">{fmt(stats.companies)}</strong> Companies Cached
              </span>
              <span className="text-input-line">&bull;</span>
              <span>
                <strong className="font-semibold text-ink">{fmt(stats.verifiedEmails)}</strong> Verified Emails
              </span>
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1 text-xs text-muted"
              title="Add Supabase keys to .env.local to enable the shared cache"
            >
              <Database className="size-3.5" />
              Shared cache offline - live discovery only
            </span>
          )}
        </div>

        <nav className="ml-auto flex items-center gap-1.5">
          {user && (
            <>
              <button type="button" onClick={onOpenTracker} className="btn btn-ghost px-2.5 sm:px-3">
                <ClipboardList className="size-4" />
                <span className="hidden sm:inline">Applications</span>
                {trackerCount > 0 && (
                  <span className="rounded-full bg-primary-tint px-1.5 text-[11px] font-semibold leading-[18px] text-primary">
                    {trackerCount}
                  </span>
                )}
              </button>
              <button type="button" onClick={onOpenProfile} className="btn btn-secondary relative px-2.5 sm:px-3">
                <UserRound className="size-4" />
                <span className="hidden sm:inline">My Profile Defaults</span>
                {!profileComplete && (
                  <span
                    className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-surface bg-primary"
                    aria-label="Profile incomplete"
                  />
                )}
              </button>
            </>
          )}
          {!authLoading &&
            (user ? (
              <div className="ml-1 flex items-center gap-1.5 border-l border-line pl-2">
                <span
                  className="hidden max-w-[140px] truncate text-xs font-medium text-ink md:inline"
                  title={user.email ?? displayName}
                >
                  {displayName}
                </span>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="btn btn-ghost px-2.5 text-xs"
                  title="Sign out"
                >
                  <LogOut className="size-3.5" />
                  <span className="hidden sm:inline">Sign out</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <Link href="/login" className="btn btn-ghost px-2.5 text-xs sm:px-3">
                  <LogIn className="size-3.5" />
                  <span>Log in</span>
                </Link>
                <Link href="/signup" className="btn btn-primary px-2.5 text-xs sm:px-3">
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
