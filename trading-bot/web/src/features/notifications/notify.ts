// The bell: one shared list of notifications for the header badge, the Notifications page and the announcement banner.
// Loaded once after sign-in, topped up by the live `notification` event, and refreshed whenever the live line comes back.
import { api } from '../../core/api';
import { onLive, onReconnect } from '../../core/live';
import { peekQuery, setQueryData } from '../../core/query';
import { withQuiet } from '../../core/progress';
import { createStore } from '../../core/store';

export interface Notice { id: string; type: string; title: string; body: string; data: Record<string, unknown> | null; createdAt: string; readAt: string | null }
export interface NoticeState { items: Notice[]; unread: number; next: string | null; status: 'idle' | 'loading' | 'ready' | 'error'; more: boolean; moreFailed: boolean }
const EMPTY: NoticeState = { items: [], unread: 0, next: null, status: 'idle', more: false, moreFailed: false };
const store = createStore<NoticeState>(EMPTY);
let s: NoticeState = EMPTY;                       // always the newest state, for the code below that reads it straight after a change
store.subscribe(() => { s = store.get(); });
const set = (p: Partial<NoticeState>) => { store.set(p); s = store.get(); };
export const useNotices = () => store.use();

// The first page is also kept in the query cache (saved per user), so a reload shows the bell's count and the latest items at once.
interface FirstPage { notifications: Notice[]; nextCursor: string | null; unread: number }
const FIRST = 'notices:first';
const save = () => setQueryData<FirstPage>(FIRST, { notifications: s.items.slice(0, 20), nextCursor: s.next, unread: s.unread });

let inflight: Promise<void> | null = null;
// Notices that came in through the live line so far. An answer asked for BEFORE one arrived does not know about it, so its list or count must not win: read again instead.
let arrived = 0;
const settle = (seen: number, unread: number) => { if (seen !== arrived) { refreshNotices(); return; } set({ unread }); save(); };
export function refreshNotices(): Promise<void> {
  if (inflight) return inflight;
  if (s.status === 'idle' || s.status === 'error') set({ status: 'loading' });
  const seen = arrived;
  inflight = withQuiet(s.status === 'ready', () => api<FirstPage>('/notifications?limit=20'))
    .then((r) => { set({ items: r.notifications, next: r.nextCursor, unread: r.unread, status: 'ready', moreFailed: false }); save(); })
    .catch(() => { if (s.status !== 'ready') set({ status: 'error' }); })
    .finally(() => { inflight = null; if (seen !== arrived && s.status === 'ready') refreshNotices(); });
  return inflight;
}
export async function moreNotices() {
  if (!s.next || s.more) return; set({ more: true, moreFailed: false });
  try {
    const r = await api<{ notifications: Notice[]; nextCursor: string | null; unread: number }>(`/notifications?limit=20&cursor=${encodeURIComponent(s.next)}`);
    const have = new Set(s.items.map((n) => n.id));
    set({ items: [...s.items, ...r.notifications.filter((n) => !have.has(n.id))], next: r.nextCursor, unread: r.unread, more: false });
  } catch { set({ more: false, moreFailed: true }); }
}
export async function markRead(ids: string[]) {
  const fresh = s.items.filter((n) => ids.includes(n.id) && !n.readAt); if (!fresh.length) return;
  const now = new Date().toISOString();
  set({ items: s.items.map((n) => (ids.includes(n.id) && !n.readAt ? { ...n, readAt: now } : n)), unread: Math.max(0, s.unread - fresh.length) }); save();
  const seen = arrived;
  try { const r = await api<{ unread: number }>('/notifications/read', { ids }); settle(seen, r.unread); } catch { refreshNotices(); }
}
export async function markAllRead() {
  if (!s.unread && !s.items.some((n) => !n.readAt)) return; const now = new Date().toISOString();
  set({ items: s.items.map((n) => (n.readAt ? n : { ...n, readAt: now })), unread: 0 }); save();
  const seen = arrived;
  try { const r = await api<{ unread: number }>('/notifications/read', { all: true }); settle(seen, r.unread); } catch { refreshNotices(); }
}

// Starts listening while signed in; the returned function stops it and forgets everything (sign-out must not leave the last user's list behind).
export function startNotices(): () => void {
  const cached = peekQuery<FirstPage>(FIRST);
  if (cached && s.status === 'idle') set({ items: cached.notifications, next: cached.nextCursor, unread: cached.unread, status: 'ready' });   // instant: the bell shows the last count while the fresh list loads
  refreshNotices();
  const off = onLive('notification', (n: Notice) => {
    if (!n) return; arrived += 1;
    if (!n.id || n.id === 'undefined') { refreshNotices(); return; }   // a push without a usable id: ask the server instead of keeping a row we cannot mark read
    if (s.items.some((x) => x.id === n.id)) return;
    set({ items: [n, ...s.items], unread: s.unread + (n.readAt ? 0 : 1), status: s.status === 'idle' ? 'ready' : s.status }); save();
  });
  const offBack = onReconnect(() => { refreshNotices(); });   // anything that arrived while the live line was down
  return () => { off(); offBack(); inflight = null; store.reset(); s = EMPTY; };
}
