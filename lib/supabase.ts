import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

export type TypedSupabaseClient = SupabaseClient<Database>;

function cleanSupabaseUrl(raw: string): string {
  return raw.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

// NEXT_PUBLIC_* values are inlined into the browser bundle at build time.
const BUILD_SUPABASE_URL = cleanSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '');
const BUILD_SUPABASE_ANON_KEY = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();

function looksConfigured(url: string, key: string): boolean {
  return /^https?:\/\//.test(url) && !url.includes('your-project-ref') && key.length > 20 && !key.startsWith('your-');
}

/** True when the public URL + anon key were inlined at build time. */
export const isSupabaseConfigured = looksConfigured(BUILD_SUPABASE_URL, BUILD_SUPABASE_ANON_KEY);

let browserClient: TypedSupabaseClient | null = null;
let runtimeInitPromise: Promise<TypedSupabaseClient | null> | null = null;

function createBrowserSupabase(url: string, anonKey: string): TypedSupabaseClient {
  return createClient<Database>(url, anonKey, {
    auth: {
      persistSession: typeof window !== 'undefined',
      autoRefreshToken: typeof window !== 'undefined',
      detectSessionInUrl: typeof window !== 'undefined',
    },
  });
}

/**
 * Synchronous browser (anon) client. Uses build-time `NEXT_PUBLIC_*` env vars
 * when available (or an already-initialized runtime client).
 */
export function getBrowserClient(): TypedSupabaseClient | null {
  if (browserClient) return browserClient;
  if (!isSupabaseConfigured) return null;
  browserClient = createBrowserSupabase(BUILD_SUPABASE_URL, BUILD_SUPABASE_ANON_KEY);
  return browserClient;
}

export const CANONICAL_SITE_URL = 'https://internmail.awtpx.in';

let runtimeSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');

/** Returns the canonical origin used for Supabase Auth email redirects. */
export function getAuthSiteUrl(): string {
  return runtimeSiteUrl || CANONICAL_SITE_URL;
}

/**
 * Async browser client that falls back to `/api/config` if `NEXT_PUBLIC_*`
 * env vars were added on Vercel after the initial build or under non-prefixed names.
 */
export async function ensureBrowserClient(): Promise<TypedSupabaseClient | null> {
  const existing = getBrowserClient();
  if (existing) return existing;
  if (typeof window === 'undefined') return null;

  if (!runtimeInitPromise) {
    runtimeInitPromise = fetch('/api/config', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        const json = (await res.json()) as {
          configured?: boolean;
          url?: string;
          anonKey?: string;
          siteUrl?: string;
        };
        if (json.siteUrl) runtimeSiteUrl = json.siteUrl.trim().replace(/\/+$/, '');
        if (json.configured && json.url && json.anonKey && looksConfigured(json.url, json.anonKey)) {
          browserClient = createBrowserSupabase(cleanSupabaseUrl(json.url), json.anonKey);
          return browserClient;
        }
        return null;
      })
      .catch(() => null);
  }
  return runtimeInitPromise;
}

let adminClient: TypedSupabaseClient | null = null;

/**
 * Server-only admin client using the service role key. Bypasses RLS and is the
 * ONLY writer to `companies` / `company_emails`. Never call from client code.
 */
export function getAdminClient(): TypedSupabaseClient | null {
  if (typeof window !== 'undefined') {
    throw new Error('getAdminClient() must only be called on the server.');
  }
  const serverUrl = cleanSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!looksConfigured(serverUrl, serviceKey)) return null;
  if (!adminClient) {
    adminClient = createClient<Database>(serverUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { 'X-Client-Info': 'internmail-server' } },
    });
  }
  return adminClient;
}

/** Server-side client with anon privileges (used when only public reads/RPCs are needed). */
export function getServerAnonClient(): TypedSupabaseClient | null {
  const serverUrl = cleanSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '');
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? '').trim();
  if (!looksConfigured(serverUrl, anonKey)) return null;
  return createClient<Database>(serverUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
