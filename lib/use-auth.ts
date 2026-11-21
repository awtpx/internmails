'use client';

import type { User } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { ensureBrowserClient, getBrowserClient } from './supabase';

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void ensureBrowserClient().then((client) => {
      if (!active) return;
      if (!client) {
        setLoading(false);
        return;
      }

      void client.auth.getSession().then(({ data }) => {
        if (!active) return;
        setUser(data.session?.user ?? null);
        setAccessToken(data.session?.access_token ?? null);
        setLoading(false);
      });

      const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
        if (!active) return;
        setUser(session?.user ?? null);
        setAccessToken(session?.access_token ?? null);
        setLoading(false);
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const signOut = useCallback(async () => {
    const client = getBrowserClient() ?? (await ensureBrowserClient());
    if (!client) return;
    await client.auth.signOut();
  }, []);

  return { user, accessToken, loading, signOut };
}
