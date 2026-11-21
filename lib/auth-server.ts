import 'server-only';
import type { User } from '@supabase/supabase-js';
import { getAdminClient, getServerAnonClient } from './supabase';

export type AuthCheckResult =
  | { ok: true; user: User }
  | { ok: false; status: number; message: string };

/**
 * Verifies a Supabase `Authorization: Bearer <jwt>` header server-side.
 * Rejects unauthenticated requests so search and voting endpoints cannot be
 * bypassed outside the UI.
 */
export async function requireAuthenticatedUser(headers: Headers): Promise<AuthCheckResult> {
  const client = getAdminClient() ?? getServerAnonClient();
  if (!client) {
    return {
      ok: false,
      status: 503,
      message: 'Authentication is not configured. Add Supabase credentials to .env.local.',
    };
  }

  const authHeader = headers.get('authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token) {
    return {
      ok: false,
      status: 401,
      message: 'Login required. Please sign in to search company domains and emails.',
    };
  }

  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) {
    return {
      ok: false,
      status: 401,
      message: 'Session invalid or expired. Please sign in again.',
    };
  }

  return { ok: true, user: data.user };
}
