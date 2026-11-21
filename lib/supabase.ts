import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

export type TypedSupabaseClient = SupabaseClient<Database>;

// NEXT_PUBLIC_* values are inlined into the browser bundle at build time.
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

function looksConfigured(url: string, key: string): boolean {
  return /^https?:\/\//.test(url) && !url.includes('your-project-ref') && key.length > 20 && !key.startsWith('your-');
}

/** True when the public URL + anon key are present (safe to check on client and server). */
export const isSupabaseConfigured = looksConfigured(SUPABASE_URL, SUPABASE_ANON_KEY);

let browserClient: TypedSupabaseClient | null = null;

/**
 * Browser (anon) client. Subject to RLS: can only SELECT active rows and call
 * the `increment_email_vote` RPC. Returns null when Supabase is not configured
 * so the UI can degrade gracefully instead of crashing.
 */
export function getBrowserClient(): TypedSupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!browserClient) {
    browserClient = createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: typeof window !== 'undefined',
        autoRefreshToken: typeof window !== 'undefined',
        detectSessionInUrl: typeof window !== 'undefined',
      },
    });
  }
  return browserClient;
}

let adminClient: TypedSupabaseClient | null = null;

/**
 * Server-only admin client using the service role key. Bypasses RLS and is the
 * ONLY writer to `companies` / `company_emails`. Never call from client code:
 * the key is not a NEXT_PUBLIC_ variable, so it is undefined in the browser.
 */
export function getAdminClient(): TypedSupabaseClient | null {
  if (typeof window !== 'undefined') {
    throw new Error('getAdminClient() must only be called on the server.');
  }
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!looksConfigured(SUPABASE_URL, serviceKey)) return null;
  if (!adminClient) {
    adminClient = createClient<Database>(SUPABASE_URL, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { 'X-Client-Info': 'internmail-server' } },
    });
  }
  return adminClient;
}

/** Server-side client with anon privileges (used when only public reads/RPCs are needed). */
export function getServerAnonClient(): TypedSupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  return createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
