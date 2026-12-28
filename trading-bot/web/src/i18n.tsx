// Runtime translation. English strings live in the code: t('Home'), t('Active until {date}', { date }). When another language is chosen the
// strings a screen actually shows are collected, asked of the server's translation API in batches (at most 80 per request), saved in
// localStorage (per language, tied to this build) and shown as soon as they arrive. English is shown meanwhile and whenever a string
// has no translation: the interface never waits for the network, and nothing is requested while rendering (only once, shortly after).
// Never pass user data through t(): only fixed words, with {placeholders} filled in afterwards.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from './api';
import { Icon } from './components/Icon';
import { cx } from './util';

export interface LangInfo { code: string; name: string; native: string; rtl: boolean }
export interface I18nConfig { enabled: boolean; defaultLang: string; languages: LangInfo[] }

const LS_LANG = 'tb_lang'; const LS_CACHE = 'tb_i18n:';
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
const MAX_BATCH = 80; const FRESH_MS = 24 * 3600 * 1000; const MAX_LEN = 3000;
const OFF: I18nConfig = { enabled: false, defaultLang: 'en', languages: [] };

let cfg: I18nConfig = OFF;
let lang = 'en';
let version = 0;
const maps: Record<string, Record<string, string>> = {};
const freshAt: Record<string, number> = {};
const skip = new Set<string>();                    // strings the server could not translate this session: not asked again
const queued = new Map<string, Set<string>>();
const gaveUp = new Set<string>();                  // languages whose requests failed this session: English from here on, retried on the next page load
const loaded = new Set<string>();
const listeners = new Set<() => void>();
let flushTimer: number | undefined; let saveTimer: number | undefined; let running = false;

const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const bump = () => { version++; listeners.forEach((f) => f()); };
const store = { get: (): string | null => { try { return localStorage.getItem(LS_LANG); } catch { return null; } }, set: (v: string) => { try { localStorage.setItem(LS_LANG, v); } catch { /* private mode */ } } };

function readCache(code: string) {
  if (loaded.has(code)) return; loaded.add(code); maps[code] = maps[code] || {};
  try {
    const raw = localStorage.getItem(LS_CACHE + code); if (!raw) return;
    const j = JSON.parse(raw) as { b?: string; at?: number; m?: Record<string, string> };
    if (j.b !== BUILD || !j.m || typeof j.m !== 'object') { localStorage.removeItem(LS_CACHE + code); return; }
    for (const k of Object.keys(j.m)) if (typeof j.m[k] === 'string') maps[code][k] = j.m[k];
    freshAt[code] = typeof j.at === 'number' ? j.at : 0;
  } catch { /* a damaged cache is just ignored */ }
}
function saveCache(code: string) {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => { try { localStorage.setItem(LS_CACHE + code, JSON.stringify({ b: BUILD, at: freshAt[code] || Date.now(), m: maps[code] || {} })); } catch { /* full or private mode: translations just are not remembered */ } }, 400);
}
function enqueue(code: string, s: string) {
  if (gaveUp.has(code) || s.length > MAX_LEN || skip.has(code + '\u0000' + s)) return;
  let q = queued.get(code); if (!q) { q = new Set(); queued.set(code, q); }
  if (q.has(s)) return; q.add(s);
  window.clearTimeout(flushTimer); flushTimer = window.setTimeout(flush, 250);
}
async function flush() {
  if (running) return; running = true;
  try {
    for (;;) {
      const code = lang; const q = queued.get(code);
      if (code === 'en' || !q || !q.size || gaveUp.has(code)) break;
      const batch = Array.from(q).slice(0, MAX_BATCH); batch.forEach((s) => q.delete(s));
      try {
        const r = await api<{ translations?: Record<string, string> }>('/i18n/translate', { lang: code, strings: batch }, false);
        const m = (maps[code] = maps[code] || {}); let changed = false;
        for (const s of batch) { const v = r.translations && r.translations[s]; if (typeof v === 'string' && v.trim()) { if (m[s] !== v) { m[s] = v; changed = true; } } else skip.add(code + '\u0000' + s); }
        if (changed) { saveCache(code); bump(); }
      } catch { gaveUp.add(code); q.clear(); break; }   // offline, rate limited, language switched off: keep English, do not loop
    }
  } finally { running = false; }
}

