// Small messages at the bottom of the screen ("Update available", "You will be signed out soon"). Rendered by components/Toast.tsx.
import { createStore } from './store';

export interface Toast { id: string; text: string; tone?: 'info' | 'warn'; action?: { label: string; run: () => void }; ttl?: number }
export const toasts = createStore<{ items: Toast[] }>({ items: [] });
const timers = new Map<string, number>();

export function dismissToast(id: string) { window.clearTimeout(timers.get(id)); timers.delete(id); toasts.set((s) => ({ items: s.items.filter((t) => t.id !== id) })); }
// ttl 0 keeps it until dismissed. Showing a toast with the same id replaces the old one.
export function showToast(t: Omit<Toast, 'id'> & { id?: string }): string {
  const id = t.id || `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`; const ttl = t.ttl ?? 6000;
  toasts.set((s) => ({ items: [...s.items.filter((x) => x.id !== id), { ...t, id }].slice(-3) }));
  window.clearTimeout(timers.get(id)); if (ttl > 0) timers.set(id, window.setTimeout(() => dismissToast(id), ttl));
  return id;
}
