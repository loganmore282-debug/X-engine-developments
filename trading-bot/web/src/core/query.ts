// A small stale-while-revalidate cache for everything read from the server.
//
//   const q = useQuery('broker:overview', () => api('/broker/overview'), { staleMs: 10_000, live: ['trade', 'bot'] });
//   q.data     the last good answer (from memory, or from localStorage after a reload: the screen paints at once)
//   q.loading  true only while there is NOTHING to show yet;  q.fetching = a refresh is running (quietly, no spinner needed)
//   q.error    the last failure (the old data stays on screen);  q.refetch() = try again now
//
// What it does for you:
//   - one request per key at a time (screens that ask for the same key share the answer);
//   - fresh data is not asked for again until `staleMs` has passed; stale data is shown and refreshed in the background;
//   - refresh when the tab is shown again, when the phone comes back online, when a named live event arrives, and when the live line reconnects;
//   - a failed first load is retried by itself (growing pauses) unless the answer says "no" (4xx other than 429);
//   - answers are saved in localStorage per user (`scope: 'user'`, wiped on sign-out) or for everyone (`scope: 'public'`).
// Never put anything in here that must not sit on the device: it is for what the screens already show (balances, lists), never a password or token.
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { ApiError } from './api';
import { onLive, onReconnect } from './live';
import { withQuiet } from './progress';

export interface QueryOpts {
  staleMs?: number;                       // how long an answer counts as fresh (default 15 s)
  enabled?: boolean;                      // false = do not fetch (still shows what is cached)
  scope?: 'user' | 'public';              // 'user' answers are wiped on sign-out (default); 'public' ones are shared and kept
  persist?: boolean;                      // keep the answer in localStorage for the next visit (default true)
  live?: string[];                        // live events that make this key refresh (after a short pause, so a burst is one request)
  pollMs?: number;                        // refresh every so often while the tab is visible
  retryMs?: number[];                     // pauses before retrying a failed load (default 3 s, 8 s, 20 s, 45 s)
}
export interface QueryState<T> { data: T | undefined; error: Error | null; updatedAt: number; fetching: boolean }
export interface QueryResult<T> extends QueryState<T> {
  loading: boolean; stale: boolean;
  refetch: () => Promise<void>; setData: (u: T | ((prev: T | undefined) => T)) => void;
}

interface Entry { key: string; state: QueryState<any>; promise: Promise<void> | null; fetcher: (() => Promise<any>) | null; scope: 'user' | 'public'; persist: boolean; staleMs: number; observers: number; attempt: number; gen: number; retryMs: number[]; timer: number | undefined; liveTimer: number | undefined; dirty: boolean }
const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();

// ---------- saving between visits ----------
const UID = 'tb_uid'; const PFX = 'tb_q:'; const MAX_AGE = 24 * 3600 * 1000; const MAX_BYTES = 200_000;
const ls = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* full or private mode: just not remembered */ } }, del: (k: string) => { try { localStorage.removeItem(k); } catch { /* nothing */ } } };
const nsOf = (scope: 'user' | 'public') => (scope === 'public' ? 'pub' : ls.get(UID) ? `u${ls.get(UID)}` : '');
export const cachedUserId = () => ls.get(UID);
const lsKey = (e: Entry) => { const ns = nsOf(e.scope); return ns ? `${PFX}${ns}:${e.key}` : ''; };
function hydrate(e: Entry) {
  const k = lsKey(e); if (!e.persist || !k) return;
  const raw = ls.get(k); if (!raw) return;
  try { const j = JSON.parse(raw) as { t: number; v: unknown }; if (typeof j.t === 'number' && Date.now() - j.t < MAX_AGE) { e.state = { data: j.v, error: null, updatedAt: j.t, fetching: false }; e.dirty = true; } else ls.del(k); } catch { ls.del(k); }   // shown at once, but always asked again once after a reload
}
const saveTimers = new Map<string, number>();
function persist(e: Entry) {
  if (!e.persist || e.state.data === undefined) return;
  window.clearTimeout(saveTimers.get(e.key));
  saveTimers.set(e.key, window.setTimeout(() => { const k = lsKey(e); if (!k) return; try { const s = JSON.stringify({ t: e.state.updatedAt, v: e.state.data }); if (s.length < MAX_BYTES) ls.set(k, s); else ls.del(k); } catch { /* not serialisable: skip */ } }, 250));
}
const purge = (match: (k: string) => boolean) => { try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith(PFX) && match(k)) localStorage.removeItem(k); } } catch { /* nothing */ } };

