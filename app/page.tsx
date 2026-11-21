'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppliedTracker } from '@/components/AppliedTracker';
import { EmailResultsTable } from '@/components/EmailResultsTable';
import { GmailComposer } from '@/components/GmailComposer';
import { LandingDashboardPreview } from '@/components/LandingDashboardPreview';
import { Navbar, type DbStats } from '@/components/Navbar';
import { ProfileModal } from '@/components/ProfileModal';
import { SearchConsole, type StepMap } from '@/components/SearchConsole';
import { useToast } from '@/components/Toast';
import { ParticleBackground } from '@/components/ui/particle-background';
import { copyToClipboard } from '@/lib/compose';
import { ensureBrowserClient } from '@/lib/supabase';
import { EMPTY_PROFILE } from '@/lib/templates';
import type {
  EmailRecord,
  SearchResult,
  StreamEvent,
  TrackerEntry,
  TrackerStatus,
  UserProfile,
  VoteResponse,
  VoteType,
} from '@/lib/types';
import { useAuth } from '@/lib/use-auth';
import { useLocalStorage } from '@/lib/use-local-storage';

function freshSteps(): StepMap {
  return {
    cache: { state: 'skipped', detail: 'Live web mode' },
    search: { state: 'active' },
    scrape: { state: 'pending' },
    mx: { state: 'pending' },
    persist: { state: 'pending' },
  };
}