// What the screen asks for. Looks the string up; unknown strings are queued (once) for the batch request and shown in English for now.
export function tr(s: string, vars?: Record<string, string | number>): string {
  let out = s;
  if (lang !== 'en' && cfg.enabled) {
    const hit = maps[lang] && maps[lang][s];
    if (hit !== undefined) out = hit; else enqueue(lang, s);
  }
  return vars ? out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : out;
}
export function useT() { useSyncExternalStore(subscribe, () => version, () => 0); return tr; }

function applyDir() {
  const info = cfg.languages.find((l) => l.code === lang);
  const el = document.documentElement; el.setAttribute('lang', lang); el.setAttribute('dir', info && info.rtl ? 'rtl' : 'ltr');
}
function activate() {
  applyDir(); if (lang === 'en') return;
  readCache(lang);
  // An old cache is shown at once and quietly asked again, so an admin's corrections reach everybody within a day.
  if (Date.now() - (freshAt[lang] || 0) > FRESH_MS) { freshAt[lang] = Date.now(); Object.keys(maps[lang] || {}).forEach((k) => enqueue(lang, k)); }
}
// Called once the site's config is known (config.i18n). Chooses the saved language, else the server's default, else English.
export function initI18n(c: I18nConfig | undefined | null) {
  cfg = c && c.enabled && Array.isArray(c.languages) && c.languages.length > 1 ? c : OFF;
  const ok = (code: string | null) => !!code && cfg.languages.some((l) => l.code === code);
  const saved = store.get();
  lang = !cfg.enabled ? 'en' : ok(saved) ? (saved as string) : ok(cfg.defaultLang) ? cfg.defaultLang : 'en';
  activate(); bump();
}
export function setLanguage(code: string) {
  if (!cfg.enabled || !cfg.languages.some((l) => l.code === code) || code === lang) return;
  lang = code; store.set(code); activate(); bump();
}
export function useLang() {
  useSyncExternalStore(subscribe, () => version, () => 0);
  return { lang, cfg, enabled: cfg.enabled, languages: cfg.languages, current: cfg.languages.find((l) => l.code === lang) || null, set: setLanguage };
}
export const pickerOn = () => cfg.enabled;

// The list of languages, as a menu under a header button or as plain radio rows (Profile).
function Options({ onPick, inline }: { onPick?: () => void; inline?: boolean }) {
  const { lang: cur, languages, set } = useLang(); const t = useT();
  return (
    <div className={cx('x-langlist', inline && 'inline')} role={inline ? 'radiogroup' : 'menu'} aria-label={t('Language')}>
      {languages.map((l) => (
        <button key={l.code} type="button" role={inline ? 'radio' : 'menuitemradio'} aria-checked={cur === l.code} lang={l.code} dir={l.rtl ? 'rtl' : 'ltr'} className={cx('x-langopt', cur === l.code && 'on')} onClick={() => { set(l.code); onPick?.(); }}>
          <span className="x-lang-n"><b>{l.native}</b>{l.native !== l.name && <small>{l.name}</small>}</span>
          {cur === l.code && <Icon name="check" size={18} />}
        </button>
      ))}
    </div>
  );
}
export function LanguageList() { const { enabled } = useLang(); return enabled ? <Options inline /> : null; }

export function LanguagePicker() {
  const t = useT(); const { enabled, current, lang: cur } = useLang();
  const [open, setOpen] = useState(false); const wrap = useRef<HTMLDivElement>(null); const btn = useRef<HTMLButtonElement>(null);
  const close = useCallback((back: boolean) => { setOpen(false); if (back) btn.current?.focus(); }, []);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(true); };
    document.addEventListener('pointerdown', down); document.addEventListener('keydown', key);
    wrap.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open, close]);
  if (!enabled) return null;
  return (
    <div className="x-pop-wrap" ref={wrap}>
      <button ref={btn} type="button" className="x-hbtn" aria-label={`${t('Language')}: ${current ? current.native : cur}`} aria-haspopup="menu" aria-expanded={open} title={t('Language')} onClick={() => setOpen(!open)}>
        <Icon name="globe" size={20} /><em aria-hidden="true">{cur.toUpperCase()}</em>
      </button>
      {open && <div className="x-pop" role="presentation"><Options onPick={() => close(true)} /></div>}
    </div>
  );
}
