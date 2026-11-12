'use client';

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { api, type Page } from './api';
import type { Mode } from './types';

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

interface ModeState {
  mode: Mode;
  setMode: (mode: Mode) => void;
}

const ModeContext = createContext<ModeState | null>(null);

/**
 * Holds whether the dashboard is showing test or live data. The choice lives
 * in a cookie so the server-side proxy can read it for every API call.
 */
export function ModeProvider({ initial, children }: { initial: Mode; children: ReactNode }) {
  const [mode, setModeState] = useState(initial);
  const setMode = useCallback((next: Mode) => {
    document.cookie = `paygate_mode=${next}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
    setModeState(next);
  }, []);
  const value = useMemo(() => ({ mode, setMode }), [mode, setMode]);
  return <ModeContext.Provider value={value}>{children}</ModeContext.Provider>;
}

export function useMode(): ModeState {
  const state = useContext(ModeContext);
  if (!state) {
    throw new Error('useMode must be used inside ModeProvider');
  }
  return state;
}

export interface Resource<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Loads one API resource, and reloads it when the path or the mode changes. */
export function useResource<T>(path: string): Resource<T> {
  const { mode } = useMode();
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true,
  });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState((previous) => ({ ...previous, loading: true }));
    api<T>(path)
      .then((data) => !cancelled && setState({ data, error: null, loading: false }))
      .catch(
        (error: Error) =>
          !cancelled && setState({ data: null, error: error.message, loading: false }),
      );
    return () => {
      cancelled = true;
    };
  }, [path, mode, version]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  return { ...state, reload };
}

export interface PagedList<Item> {
  items: Item[];
  error: string | null;
  loading: boolean;
  hasMore: boolean;
  loadMore: () => void;
  reload: () => void;
}

/**
 * Loads a paginated list a page at a time. `path` may already carry filters;
 * changing it, or the mode, starts again from the first page.
 */
export function usePagedList<Item extends { id: string }>(path: string): PagedList<Item> {
  const { mode } = useMode();
  const [items, setItems] = useState<Item[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [cursor, setCursor] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  // A new list: forget what was loaded for the previous one.
  useEffect(() => {
    setItems([]);
    setCursor(null);
  }, [path, mode, version]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const separator = path.includes('?') ? '&' : '?';
    const query = `${separator}limit=25${cursor ? `&starting_after=${cursor}` : ''}`;
    api<Page<Item>>(`${path}${query}`)
      .then((page) => {
        if (cancelled) {
          return;
        }
        setItems((previous) => (cursor ? [...previous, ...page.items] : page.items));
        setHasMore(page.has_more);
        setError(null);
        setLoading(false);
      })
      .catch((caught: Error) => {
        if (!cancelled) {
          setError(caught.message);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path, mode, version, cursor]);

  const loadMore = useCallback(() => {
    const last = items.at(-1);
    if (last) {
      setCursor(last.id);
    }
  }, [items]);
  const reload = useCallback(() => setVersion((current) => current + 1), []);

  return { items, error, loading, hasMore, loadMore, reload };
}

/**
 * Runs something the merchant asked for (confirm, refund, delete…) and tracks
 * whether it is in progress and why it failed.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Something went wrong.');
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, error, run, clearError: useCallback(() => setError(null), []) };
}
