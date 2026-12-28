// A tiny external store: one value, a way to change it, and a React hook that re-renders when it changes.
// Used wherever state is shared between screens (notifications, support, progress, toasts) so every file does not hand-roll subscribe().
import { useSyncExternalStore } from 'react';

export interface Store<T> { get: () => T; set: (p: Partial<T> | ((s: T) => T)) => void; reset: () => void; subscribe: (f: () => void) => () => void; use: () => T }

export function createStore<T extends object>(initial: T): Store<T> {
  let s = initial; const subs = new Set<() => void>();
  const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
  const get = () => s;
  const emit = () => subs.forEach((f) => f());
  return {
    get, subscribe,
    set: (p) => { const next = typeof p === 'function' ? p(s) : { ...s, ...p }; if (next === s) return; s = next; emit(); },
    reset: () => { s = initial; emit(); },
    use: () => useSyncExternalStore(subscribe, get, () => initial),
  };
}

// Plain "remember this for the session" values that survive switching tabs (not reloads). Keeps the Bot tab's inner tab, for example.
const memo = new Map<string, unknown>();
export const remember = <T,>(key: string, fallback: T): T => (memo.has(key) ? (memo.get(key) as T) : fallback);
export const memorize = (key: string, v: unknown) => { memo.set(key, v); };