export default function HomePage() {
  const notify = useToast();
  const router = useRouter();

  const [stats, setStats] = useState<DbStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [steps, setSteps] = useState<StepMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [externalQuery, setExternalQuery] = useState<string | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);
  const resumedQueryRef = useRef<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [votingId, setVotingId] = useState<string | null>(null);

  const { user, accessToken, loading: authLoading, signOut } = useAuth();
  const [profile, setProfile, profileHydrated] = useLocalStorage<UserProfile>('internmail:profile:v1', EMPTY_PROFILE);
  const [tracker, setTracker] = useLocalStorage<TrackerEntry[]>('internmail:tracker:v1', []);
  const [myVotes, setMyVotes] = useLocalStorage<Record<string, VoteType[]>>('internmail:votes:v1', {});

  useEffect(() => {
    if (!authLoading && !user) {
      abortRef.current?.abort();
      setResult(null);
      setSteps(null);
      setError(null);
      setSelectedIds(new Set());
    }
  }, [authLoading, user]);

  const getFreshToken = useCallback(async () => {
    const client = await ensureBrowserClient();
    if (!client) return accessToken;
    const { data } = await client.auth.getSession();
    return data.session?.access_token ?? accessToken;
  }, [accessToken]);

  useEffect(() => {
    if (!profileHydrated || !user) return;
    const meta = (user.user_metadata ?? {}) as {
      full_name?: string;
      role?: string;
      skills?: string;
      portfolio_link?: string;
    };
    const nextUserName = meta.full_name?.trim() ?? '';
    const nextRole = meta.role?.trim() ?? '';
    const nextSkills = meta.skills?.trim() ?? '';
    const nextPortfolio = meta.portfolio_link?.trim() ?? '';
    if (!nextUserName && !nextRole && !nextSkills && !nextPortfolio) return;

    setProfile((prev) => {
      const merged = {
        user_name: prev.user_name || nextUserName,
        role: prev.role || nextRole,
        skills: prev.skills || nextSkills,
        portfolio_link: prev.portfolio_link || nextPortfolio,
      };
      if (
        merged.user_name === prev.user_name &&
        merged.role === prev.role &&
        merged.skills === prev.skills &&
        merged.portfolio_link === prev.portfolio_link
      ) {
        return prev;
      }
      return merged;
    });
  }, [profileHydrated, user, setProfile]);

  const [profileOpen, setProfileOpen] = useState(false);
  const [trackerOpen, setTrackerOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const refreshStats = useCallback(async (fresh = false) => {
    try {
      const res = await fetch(fresh ? '/api/stats?fresh=1' : '/api/stats', { cache: 'no-store' });
      if (res.ok) setStats((await res.json()) as DbStats);
    } catch {
      // Keep previous stats if offline.
    }
  }, []);

  useEffect(() => {
    void refreshStats(false);
  }, [refreshStats]);

  // Auto-select all discovered emails on fresh search; on live-refresh update,
  // preserve current toggles and auto-select any newly discovered emails.
  const applyResult = useCallback((data: SearchResult, mergeSelection = false, previousIds?: Set<string>) => {
    setResult(data);
    if (!mergeSelection || !previousIds) {
      setSelectedIds(new Set(data.emails.map((e) => e.id)));
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const e of data.emails) {
        if (!previousIds.has(e.id)) next.add(e.id);
      }
      return next;
    });
  }, []);

  const handleSearch = useCallback(
    async (query: string) => {
      const token = await getFreshToken();
      if (!token) {
        notify(`Please sign in to search for ${query}.`, 'info');
        router.push(`/login?q=${encodeURIComponent(query)}`);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      setSteps(freshSteps());

      try {
        const res = await fetch('/api/search', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ query, stream: true }),
          signal: controller.signal,
        });

        const contentType = res.headers.get('content-type') ?? '';
        if (!res.ok || contentType.includes('application/json')) {
          const json = (await res.json().catch(() => ({}))) as SearchResult & { error?: string };
          if (!res.ok) {
            setError(json.error ?? `Request failed (${res.status}).`);
            setSteps(null);
          } else {
            applyResult(json);
          }
          return;
        }

        if (!res.body) {
          setError('Empty response from search server.');
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let receivedOutcome = false;
        let partialEmailIds: Set<string> | undefined;

        const processLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          let ev: StreamEvent;
          try {
            ev = JSON.parse(trimmed) as StreamEvent;
          } catch {
            return;
          }
          if (ev.type === 'step') {
            setSteps((prev) =>
              prev ? { ...prev, [ev.step]: { state: ev.state, detail: ev.detail } } : prev,
            );
          } else if (ev.type === 'result') {
            receivedOutcome = true;
            if (ev.partial) {
              partialEmailIds = new Set(ev.data.emails.map((e) => e.id));
              applyResult(ev.data, false);
            } else {
              applyResult(ev.data, Boolean(partialEmailIds), partialEmailIds);
              if ((ev.data.newEmailsCount ?? 0) > 0) {
                notify(
                  `Found +${ev.data.newEmailsCount} new email${ev.data.newEmailsCount === 1 ? '' : 's'} and updated the database!`,
                  'success',
                );
              }
              if (ev.data.persisted) {
                void refreshStats(true);
              }
            }
          } else if (ev.type === 'error') {
            receivedOutcome = true;
            setError(ev.message);
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) processLine(line);
        }
        if (buffer) processLine(buffer);

        if (!receivedOutcome) {
          setError('Search stream ended unexpectedly. Please try again.');
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setError('Network error while searching. Check your connection and try again.');
      } finally {
        setLoading(false);
      }
    },
    [applyResult, getFreshToken, refreshStats, notify, router],
  );

  // Automatically continue a pending search after the user returns from /login?q=...
  useEffect(() => {
    if (authLoading || !user || typeof window === 'undefined') return;
    const pending = new URLSearchParams(window.location.search).get('q')?.trim();
    if (!pending || resumedQueryRef.current === pending) return;
    resumedQueryRef.current = pending;
    window.history.replaceState({}, '', '/');
    setExternalQuery(pending);
    void handleSearch(pending);
  }, [authLoading, user, handleSearch]);

  const handleToggle = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleToggleAll = useCallback(
    (checked: boolean, ids?: string[], replace = false) => {
      if (!result) return;
      const targetIds = ids ?? result.emails.map((e) => e.id);
      setSelectedIds((prev) => {
        if (replace) return checked ? new Set(targetIds) : new Set();
        const next = new Set(prev);
        for (const id of targetIds) {
          if (checked) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    },
    [result],
  );

  const handleVote = useCallback(
    async (email: EmailRecord, voteType: VoteType) => {
      const token = await getFreshToken();
      if (!user || !token) {
        notify('Please sign in to vote on email accuracy.', 'error');
        return;
      }
      setVotingId(email.id);
      try {
        const res = await fetch('/api/vote', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ emailId: email.id, voteType }),
        });
        const json = (await res.json().catch(() => ({}))) as Partial<VoteResponse> & { error?: string };
        if (!res.ok) {
          notify(json.error ?? 'Could not record vote.', 'error');
          return;
        }
        setMyVotes((prev) => ({
          ...prev,
          [email.id]: [...new Set([...(prev[email.id] ?? []), voteType])],
        }));
        setResult((prev) => {
          if (!prev) return prev;
          const emails = prev.emails
            .map((e) =>
              e.id === email.id
                ? {
                    ...e,
                    upvotes: json.upvotes ?? e.upvotes,
                    bounce_reports: json.bounce_reports ?? e.bounce_reports,
                  }
                : e,
            )
            .filter((e) => !(e.id === email.id && json.is_active === false));
          return { ...prev, emails };
        });
        if (json.is_active === false) {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            next.delete(email.id);
            return next;
          });
          notify('Address deactivated after 3 bounce reports.', 'info');
        } else {
          notify(voteType === 'upvote' ? 'Thanks for confirming this email works!' : 'Bounce report recorded.', 'success');
        }
      } catch {
        notify('Network error while recording vote.', 'error');
      } finally {
        setVotingId(null);
      }
    },
    [getFreshToken, notify, setMyVotes, user],
  );

  const handleCopy = useCallback(
    async (text: string, label: string) => {
      const ok = await copyToClipboard(text);
      notify(ok ? label : 'Could not copy to clipboard.', ok ? 'success' : 'error');
    },
    [notify],
  );

  const selectedEmails = useMemo(() => {
    if (!result) return [];
    return result.emails.filter((e) => selectedIds.has(e.id));
  }, [result, selectedIds]);

  const profileComplete = Boolean(profile.user_name && profile.role && profile.skills);

  const handleSentLog = useCallback(
    (entry: {
      company: string;
      domain: string | null;
      to: string;
      bcc: string[];
      subject: string;
      template: string;
    }) => {
      const now = new Date().toISOString();
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setTracker((prev) => [{ ...entry, id, status: 'Drafted', createdAt: now, updatedAt: now }, ...prev]);
    },
    [setTracker],
  );

  const handleUpdateTrackerStatus = useCallback(
    (id: string, status: TrackerStatus) => {
      setTracker((prev) =>
        prev.map((item) => (item.id === id ? { ...item, status, updatedAt: new Date().toISOString() } : item)),
      );
    },
    [setTracker],
  );

  const handleDeleteTracker = useCallback(
    (id: string) => {
      setTracker((prev) => prev.filter((item) => item.id !== id));
    },
    [setTracker],
  );

  const isLandingMode = !result && !loading && !steps;

  return (
    <div className={`relative flex min-h-screen flex-col ${isLandingMode ? 'bg-deep' : 'bg-canvas'}`}>
      {isLandingMode && <ParticleBackground theme="dark" />}
      <Navbar
        stats={stats}
        trackerCount={tracker.length}
        profileComplete={profileComplete}
        user={user}
        authLoading={authLoading}
        dark={isLandingMode}
        onLogoClick={() => {
          abortRef.current?.abort();
          setLoading(false);
          setResult(null);
          setSteps(null);
          setError(null);
        }}
        onSignOut={() => {
          void signOut().then(() => notify('Signed out.', 'info'));
        }}
        onOpenProfile={() => setProfileOpen(true)}
        onOpenTracker={() => setTrackerOpen(true)}
      />

      <main className={`relative z-10 mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 ${isLandingMode ? 'pb-0' : 'pb-16'}`}>
        <SearchConsole
          onSearch={handleSearch}
          loading={loading}
          steps={steps}
          error={error}
          compact={Boolean(result)}
          darkHero={isLandingMode}
          isLoggedIn={Boolean(user)}
          focusSignal={focusSignal}
          canAutocomplete={false}
          externalQuery={externalQuery}
        />

        {result ? (
          <div className="mt-6 grid items-start gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7">
              <EmailResultsTable
                result={result}
                selected={selectedIds}
                onToggle={handleToggle}
                onToggleAll={handleToggleAll}
                onVote={handleVote}
                votes={myVotes}
                votingId={votingId}
                onCopy={handleCopy}
              />
            </div>
            <div className="min-w-0 lg:sticky lg:top-20 lg:col-span-5">
              <GmailComposer
                companyName={result.company.name}
                domain={result.company.domain}
                selectedEmails={selectedEmails}
                totalCompanyEmails={result.emails.length}
                onSelectAllEmails={() => handleToggleAll(true, undefined, true)}
                onClearEmails={() => handleToggleAll(false, undefined, true)}
                onUnselectEmail={handleToggle}
                profile={profile}
                onOpenProfile={() => setProfileOpen(true)}
                onSentLog={handleSentLog}
                onNotify={notify}
              />
            </div>
          </div>
        ) : isLandingMode ? (
          <LandingDashboardPreview
            stats={stats}
            onFocusSearch={() => {
              window.scrollTo({ top: 0, behavior: 'smooth' });
              setFocusSignal((n) => n + 1);
            }}
            onQuickSearch={(company) => {
              setExternalQuery(company);
              void handleSearch(company);
            }}
          />
        ) : null}
      </main>

      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        profile={profile}
        onSave={(next) => {
          setProfile(next);
          if (user) {
            void ensureBrowserClient().then((client) =>
              client?.auth.updateUser({
                data: {
                  full_name: next.user_name,
                  role: next.role,
                  skills: next.skills,
                  portfolio_link: next.portfolio_link,
                },
              }),
            );
          }
          notify(user ? 'Profile defaults saved and synced to your account.' : 'Profile defaults saved locally.', 'success');
        }}
      />

      <AppliedTracker
        open={trackerOpen}
        onClose={() => setTrackerOpen(false)}
        entries={tracker}
        onUpdateStatus={handleUpdateTrackerStatus}
        onDelete={handleDeleteTracker}
        onClearAll={() => {
          setTracker([]);
          notify('Application history cleared.', 'info');
        }}
        onSearchCompany={(company) => void handleSearch(company)}
      />
    </div>
  );
}