// Called once the server has told us who is signed in: user answers are saved under that id. A different person on this device starts empty.
export function setCachedUser(id: string | null) {
  const prev = ls.get(UID);
  if (prev === (id || null)) return;
  if (prev) dropUserEntries();
  if (id) ls.set(UID, id); else ls.del(UID);
}
// Sign-out (or an ended session): forget every per-user answer, in memory and on disk.
export function clearUserCache() {
  dropUserEntries(); ls.del(UID);
}
function dropUserEntries() {
  purge((k) => !k.startsWith(`${PFX}pub:`));
  entries.forEach((e, key) => { if (e.scope === 'user') { window.clearTimeout(e.timer); window.clearTimeout(e.liveTimer); window.clearTimeout(saveTimers.get(key)); e.state = { data: undefined, error: null, updatedAt: 0, fetching: false }; e.promise = null; e.attempt = 0; e.dirty = false; e.gen++; ping(key); } });
}

// ---------- entries ----------
const ping = (key: string) => listeners.get(key)?.forEach((f) => f());
function entryOf(key: string, o: QueryOpts = {}): Entry {
  let e = entries.get(key);
  if (!e) {
    e = { key, state: { data: undefined, error: null, updatedAt: 0, fetching: false }, promise: null, fetcher: null, scope: o.scope || 'user', persist: o.persist !== false, staleMs: o.staleMs ?? 15000, observers: 0, attempt: 0, gen: 0, retryMs: o.retryMs || [3000, 8000, 20000, 45000], timer: undefined, liveTimer: undefined, dirty: false };
    entries.set(key, e); hydrate(e);
  } else { if (o.staleMs !== undefined) e.staleMs = o.staleMs; if (o.retryMs) e.retryMs = o.retryMs; }
  return e;
}
const patch = (e: Entry, p: Partial<QueryState<any>>) => { e.state = { ...e.state, ...p }; ping(e.key); };
const isFresh = (e: Entry) => !e.dirty && e.state.data !== undefined && Date.now() - e.state.updatedAt < e.staleMs;
const retryable = (err: unknown) => !(err instanceof ApiError) || err.status === 0 || err.status === 429 || err.status >= 500;

function run(e: Entry, force: boolean): Promise<void> {
  if (e.promise) return e.promise;                      // one request per key at a time
  if (!e.fetcher || (!force && isFresh(e))) return Promise.resolve();
  window.clearTimeout(e.timer);
  const quiet = e.state.data !== undefined;             // refreshing what is already on screen: no top bar
  patch(e, { fetching: true });
  const f = e.fetcher; const gen = e.gen;   // a sign-out while this runs bumps `gen`: the late answer belongs to the old user and is dropped
  e.promise = withQuiet(quiet, f).then((data) => { if (e.gen !== gen) return; e.dirty = false; e.attempt = 0; e.state = { data, error: null, updatedAt: Date.now(), fetching: false }; persist(e); })
    .catch((err: Error) => { if (e.gen !== gen) return; e.state = { ...e.state, error: err, fetching: false }; if (retryable(err) && e.observers > 0 && e.attempt < e.retryMs.length) { e.timer = window.setTimeout(() => { run(e, true); }, e.retryMs[e.attempt++]); } })
    .finally(() => { if (e.gen === gen) e.promise = null; ping(e.key); });
  ping(e.key);
  return e.promise;
}

