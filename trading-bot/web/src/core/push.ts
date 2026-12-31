// Push notifications of this browser (server side: backend/push.js). The browser hands out an address, the server sends to it, the service worker (public/sw.js) shows it.
import { api } from './api';
import { createStore } from './store';

export type PushState = 'unknown' | 'none' | 'install' | 'blocked' | 'off' | 'on';   // none: this browser cannot; install: an iPhone, where it only works from the Home Screen
const store = createStore<{ state: PushState }>({ state: 'unknown' }); const WANT = 'tb_push';
const wanted = () => { try { return localStorage.getItem(WANT) === '1'; } catch { return false; } }; const want = (on: boolean) => { try { on ? localStorage.setItem(WANT, '1') : localStorage.removeItem(WANT); } catch { /* private mode */ } };   // kept over a reload and a sign-out
export const usePush = () => store.use().state;
const iphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const registration = async () => (await navigator.serviceWorker.getRegistration()) || null;
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function current(): Promise<PushState> {
  if (!able()) return iphone() && !installed() ? 'install' : 'none'; const reg = await registration(); if (!reg) return 'none';
  if (Notification.permission === 'denied') return 'blocked'; return Notification.permission === 'granted' && wanted() && (await reg.pushManager.getSubscription()) ? 'on' : 'off';
}
async function register(hello: boolean) {
  const reg = await registration(); if (!reg) throw new Error('no service worker'); const { key } = await api<{ key: string }>('/push/key'); let sub = await reg.pushManager.getSubscription(); const k = bytes(key);
  const old = sub?.options?.applicationServerKey; if (sub && old && String(new Uint8Array(old)) !== String(k)) { await sub.unsubscribe(); sub = null; }   // the server has a new key
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k }); await api('/push/subscribe', { subscription: sub.toJSON(), hello });
}
/** After signing in: tells the server again that this browser listens (it may be another person now, or the address changed). */
export async function syncPush() { try { if (able() && Notification.permission === 'granted' && wanted()) await register(false); } catch { /* next time */ } try { store.set({ state: await current() }); } catch { store.set({ state: 'none' }); } }
/** From a tap only: browsers ignore the question otherwise. */
export async function enablePush() { const p = await Notification.requestPermission(); if (p !== 'granted') { store.set({ state: p === 'denied' ? 'blocked' : 'off' }); return; } await register(true); want(true); store.set({ state: 'on' }); }
export async function disablePush() {
  want(false); store.set({ state: able() && Notification.permission === 'denied' ? 'blocked' : 'off' }); const sub = able() ? await (await registration())?.pushManager.getSubscription() : null; if (!sub) return;
  await api('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {});
}
/** Logging out on purpose: this phone stops getting messages about the account. Must finish before the session ends. */
export async function leavePush() { try { const sub = able() ? await (await registration())?.pushManager.getSubscription() : null; if (sub) await api('/push/unsubscribe', { endpoint: sub.endpoint }); } catch { /* the server drops dead addresses by itself */ } }
