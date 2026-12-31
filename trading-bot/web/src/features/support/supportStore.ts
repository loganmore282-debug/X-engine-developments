// Support chat state shared by the chat screen and the unread dots (Profile tab, Help row). Loaded once after sign-in,
// kept current by the live `support` event (message | read | typing | status). Text is plain text: it is only ever drawn as text.
import { api } from '../../core/api';
import { onLive, onReconnect } from '../../core/live';
import { fetchQuery, peekQuery } from '../../core/query';
import { createStore } from '../../core/store';

export interface Msg { id: string; from: 'user' | 'admin'; text: string; at: string; readAt: string | null }
export interface Thread { id: string; status: 'open' | 'closed'; subject: string; createdAt: string; lastMessageAt: string; lastFrom: 'user' | 'admin'; userUnread: number }
export interface Help { faq: { q: string; a: string }[]; troubleshooting: { title: string; steps: string[] }[]; contact: { telegram: string; community: string; email: string; phone: string; hours: string } }
export interface SupportState { status: 'idle' | 'loading' | 'ready' | 'error'; thread: Thread | null; messages: Msg[]; hasMore: boolean; help: Help | null; typingUntil: number; older: boolean; olderFailed: boolean }
const EMPTY: SupportState = { status: 'idle', thread: null, messages: [], hasMore: false, help: null, typingUntil: 0, older: false, olderFailed: false };
const store = createStore<SupportState>(EMPTY);
let s: SupportState = EMPTY;                      // always the newest state, for the code below that reads it straight after a change
store.subscribe(() => { s = store.get(); });
const set = (p: Partial<SupportState>) => { store.set(p); s = store.get(); };
export const useSupport = () => store.use();
export const supportUnread = (st: SupportState) => st.thread?.userUnread || 0;

let typingTimer: number | undefined;
let inflight: Promise<void> | null = null;
export function refreshSupport(): Promise<void> {
  if (inflight) return inflight;
  if (s.status === 'idle' || s.status === 'error') set({ status: 'loading' });
  inflight = api<{ thread: Thread | null; messages: Msg[]; hasMore: boolean; help?: Help }>('/support/thread')
    .then((r) => set({ thread: r.thread, messages: r.messages, hasMore: r.hasMore, help: r.help || s.help, status: 'ready' }))
    .catch(() => { if (s.status !== 'ready') set({ status: 'error' }); })
    .finally(() => { inflight = null; });
  return inflight;
}
// The help texts need no sign-in and are shown even when the thread could not be loaded.
// The help texts need no sign-in and are shown even when the thread could not be loaded. They are public, so they are kept between visits for everybody.
const HELP = 'support:help';
const fetchHelp = (): Promise<Help> => api<Help & { status: string }>('/support/help', undefined, false).then((r) => ({ faq: r.faq || [], troubleshooting: r.troubleshooting || [], contact: r.contact || { whatsapp: '', email: '', phone: '', hours: '' } }));
export async function loadHelp() {
  const help = await fetchQuery<Help>(HELP, fetchHelp, { scope: 'public', staleMs: 10 * 60 * 1000 }).catch(() => undefined);   // on failure the page shows the contact buttons from the site settings
  if (help && help !== s.help) set({ help });
}

export async function olderMessages() {
  if (!s.hasMore || s.older || !s.messages.length) return; set({ older: true, olderFailed: false });
  try {
    const r = await api<{ messages: Msg[]; hasMore: boolean }>(`/support/thread?before=${encodeURIComponent(s.messages[0].id)}`);
    const have = new Set(s.messages.map((m) => m.id));
    set({ messages: [...r.messages.filter((m) => !have.has(m.id)), ...s.messages], hasMore: r.hasMore, older: false });
  } catch { set({ older: false, olderFailed: true }); }
}
// De-duplicated by id: the sending tab gets its own message twice (the answer and the live event).
export function addMessage(m: Msg, thread?: Thread | null) {
  const messages = s.messages.some((x) => x.id === m.id) ? s.messages : [...s.messages, m];
  set({ messages, thread: thread === undefined ? s.thread : thread, typingUntil: m.from === 'admin' ? 0 : s.typingUntil });
}
export async function sendMessage(text: string): Promise<void> {
  const r = await api<{ message: Msg; thread: Thread }>('/support/message', { text });
  addMessage(r.message, r.thread);
}
let lastRead = 0;
export async function markSupportRead() {
  if (!supportUnread(s) || Date.now() - lastRead < 1500) return; lastRead = Date.now();
  try { const r = await api<{ thread: Thread | null }>('/support/read', {}); set({ thread: r.thread || s.thread, messages: s.messages.map((m) => (m.from === 'admin' && !m.readAt ? { ...m, readAt: new Date().toISOString() } : m)) }); } catch { /* the next event tries again */ }
}
let lastTyping = 0;
export function tellTyping() { if (Date.now() - lastTyping < 2500) return; lastTyping = Date.now(); api('/support/typing', {}).catch(() => {}); }

export function startSupport(): () => void {
  const help = peekQuery<Help>(HELP, { scope: 'public' }); if (help && !s.help) set({ help });
  refreshSupport();
  const offs = [onLive('support', (d: any) => {
    if (!d || !d.kind) return;
    if (d.kind === 'message' && d.message) addMessage(d.message as Msg, d.thread || s.thread);
    else if (d.kind === 'read') {
      const at = d.at || new Date().toISOString();
      set({ thread: d.thread || s.thread, messages: s.messages.map((m) => (d.by === 'admin' ? (m.from === 'user' && !m.readAt ? { ...m, readAt: at } : m) : (m.from === 'admin' && !m.readAt ? { ...m, readAt: at } : m))) });
    } else if (d.kind === 'typing' && d.from === 'admin') {
      set({ typingUntil: Date.now() + 4000 }); window.clearTimeout(typingTimer); typingTimer = window.setTimeout(() => set({ typingUntil: 0 }), 4100);
    } else if (d.kind === 'status') set({ thread: d.thread || (s.thread ? { ...s.thread, status: d.status } : s.thread) });
  })];
  offs.push(onReconnect(() => { refreshSupport(); }));
  return () => { offs.forEach((f) => f()); window.clearTimeout(typingTimer); inflight = null; lastRead = 0; store.reset(); s = EMPTY; };
}
