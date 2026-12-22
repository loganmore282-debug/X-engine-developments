
'use strict';
(function () {
  // A long press on a row must never open the phone's Copy / Select all / Web search bar (it also fights the hold-to-drag on rows). Typing fields stay normal.
  document.documentElement.classList.add('nc');
  const inForm = t => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable === true);
  document.addEventListener('contextmenu', e => { if (!inForm(e.target)) e.preventDefault(); }, true);
  ['selectstart', 'dragstart'].forEach(n => document.addEventListener(n, e => { if (!inForm(e.target)) e.preventDefault(); }, true));
  document.addEventListener('selectionchange', () => { const s = window.getSelection && window.getSelection(); if (s && !s.isCollapsed && !inForm(document.activeElement)) s.removeAllRanges(); });
  const I={users:'<circle cx="9" cy="8" r="3.4"/><path d="M2.8 20c.4-3.6 3-5.6 6.2-5.6s5.8 2 6.2 5.6"/><circle cx="17.2" cy="9.2" r="2.6"/><path d="M16.6 14.6c2.9 0 4.4 1.8 4.7 4.6"/>',trash:'<path d="M4 7h16M9 7V4.5A1.5 1.5 0 0110.5 3h3A1.5 1.5 0 0115 4.5V7M6 7l.9 12.2A2 2 0 008.9 21h6.2a2 2 0 002-1.8L18 7M10 11v6M14 11v6"/>',home:'<path d="M4 11l8-7 8 7v9H4z"/>',cat:'<path d="M4 6h16M4 12h16M4 18h16"/>',gift:'<rect x="4" y="9" width="16" height="11" rx="2" /><path d="M12 9v11M3 9h18M12 9c-3 0-4-4-1-4s2 4 1 4zm0 0c3 0 4-4 1-4"/>',hist:'<circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2"/>',lock:'<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3M12 15.2v1.6"/>',ball:'<circle cx="12" cy="12" r="9"/><path stroke-width="1.5" d="M12 8.8L15.04 11.01L13.88 14.59L10.12 14.59L8.96 11.01zM12 8.8L12 5.8L6.71 4.72M12 5.8L17.29 4.72M15.04 11.01L17.9 10.08L17.29 4.72M17.9 10.08L20.56 14.78M13.88 14.59L15.64 17.02L20.56 14.78M15.64 17.02L12 21M10.12 14.59L8.36 17.02L12 21M8.36 17.02L3.44 14.78M8.96 11.01L6.1 10.08L3.44 14.78M6.1 10.08L6.71 4.72"/>',star:'<path d="M12 3.5L14.47 9.5L20.94 9.99L15.99 14.2L17.53 20.5L12 17.1L6.47 20.5L8.01 14.2L3.06 9.99L9.53 9.5z"/>',goal:'<path d="M3 21V6h18v15"/><path stroke-width="1.5" d="M9 6v15M15 6v15M3 11.5h18M3 16.5h18"/>',cal:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M8 15h.01M12 15h.01M16 15h.01"/>',back:'<path d="M15.5 5l-7 7 7 7"/>',check:'<path d="M5 12l5 5 9-10"/>',copy:'<rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 012-2h9"/>',ext:'<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',mon:'<path d="M12 2.5V5M12 19v2.5M16.5 8.2C16.2 6.4 14.4 5 12 5S7.5 6.3 7.5 8.4c0 4.4 9 2.3 9 7 0 2.2-2 3.6-4.5 3.6s-4.2-1.3-4.5-3.1"/>',gear:'<path d="M10.29 5.62L10.56 2.91L13.44 2.91L13.71 5.62A6.6 6.6 0 0 1 16.67 7.33L19.15 6.21L20.59 8.7L18.38 10.29A6.6 6.6 0 0 1 18.38 13.71L20.59 15.3L19.15 17.79L16.67 16.67A6.6 6.6 0 0 1 13.71 18.38L13.44 21.09L10.56 21.09L10.29 18.38A6.6 6.6 0 0 1 7.33 16.67L4.85 17.79L3.41 15.3L5.62 13.71A6.6 6.6 0 0 1 5.62 10.29L3.41 8.7L4.85 6.21L7.33 7.33A6.6 6.6 0 0 1 10.29 5.62z"/><circle cx="12" cy="12" r="2.8"/>',list:'<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',moon:'<path d="M12 3a6 6 0 009 9 9 9 0 11-9-9z"/>',share:'<circle cx="6" cy="12" r="2.500" /><circle cx="18" cy="6" r="2.500" /><circle cx="18" cy="18" r="2.500" /><path d="M8.300 11l7.400-4M8.300 13l7.400 4"/>',trend:'<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>'};
  // Bottom-bar icons traced pixel-for-pixel from the owner's pictures (filled shapes, 24 x 24 box).
  const IF = {news:'M9.38 23.27L9.50 23.24L9.65 23.15L9.82 22.99L9.93 22.81L9.98 22.63L9.97 22.33L9.92 22.16L9.87 22.06L9.72 21.90L9.51 21.75L9.33 21.70L9.18 21.69L4.56 21.68L4.29 21.62L4.02 21.53L3.70 21.31L3.59 21.22L3.39 20.98L3.29 20.80L3.19 20.55L3.14 20.30L3.12 20.04L3.12 3.83L3.18 3.47L3.23 3.33L3.38 3.04L3.59 2.78L3.70 2.68L3.95 2.52L4.13 2.43L4.31 2.38L4.70 2.32L4.73 2.36L4.75 3.40L4.84 3.85L4.94 4.12L5.15 4.48L5.41 4.80L5.67 5.03L5.96 5.23L6.17 5.34L6.42 5.43L6.64 5.49L6.92 5.54L10.62 5.53L10.94 5.48L11.26 5.38L11.48 5.28L11.80 5.08L11.94 4.98L12.19 4.73L12.39 4.48L12.59 4.12L12.75 3.65L12.80 3.26L12.81 2.36L12.83 2.32L13.13 2.34L13.52 2.48L13.83 2.68L14.04 2.90L14.15 3.04L14.25 3.22L14.35 3.47L14.40 3.72L14.42 3.97L14.42 7.99L14.44 8.17L14.48 8.31L14.54 8.42L14.64 8.55L14.74 8.65L14.96 8.77L15.10 8.80L15.25 8.81L15.50 8.76L15.62 8.71L15.77 8.60L15.93 8.40L15.97 8.31L16.02 8.14L16.04 3.94L16.02 3.65L15.97 3.29L15.82 2.77L15.67 2.43L15.47 2.11L15.12 1.68L14.70 1.32L14.31 1.07L13.99 0.92L13.45 0.76L13.13 0.71L12.77 0.70L4.74 0.70L4.41 0.71L4.09 0.76L3.59 0.91L3.24 1.07L2.69 1.42L2.33 1.77L2.02 2.18L1.76 2.65L1.61 3.08L1.52 3.58L1.51 20.04L1.52 20.40L1.57 20.73L1.72 21.23L1.87 21.56L2.08 21.91L2.33 22.23L2.63 22.52L2.98 22.78L3.23 22.93L3.73 23.14L4.13 23.25L4.41 23.29L4.70 23.30L9.18 23.30ZM10.51 3.91L10.30 3.93L7.14 3.93L7.00 3.92L6.85 3.87L6.67 3.77L6.57 3.67L6.41 3.44L6.37 3.29L6.35 3.15L6.35 2.36L6.39 2.31L11.16 2.31L11.19 2.36L11.19 3.11L11.18 3.29L11.13 3.44L11.03 3.62L10.87 3.77L10.69 3.87ZM12.16 8.75L12.30 8.71L12.41 8.65L12.48 8.61L12.64 8.46L12.75 8.24L12.80 8.10L12.81 7.96L12.79 7.81L12.75 7.67L12.59 7.42L12.41 7.27L12.30 7.22L12.13 7.16L5.42 7.16L5.24 7.22L5.13 7.27L4.95 7.42L4.80 7.63L4.74 7.85L4.75 8.14L4.80 8.28L4.90 8.46L5.06 8.61L5.13 8.66L5.38 8.76L11.95 8.77ZM9.38 11.97L9.50 11.94L9.61 11.87L9.82 11.69L9.87 11.61L9.97 11.37L9.99 11.18L9.97 11.04L9.91 10.86L9.77 10.65L9.60 10.50L9.33 10.40L5.39 10.40L5.13 10.50L4.95 10.65L4.80 10.86L4.75 11.04L4.74 11.18L4.75 11.36L4.80 11.51L4.85 11.61L5.06 11.84L5.22 11.94L5.38 11.98L5.60 12.00L9.15 12.00ZM16.52 23.27L16.91 23.24L17.68 23.09L18.19 22.93L18.91 22.63L19.36 22.38L19.91 22.02L20.38 21.62L20.87 21.12L21.22 20.69L21.58 20.15L21.88 19.58L22.13 18.96L22.28 18.47L22.43 17.75L22.49 17.14L22.48 16.49L22.42 15.92L22.28 15.20L22.13 14.70L21.88 14.09L21.57 13.52L21.21 12.98L20.83 12.51L20.31 12.01L19.80 11.60L19.27 11.26L18.80 11.00L18.04 10.70L17.26 10.49L16.93 10.45L16.35 10.40L15.64 10.39L15.14 10.44L14.35 10.60L13.63 10.85L13.06 11.10L12.55 11.40L12.13 11.70L11.76 12.01L11.24 12.51L10.86 12.98L10.50 13.52L10.19 14.09L9.94 14.70L9.79 15.17L9.64 15.88L9.58 16.49L9.59 17.18L9.64 17.78L9.79 18.50L9.95 19.00L10.20 19.61L10.55 20.25L10.90 20.76L11.26 21.20L11.86 21.77L12.32 22.13L12.89 22.48L13.52 22.79L14.05 22.99L14.60 23.14L15.50 23.28L16.07 23.30ZM13.85 15.20L13.78 15.21L13.71 15.17L12.27 14.31L12.03 14.16L12.02 14.13L12.27 13.77L12.63 13.39L12.99 13.07L13.43 12.76L13.99 12.46L14.48 12.26L14.78 12.17L15.21 12.09L15.23 12.15L15.22 14.05ZM18.30 15.21L18.22 15.21L16.85 14.05L16.84 12.15L16.86 12.09L17.26 12.16L17.59 12.26L18.08 12.46L18.64 12.76L19.08 13.08L19.41 13.37L19.76 13.73L20.05 14.13L20.04 14.16L19.80 14.31ZM7.65 15.20L7.78 15.17L7.89 15.12L8.04 15.02L8.14 14.91L8.25 14.70L8.30 14.45L8.26 14.16L8.17 13.98L8.04 13.83L7.78 13.67L7.64 13.62L7.50 13.61L5.39 13.62L5.24 13.67L5.06 13.78L4.89 13.95L4.80 14.09L4.75 14.27L4.74 14.41L4.75 14.59L4.80 14.74L4.95 14.97L5.06 15.07L5.24 15.17L5.38 15.22L5.56 15.23L7.46 15.23ZM17.04 18.05L15.07 18.05L15.00 18.04L14.58 16.82L14.57 16.71L14.84 16.46L16.00 15.50L16.07 15.50L17.23 16.46L17.51 16.71L17.49 16.82L17.09 18.00L17.07 18.04ZM12.27 19.88L12.23 19.87L12.06 19.65L11.81 19.26L11.66 18.96L11.50 18.61L11.30 17.92L11.20 17.25L11.20 16.57L11.25 16.06L11.30 15.83L11.35 15.67L11.37 15.64L12.74 16.44L12.79 16.49L12.82 16.74L13.41 18.43L13.36 18.54ZM19.80 19.84L18.71 18.54L18.66 18.43L19.26 16.71L19.28 16.49L19.34 16.44L20.70 15.64L20.73 15.67L20.76 15.78L20.81 16.03L20.87 16.60L20.86 17.25L20.77 17.85L20.61 18.43L20.41 18.91L20.06 19.54L19.87 19.79ZM7.40 18.43L7.51 18.39L7.68 18.30L7.86 18.11L7.96 17.93L8.01 17.68L7.96 17.39L7.90 17.25L7.75 17.06L7.61 16.96L7.50 16.90L7.34 16.85L7.21 16.84L5.39 16.85L5.24 16.90L5.06 17.01L4.95 17.10L4.80 17.32L4.75 17.50L4.74 17.64L4.75 17.82L4.80 17.96L4.95 18.20L5.06 18.30L5.22 18.39L5.38 18.45L5.56 18.46L7.18 18.46ZM16.36 21.66L16.00 21.68L15.35 21.64L14.78 21.52L14.35 21.38L13.99 21.22L13.52 20.97L13.50 20.94L13.50 20.91L14.47 19.69L14.60 19.67L17.58 19.67L18.57 20.91L18.57 20.94L18.55 20.97L18.19 21.17L17.97 21.27L17.43 21.48L16.79 21.63Z'};
  const ic = (n, c = 'currentColor', s = 18) => IF[n] ? `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="${c}" stroke="none"><path fill-rule="evenodd" d="${IF[n]}"/></svg>` : `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${I[n] || ''}</svg>`;
  const FL = `<svg width="10.8" height="14" viewBox="0 0 19.33 25" style="margin-left:5px;flex:none" aria-label="Hot"><path d="M10.37 25.00C9.35 25.06 9.85 25.07 8.82 24.94C7.80 24.82 8.30 24.92 7.29 24.62C6.29 24.32 6.77 24.50 5.82 24.04C4.87 23.59 5.32 23.84 4.43 23.25C3.55 22.66 3.96 22.98 3.17 22.27C2.39 21.56 2.74 21.93 2.07 21.12C1.41 20.31 1.70 20.73 1.17 19.84C0.65 18.94 0.86 19.40 0.50 18.44C0.14 17.49 0.27 17.97 0.10 16.97C-0.07 15.96 -0.05 16.46 0.00 15.43C0.05 14.40 -0.04 14.91 0.24 13.87C0.52 12.82 0.33 13.26 0.85 12.30C1.38 11.34 1.14 11.40 1.82 10.98C2.50 10.56 2.18 10.56 2.89 11.05C3.60 11.53 3.19 11.65 3.94 12.44C4.69 13.23 4.31 13.22 5.14 13.41C5.97 13.61 5.77 13.60 6.43 13.02C7.08 12.44 6.93 12.63 7.10 11.68C7.27 10.73 7.20 11.17 6.93 10.16C6.66 9.14 6.70 9.64 6.29 8.63C5.88 7.62 5.94 8.12 5.70 7.13C5.45 6.13 5.49 6.63 5.56 5.65C5.63 4.67 5.54 5.17 5.89 4.19C6.24 3.20 6.04 3.68 6.61 2.69C7.19 1.71 6.90 2.07 7.62 1.23C8.34 0.38 8.01 0.58 8.78 0.17C9.55 -0.24 9.22 -0.26 9.94 0.00C10.67 0.26 10.39 0.15 10.96 0.96C11.54 1.78 11.26 1.46 11.67 2.44C12.09 3.41 11.77 2.96 12.21 3.88C12.65 4.80 12.39 4.35 12.98 5.20C13.57 6.04 13.27 5.62 13.99 6.41C14.70 7.19 14.36 6.79 15.12 7.56C15.89 8.33 15.54 7.93 16.28 8.71C17.03 9.49 16.71 9.08 17.37 9.90C18.03 10.72 17.76 10.28 18.27 11.18C18.78 12.07 18.57 11.61 18.90 12.58C19.23 13.55 19.11 13.06 19.25 14.08C19.40 15.09 19.37 14.59 19.33 15.62C19.30 16.65 19.36 16.15 19.16 17.17C18.95 18.19 19.09 17.70 18.72 18.68C18.36 19.66 18.58 19.20 18.05 20.11C17.52 21.02 17.81 20.60 17.14 21.41C16.48 22.23 16.83 21.85 16.04 22.56C15.25 23.26 15.66 22.95 14.78 23.52C13.89 24.08 14.34 23.85 13.39 24.26C12.43 24.68 12.91 24.52 11.91 24.77C10.90 25.01 11.40 24.94 10.37 25.00z" fill="#fe993f"/></svg>`;   // traced from the owner's betPawa flame (solid #fe993f)
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ugx = n => 'UGX ' + Number(n || 0).toLocaleString('en-US');
  const od = n => Number(n).toFixed(2);
  let THEME = 'dark'; try { THEME = localStorage.getItem('kt_theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'); } catch (_) {}
  document.body.className = THEME;
  const base = location.pathname.replace(/[^/]*$/, '');
  let KEY = ''; try { KEY = sessionStorage.getItem('kt_key') || ''; } catch (_) {}
  const inflight = new Map();
  function api(path, method, body) {   // a write sent twice at the same moment (double tap) is only sent once
    const m = method || 'GET'; if (m === 'GET') return api0(path, m, body);
    const k = m + ' ' + path + ' ' + (body ? JSON.stringify(body) : ''); if (inflight.has(k)) return inflight.get(k);
    const pr = api0(path, m, body); inflight.set(k, pr); const done = () => inflight.delete(k); pr.then(done, done); return pr;
  }
  async function api0(path, method, body) {
    let r; try { r = await fetch(base + 'api' + path, { method: method || 'GET', headers: Object.assign({ 'x-admin-key': KEY }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined }); } catch (_) { throw new Error('No connection.'); }
    let d = {}; try { d = await r.json(); } catch (_) {}
    if (r.status === 401) { KEY = ''; try { sessionStorage.removeItem('kt_key'); } catch (_) {} const e = new Error(d.error || 'Wrong key.'); e.auth = true; throw e; }
    if (!r.ok) throw new Error(d.error || 'Something went wrong.');
    return d;
  }
  let toastT; function toast(m) { const o = document.querySelector('.toast'); if (o) o.remove(); const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3000); }
  const app = $('app');
  const SPN = '<svg class="spn" viewBox="0 0 36 36" aria-label="Loading">' + [0,1,2,3,4,5,6,7].map(i => `<line x1="18" y1="3.5" x2="18" y2="10.5" transform="rotate(${i * 45} 18 18)" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>`).join('') + '</svg>';
  const LOADING = `<div class="lw"><div class="ld">${SPN}</div></div>`; // blank page + one spinner that only shows if loading takes a moment
  let FX = false;       // true while a page the person just opened is being drawn: it fades in once
  const AN = [['list', 'Categories', 'cats'], ['ball', 'Games', 'games'], ['news', 'News', 'news'], ['mon', 'Sales', 'sales'], ['users', 'Users', 'users'], ['gear', 'Settings', 'set']];
  const nav = on => `<div class="nav">${AN.map(([k, l, t]) => `<div data-tab="${t}" class="${t === on ? 'on' : ''}">${ic(k, 'currentColor', 21)}${l}</div>`).join('')}</div>`;
  // Changing the theme: the new colours spread out as a circle from the toggle button (View Transitions; a flat circle where the browser lacks them).
  function themeSwap(btn, apply) {
    const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
    if (document.startViewTransition) {
      const t = document.startViewTransition(apply);
      t.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 700, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
      return;
    }
    const cv = document.createElement('div'); cv.style.cssText = `position:fixed;inset:0;z-index:99;pointer-events:none;background:${THEME === 'light' ? '#161a1d' : '#f2f2f2'};clip-path:circle(0px at ${x}px ${y}px)`; document.body.appendChild(cv);
    const an = cv.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 600, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
    an.onfinish = () => { apply(); cv.remove(); };
  }
  const TG = () => `<div class="ibtn" id="tg">${ic(THEME === 'light' ? 'moon' : 'sun', '#a0e31a', 17)}</div>`;
  const CR = c => `<div class="catrow" data-edit="${esc(c.id)}"><div class="ic">${ic(c.icon || 'ball', '#8dc73f', 24)}</div><div class="mid"><b>${esc(c.name)}${c.hot ? FL : ''}</b><small>${c.games} game${c.games === 1 ? '' : 's'} today &middot; ${c.free ? 'free' : 'paid'}${c.hot ? ' &middot; hot' : ''}</small>${c.yesterday ? `<span class="yc">${ic('check', '#112500', 11)}Yesterday ${c.yesterday.won}/${c.yesterday.total} won</span>` : ''}</div><div class="pr"><div class="p">${c.free ? 'FREE' : ugx(c.price)}</div>${c.free ? '' : `<div class="l">${ic('lock', 'currentColor', 11)}Locked</div>`}</div></div>`;
  // the day a Games page shows: 'y' yesterday, 't' today, 'n' tomorrow, or a chosen date YYYY-MM-DD
  const dayArg = () => S.gday === 'y' ? 'yesterday' : S.gday === 'n' ? 'tomorrow' : /^\d{4}-\d\d-\d\d$/.test(S.gday) ? S.gday : 'today';
  const dayName = () => S.gday === 'y' ? 'yesterday' : S.gday === 'n' ? 'tomorrow' : /^\d{4}-\d\d-\d\d$/.test(S.gday) ? niceDay(S.gday) : 'today';
  const niceDay = d => { const t = new Date(d + 'T00:00:00Z'); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][t.getUTCDay()] + ' ' + t.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][t.getUTCMonth()]; };
  const AF = (a, id, v, extra) => `<div class="lbl" style="padding:8px 0 5px">${a}</div><div class="inpf"><input id="${id}" value="${esc(v)}" ${extra || ''}></div>`;
  const SW = (id, on) => `<div class="sw ${on ? '' : 'off'}" id="${id}" data-on="${on ? 1 : 0}"></div>`;
  let tab = 'cats', S = { user: null, uq: '', uf: 'all', news: null, npic: undefined, cats: [], gcat: '', gday: 't', editing: null, eg: null, bulk: null };

  function shell(title, right, inner, on, back) { if (on && on !== tab) { const st = new Error('stale'); st.stale = true; throw st; }   // an old tab's late answer never draws over the tab that is open now
    app.innerHTML = `<div class="top"><div class="t2">${back ? `<span class="bk" id="bk">${ic('back', '#fff', 20)}</span>` : ''}${title}</div><div class="tr">${right || ''}${TG()}</div></div><div class="sc${FX ? ' fx' : ''}">${inner}</div>${nav(on)}`; app.querySelectorAll('[data-tab]').forEach(e => e.onclick = () => { tab = e.getAttribute('data-tab'); S.editing = null; S.user = null; draw(true); }); $('tg').onclick = () => { const tg = $('tg'); if (tg.__sw) return; tg.__sw = 1; setTimeout(() => { tg.__sw = 0; }, 800); themeSwap(tg, () => { THEME = THEME === 'light' ? 'dark' : 'light'; try { localStorage.setItem('kt_theme', THEME); } catch (_) {} document.body.className = THEME; document.querySelectorAll('#tg').forEach(e => { e.innerHTML = ic(THEME === 'light' ? 'moon' : 'sun', '#a0e31a', 17); }); }); }; const b = $('bk'); if (b) b.onclick = () => { const was = S.user; S.editing = null; S.user = null; draw(false, !!was); }; }
  function login(err) {
    app.innerHTML = `<div class="top"><div class="logo">pawa<b>Tips</b> admin</div></div><div class="sc"><div class="card" style="margin-top:20px"><div class="tm">Admin key</div>${AF('Type your admin key', 'k', '', 'type="password" autocomplete="current-password"')}${err ? `<div class="err">${esc(err)}</div>` : ''}<div class="btn" id="go" style="margin-top:12px">Open admin</div></div></div>`;
    const go = async () => { KEY = $('k').value.trim(); if (!KEY) return; try { $('go').textContent = 'Opening\u2026'; await api('/check'); try { sessionStorage.setItem('kt_key', KEY); } catch (_) {} draw(true); } catch (e) { login(e.message); } };
    $('go').onclick = go; $('k').onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  async function draw0(fn, cached) { try { await fn(cached); } catch (e) { if (e.stale) return; if (e.auth) return login(e.message); toast(e.message); } }
  // Hold a row for a moment, then drag it up or down; on release the new order is saved. Works with a finger (touch) and with a mouse.
  function sortable(box, sel, idAttr, save) {
    if (!box || box.querySelectorAll(sel).length < 2) return;
    const sc = app.querySelector('.sc'); let cand = null, el = null, y0 = 0, sx = 0, sy = 0, ay = 0, tm = 0, lastY = 0, raf = 0, order0 = '', block = 0;
    const ids = () => [...box.querySelectorAll(sel)].map(x => x.getAttribute(idAttr));
    const cancel = () => { clearTimeout(tm); cand = null; };
    const put = () => { el.style.transform = `translateY(${lastY - y0}px) scale(1.012)`; };
    // the row that gets passed glides into its new place instead of jumping
    const glide = (n, from) => { const d = from - n.getBoundingClientRect().top; if (!d) return; n.style.transition = 'none'; n.style.transform = `translateY(${d}px)`; void n.offsetHeight; n.style.transition = 'transform .17s ease'; n.style.transform = ''; setTimeout(() => { n.style.transition = ''; }, 200); };
    const place = () => {                       // swap places once the dragged row's middle passes a neighbour's middle (layout numbers, so gliding rows never confuse it)
      let n; const mid = () => el.offsetTop + el.offsetHeight / 2 + (lastY - y0);
      while ((n = el.nextElementSibling) && n.matches(sel) && mid() > n.offsetTop + n.offsetHeight / 2) { const f = n.getBoundingClientRect().top, t0 = el.offsetTop; n.after(el); y0 += el.offsetTop - t0; glide(n, f); }
      while ((n = el.previousElementSibling) && n.matches(sel) && mid() < n.offsetTop + n.offsetHeight / 2) { const f = n.getBoundingClientRect().top, t0 = el.offsetTop; n.before(el); y0 += el.offsetTop - t0; glide(n, f); }
      put();
    };
    const loop = () => {                        // gentle auto-scroll, only near the edge and only once the finger has really moved
      if (!el) return; const r = sc.getBoundingClientRect(); let d = 0; const z = 64;
      if (Math.abs(lastY - ay) > 14) { if (lastY < r.top + z) d = -Math.ceil(7 * (r.top + z - lastY) / z); else if (lastY > r.bottom - z) d = Math.ceil(7 * (lastY - (r.bottom - z)) / z); }
      if (d) { const b = sc.scrollTop; sc.scrollTop = b + d; const real = sc.scrollTop - b; if (real) { y0 -= real; place(); } }
      raf = requestAnimationFrame(loop);
    };
    const go = () => { if (!cand) return; el = cand; cand = null; y0 = lastY; ay = lastY; order0 = ids().join(','); el.classList.add('lift'); app.classList.add('sorting'); try { navigator.vibrate && navigator.vibrate(18); } catch (_) {} put(); raf = requestAnimationFrame(loop); };
    const end = async () => {
      if (!el) return cancel(); cancelAnimationFrame(raf); el.classList.remove('lift'); el.style.transform = ''; app.classList.remove('sorting'); block = Date.now() + 450; el = null;
      const list = ids(); if (list.join(',') === order0) return;
      try { await save(list); toast('Order saved'); } catch (e) { toast(e.message); } draw();
    };
    const down = (t, y, x) => { const r = t.closest && t.closest(sel); if (!r || !box.contains(r)) return; cand = r; sx = x; sy = y; lastY = y; clearTimeout(tm); tm = setTimeout(go, 380); };
    const mv = (y, x, ev) => { lastY = y; if (el) { if (ev && ev.cancelable) ev.preventDefault(); place(); } else if (cand && (Math.abs(y - sy) > 8 || Math.abs(x - sx) > 8)) cancel(); };
    box.addEventListener('touchstart', ev => { if (ev.touches.length === 1) down(ev.target, ev.touches[0].clientY, ev.touches[0].clientX); else cancel(); }, { passive: true });
    box.addEventListener('touchmove', ev => mv(ev.touches[0].clientY, ev.touches[0].clientX, ev), { passive: false });
    box.addEventListener('touchend', end); box.addEventListener('touchcancel', end);
    box.addEventListener('mousedown', ev => { if (ev.button === 0) down(ev.target, ev.clientY, ev.clientX); });
    window.addEventListener('mousemove', ev => { if (el || cand) mv(ev.clientY, ev.clientX, ev); }); window.addEventListener('mouseup', () => { if (el || cand) end(); });
    box.addEventListener('contextmenu', ev => { if (el || cand) ev.preventDefault(); });
    box.addEventListener('selectstart', ev => { if (el || cand) ev.preventDefault(); });
    box.addEventListener('click', ev => { if (Date.now() < block) { ev.stopPropagation(); ev.preventDefault(); } }, true);
  }
  const SCORES = ['0-0', '1-0', '0-1', '1-1', '2-0', '0-2', '2-1', '1-2', '2-2', '3-0', '0-3', '3-1', '1-3', '3-2', '2-3', '3-3', '4-0', '0-4', '4-1', '1-4', '4-2', '2-4', '4-3', '3-4'];
  const TIPS = [['Home win', 'W1'], ['Draw', 'D'], ['Away win', 'W2'], ['Home or Draw', '1X'], ['Away or Draw', 'X2'], ['Home or Away', '12'], ['Over 1.5 goals'], ['Over 2.5 goals'], ['Over 3.5 goals'], ['Under 2.5 goals'], ['Under 3.5 goals'], ['Both teams to score'], ['Both teams not to score']];
  // A sheet from the bottom to pick the final score with one tap (or type another), used when marking a game won or lost.
  function scoreSheet(title, done) {
    const box = document.createElement('div'); box.className = 'qsw';
    box.innerHTML = `<div class="dim"></div><div class="sheet"><div class="grab"></div><div class="tm" style="margin:6px 0 2px">${esc(title)}</div><div class="lg" style="padding:0 0 8px">Pick the final score (home - away)</div><div class="qs">${SCORES.map(x => `<div class="chip" data-s="${x}">${x}</div>`).join('')}</div><div class="two" style="align-items:flex-end"><div style="flex:1.4">${AF('Other score', 'osc', '', 'maxlength="7" placeholder="5-2"')}</div><div><div class="btn" id="osb" style="margin-top:0">Use it</div></div></div><div class="btn alt" id="nosc" style="margin-top:10px">Save without a score</div></div>`;
    document.body.appendChild(box); const shut = v => { box.remove(); if (v !== null) done(v); };
    box.querySelector('.dim').onclick = () => shut(null);
    box.querySelectorAll('[data-s]').forEach(c => c.onclick = () => shut(c.getAttribute('data-s')));
    box.querySelector('#nosc').onclick = () => shut('');
    box.querySelector('#osb').onclick = () => { const v = box.querySelector('#osc').value.trim(); if (!/^\d{1,2}\s*[-:]\s*\d{1,2}$/.test(v)) return toast('Type the score like 2-1.'); shut(v.replace(/\s/g, '').replace(':', '-')); };
  }
  // A proper dialog instead of the browser's confirm box: icon, title, short text, Cancel and a red action button.
  function ask(title, text, okText, icon, tone) {
    return new Promise(res => {
      const w = document.createElement('div'); w.className = 'dlgw';
      w.innerHTML = `<div class="dim fin"></div><div class="dlg" role="alertdialog"><div class="dic">${ic(icon || 'trash', '#e60000', 26)}</div><div class="dt">${esc(title)}</div><div class="dx">${esc(text)}</div><div class="dbtn"><div class="btn alt" id="dn">Cancel</div><div class="btn red" id="dy">${esc(okText || 'Delete')}</div></div></div>`;
      document.body.appendChild(w); let done = false;
      const close = v => { if (done) return; done = true; document.removeEventListener('keydown', key); const d = w.querySelector('.dlg'); d.classList.add('out'); w.querySelector('.dim').classList.add('fout'); setTimeout(() => { w.remove(); res(v); }, 150); };
      const key = e => { if (e.key === 'Escape') close(false); }; document.addEventListener('keydown', key);
      w.querySelector('.dim').onclick = () => close(false); w.querySelector('#dn').onclick = () => close(false); w.querySelector('#dy').onclick = () => close(true);
    });
  }
  const TT = { cats: 'Admin &middot; Categories', games: 'Games', news: 'Admin &middot; News', sales: 'Admin &middot; Sales', users: 'Admin &middot; Users', set: 'Settings' };
  // fresh = the person just opened this page: draw the header and bottom bar at once with a spinner, then fill in the page.
  const snapForm = () => { const m = {}; app.querySelectorAll('input:not([type=file]),textarea,select').forEach(e => { if (e.id) m[e.id] = e.value; }); app.querySelectorAll('.sw[id]').forEach(e => { m['sw:' + e.id] = e.getAttribute('data-on'); }); return m; };
  const restoreForm = m => { for (const k in m) { if (k.slice(0, 3) === 'sw:') { const e = $(k.slice(3)); if (e && e.getAttribute('data-on') !== m[k]) { e.setAttribute('data-on', m[k]); e.classList.toggle('off', m[k] !== '1'); } } else { const e = $(k); if (e && 'value' in e && e.value !== m[k]) e.value = m[k]; } } };
  // reset = a new form or a finished save: start clean. Otherwise a redraw (a result button, a live update) keeps whatever is typed.
  async function draw(fresh, reset) {
    if (!KEY) return login('');
    const snap = fresh || reset ? null : snapForm(), sc0 = app.querySelector('.sc'), keepY = !fresh && !reset && sc0 ? sc0.scrollTop : 0;   // the page stays where it was unless this is a fresh tab or a form reset
    if (fresh) { FX = false; shell(TT[tab] || 'Admin', '', LOADING, tab); }
    FX = !!fresh;
    try { if (tab === 'cats') await dCats(); else if (tab === 'games') await dGames(); else if (tab === 'news') await dNews(); else if (tab === 'sales') await dSales(); else if (tab === 'users') await dUsers(); else await dSet(); }
    catch (e) { FX = false; if (e.stale) return; if (e.auth) return login(e.message); if (fresh) shell(TT[tab] || 'Admin', '', '<div class="empty">Could not load. Check the connection, then tap the tab again.</div>', tab); toast(e.message); }
    FX = false; if (snap) restoreForm(snap);
    if (keepY) { const sc1 = app.querySelector('.sc'); if (sc1) sc1.scrollTop = keepY; }
  }
  async function dCats(cached) {
    const d = cached && S.cats.length ? { categories: S.cats } : await api('/categories'); S.cats = d.categories;
    const e = S.editing === null ? null : (S.editing ? S.cats.find(x => x.id === S.editing) : { name: '', price: 0, free: false, hot: false, live: false, code: '', link: '', icon: 'ball' });
    if (S.editing && !e) S.editing = null;
    const c = S.editing === null ? null : e;
    const form = c ? `<div class="card" id="frm"><div class="tm" style="margin:0 0 4px">${S.editing ? 'Edit: ' + esc(c.name) : 'New category'}</div>${AF('Name', 'n', c.name, 'maxlength="30"')}<div class="two"><div>${AF('Price (UGX)', 'p', c.price || '', 'inputmode="numeric"')}</div><div><div class="lbl" style="padding:8px 0 5px">Free</div><div style="padding-top:8px">${SW('free', c.free)}</div></div></div>
<div class="lbl" style="padding:8px 0 5px">Picture</div><div class="inpf"><select id="i">${['ball', 'goal', 'star', 'cal'].map(x => `<option value="${x}" ${x === c.icon ? 'selected' : ''}>${{ ball: 'Football', goal: 'Goals', star: 'Star (VIP)', cal: 'Calendar' }[x]}</option>`).join('')}</select></div>
${AF('betPawa booking code', 'cd', c.code, 'maxlength="24"')}${AF('Booking link', 'lk', c.link, 'maxlength="200" inputmode="url"')}
<div class="row" style="margin-top:12px"><span>Hot <small style="color:var(--m)">(shows a flame)</small></span>${SW('hot', c.hot)}</div><div class="row" style="margin-top:12px"><span>Live scores <small style="color:var(--m)">(scores and results are fetched for this category's games)</small></span>${SW('lv', c.live)}</div><div class="btn" id="save" style="margin-top:12px">Save category</div>${S.editing ? '<div class="btn alt" id="del" style="margin-top:10px;color:#e60000;border-color:#e60000">Delete category</div>' : ''}</div>` : '';
    shell('Admin &middot; Categories', '<div class="pill" id="add" style="cursor:pointer">+ Add</div>', `<div style="height:10px"></div>${d.categories.length ? `<div id="cl">${d.categories.map(CR).join('')}</div>${d.categories.length > 1 ? '<div class="hint">Hold a category for a moment, then drag it up or down to move it.</div>' : ''}` : '<div class="empty">No categories yet. Tap + Add to make the first one.</div>'}${form}`, 'cats');
    $('add').onclick = () => { S.editing = ''; draw0(dCats, true).then(() => { const f = $('frm'); if (f) f.scrollIntoView({ block: 'start' }); }); };
    app.querySelectorAll('[data-edit]').forEach(x => x.onclick = () => { S.editing = x.getAttribute('data-edit'); draw0(dCats, true).then(() => { const f = $('frm'); if (f) f.scrollIntoView({ block: 'start' }); }); });
    sortable($('cl'), '.catrow', 'data-edit', list => api('/reorder/categories', 'POST', { ids: list }));
    if (!c) return;
    ['free', 'hot', 'lv'].forEach(id => $(id).onclick = () => { const e2 = $(id), on = e2.getAttribute('data-on') !== '1'; e2.setAttribute('data-on', on ? 1 : 0); e2.classList.toggle('off', !on); });
    $('save').onclick = async () => { const b = { name: $('n').value, price: $('p').value.replace(/[^\d]/g, ''), free: $('free').getAttribute('data-on') === '1', hot: $('hot').getAttribute('data-on') === '1', live: $('lv').getAttribute('data-on') === '1', icon: $('i').value, code: $('cd').value, link: $('lk').value }; try { if (S.editing) await api('/categories/' + S.editing, 'PUT', b); else await api('/categories', 'POST', b); S.editing = null; toast('Saved'); draw(false, true); } catch (e3) { toast(e3.message); } };
    const del = $('del'); if (del) del.onclick = async () => { if (!await ask('Delete this category?', 'Its games go with it. This cannot be undone.')) return; try { await api('/categories/' + S.editing, 'DELETE'); S.editing = null; draw(); } catch (e3) { toast(e3.message); } };
  }
  const EX = 'Tue 23 Dec\n20:00 | Premier League | Liverpool vs Spurs | Both teams to score | 1.72\n21:45 | Serie A | Inter vs Napoli | Over 2.5 goals | 1.85\n\n24/12 20:00 | Arsenal vs Chelsea | Home win | 1.9';
  function bulkCard() {
    const B = S.bulk; if (!B) return '<div class="btn alt" id="bulkb" style="margin:10px 16px 0">Paste many games</div>';
    const rows = B.rows ? B.rows.map((r, i) => `<div class="gd" style="${r.ok ? '' : 'border-color:#e60000'}"><div class="row"><div style="display:flex;gap:6px;flex:1"><div class="inpf" style="width:128px;padding:8px"><input type="date" data-i="${i}" data-f="date" value="${esc(r.date || '')}" title="Date (empty = ${dayName()})"></div><div class="inpf" style="width:74px;padding:8px"><input data-i="${i}" data-f="time" value="${esc(r.time)}" placeholder="20:00" maxlength="5"></div><div class="inpf" style="width:70px;padding:8px"><input data-i="${i}" data-f="odds" value="${esc(r.odds)}" placeholder="odds" inputmode="decimal"></div></div><span class="mini" data-rm="${i}">${ic('trash', 'currentColor', 12)}</span></div><div class="two" style="margin-top:6px"><div class="inpf" style="padding:8px"><input data-i="${i}" data-f="home" value="${esc(r.home)}" placeholder="Home"></div><div class="inpf" style="padding:8px"><input data-i="${i}" data-f="away" value="${esc(r.away)}" placeholder="Away"></div></div><div class="two" style="margin-top:6px"><div class="inpf" style="padding:8px"><input data-i="${i}" data-f="league" value="${esc(r.league)}" placeholder="League"></div><div class="inpf" style="padding:8px"><input data-i="${i}" data-f="tip" value="${esc(r.tip)}" placeholder="Tip"></div></div>${r.ok ? '' : `<div class="err" style="text-align:left;margin:4px 0 0">${esc(r.why)}</div>`}</div>`).join('') : '';
    const bad = B.rows ? B.rows.filter(r => !r.ok).length : 0, undated = B.rows ? B.rows.filter(r => !r.date).length : 0, cutNote = B.rows && B.rows.cut ? `<div class="hint">${B.rows.cut} more game${B.rows.cut === 1 ? ' was' : 's were'} left out: only the first 60 are added at once. Add these, then paste the rest.</div>` : '';
    return `<div class="card" style="margin-top:10px"><div class="row"><div class="tm" style="margin:0">Paste many games</div><span class="mini" id="bulkx">Close</span></div><div class="lg" style="margin:4px 0 8px">One game per line, split with | like this, then tap Arrange. Time, teams ("A vs B"), tip and odds are found for you. Write a date on a line of its own (Tue 23 Dec) to give the games under it that day, or at the start of a game (24/12). With no date, a game goes on the day you have open.</div><div class="lg" style="font-family:ui-monospace,Menlo,monospace;font-size:10.5px;white-space:pre-wrap;margin-bottom:8px">${esc(EX)}</div><div class="inpf"><textarea id="bt" rows="7" placeholder="Paste your games here" style="background:none;border:0;outline:0;color:var(--t);font:inherit;width:100%;resize:vertical">${esc(B.text)}</textarea></div><div class="btn" id="barr" style="margin-top:10px">Arrange</div></div>${B.rows ? (B.rows.length ? `<div class="tot"><span>${B.rows.length} game${B.rows.length === 1 ? '' : 's'} found${bad ? ` &middot; <b style="font-size:13px;color:#e60000">${bad} to fix</b>` : ''}</span><b>${esc(cats().find(c => c.id === S.gcat).name)}</b></div>${cutNote}${rows}<div class="btn ${bad ? 'dis' : ''}" id="badd" style="margin:0 16px 10px">${bad ? 'Fix the red games first' : `Add ${B.rows.length} game${B.rows.length === 1 ? '' : 's'}${undated ? ' (' + (undated === B.rows.length ? '' : undated + ' without a date ') + 'to ' + dayName() + ')' : ''}`}</div>` : '<div class="empty">I could not find any games in that text.</div>') : ''}`;
  }
  const cats = () => S.cats;
  function wireBulk() {
    const open = $('bulkb'); if (open) { open.onclick = () => { S.bulk = { text: '', rows: null }; draw(); }; return; }
    const B = S.bulk; if (!B) return;
    $('bulkx').onclick = () => { S.bulk = null; draw(); };
    $('barr').onclick = () => { B.text = $('bt').value; B.rows = window.ktParse.parse(B.text, S.today); draw(); };
    $('bt').oninput = ev => { B.text = ev.target.value; };
    const recheck = () => { const bad = B.rows.filter(r => !r.ok).length, undated = B.rows.filter(r => !r.date).length, add = $('badd'); if (add) { add.classList.toggle('dis', !!bad); add.textContent = bad ? 'Fix the red games first' : `Add ${B.rows.length} game${B.rows.length === 1 ? '' : 's'}${undated ? ' (' + (undated === B.rows.length ? '' : undated + ' without a date ') + 'to ' + dayName() + ')' : ''}`; } };
    app.querySelectorAll('[data-f]').forEach(inp => inp.oninput = () => {
      const r = B.rows[+inp.getAttribute('data-i')]; r[inp.getAttribute('data-f')] = inp.value;
      r.why = !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? 'kick-off time must look like 20:00' : !r.home || !r.away ? 'no teams' : !r.tip ? 'no tip' : !(Number(r.odds) >= 1.01) ? 'no odds' : ''; r.ok = !r.why;
      const box = inp.closest('.gd'); box.style.borderColor = r.ok ? '' : '#e60000'; let er = box.querySelector('.err'); if (!r.ok && !er) { er = document.createElement('div'); er.className = 'err'; er.style.cssText = 'text-align:left;margin:4px 0 0'; box.appendChild(er); } if (er) { if (r.ok) er.remove(); else er.textContent = r.why; } recheck();
    });
    app.querySelectorAll('[data-rm]').forEach(x => x.onclick = () => { B.rows.splice(+x.getAttribute('data-rm'), 1); draw(); });
    const add = $('badd'); if (add) add.onclick = async () => { if (B.rows.some(r => !r.ok)) return; try { const r = await api('/games/bulk', 'POST', { categoryId: S.gcat, day: dayArg(), games: B.rows.map(r => ({ date: r.date || '', time: r.time, home: r.home, away: r.away, league: r.league, tip: r.tip, odds: r.odds })) }); S.bulk = null; toast(r.added + ' games added'); draw(); } catch (e) { toast(e.message); } };
  }
  // Under each game of a live category: what the server found, and a tap target to fix or change it.
  const LIVE_TXT = { NS: 'Not started', TBD: 'Time to be set', HT: 'Half time', FT: 'Full time', AET: 'Full time (extra time)', PEN: 'Full time (penalties)', PST: 'Postponed', CANC: 'Cancelled', SUSP: 'Paused', INT: 'Paused', ABD: 'Abandoned', AWD: 'Awarded', WO: 'Walkover', BT: 'Break' };
  function liveLine(x) {
    const l = x.live, sc = l && Number.isInteger(l.h) && Number.isInteger(l.a) ? ' ' + l.h + '-' + l.a : '', st = !l ? '' : ['1H', '2H', 'ET', 'P', 'LIVE'].includes(l.s) ? 'Live ' + (l.m != null ? l.m + "'" : '') + sc : (LIVE_TXT[l.s] || l.s) + sc;
    const old = x.liveStale ? ' &middot; not confirmed for a while, so members do not see it as live' : Number.isFinite(x.liveAge) && x.liveAge >= 600 && l && ['1H', '2H', 'ET', 'P', 'LIVE'].includes(l.s) ? ' &middot; checked ' + Math.round(x.liveAge / 60) + ' min ago' : '';
    if (x.fx || x.fx2 || x.fx3) return `<div class="lkc ${x.liveStale ? 'warn' : 'ok'}" data-lk="${esc(x.id)}">${esc(x.fxName || x.fx2Name || x.fx3Name || 'Linked')}${st ? ' &middot; ' + esc(st) : ''}${old}${x.resultBy === 'auto' ? ' &middot; result set automatically' : ''} &middot; Change</div>`;
    if (x.fxNo) return `<div class="lkc off" data-lk="${esc(x.id)}">Not tracked &middot; Change</div>`;
    // why it is still unlinked: the server's own note (it searches as soon as the game exists, one request per day)
    const why = x.fxNote || '';
    return `<div class="lkc warn" data-lk="${esc(x.id)}">${why ? esc(why) : 'Looking for the match...'} &middot; Tap to link it yourself</div>`;
  }
  function linkSheet(gid, done) {
    const box = document.createElement('div'); box.className = 'qsw';
    box.innerHTML = `<div class="dim"></div><div class="sheet"><div class="grab"></div><div class="tm" style="margin:6px 0 2px">Match this game to a real fixture</div><div class="lg" style="padding:0 0 8px">Pick the real match, or search by team or league.</div><div class="inpf"><input id="lkq" placeholder="Search a team or league" maxlength="40"></div><div id="lkl" style="margin-top:8px;max-height:46vh;overflow:auto">${LOADING}</div><div class="two" style="margin-top:10px"><div class="btn alt" id="lkn">Do not track</div><div class="btn alt" id="lka">Look again</div></div></div>`;
    document.body.appendChild(box); const shut = v => { box.remove(); if (v) done(); };
    box.querySelector('.dim').onclick = () => shut(false);
    const load = async () => {
      const list = box.querySelector('#lkl');
      try { const r = await api('/live/candidates?gameId=' + encodeURIComponent(gid) + '&q=' + encodeURIComponent(box.querySelector('#lkq').value.trim())); list.innerHTML = r.matches.length ? r.matches.map(m => `<div class="row" data-fx="${m.id}" style="cursor:pointer"><span>${esc(m.home)} vs ${esc(m.away)}<div class="lg">${esc(m.time)} &middot; ${esc(m.league)}${m.id === r.auto ? ' &middot; best match' : ''}</div></span><span class="mini on">Pick</span></div>`).join('') : '<div class="lg" style="padding:10px 0">No match found. Try another word.</div>'; list.querySelectorAll('[data-fx]').forEach(x => x.onclick = async () => { try { await api('/games/' + gid + '/link', 'POST', { fixtureId: x.getAttribute('data-fx') }); shut(true); } catch (e) { toast(e.message); } }); }
      catch (e) { list.innerHTML = `<div class="err" style="text-align:left;padding:10px 0">${esc(e.message)}</div>`; }
    };
    let qt; box.querySelector('#lkq').oninput = () => { clearTimeout(qt); qt = setTimeout(load, 350); };
    box.querySelector('#lkn').onclick = async () => { try { await api('/games/' + gid + '/link', 'POST', { none: true }); shut(true); } catch (e) { toast(e.message); } };
    box.querySelector('#lka').onclick = async () => { try { await api('/games/' + gid + '/link', 'POST', { fixtureId: null }); toast('Looking again'); shut(true); } catch (e) { toast(e.message); } };
    load();
  }
  async function dGames() {
    const addD = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    const gq = id => api('/games?categoryId=' + encodeURIComponent(id) + '&day=' + dayArg());
    const [cr, g0] = await Promise.all([api('/categories'), S.gcat ? gq(S.gcat).catch(() => null) : null]); const cs = cr.categories; S.cats = cs;   // both at once: one round trip, not two
    if (!cs.length) { shell('Games', '', '<div class="empty">Add a category first.</div>', 'games'); return; }
    let g = g0; if (!cs.find(c => c.id === S.gcat)) { S.gcat = cs[0].id; g = null; } if (!g) g = await gq(S.gcat);
    const cat = cs.find(c => c.id === S.gcat);
    const e = S.eg && g.games.find(x => x.id === S.eg) || { home: '', away: '', league: '', time: '', tip: '', odds: '' };
    if (S.eg && !g.games.find(x => x.id === S.eg)) S.eg = null;
    const rows = g.games.map(x => `<div class="row" data-gid="${esc(x.id)}" style="align-items:flex-start"><span data-ed="${esc(x.id)}" style="cursor:pointer;min-width:0">${esc(x.home)} vs ${esc(x.away)}<div class="lg">${esc(x.time)} &middot; ${esc(x.tip)} &middot; ${od(x.odds)}</div>${cat.live ? liveLine(x) : ''}</span><span class="acts" data-g="${esc(x.id)}"><span class="mini ${x.result === 'won' ? 'on' : ''}" data-r="won">Won</span><span class="mini red ${x.result === 'lost' ? 'on' : ''}" data-r="lost">Lost</span><span class="mini ${x.result === 'void' ? 'on' : ''}" data-r="void">Void</span><span class="mini" data-x="1">${ic('trash', 'currentColor', 12)}</span></span></div>`).join('');
    shell('Games' + (cat.hot ? FL : ''), `<div class="pill"><select id="gc" style="background:none;border:0;color:#a0e31a;font:inherit;font-weight:700;max-width:130px;outline:0">${cs.map(c => `<option value="${esc(c.id)}" ${c.id === S.gcat ? 'selected' : ''} style="color:#161a1d">${esc(c.name)}</option>`).join('')}</select></div>`, `<div class="seg"><div data-d="y" class="${S.gday === 'y' ? 'on' : ''}">Yesterday</div><div data-d="t" class="${S.gday === 't' ? 'on' : ''}">Today</div><div data-d="n" class="${S.gday === 'n' ? 'on' : ''}">Tomorrow</div></div><div class="row" style="margin:8px 16px 0;align-items:center;gap:10px"><span class="lg" style="white-space:nowrap">Games for <b style="color:var(--t)">${esc(niceDay(g.day))}</b></span><div class="inpf" style="flex:1;max-width:170px;padding:6px 8px"><input type="date" id="gdate" value="${esc(g.day)}" min="${esc(addD(g.today, -60))}" max="${esc(addD(g.today, 30))}" title="Pick any date. Members see only today and yesterday; later days stay hidden until their day."></div></div>
${bulkCard()}<div class="card" style="margin-top:6px"><div class="two"><div>${AF('Home', 'h', e.home, 'maxlength="30"')}</div><div>${AF('Away', 'a', e.away, 'maxlength="30"')}</div></div><div class="two"><div>${AF('League', 'l', e.league, 'maxlength="40"')}</div><div>${AF('Kick-off', 'tm', e.time, 'placeholder="20:00" maxlength="5"')}</div></div><div class="two" style="align-items:flex-end"><div style="flex:1.6">${AF('Tip (hidden until paid)', 'tp', e.tip, 'maxlength="60"')}</div><div>${AF('Odds (shown)', 'o', e.odds, 'inputmode="decimal"')}</div></div><div class="lbl" style="padding:8px 0 5px">Quick tips</div><div class="qk" id="qk">${TIPS.map(([t], i) => `<div class="chip" data-q="${i}">${t}</div>`).join('')}</div>${S.eg ? AF('Date (change it to move this game)', 'dt', e.day || g.day, 'type="date"') : ''}<div class="btn" id="addg" style="margin-top:12px">${S.eg ? 'Save game' : 'Add game'}</div>${S.eg ? '<div class="btn alt" id="newg" style="margin-top:8px">New game</div>' : ''}</div>
<div class="tot"><span>Total odds (set automatically)</span><b>${g.totalOdds ? od(g.totalOdds) : '&ndash;'}</b></div><div class="tbl" id="gl">${rows || '<div class="row"><span class="lg">No games here yet.</span></div>'}</div>${g.games.length > 1 ? '<div class="hint">Hold a game for a moment, then drag it up or down to move it.</div>' : ''}`, 'games');
    wireBulk();
    $('gc').onchange = ev => { S.gcat = ev.target.value; S.eg = null; draw(true); };
    S.today = g.today;
    app.querySelectorAll('[data-d]').forEach(x => x.onclick = () => { S.gday = x.getAttribute('data-d'); S.eg = null; draw(true); });
    $('gdate').onchange = ev => { const v = ev.target.value; if (!/^\d{4}-\d\d-\d\d$/.test(v)) return; S.gday = v === addD(g.today, 0) ? 't' : v === addD(g.today, -1) ? 'y' : v === addD(g.today, 1) ? 'n' : v; S.eg = null; draw(true); };
    app.querySelectorAll('[data-ed]').forEach(x => x.onclick = () => { S.eg = x.getAttribute('data-ed'); draw(false, true); });
    app.querySelectorAll('[data-lk]').forEach(x => x.onclick = ev => { ev.stopPropagation(); linkSheet(x.getAttribute('data-lk'), () => draw()); });
    const qkSet = () => { const v = $('tp').value.trim(); app.querySelectorAll('[data-q]').forEach(c => { const t = TIPS[+c.getAttribute('data-q')][0]; c.classList.toggle('on', v === t || v === tipText(+c.getAttribute('data-q'))); }); };
    const tipText = i => { const t = TIPS[i][0], h = $('h').value.trim(), a = $('a').value.trim(); if (t === 'Home win') return h ? h + ' to win' : t; if (t === 'Away win') return a ? a + ' to win' : t; if (t === 'Home or Draw') return h ? h + ' or Draw' : t; if (t === 'Away or Draw') return a ? a + ' or Draw' : t; if (t === 'Home or Away') return h && a ? h + ' or ' + a : t; return t; };
    app.querySelectorAll('[data-q]').forEach(c => c.onclick = () => { $('tp').value = tipText(+c.getAttribute('data-q')); qkSet(); }); $('tp').oninput = qkSet; qkSet();
    sortable($('gl'), '.row[data-gid]', 'data-gid', list => api('/reorder/games', 'POST', { categoryId: S.gcat, day: dayArg(), ids: list }));
    const ng = $('newg'); if (ng) ng.onclick = () => { S.eg = null; draw(false, true); };
    $('addg').onclick = async () => { const b = { home: $('h').value, away: $('a').value, league: $('l').value, time: $('tm').value, tip: $('tp').value, odds: $('o').value, date: $('dt') ? $('dt').value : '' }; try { if (S.eg) await api('/games/' + S.eg, 'PUT', b); else await api('/games', 'POST', Object.assign({ categoryId: S.gcat, day: dayArg() }, b)); toast(S.eg ? 'Saved' : 'Added'); S.eg = null; draw(false, true); } catch (e2) { toast(e2.message); } };
    app.querySelectorAll('[data-g]').forEach(box => { const id = box.getAttribute('data-g');
      box.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => { const r = b.getAttribute('data-r'); const send = async score => { try { await api('/games/' + id + '/result', 'POST', { result: b.classList.contains('on') ? 'pending' : r, score }); draw(); } catch (e2) { toast(e2.message); } }; if ((r === 'won' || r === 'lost') && !b.classList.contains('on')) scoreSheet((r === 'won' ? 'Won' : 'Lost') + ': ' + (box.parentElement.querySelector('[data-ed="' + id + '"]').firstChild.textContent || ''), send); else send(''); });
      box.querySelector('[data-x]').onclick = async () => { if (!await ask('Delete this game?', 'It is removed from the list for good.')) return; try { await api('/games/' + id, 'DELETE'); const wasOpen = S.eg === id; S.eg = wasOpen ? null : S.eg; draw(false, wasOpen); } catch (e2) { toast(e2.message); } }; });
  }
  // ---- Users: a "user" is a phone number (there are no accounts). Find one, see what it bought, block or unblock it.
  const fmtP = p => '0' + p.slice(0, 3) + ' ' + p.slice(3, 6) + ' ' + p.slice(6);
  const ftm = ms => new Date(Number(ms) + 3 * 3600000).toISOString().slice(11, 16);
  const when2 = ms => ms ? fd(ms) + ' ' + ftm(ms) : '-';
  const stCol = s => s === 'paid' ? 'var(--g)' : s === 'failed' ? '#e60000' : 'var(--m)', stTxt = s => s === 'paid' ? 'Paid' : s === 'failed' ? 'Failed' : s === 'held' ? 'Held' : 'Waiting';
  const uRows = d => {
    const rows = d.users.map(u => `<div class="catrow" data-u="${esc(u.phone)}"><div class="ic">${ic('users', '#8dc73f', 22)}</div><div class="mid"><b>${esc(fmtP(u.phone))}</b><small>${u.paid} paid &middot; ${ugx(u.spent)} &middot; last ${esc(fd(u.last))}</small></div>${u.blocked ? '<span class="bdg">Blocked</span>' : ic('next', 'currentColor', 16)}</div>`).join('');
    if (rows) return rows + (d.count > d.users.length ? `<div class="lg" style="padding:6px 16px;text-align:center">Showing the latest ${d.users.length} of ${d.count}. Type more digits to narrow it down.</div>` : '');
    if (d.exact) return `<div class="card"><div class="tm" style="margin:0 0 4px">No purchases from ${esc(fmtP(d.exact))}</div><div class="lg" style="line-height:1.5">This number has not tried to buy anything. You can still open it to block it.</div><div class="btn alt" data-u="${esc(d.exact)}" style="margin-top:10px">Open this number</div></div>`;
    return `<div class="empty">${S.uq ? 'Nobody matches that.' : S.uf === 'blocked' ? 'Nobody is blocked.' : 'No users yet. They appear here after the first payment attempt.'}</div>`;
  };
  async function dUsers() {
    if (S.user) return dUser(S.user);
    const d = await api('/users?filter=' + encodeURIComponent(S.uf) + '&q=' + encodeURIComponent(S.uq));
    shell('Admin &middot; Users', '', `<div class="kp"><div class="card"><div class="lg">People</div><b style="font-size:19px">${d.total}</b></div><div class="card"><div class="lg">Have paid</div><b style="font-size:19px;color:var(--g)">${d.paying}</b></div></div>
<div class="card" style="margin-top:10px"><div class="row"><div class="tm" style="margin:0">Blocked numbers</div><b style="${d.blocked ? 'color:#e60000' : ''}">${d.blocked}</b></div>${AF('Search by phone number', 'uq', S.uq, 'inputmode="tel" maxlength="16" autocomplete="off" placeholder="0772 000 111"')}</div>
<div class="chips" id="uf">${[['all', 'All'], ['paid', 'Paid'], ['blocked', 'Blocked']].map(([k, l]) => `<div class="chip${S.uf === k ? ' on' : ''}" data-f="${k}">${l}</div>`).join('')}</div><div id="ul">${uRows(d)}</div>`, 'users');
    const bind = () => app.querySelectorAll('[data-u]').forEach(x => x.onclick = () => { S.user = x.getAttribute('data-u'); draw(false, true); });
    bind(); app.querySelectorAll('[data-f]').forEach(x => x.onclick = () => { S.uf = x.getAttribute('data-f'); draw(); });
    let t = 0, seq = 0; $('uq').addEventListener('input', () => { S.uq = $('uq').value; clearTimeout(t); t = setTimeout(async () => { const my = ++seq; try { const r = await api('/users?filter=' + encodeURIComponent(S.uf) + '&q=' + encodeURIComponent(S.uq)); if (my !== seq || !$('ul')) return; $('ul').innerHTML = uRows(r); bind(); } catch (e) { toast(e.message); } }, 250); });
  }
  async function dUser(phone) {
    const u = (await api('/users/' + phone)).user, n = u.orderList.length;
    const kv = (k, v) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-top:1px solid var(--ln)"><span class="lg" style="font-size:13px">${k}</span><b style="font-size:13px;text-align:right">${v}</b></div>`;
    const block = u.blocked
      ? `<div class="card"><div class="tm" style="margin:0 0 4px;color:#e60000">Blocked</div><div class="lg" style="line-height:1.5">Since ${esc(when2(u.blockedAt))}${u.note ? '<br>Reason: ' + esc(u.note) : ''}</div><div class="btn alt" id="uub" style="margin-top:12px">Unblock this number</div></div>`
      : `<div class="card"><div class="tm" style="margin:0 0 4px">Block this number</div>${AF('Reason (only you see this)', 'unote', '', 'maxlength="120" placeholder="For example: chargeback, abuse"')}<div class="btn red" id="ublk" style="margin-top:12px">Block this number</div></div>`;
    shell(esc(fmtP(phone)), u.blocked ? '<div class="pill" style="color:#ff6b6b">Blocked</div>' : '', `<div style="height:10px"></div><div class="card"><div class="tm" style="margin:0 0 4px">${esc(fmtP(phone))}</div>${kv('Paid purchases', u.paid)}${kv('Total paid', ugx(u.spent))}${kv('All payment attempts', u.orders)}${kv('First seen', esc(when2(u.first)))}${kv('Last seen', esc(when2(u.last)))}${kv('Phones or browsers used', u.devices)}</div>${block}
<div class="lg" style="padding:0 20px 10px;line-height:1.5">Blocking stops this number, and every phone or browser it used, from paying, restoring history, getting texts or reading paid tips. You can unblock at any time.</div>
<div class="tm" style="margin:6px 20px 6px">Purchases${n ? ' (latest ' + n + ')' : ''}</div>${n ? `<div class="card" style="padding:4px 13px">${u.orderList.map(o => `<div style="display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--ln)"><div><b style="font-size:13px">${esc(o.category)}</b><div class="lg">${esc(when2(o.createdAt))}</div></div><div style="text-align:right"><b style="font-size:13px">${ugx(o.amount)}</b><div class="lg" style="color:${stCol(o.status)};font-weight:700">${stTxt(o.status)}</div>${o.status !== 'paid' ? `<div class="mini" data-paid="${esc(o.id)}" style="margin-top:6px;display:inline-block">Mark paid</div>` : ''}</div></div>`).join('')}</div>` : '<div class="empty">No purchases from this number.</div>'}`, 'users', true);
    app.querySelectorAll('[data-paid]').forEach(x => x.onclick = async () => { if (!await ask('Mark this purchase as paid?', 'Only do this after you saw the money in your MarzPay account. The tips unlock for the buyer and the text is sent.', 'Mark paid')) return; try { await api('/orders/' + x.getAttribute('data-paid') + '/paid', 'POST', {}); toast('Marked as paid'); } catch (e) { toast(e.message); } draw(); });
    const blk = $('ublk'); if (blk) blk.onclick = async () => { if (!await ask('Block ' + fmtP(phone) + '?', 'This number and every phone or browser it used will not be able to buy, restore history or read paid tips.', 'Block')) return; try { await api('/users/' + phone + '/block', 'POST', { note: $('unote').value }); toast('Blocked'); draw(); } catch (e) { toast(e.message); } };
    const ub = $('uub'); if (ub) ub.onclick = async () => { if (!await ask('Unblock ' + fmtP(phone) + '?', 'They can buy and restore their tips again.', 'Unblock')) return; try { await api('/users/' + phone + '/unblock', 'POST', {}); toast('Unblocked'); draw(); } catch (e) { toast(e.message); } };
  }
  async function dSales() {
    const d = await api('/sales');
    shell('Admin &middot; Sales', '<div class="pill">Today</div>', `<div class="kp"><div class="card"><div class="lg">Sales today</div><b style="font-size:19px;color:var(--g)">${ugx(d.salesToday)}</b></div><div class="card"><div class="lg">Categories bought</div><b style="font-size:19px">${d.categoriesBought}</b></div><div class="card"><div class="lg">Texts sent</div><b style="font-size:19px">${d.textsUsed} / ${d.textsCap}</b></div><div class="card"><div class="lg">Track record</div><b style="font-size:19px">${d.rate7 == null ? '&ndash;' : d.rate7 + '% won'}</b></div></div>
<h2>Latest payments</h2><div class="tbl">${d.latest.length ? d.latest.map(x => `<div class="row"><span>${esc(x.phone)}</span><span>${ugx(x.amount)} &middot; ${esc(x.status)}</span></div>`).join('') : '<div class="row"><span class="lg">No payments yet.</span></div>'}</div>
<h2>Settings</h2><div class="tbl"><div class="row"><span>Daily text cap</span><b>${d.textsCap}</b></div><div class="row"><span>Footer notice</span><b>${d.footerNotice ? '18+ on' : 'off'}</b></div></div>`, 'sales');
  }
  function shrink(file, lim) {
    return new Promise((ok, bad) => {
      const fr = new FileReader(); fr.onerror = () => bad(new Error('Could not read that file.'));
      fr.onload = () => { const im = new Image(); im.onerror = () => bad(new Error('That file is not a picture.')); im.onload = () => {
        const k = Math.min(1, 1200 / im.width, 1600 / im.height), W = Math.max(1, Math.round(im.width * k)), H = Math.max(1, Math.round(im.height * k)), c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(im, 0, 0, W, H);
        let q = 0.85, d = c.toDataURL('image/jpeg', q); while (d.length > (lim || 880000) && q > 0.3) { q -= 0.1; d = c.toDataURL('image/jpeg', q); } ok(d); }; im.src = fr.result; };
      fr.readAsDataURL(file);
    });
  }
  const fd = ms => { const t = new Date(Number(ms) + 3 * 3600000); return isNaN(t) ? '' : t.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][t.getUTCMonth()] + ' ' + t.getUTCFullYear(); };   // Uganda date, 'Sep' like everywhere else (the browser's en-GB gives 'Sept')
  async function dNews() {
    const d = await api('/news'), list = d.news, ed = S.news === null ? null : (S.news ? list.find(x => x.id === S.news) : { id: '', title: '', body: '', img: 0 });
    if (S.news && !ed) S.news = null;
    const shown = S.npic === undefined ? (ed && ed.img ? '/n/' + ed.id + '?v=' + ed.img : '') : S.npic;
    const form = ed ? `<div class="card" id="frm"><div class="tm" style="margin:0 0 4px">${S.news ? 'Edit article' : 'New article'}</div>${AF('Title', 'nt', ed.title, 'maxlength="120"')}
<div class="lbl" style="padding:8px 0 5px">Text</div><div class="inpf"><textarea id="nb" maxlength="8000">${esc(ed.body)}</textarea></div>
<div class="lbl" style="padding:8px 0 5px">Picture (optional)</div><div id="npv">${shown ? `<div class="thumbs"><div class="th fit"><img class="bgi" src="${esc(shown)}" alt=""><img class="fgi" src="${esc(shown)}" alt=""><span class="x" id="npx">${ic('trash', '#fff', 14)}</span></div></div>` : ''}</div>
<div style="font-size:12px;line-height:1.5;color:var(--m);padding:6px 0 0">Best size: 1200 x 675 (wide, 16:9). Any picture is shown whole in the same card size; spare space is filled with a soft blur of the picture, so nothing is cut off.</div>
<input type="file" id="nf" accept="image/jpeg,image/png,image/webp" style="display:none"><div class="btn alt" id="npb" style="margin-top:8px">${shown ? 'Change picture' : 'Choose a picture'}</div>
${S.news ? '' : `<div class="row" style="margin-top:12px"><span>Send a notification to members</span>${SW('nn', S.nnotify !== false)}</div>`}<div class="btn" id="nsv" style="margin-top:12px">${S.news ? 'Save article' : 'Post article'}</div>${S.news ? '<div class="btn alt" id="ndel" style="margin-top:10px;color:#e60000;border-color:#e60000">Delete article</div>' : ''}</div>` : '';
    shell('Admin &middot; News', '<div class="pill" id="add" style="cursor:pointer">+ New</div>', `<div style="height:10px"></div>${list.length ? list.map(n => `<div class="catrow" data-edit="${esc(n.id)}">${n.img ? `<img class="nthumb" src="/n/${esc(n.id)}?v=${n.img}" alt="">` : `<div class="ic">${ic('news', '#8dc73f', 24)}</div>`}<div class="mid"><b>${esc(n.title)}</b><small>${esc(fd(n.at))} &middot; ${esc(n.excerpt.slice(0, 50))}</small></div></div>`).join('') : '<div class="empty">No articles yet. Tap + New to post the first one.</div>'}${form}`, 'news');
    const open = id => { S.news = id; S.npic = undefined; S.nrm = false; draw(false, true).then(() => { const f = $('frm'); if (f) f.scrollIntoView({ block: 'start' }); }); };
    $('add').onclick = () => open('');
    app.querySelectorAll('[data-edit]').forEach(x => x.onclick = () => open(x.getAttribute('data-edit')));
    if (!ed) return;
    const pv = src => src ? `<div class="thumbs"><div class="th fit"><img class="bgi" src="${esc(src)}" alt=""><img class="fgi" src="${esc(src)}" alt=""><span class="x" id="npx">${ic('trash', '#fff', 14)}</span></div></div>` : '';
    const bindX = () => { const x = $('npx'); if (x) x.onclick = () => { S.npic = ''; S.nrm = true; $('npv').innerHTML = ''; $('npb').textContent = 'Choose a picture'; }; };
    $('npb').onclick = () => $('nf').click();
    $('nf').onchange = async ev => { const f = ev.target.files[0]; if (!f) return; try { S.npic = await shrink(f); S.nrm = false; $('npv').innerHTML = pv(S.npic); $('npb').textContent = 'Change picture'; bindX(); } catch (e) { toast(e.message); } };
    bindX(); if ($('nn')) $('nn').onclick = () => { const e = $('nn'), on = e.getAttribute('data-on') !== '1'; e.setAttribute('data-on', on ? 1 : 0); e.classList.toggle('off', !on); S.nnotify = on; };
    $('nsv').onclick = async () => {
      const b = { title: $('nt').value, body: $('nb').value }; if (S.npic) b.image = S.npic; else if (S.nrm) b.removeImage = true; if (!S.news && $('nn')) b.notify = $('nn').getAttribute('data-on') === '1';
      const btn = $('nsv'), lab = btn.textContent; btn.textContent = 'Saving...';
      try { if (S.news) await api('/news/' + S.news, 'PUT', b); else await api('/news', 'POST', b); S.news = null; S.npic = undefined; S.nrm = false; S.draft = null; S.nnotify = undefined; toast('Saved'); } catch (e3) { btn.textContent = lab; return toast(e3.message); }
      draw(false, true);
    };
    const del = $('ndel'); if (del) del.onclick = async () => { if (!await ask('Delete this article?', 'Members will no longer see it. This cannot be undone.')) return; try { await api('/news/' + S.news, 'DELETE'); S.news = null; S.npic = undefined; } catch (e3) { toast(e3.message); } draw(); };
  }
  async function dSet() {
    const s = await api('/settings'), bn = (await api('/banners')).banners, cats = (await api('/categories')).categories, mt = s.maint || { on: false, title: '', text: '', since: 0, defaultTitle: '', defaultText: '' };
    shell('Settings', '', `<div class="card" style="margin-top:10px" id="mtc"><div class="tm" style="margin:0 0 4px">Maintenance mode</div><div class="lg">Members see a "we'll be back" screen at once and cannot browse or buy. This admin panel, payments already made and the tip texts keep working. Members return by themselves when you turn it off.</div>
<div class="row" style="margin-top:12px"><span>Status</span><b id="mts" style="color:${mt.on ? '#e60000' : 'inherit'}">${mt.on ? 'ON since ' + new Date(mt.since || Date.now()).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' }) + ' (Uganda time)' : 'Off'}</b></div>
${AF('Title members see (up to 60 characters)', 'mtt', mt.title, 'maxlength="60" placeholder="' + esc(mt.defaultTitle) + '"')}${AF('Message members see (up to 220 characters)', 'mtm', mt.text, 'maxlength="220" placeholder="' + esc(mt.defaultText) + '"')}
<div class="lg" style="text-align:left;margin-top:6px">Leave a box empty to use the standard wording (shown in grey).</div><div class="btn ${mt.on ? '' : 'red'}" id="mtb" style="margin-top:12px">${mt.on ? 'Turn maintenance OFF' : 'Turn maintenance ON'}</div></div>
<div class="card" style="margin-top:10px"><div class="tm" style="margin:0 0 4px">Home banners</div><div class="lg">They show at the top of the home page and slide one after another. Best size: wide, about 1200 x 525 pixels. Up to 8.</div>
<div class="thumbs">${bn.map(x => `<div class="th"><img src="/b/${esc(x.id)}" alt=""><span class="x" data-del="${esc(x.id)}">${ic('trash', '#fff', 14)}</span></div>`).join('')}</div>
<input type="file" id="bf" accept="image/jpeg,image/png,image/webp" style="display:none"><div class="btn" id="addb" style="margin-top:12px">${bn.length ? 'Add another banner' : 'Upload a banner'}</div></div>
<div class="card"><div class="tm" style="margin:0 0 4px">Link preview</div><div class="lg">What WhatsApp, Telegram and Facebook show when someone shares your link: a banner, a title and a short text. Best banner: wide, 1200 x 630 pixels. It is shrunk to stay light, because WhatsApp drops big pictures.</div>
<div style="margin-top:12px;border:1px solid var(--ln);border-radius:14px;overflow:hidden"><div style="aspect-ratio:1200/630;background:rgba(127,127,127,.15);display:flex;align-items:center;justify-content:center">${(s.link && s.link.hasImage) ? `<img src="/link-image?v=${esc(s.link.imgAt)}" alt="" style="width:100%;height:100%;object-fit:cover">` : `<span class="lg" style="margin:0">No banner yet</span>`}</div>
<div style="padding:10px 12px"><div class="lg" style="margin:0 0 2px;text-align:left">${esc(location.hostname)}</div><div id="lkpt" style="font-weight:700;text-align:left;word-break:break-word">${esc((s.link && s.link.title) || '')}</div><div id="lkpx" class="lg" style="margin:2px 0 0;text-align:left;word-break:break-word">${esc((s.link && s.link.text) || '')}</div></div></div>
<input type="file" id="lkf" accept="image/jpeg,image/png,image/webp" style="display:none"><div class="btn" id="lkup" style="margin-top:12px">${(s.link && s.link.hasImage) ? 'Change banner' : 'Upload a banner'}</div>${(s.link && s.link.hasImage) ? '<div class="btn red" id="lkrm" style="margin-top:8px">Remove banner</div>' : ''}
${AF('Title (up to 70 characters)', 'lkt', (s.link && s.link.title) || '', 'maxlength="70"')}${AF('Text (up to 200 characters)', 'lkx', (s.link && s.link.text) || '', 'maxlength="200"')}
<div class="btn" id="lksv" style="margin-top:12px">Save link preview</div><div class="lg" style="margin-top:8px;text-align:left">Apps keep an old preview for a while. To refresh one on Telegram, paste the link to the bot @WebpageBot. On WhatsApp it updates after some hours.</div></div>
<div class="card"><div class="tm" style="margin:0 0 4px">Green bar above the bottom bar</div><div class="lg">Shows on every page that has the bottom bar. Write a short line, for example "Buy VIP single and get a free tip". Pick a category and the bar opens it when tapped.</div>
<div class="row" style="margin-top:12px"><span>Show the bar</span>${SW('po', s.promoOn)}</div>${AF('Text (up to 120 characters)', 'pt', s.promoText, 'maxlength="120"')}
<div class="lbl" style="padding:8px 0 5px">Opens this category</div><div class="inpf"><select id="pc"><option value="">Nothing (the bar is not tappable)</option>${cats.map(c => `<option value="${esc(c.id)}" ${c.id === s.promoCat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div></div>
<div class="card"><div class="tm" style="margin:0 0 4px">Help page contacts</div><div class="lg">Members see these on the Help page (the question mark at the top of the home page). Leave a box empty to hide that contact. Telegram: a link like https://t.me/yourname, or @yourname. WhatsApp: a number like 0772000111, or a link that starts with https://wa.me/.</div>
${AF('Telegram', 'htg', s.helpTelegram, 'maxlength="120" autocapitalize="off" autocomplete="off" spellcheck="false"')}${AF('WhatsApp', 'hwa', s.helpWhatsapp, 'maxlength="120" autocapitalize="off" autocomplete="off" spellcheck="false"')}${AF('Email', 'hem', s.helpEmail, 'maxlength="120" inputmode="email" autocapitalize="off" autocomplete="off" spellcheck="false"')}</div>
<div class="card"><div class="tm" style="margin:0 0 4px">Live scores</div><div class="lg">The server reads scores for categories that have <b>Live scores</b> switched on (open a category to switch it on). Each free service allows about 100 requests a day, so scores are checked every few minutes, only while your games are on. The first service you set is the main one; the others are backups. football-data.org has no daily limit (only 10 requests a minute), but its free plan covers only the top competitions and its scores can be a little late.</div>
${((s.live && s.live.providers) || []).map(p => `<div class="row" style="margin-top:10px"><span><b>${esc(p.name)}</b></span><b>${p.keySet ? 'key set' : 'NOT set'}</b></div>${p.keySet ? `<div class="row"><span>${p.unlimited ? 'Requests today' : 'Requests left today'}</span><b id="lvq-${p.id}">${p.unlimited ? (p.used || 0) + ' (no daily limit)' : p.remaining + ' of ' + p.limit}</b></div>${p.lastOk ? `<div class="row"><span>Last answered</span><b>${Math.max(0, Math.round((Date.now() - p.lastOk) / 60000))} min ago</b></div>` : ''}${p.lastErr ? `<div class="err" style="text-align:left;margin:6px 0 0">Last problem: ${esc(p.lastErr)}</div>` : ''}<div class="btn alt lvt" data-p="${p.id}" style="margin-top:8px">Test ${esc(p.name)}</div><div class="lg lvr" id="lvr-${p.id}" style="margin-top:6px"></div>` : ''}`).join('')}
${s.live && s.live.everyMin ? `<div class="row" style="margin-top:10px"><span>Checking every</span><b>${s.live.everyMin} min</b></div>` : ''}
<div class="lbl" style="padding:12px 0 5px">When more than one service is set</div><div class="inpf"><select id="lvm"><option value="failover" ${s.liveMode !== 'share' ? 'selected' : ''}>Use the first, and the others only when it runs out or fails</option><option value="share" ${s.liveMode === 'share' ? 'selected' : ''}>Use them evenly (the one with more requests left goes first; football-data.org stays last)</option></select></div>
${AF('Check scores every (minutes, 2 to 15)', 'lve', s.liveEveryMin, 'inputmode="numeric" maxlength="2"')}</div>
<div class="card"><div class="tm" style="margin:0 0 6px">Notifications</div><div class="row"><span>Phones that turned them on</span><b>${s.pushSubs || 0}</b></div><div class="row" style="margin-top:12px"><span>Tell a buyer when their tips win</span>${SW('pw', s.pushWon)}</div><div class="lg" style="margin-top:8px;text-align:left">New articles are sent from the News tab (a switch on each new article). The alert goes once, when every game of the category has a result and most of them won.</div></div>
<div class="card">${AF('Daily text limit (0 stops all texts)', 'cap', s.smsDailyCap, 'inputmode="numeric"')}<div class="row" style="margin-top:12px"><span>Show the 18+ notice</span>${SW('ft', s.footerNotice)}</div><div class="btn" id="sv" style="margin-top:12px">Save settings</div></div>
<div class="tbl"><div class="row"><span>MarzPay key</span><b>${s.marzpay ? 'set' : 'NOT set'}</b></div><div class="row"><span>MarzSMS key</span><b>${s.marzsms ? 'set' : 'NOT set'}</b></div></div>`, 'set');
    $('mtb').onclick = async () => { const on = !mt.on; if (on && !await ask('Turn on maintenance?', 'Members will see the maintenance screen right away and cannot browse or buy until you turn it off.', 'Turn on', 'gear')) return; const b = $('mtb'); b.style.pointerEvents = 'none'; try { await api('/maintenance', 'PUT', { on, title: $('mtt').value, text: $('mtm').value }); toast(on ? 'Maintenance is ON' : 'Maintenance is OFF'); } catch (e) { toast(e.message); } draw(); };
    $('lkup').onclick = () => $('lkf').click();
    $('lkf').onchange = async ev => { const f = ev.target.files[0]; if (!f) return; const b = $('lkup'); b.textContent = 'Uploading...'; try { await api('/link', 'PUT', { title: $('lkt').value, text: $('lkx').value, image: await shrink(f, 380000) }); toast('Banner saved'); } catch (e) { toast(e.message); } draw(); };
    if ($('lkrm')) $('lkrm').onclick = async () => { if (!await ask('Remove the banner?', 'Shared links will show only the title and text.')) return; try { await api('/link', 'PUT', { title: $('lkt').value, text: $('lkx').value, removeImage: true }); toast('Banner removed'); } catch (e) { toast(e.message); } draw(); };
    $('lkt').oninput = () => { $('lkpt').textContent = $('lkt').value; }; $('lkx').oninput = () => { $('lkpx').textContent = $('lkx').value; };
    $('lksv').onclick = async () => { try { await api('/link', 'PUT', { title: $('lkt').value, text: $('lkx').value }); toast('Link preview saved'); } catch (e) { toast(e.message); } draw(); };
    $('addb').onclick = () => $('bf').click();
    $('bf').onchange = async ev => { const f = ev.target.files[0]; if (!f) return; const b = $('addb'); b.textContent = 'Uploading...'; try { await api('/banners', 'POST', { image: await shrink(f) }); toast('Banner added'); } catch (e) { toast(e.message); } draw(); };
    app.querySelectorAll('[data-del]').forEach(x => x.onclick = async () => { if (!await ask('Delete this banner?', 'It disappears from the Home page.')) return; try { await api('/banners/' + x.getAttribute('data-del'), 'DELETE'); } catch (e) { toast(e.message); } draw(); });
    $('po').onclick = () => { const e = $('po'), on = e.getAttribute('data-on') !== '1'; e.setAttribute('data-on', on ? 1 : 0); e.classList.toggle('off', !on); };
    $('pw').onclick = () => { const e = $('pw'), on = e.getAttribute('data-on') !== '1'; e.setAttribute('data-on', on ? 1 : 0); e.classList.toggle('off', !on); };
    $('ft').onclick = () => { const e = $('ft'), on = e.getAttribute('data-on') !== '1'; e.setAttribute('data-on', on ? 1 : 0); e.classList.toggle('off', !on); };
    app.querySelectorAll('.lvt').forEach(b => b.onclick = async () => { const id = b.getAttribute('data-p'), r = $('lvr-' + id), label = b.textContent; b.textContent = 'Testing...'; r.className = 'lg lvr'; r.textContent = ''; try { const t = await api('/live/test', 'POST', { provider: id }); r.className = (t.ok ? 'lg' : 'err') + ' lvr'; r.style.textAlign = 'left'; r.textContent = t.ok ? 'Connected. ' + t.matches + ' matches found today. ' + (t.unlimited ? 'No daily limit' + (t.perMinuteLeft != null ? ' (' + t.perMinuteLeft + ' requests left this minute)' : '') + '.' : t.remaining + ' of ' + t.limit + ' requests left today.') + (t.unlimited && t.competitions && t.competitions.length ? ' Leagues today: ' + t.competitions.slice(0, 12).join(', ') + (t.competitions.length > 12 ? ' and ' + (t.competitions.length - 12) + ' more' : '') + '.' : '') + (t.sample ? ' First match: ' + t.sample.match + ' (' + t.sample.league + ', ' + t.sample.time + ', ' + (t.sample.status || 'no status') + (t.sample.minute != null ? ' ' + t.sample.minute + "'" : '') + ').' : '') + (t.plan && t.plan.tier ? ' Plan: ' + t.plan.tier + (t.plan.message ? ' (' + t.plan.message + ')' : '') + '.' : '') : t.error; if (t.ok && !t.unlimited && $('lvq-' + id)) $('lvq-' + id).textContent = t.remaining + ' of ' + t.limit; } catch (e) { r.className = 'err lvr'; r.textContent = e.message; } b.textContent = label; });
    $('sv').onclick = async () => { try { const r = await api('/settings', 'PUT', { smsDailyCap: $('cap').value.replace(/[^\d]/g, '') || 0, footerNotice: $('ft').getAttribute('data-on') === '1', pushWon: $('pw').getAttribute('data-on') === '1', promoOn: $('po').getAttribute('data-on') === '1', promoText: $('pt').value, promoCat: $('pc').value, helpTelegram: $('htg').value, helpWhatsapp: $('hwa').value, helpEmail: $('hem').value, liveEveryMin: $('lve').value.replace(/[^\d]/g, '') || 5, liveMode: $('lvm').value }); $('htg').value = r.helpTelegram || ''; $('hwa').value = r.helpWhatsapp || ''; $('hem').value = r.helpEmail || ''; toast('Saved'); } catch (e) { toast(e.message); } };
  }
  // Live updates: the server sends the NAME of what changed; the open tab then quietly re-reads itself. Never while typing, dragging or with a dialog open (it waits for that to finish).
  let liveT = 0, livePending = false;
  let pressed = 0; const press = () => { pressed = Date.now(); }, release = () => { pressed = 0; if (livePending) setTimeout(liveSoon, 600); };   // a finger or mouse held down (a hold-to-drag in progress) is never interrupted
  ['pointerdown', 'mousedown', 'touchstart'].forEach(n => document.addEventListener(n, press, true)); ['pointerup', 'pointercancel', 'mouseup', 'touchend', 'touchcancel'].forEach(n => document.addEventListener(n, release, true));
  const busyNow = () => { const a = document.activeElement; return (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || (pressed && Date.now() - pressed < 15000) || document.querySelector('.dlg,.qsw,.lift') || document.visibilityState !== 'visible'; };
  function liveRefresh() { if (!KEY) return; if (busyNow()) { livePending = true; return; } livePending = false; draw(); }
  const liveSoon = () => { clearTimeout(liveT); liveT = setTimeout(liveRefresh, 400); };
  document.addEventListener('focusout', () => { if (livePending) setTimeout(liveSoon, 600); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && livePending) liveSoon(); });
  if (window.EventSource) (function () {
    let es = null, first = true;
    const open = () => {
      if (es) es.close(); es = new EventSource('/api/stream');
      es.onopen = () => { if (first) first = false; else liveSoon(); };
      es.onmessage = () => liveSoon();
      es.onerror = () => { if (es && es.readyState === 2) { es.close(); es = null; setTimeout(() => { if (document.visibilityState === 'visible' && !es) open(); }, 4000); } };
    };
    open();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { if (es) { es.close(); es = null; } } else if (!es) { open(); first = false; liveSoon(); } });   // a hidden tab gives its connection back
  })();
  setInterval(() => { if (KEY && !busyNow()) draw(); }, 60000);
  draw();
})();
