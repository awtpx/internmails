'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Hydration-safe localStorage state. Renders `initialValue` on the server and
 * first client paint, then loads the stored value. Syncs across tabs.
 */
export function useLocalStorage<T>(key: string, initialValue: T) {
  const [value, setValue] = useState<T>(initialValue);
  const [hydrated, setHydrated] = useState(false);
  const initialRef = useRef(initialValue);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) {
        const parsed = JSON.parse(raw) as T;
        const init = initialRef.current;
        // Merge objects so newly added fields get defaults.
        setValue(
          init && typeof init === 'object' && !Array.isArray(init) && parsed && typeof parsed === 'object'
            ? ({ ...init, ...parsed } as T)
            : parsed,
        );
      }
    } catch {
      // Corrupt or inaccessible storage: keep defaults.
    }
    setHydrated(true);

    const onStorage = (e: StorageEvent) => {
      if (e.key !== key || e.newValue === null) return;
      try {
        setValue(JSON.parse(e.newValue) as T);
      } catch {
        return;
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Quota exceeded / private mode: state still works in memory.
    }
  }, [key, value, hydrated]);

  const update = useCallback((next: T | ((prev: T) => T)) => {
    setValue((prev) => (typeof next === 'function' ? (next as (p: T) => T)(prev) : next));
  }, []);

  return [value, update, hydrated] as const;
}
