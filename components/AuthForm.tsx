'use client';

import {
  ArrowLeft,
  CircleCheck,
  Eye,
  EyeOff,
  LoaderCircle,
  Lock,
  LogIn,
  Mail,
  TriangleAlert,
  UserPlus,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ensureBrowserClient, getAuthSiteUrl, isSupabaseConfigured } from '@/lib/supabase';
import type { UserProfile } from '@/lib/types';
import { Logo } from './Logo';
import { useToast } from './Toast';

type Mode = 'login' | 'signup';

function syncProfileToLocalStorage(incoming: Partial<UserProfile>, overwrite = false) {
  if (typeof window === 'undefined') return;
  try {
    const key = 'internmail:profile:v1';
    const existing = JSON.parse(window.localStorage.getItem(key) ?? '{}') as Partial<UserProfile>;
    const pick = (nextVal?: string, prevVal?: string) => {
      const n = nextVal?.trim() ?? '';
      const p = prevVal?.trim() ?? '';
      if (overwrite && n) return n;
      return p || n;
    };
    window.localStorage.setItem(
      key,
      JSON.stringify({
        user_name: pick(incoming.user_name, existing.user_name),
        role: pick(incoming.role, existing.role),
        skills: pick(incoming.skills, existing.skills),
        portfolio_link: pick(incoming.portfolio_link, existing.portfolio_link),
      }),
    );
  } catch {
    // ignore storage errors
  }
}