// ---------- plain functions (no hook needed) ----------
export function fetchQuery<T>(key: string, fetcher: () => Promise<T>, o: QueryOpts = {}): Promise<T | undefined> {
  const e = entryOf(key, o); e.fetcher = fetcher; return run(e, false).then(() => e.state.data as T | undefined);
}
export const peekQuery = <T,>(key: string, o: QueryOpts = {}): T | undefined => entryOf(key, o).state.data as T | undefined;
export function setQueryData<T>(key: string, u: T | ((prev: T | undefined) => T), o: QueryOpts = {}) {
  const e = entryOf(key, o); const data = typeof u === 'function' ? (u as (p: T | undefined) => T)(e.state.data) : u;
  e.dirty = false; e.state = { data, error: null, updatedAt: Date.now(), fetching: e.state.fetching }; persist(e); ping(key);
}
// Mark answers old. Anything on screen refreshes at once; the rest refreshes the next time it is asked for. `prefix` ends with ':' to cover a family of keys.
export function invalidate(key: string, o: { prefix?: boolean } = {}) {
  entries.forEach((e) => { if (e.key === key || (o.prefix && e.key.startsWith(key))) { e.dirty = true; if (e.observers > 0) run(e, true); } });
}
export function invalidateAll() { entries.forEach((e) => { e.dirty = true; if (e.observers > 0) run(e, true); }); }
const refetchLater = (key: string, ms = 400) => { const e = entries.get(key); if (!e) return; window.clearTimeout(e.liveTimer); e.liveTimer = window.setTimeout(() => { e.dirty = true; if (e.observers > 0) run(e, true); }, ms); };

// ---------- the hook ----------
export function useQuery<T>(key: string | null, fetcher: () => Promise<T>, o: QueryOpts = {}): QueryResult<T> {
  const enabled = o.enabled !== false && key !== null;
  const k = key ?? '\u0000none';
  const e = entryOf(k, o); e.fetcher = fetcher;
  const fref = useRef(fetcher); fref.current = fetcher;
  const state = useSyncExternalStore(
    useCallback((f: () => void) => { let s = listeners.get(k); if (!s) { s = new Set(); listeners.set(k, s); } s.add(f); return () => { s!.delete(f); }; }, [k]),
    () => entryOf(k).state, () => entryOf(k).state) as QueryState<T>;
  // watch the key while mounted
  useEffect(() => {
    if (!enabled) return; const en = entryOf(k); en.observers++; en.fetcher = () => fref.current();
    run(en, false);
    return () => { en.observers--; if (en.observers <= 0) { window.clearTimeout(en.timer); en.attempt = 0; } };
  }, [k, enabled]);
  // the key became enabled with an old answer (for example the user just signed in): fetch
  const liveKey = (o.live || []).join(',');
  useEffect(() => {
    if (!enabled || !liveKey) return;
    const offs = liveKey.split(',').map((ev) => onLive(ev, () => refetchLater(k)));
    return () => offs.forEach((f) => f());
  }, [k, enabled, liveKey]);
  useEffect(() => {
    if (!enabled || !o.pollMs) return;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') run(entryOf(k), true); }, o.pollMs);
    return () => window.clearInterval(t);
  }, [k, enabled, o.pollMs]);
  const refetch = useCallback(() => run(entryOf(k), true), [k]);
  const setData = useCallback((u: T | ((p: T | undefined) => T)) => setQueryData<T>(k, u), [k]);
  return { ...state, loading: state.data === undefined && (state.fetching || (enabled && !state.error)), stale: state.data !== undefined && Date.now() - state.updatedAt >= e.staleMs, refetch, setData };
}

// ---------- global triggers: shown again, back online, live line reconnected ----------
if (typeof window !== 'undefined') {
  let last = 0;
  const refreshStale = (force: boolean) => {
    const now = Date.now(); if (now - last < 1500) return; last = now;
    entries.forEach((e) => { if (e.observers > 0 && (force || e.state.error || !isFresh(e))) run(e, true); });
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshStale(false); });
  window.addEventListener('focus', () => refreshStale(false));
  window.addEventListener('online', () => { last = 0; refreshStale(true); });
  onReconnect(() => { last = 0; refreshStale(true); });
}
