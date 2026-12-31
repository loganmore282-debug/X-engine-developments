// The live line to the server: one open connection (Server-Sent Events) so the page reacts the instant something happens.
// EventSource cannot send an Authorization header, so this reads the stream with fetch. It reconnects by itself (1 s, doubling
// to 15 s), comes back at once when the tab is shown again, and stops on sign-out.
import { useEffect, useState } from 'react';
import { API } from './api';

type Handler = (data: any) => void;
const handlers = new Map<string, Set<Handler>>();
const statusFns = new Set<(up: boolean) => void>();
let up = false, wanted = false, backoff = 1000, timer: number | undefined, watchdog: number | undefined, ctrl: AbortController | null = null, getToken: () => string | null = () => null;

const reconnectFns = new Set<() => void>();
let everUp = false, dropped = false;
function setUp(v: boolean) {
  if (up === v) return;
  up = v; statusFns.forEach((f) => f(v));
  if (!v) { if (everUp) dropped = true; return; }
  everUp = true;
  if (dropped) { dropped = false; reconnectFns.forEach((f) => { try { f(); } catch { /* one bad listener must not stop the others */ } }); }   // whatever happened while the line was down is read again
}
// Called each time the line comes back after a drop (not on the first connect): refresh anything that may have changed meanwhile.
export function onReconnect(fn: () => void): () => void { reconnectFns.add(fn); return () => { reconnectFns.delete(fn); }; }
function emit(event: string, data: any) { handlers.get(event)?.forEach((h) => { try { h(data); } catch { /* one bad listener must not stop the others */ } }); }

// Cuts a stream into SSE blocks ("event: x\ndata: {json}\n\n"); comments (": ping") and the "hello" event are not passed on.
export function parseSse(buf: string): { events: { event: string; data: any }[]; rest: string } {
  const parts = buf.split(/\r?\n\r?\n/); const rest = parts.pop() ?? ''; const events: { event: string; data: any }[] = [];
  for (const block of parts) {
    let event = 'message'; const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) event = line.slice(6).trim(); else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!data.length && event === 'message') continue;
    let parsed: any = {}; try { parsed = data.length ? JSON.parse(data.join('\n')) : {}; } catch { /* keep {} */ }
    events.push({ event, data: parsed });
  }
  return { events, rest };
}

function schedule() { window.clearTimeout(timer); if (!wanted) return; timer = window.setTimeout(connect, backoff); backoff = Math.min(15000, backoff * 2); }
async function connect() {
  window.clearTimeout(timer); if (!wanted || ctrl) return;
  const token = getToken(); if (!token) return;
  const c = new AbortController(); ctrl = c;
  const arm = () => { window.clearTimeout(watchdog); watchdog = window.setTimeout(() => c.abort(), 70000); }; // the server pings every 25 s; silence means a dead line
  try {
    const res = await fetch(API + '/live', { headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' }, signal: c.signal, cache: 'no-store' });
    if (!res.ok || !res.body) { if (res.status === 401 || res.status === 403) wanted = false; throw new Error('live ' + res.status); }
    setUp(true); backoff = 1000; arm();
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      arm(); buf += dec.decode(value, { stream: true });
      const r = parseSse(buf); buf = r.rest;
      for (const e of r.events) if (e.event !== 'hello') emit(e.event, e.data);
    }
  } catch { /* dropped or aborted: reconnect below */ }
  window.clearTimeout(watchdog); if (ctrl === c) ctrl = null; setUp(false); schedule();
}
// The device says it has no network: the open stream is dead even if the socket has not noticed yet. Drop it now (the Live dot goes grey), and reconnect when the network is back.
function onOffline() { if (wanted && ctrl) ctrl.abort(); }
function onVisible() { if (document.visibilityState === 'visible' && wanted && !up) { backoff = 1000; if (ctrl) { ctrl.abort(); } else connect(); } }

export function startLive(tokenFn: () => string | null) {
  getToken = tokenFn; if (wanted) return;
  wanted = true; backoff = 1000; document.addEventListener('visibilitychange', onVisible); window.addEventListener('online', onVisible); window.addEventListener('offline', onOffline); connect();
}
export function stopLive() {
  wanted = false; window.clearTimeout(timer); window.clearTimeout(watchdog); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('online', onVisible); window.removeEventListener('offline', onOffline);
  ctrl?.abort(); ctrl = null; setUp(false); everUp = false; dropped = false;
}
export function onLive(event: string, fn: Handler): () => void {
  let s = handlers.get(event); if (!s) { s = new Set(); handlers.set(event, s); } s.add(fn);
  return () => { s!.delete(fn); };
}
export const isLive = () => up;
export function useLive(): boolean {
  const [v, setV] = useState(up);
  useEffect(() => { statusFns.add(setV); setV(up); return () => { statusFns.delete(setV); }; }, []);
  return v;
}