export function AuthForm({ mode, embedded = false }: { mode: Mode; embedded?: boolean }) {
  const router = useRouter();
  const notify = useToast();

  const [fullName, setFullName] = useState('');
  const [targetRole, setTargetRole] = useState('');
  const [skills, setSkills] = useState('');
  const [portfolioLink, setPortfolioLink] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [pendingQuery, setPendingQuery] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(isSupabaseConfigured);
  const [checkingConfig, setCheckingConfig] = useState(!isSupabaseConfigured);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const q = new URLSearchParams(window.location.search).get('q')?.trim();
    if (q) setPendingQuery(q);
  }, []);

  const nextUrl = pendingQuery ? `/?q=${encodeURIComponent(pendingQuery)}` : '/';
  const querySuffix = pendingQuery ? `?q=${encodeURIComponent(pendingQuery)}` : '';

  // Initialize Supabase client (supporting runtime Vercel env vars via /api/config)
  // and handle email-link redirects (SIGNED_IN / PASSWORD_RECOVERY).
  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | undefined;

    void ensureBrowserClient().then((client) => {
      if (!mounted) return;
      setAuthReady(Boolean(client));
      setCheckingConfig(false);
      if (!client || embedded) return;

      // Support Supabase email links using ?token_hash=...&type=signup|recovery|email
      const searchParams = new URLSearchParams(window.location.search);
      const tokenHash = searchParams.get('token_hash');
      const otpType = searchParams.get('type') as 'signup' | 'recovery' | 'email' | 'invite' | null;
      if (tokenHash && otpType) {
        void client.auth.verifyOtp({ token_hash: tokenHash, type: otpType }).then(({ error: otpErr }) => {
          if (!mounted) return;
          if (otpErr) {
            setError(otpErr.message);
            return;
          }
          if (otpType === 'recovery') {
            setRecoveryMode(true);
            setInfo('Email verified. Enter a new password for your account.');
          } else {
            notify('Email verified! Welcome to InternMail.', 'success');
            const q = searchParams.get('q')?.trim();
            router.replace(q ? `/?q=${encodeURIComponent(q)}` : '/');
          }
        });
      }

      void client.auth.getSession().then(({ data }) => {
        if (mounted && data.session?.user && !window.location.hash.includes('type=recovery')) {
          const q = new URLSearchParams(window.location.search).get('q')?.trim();
          router.replace(q ? `/?q=${encodeURIComponent(q)}` : '/');
        }
      });

      const { data: sub } = client.auth.onAuthStateChange((event, session) => {
        if (!mounted) return;
        if (event === 'PASSWORD_RECOVERY') {
          setRecoveryMode(true);
          setInfo('Enter a new password for your account.');
          setError(null);
          return;
        }
        if (event === 'SIGNED_IN' && session?.user) {
          const q = new URLSearchParams(window.location.search).get('q')?.trim();
          router.replace(q ? `/?q=${encodeURIComponent(q)}` : '/');
        }
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    });
    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [embedded, notify, router]);

  const isSignup = mode === 'signup';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setNeedsVerification(false);

    const client = await ensureBrowserClient();
    if (!client) {
      setError(
        'Supabase credentials are not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel Project Settings → Environment Variables (or .env.local locally) and redeploy.',
      );
      return;
    }

    if (recoveryMode) {
      if (password.length < 8) {
        setError('New password must be at least 8 characters.');
        return;
      }
      setSubmitting(true);
      try {
        const { error: updErr } = await client.auth.updateUser({ password });
        if (updErr) {
          setError(updErr.message);
          return;
        }
        notify('Password updated. You are now signed in.', 'success');
        router.push(nextUrl);
        router.refresh();
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }

    if (isSignup) {
      if (fullName.trim().length < 2) {
        setError('Enter your full name (at least 2 characters).');
        return;
      }
      if (targetRole.trim().length < 2) {
        setError('Enter your target internship role.');
        return;
      }
      if (skills.trim().length < 2) {
        setError('Enter your key skills & stack.');
        return;
      }
      if (!/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(portfolioLink.trim())) {
        setError('Enter a valid Portfolio / GitHub / LinkedIn URL starting with https:// or http://.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    } else if (!password) {
      setError('Enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      if (isSignup) {
        const profileData = {
          full_name: fullName.trim(),
          role: targetRole.trim(),
          skills: skills.trim(),
          portfolio_link: portfolioLink.trim(),
        };
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            password,
            ...profileData,
          }),
        });
        const signupJson = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setError(signupJson.error ?? `Sign-up failed (${res.status}).`);
          return;
        }

        syncProfileToLocalStorage(
          {
            user_name: profileData.full_name,
            role: profileData.role,
            skills: profileData.skills,
            portfolio_link: profileData.portfolio_link,
          },
          true,
        );

        const { error: signInErr } = await client.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInErr) {
          setInfo('Account created. You can sign in now.');
          router.push(`/login${querySuffix}`);
          return;
        }

        notify('Account created. Welcome to InternMail!', 'success');
        router.push(nextUrl);
        router.refresh();
      } else {
        const { data, error: authErr } = await client.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (authErr) {
          if (/email not confirmed/i.test(authErr.message)) {
            setNeedsVerification(true);
          }
          setError(authErr.message);
          return;
        }
        const meta = (data.user?.user_metadata ?? {}) as {
          full_name?: string;
          role?: string;
          skills?: string;
          portfolio_link?: string;
        };
        syncProfileToLocalStorage({
          user_name: meta.full_name,
          role: meta.role,
          skills: meta.skills,
          portfolio_link: meta.portfolio_link,
        });
        notify('Signed in to InternMail.', 'success');
        router.push(nextUrl);
        router.refresh();
      }
    } catch {
      setError('Network error while contacting authentication service.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    const client = await ensureBrowserClient();
    const cleanEmail = email.trim().toLowerCase();
    if (!client || !cleanEmail) return;
    setResending(true);
    try {
      const { error: resendErr } = await client.auth.resend({
        type: 'signup',
        email: cleanEmail,
        options: { emailRedirectTo: `${getAuthSiteUrl()}/login${querySuffix}` },
      });
      if (resendErr) setError(resendErr.message);
      else setInfo(`Verification email re-sent to ${cleanEmail}.`);
    } finally {
      setResending(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setInfo(null);
    const client = await ensureBrowserClient();
    const cleanEmail = email.trim().toLowerCase();
    if (!client) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter your account email first to receive a password reset link.');
      return;
    }
    setResetting(true);
    try {
      const { error: resetErr } = await client.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${getAuthSiteUrl()}/login`,
      });
      if (resetErr) setError(resetErr.message);
      else setInfo(`Password reset link sent to ${cleanEmail}.`);
    } finally {
      setResetting(false);
    }
  };

  const card = (
    <div className={`w-full ${isSignup ? 'max-w-lg' : 'max-w-md'}`}>
      <div className="card overflow-hidden">
        <div className="border-b border-line bg-panel px-6 py-5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary-tint text-primary">
              {isSignup ? <UserPlus className="size-4.5" /> : <LogIn className="size-4.5" />}
            </span>
            <div>
              <h1 className="font-display text-lg font-semibold tracking-tight text-ink">
                {isSignup ? 'Create your InternMail account' : 'Sign in to InternMail'}
              </h1>
              <p className="text-xs text-muted">
                {isSignup
                  ? 'Free forever — sync your name and start sending internship pitches.'
                  : embedded
                    ? 'Sign in with your account to search company domains and emails.'
                    : 'Access the discovery console and your outreach workspace.'}
              </p>
            </div>
          </div>
        </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-6" noValidate>
              {pendingQuery && (
                <div className="flex items-start gap-2.5 rounded-lg border border-primary-focus bg-primary-tint/50 px-3.5 py-2.5 text-[13px] text-ink">
                  <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    {isSignup ? 'Create an account' : 'Sign in'} to continue searching for{' '}
                    <strong className="font-semibold">&ldquo;{pendingQuery}&rdquo;</strong>.
                  </span>
                </div>
              )}

              {!checkingConfig && !authReady && (
                <div className="flex items-start gap-2.5 rounded-lg border border-strong-line bg-panel px-3.5 py-2.5 text-xs text-strong">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  <span>
                    Supabase credentials are not configured. Add{' '}
                    <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
                    <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in{' '}
                    <strong>Vercel Project Settings &rarr; Environment Variables</strong> (or{' '}
                    <code className="font-mono">.env.local</code> locally) and redeploy.
                  </span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-strong-line bg-panel px-3.5 py-2.5 text-[13px] text-strong"
                >
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  <div className="flex-1">
                    <p>{error}</p>
                    {needsVerification && (
                      <button
                        type="button"
                        disabled={resending}
                        onClick={handleResend}
                        className="mt-1.5 text-xs font-semibold text-primary hover:underline"
                      >
                        {resending ? 'Sending...' : 'Resend verification email'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {info && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-lg border border-success/25 bg-success/10 px-3.5 py-2.5 text-[13px] text-success"
                >
                  <CircleCheck className="mt-0.5 size-4 shrink-0" />
                  <div className="flex-1">
                    <p>{info}</p>
                    {needsVerification && (
                      <button
                        type="button"
                        disabled={resending}
                        onClick={handleResend}
                        className="mt-1.5 text-xs font-semibold text-primary hover:underline"
                      >
                        {resending ? 'Sending...' : 'Resend verification email'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {isSignup && (
                <>
                  <div className="rounded-lg border border-line bg-panel/60 p-3.5 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-ink">Outreach Profile Defaults</span>
                      <span className="text-[11px] text-muted">Auto-fills your Gmail templates</span>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label htmlFor="auth-name" className="label mb-0">
                          Full Name
                        </label>
                        <span className="var-chip">{'{{user_name}}'}</span>
                      </div>
                      <div className="relative">
                        <UserRound className="pointer-events-none absolute left-3 top-2.5 size-4 text-placeholder" />
                        <input
                          id="auth-name"
                          type="text"
                          autoComplete="name"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="e.g. Alex Chen"
                          className="input-field pl-9"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label htmlFor="auth-role" className="label mb-0">
                          Target Internship Role
                        </label>
                        <span className="var-chip">{'{{role}}'}</span>
                      </div>
                      <input
                        id="auth-role"
                        type="text"
                        required
                        value={targetRole}
                        onChange={(e) => setTargetRole(e.target.value)}
                        placeholder="e.g. Software Engineering"
                        className="input-field"
                      />
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label htmlFor="auth-skills" className="label mb-0">
                          Key Skills &amp; Stack
                        </label>
                        <span className="var-chip">{'{{skills}}'}</span>
                      </div>
                      <textarea
                        id="auth-skills"
                        rows={2}
                        required
                        value={skills}
                        onChange={(e) => setSkills(e.target.value)}
                        placeholder="e.g. TypeScript, Next.js, Python, distributed systems and PostgreSQL"
                        className="input-field resize-y"
                      />
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label htmlFor="auth-portfolio" className="label mb-0">
                          Portfolio / GitHub / LinkedIn URL
                        </label>
                        <span className="var-chip">{'{{portfolio_link}}'}</span>
                      </div>
                      <input
                        id="auth-portfolio"
                        type="url"
                        required
                        value={portfolioLink}
                        onChange={(e) => setPortfolioLink(e.target.value)}
                        placeholder="https://github.com/yourhandle"
                        className="input-field"
                      />
                    </div>
                  </div>
                </>
              )}

              {!recoveryMode && (
                <div>
                  <label htmlFor="auth-email" className="label">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 size-4 text-placeholder" />
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@university.edu"
                      className="input-field pl-9"
                    />
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="auth-password" className="label mb-0">
                    {recoveryMode ? 'New Password' : 'Password'}
                  </label>
                  {!isSignup && !recoveryMode && (
                    <button
                      type="button"
                      disabled={resetting}
                      onClick={handleForgotPassword}
                      className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                    >
                      {resetting ? 'Sending reset link...' : 'Forgot password?'}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 size-4 text-placeholder" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isSignup || recoveryMode ? 'new-password' : 'current-password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isSignup || recoveryMode ? 'At least 8 characters' : 'Enter your password'}
                    className="input-field pl-9 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="icon-btn absolute right-1.5 top-1 size-7"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              {isSignup && (
                <div>
                  <label htmlFor="auth-confirm" className="label">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-2.5 size-4 text-placeholder" />
                    <input
                      id="auth-confirm"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className="input-field pl-9"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || checkingConfig || !authReady}
                className="btn btn-primary w-full py-2.5"
              >
                {submitting ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : isSignup ? (
                  <UserPlus className="size-4" />
                ) : (
                  <LogIn className="size-4" />
                )}
                {submitting
                  ? recoveryMode
                    ? 'Updating password...'
                    : isSignup
                      ? 'Creating account...'
                      : 'Signing in...'
                  : recoveryMode
                    ? 'Update Password'
                    : isSignup
                      ? 'Create Account'
                      : 'Sign In'}
              </button>
            </form>

            <div className="border-t border-line bg-panel px-6 py-3.5 text-center text-xs text-muted">
              {isSignup ? (
                <>
                  Already have an account?{' '}
                  <Link href={`/login${querySuffix}`} className="font-semibold text-primary hover:underline">
                    Sign in
                  </Link>
                </>
              ) : (
                <>
                  New to InternMail?{' '}
                  <Link href={`/signup${querySuffix}`} className="font-semibold text-primary hover:underline">
                    Create a free account
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
  );

  if (embedded) return card;

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="border-b border-line bg-glass backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <Logo />
            <span className="font-display text-[17px] font-semibold tracking-tight text-ink">
              Intern<span className="text-primary">Mail</span>
            </span>
            <span className="hidden rounded border border-line bg-panel px-1.5 py-px font-mono text-[10.5px] font-medium uppercase tracking-wider text-muted sm:inline">
              Console
            </span>
          </Link>
          <Link href="/" className="btn btn-ghost text-xs">
            <ArrowLeft className="size-3.5" /> Back to Console
          </Link>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-12">{card}</main>
    </div>
  );
}
