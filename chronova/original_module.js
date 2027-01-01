import { initializeApp, getApps }
  from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithCustomToken, onAuthStateChanged, signOut, updatePassword, reauthenticateWithCredential, EmailAuthProvider }
  from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';

// CHRONOVA — Firebase web config (public client config, safe to embed).
const firebaseConfig = {
  apiKey:            "AIzaSyDOwA8dGvLGGtj6wkAqh0-7EZ2u5cHSW7k",
  authDomain:        "chronovaplatform.firebaseapp.com",
  projectId:         "chronovaplatform",
  storageBucket:     "chronovaplatform.firebasestorage.app",
  messagingSenderId: "432567199816",
  appId:             "1:432567199816:web:64842f35909b1075ad107d",
  measurementId:     "G-08J2C1Y663"
};

// Chronova Render backend.
const SERVER = 'https://education-oc44.onrender.com';

const app  = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

// ── SERVICE WORKER REMOVED (owner's call) ──
// Actively unregister any previously-installed worker and wipe its caches so
// every phone that got stuck on a cached build goes straight back to the live
// site. The app now always loads directly from the network, like Voltra's origin.
let _installPrompt = null;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
}
try { if (window.caches) caches.keys().then(ks => ks.forEach(k => caches.delete(k))); } catch (_) {}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); _installPrompt = e; });
window.addEventListener('appinstalled', () => { _installPrompt = null; try { toast('Chronova installed'); } catch (_) {} });
function isInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

// ── STATE ──
let _user = null, _account = null, _investments = [], _members = [], _txns = [], _products = [];
let _deposits = [], _withdrawals = [];
let _booting = false;   // first load in flight: panels show the loader, not zeros
let _activeTab = 'home';
let _hideBal = false;
try { _hideBal = localStorage.getItem('fg_hide_bal') === '1'; } catch (_) {}

// ── SVG ICONS ──
const _svg = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const ICN = {
  topup:        _svg('<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 8V6a5 5 0 0 1 10 0v2"/><path d="M12 12v4"/><path d="M9.5 14.5 12 17l2.5-2.5"/>'),
  withdrawal:   _svg('<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 8V6a5 5 0 0 1 10 0v2"/><path d="M12 17v-4"/><path d="M9.5 14.5 12 12l2.5 2.5"/>'),
  investment:   _svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.6 1.6"/><path d="M9 2h6M9 22h6"/>'),
  gem_payout:   _svg('<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>'),
  commission:   _svg('<circle cx="9" cy="8" r="3"/><path d="M2.5 20c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5"/><circle cx="18" cy="9" r="2.2"/><path d="M15.8 14.7c2.3.4 4.2 2.1 4.2 5.3"/>'),
  checkin:      _svg('<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/><path d="m8.5 15 2 2 4-4"/>'),
  admin_credit: _svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>'),
  admin_debit:  _svg('<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>'),
  refund:       _svg('<path d="M3 10h11a5 5 0 0 1 0 10H9"/><path d="m7 5-4 5 4 5"/>'),
  close:        _svg('<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>'),
  back:         _svg('<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>'),
  download:     _svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'),
  phone:        _svg('<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 5h3"/><path d="M12 17.5h.01"/>'),
  award:        _svg('<circle cx="12" cy="9" r="6"/><path d="M8.5 14 7 22l5-3 5 3-1.5-8"/>'),
  info:         _svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>'),
  about:        _svg('<circle cx="12" cy="12" r="9"/><path d="M12 16v-5"/><path d="M12 8h.01"/>'),
  eye:          _svg('<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff:       _svg('<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>'),
  copy:         _svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
  down:         _svg('<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>'),
  up:           _svg('<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>'),
  chevron:      _svg('<polyline points="9 6 15 12 9 18"/>'),
  receipt:      _svg('<path d="M5 3v18l2-1.5L9 21l2-1.5L13 21l2-1.5L17 21l2-1.5V3l-2 1.5L15 3l-2 1.5L11 3 9 4.5 7 3z"/><path d="M8 8h8M8 12h8"/>'),
  gem:          _svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.6 1.6"/><path d="M9 2h6M9 22h6"/>'),
  people:       _svg('<circle cx="9" cy="8" r="3.2"/><path d="M2.5 20c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5"/><circle cx="18" cy="9" r="2.4"/>'),
  logout:       _svg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>'),
  redeem:       _svg('<path d="M4 8h16a1 1 0 0 1 1 1v2a2 2 0 0 0 0 4v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2a2 2 0 0 0 0-4V9a1 1 0 0 1 1-1z"/><path d="M13 8v12" stroke-dasharray="2 2"/>'),
  lock:         _svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  support:      _svg('<path d="M21 15a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z"/><path d="M9.5 10h.01M12 10h.01M14.5 10h.01"/>'),
  mail:         _svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>'),
  telegram:     _svg('<path d="M21 4 3 11.5l6 2M21 4 15 20l-6-6.5M21 4 9 13.5"/>'),
  clock:        _svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  bank:         _svg('<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M3 12h18"/><path d="M7 16h4"/>'),
  trash:        _svg('<path d="M4 7h16"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/>'),
  bell:         _svg('<path d="M6 8a6 6 0 0 1 12 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6z"/><path d="M9.5 19a2.5 2.5 0 0 0 5 0"/>'),
};

// Faceted emerald-cut watch illustration, tinted to any tier colour. Layered
// polygons + white overlays give facets and shine on a flat brand colour.
function gemArt(color) {
  return `<svg viewBox="0 0 64 64" fill="none">
    <polygon points="22,8 42,8 56,22 56,42 42,56 22,56 8,42 8,22" fill="${color}"/>
    <polygon points="18,16 46,16 48,22 48,42 46,48 18,48 16,42 16,22" fill="#ffffff" opacity="0.15"/>
    <polygon points="25,22 39,22 41,26 41,38 39,42 25,42 23,38 23,26" fill="#ffffff" opacity="0.20"/>
    <polygon points="22,8 31,8 15,24 8,24 8,22" fill="#ffffff" opacity="0.28"/>
    <polygon points="22,8 42,8 56,22 56,42 42,56 22,56 8,42 8,22" fill="none" stroke="#ffffff" stroke-opacity="0.4" stroke-width="1.3" stroke-linejoin="round"/>
  </svg>`;
}
function typeIcon(t) { return ICN[t] || ICN.admin_credit; }
function typeColor(t) {
  const map = {
    topup: 'var(--emerald)', gem_payout: 'var(--ok)', product_income: 'var(--ok)', commission: 'var(--gold)',
    checkin: 'var(--topaz)', withdrawal: 'var(--ruby)', admin_debit: 'var(--ruby)',
    investment: 'var(--gold)', refund: 'var(--emerald)', admin_credit: 'var(--gold)',
    redeem: 'var(--gold)', team_reward: 'var(--gold-deep)'
  };
  return map[t] || 'var(--gold)';
}

// ── UTILS ──
function ugx(n) { return 'UGX ' + Number(n || 0).toLocaleString('en-UG'); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])); }
function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) {
    // No name on the account — fall back to the last two digits of the phone
    // rather than a hardcoded letter.
    const d = String(_account?.phone || '').replace(/\D/g, '');
    return d ? d.slice(-2) : 'CH';
  }
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase();
}
function timeAgo(ms) {
  if (!ms) return '';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}
function tsMs(v) {
  if (!v) return 0;
  if (v.seconds != null) return v.seconds * 1000;
  const t = new Date(v).getTime();
  return isNaN(t) ? 0 : t;
}

// A single dark slab that opens out of the centre of the screen, holds, then
// folds away. Deliberately colourless: the message carries the meaning, not a
// green or red background.
const SVG_TOAST_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5 9.5 18 20 6.5"/></svg>';
// ok=true adds the small checkmark above the message, for a clear confirmation
// like a successful login — everything else stays the plain colourless slab.
function toast(msg, ok) {
  const root = document.getElementById('toastRoot');
  root.querySelectorAll('.toast').forEach(t => t.remove());
  const el = document.createElement('div');
  el.className = 'toast' + (ok ? ' has-check' : '');
  el.innerHTML = (ok ? `<span class="toast-check">${SVG_TOAST_CHECK}</span>` : '') +
                 `<span class="toast-in">${esc(msg)}</span>`;
  root.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, 2400);
}

// Disable a button while a request is in flight and show an animated three-dot
// loader (no "Please wait" / "Loading…" text anywhere).
// The house loader: twelve spokes fading around a ring. One markup string, used
// by every busy state so nothing anywhere spins differently.
const SPINNER = '<span class="spin">' + '<i></i>'.repeat(12) + '</span>';

function setBusy(btn) {
  if (!btn) return () => {};
  const prevHTML = btn.innerHTML, prevDisabled = btn.disabled;
  btn.disabled = true;
  btn.innerHTML = SPINNER;
  return () => { btn.disabled = prevDisabled; btn.innerHTML = prevHTML; };
}

// Pages slide in from the right (full screen) instead of the old bottom-sheet.
// The phone Back button closes the open page rather than leaving the app:
// each open pushes a history entry, popstate closes without re-pushing.
let _pageOpen = false;
function openModal(html) {
  const root = document.getElementById('modalRoot');
  root.style.alignItems = '';
  root.innerHTML = `<div class="modal-backdrop" data-close></div><div class="modal-card">${html}</div>`;
  root.classList.remove('hidden');
  document.body.classList.add('no-scroll'); // freeze the dashboard behind the dialog
  root.querySelector('[data-close]').addEventListener('click', () => closeModal());
  const closeBtn = root.querySelector('.modal-close');
  if (closeBtn) { closeBtn.innerHTML = SVG_CLOSE; closeBtn.addEventListener('click', () => closeModal()); }
  if (!_pageOpen) { _pageOpen = true; try { history.pushState({ fgPage: 1 }, ''); } catch (_) {} }
}
function closeModal(fromPop) {
  const root = document.getElementById('modalRoot');
  root.classList.add('hidden');
  root.innerHTML = '';
  document.body.classList.remove('no-scroll');
  if (_pageOpen) {
    _pageOpen = false;
    if (!fromPop) { try { history.back(); } catch (_) {} }
  }
}
window.addEventListener('popstate', () => { if (window.ugpHandlePop && window.ugpHandlePop()) return; if (_pageOpen) closeModal(true); });

function phoneToEmail(phone) { return String(phone).replace(/\D/g, '') + '@chronova-app.com'; }
function cleanPhone(raw) {
  const s = String(raw || '').replace(/\D/g, '');
  if (s.startsWith('256') && s.length >= 12) return '+' + s;
  if (s.startsWith('0') && s.length === 10) return '+256' + s.slice(1);
  if (s.length === 9) return '+256' + s;
  return '+256' + s;
}

// ── API HELPER ──
// Sends the Firebase ID token so the server can verify the caller. Money
// endpoints are never retried on failure — a lost response must never be
// re-sent, or a payment/investment could be applied twice.
const NO_RETRY = ['/deposit', '/invest/', '/withdraw/request', '/checkin', '/register', '/redeem', '/deposit/card'];
async function api(path, { method = 'GET', body } = {}, _attempt = 0) {
  const headers = { 'Content-Type': 'application/json' };
  if (_user) { try { headers['Authorization'] = 'Bearer ' + await _user.getIdToken(); } catch (_) {} }
  try {
    // Abort a hung request (cold server / dropped network) so nothing waits forever.
    const resp = await fetch(SERVER + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
    return await resp.json();
  } catch (e) {
    const unsafe = NO_RETRY.some(p => path.startsWith(p));
    if (_attempt < 2 && !unsafe && method === 'GET') {
      await new Promise(r => setTimeout(r, 700 * (_attempt + 1)));
      return api(path, { method, body }, _attempt + 1);
    }
    return { status: 'error', message: 'Network issue. Please try again.' };
  }
}

// ══════════════════════════════════════════════
// AUTH
// ══════════════════════════════════════════════
function showView(name) {
  document.getElementById('authView').classList.toggle('hidden', name !== 'auth');
  document.getElementById('mainView').classList.toggle('hidden', name !== 'main');
  // Remember on THIS device that the user reached the dashboard, so next launch
  // skips the login screen and auto-syncs straight in.
  try {
    if (name === 'main') localStorage.setItem('fg_wasAuthed', '1');
    else if (name === 'auth') localStorage.removeItem('fg_wasAuthed');
  } catch (_) {}
}

// ── Jumbled-letter captcha ──
let _captchaId = null;
async function loadCaptcha() {
  const box = document.getElementById('captchaBox');
  if (!box) return;
  box.innerHTML = '<span style="color:#b9a9d6">…</span>';
  const r = await api('/auth/captcha', { method: 'POST' });
  if (r.status !== 'success') { box.innerHTML = '<span style="color:var(--sub)">try again</span>'; return; }
  _captchaId = r.captchaId;
  const cols = ['#8a6418', '#a97f22', '#c9932e', '#b8862b', '#96701d', '#d9ad4e'];
  const letters = String(r.challenge).split('').map(ch => {
    const rot = (Math.random() * 40 - 20).toFixed(1);
    const dy = (Math.random() * 10 - 5).toFixed(1);
    const col = cols[Math.floor(Math.random() * cols.length)];
    return `<span style="transform:rotate(${rot}deg) translateY(${dy}px);color:${col}">${esc(ch)}</span>`;
  }).join('');
  box.innerHTML = `<i class="cap-line cl1"></i><i class="cap-line cl2"></i>${letters}`;
}
// Captcha auto-loads when the register form opens and refreshes itself after a
// wrong answer — no manual "reload" button for the user to tap.

let _authMode = 'login';
function setAuthMode(mode) {
  _authMode = mode;
  const login = mode === 'login';
  document.getElementById('loginForm').classList.toggle('active', login);
  document.getElementById('registerForm').classList.toggle('active', !login);
  document.getElementById('authErr').classList.add('hidden');
  document.querySelector('.auth-view').classList.toggle('mode-register', !login);
  document.querySelector('.auth-scroll').scrollTop = 0;
}
document.getElementById('toRegister').addEventListener('click', () => setAuthMode('register'));
document.getElementById('toLogin').addEventListener('click', () => setAuthMode('login'));
{ const _f = document.getElementById('toForgot');
  if (_f) _f.addEventListener('click', () => toast('To reset your password, contact Customer Service on the account page.')); }
document.querySelectorAll('[data-toggle]').forEach(btn => {
  btn.innerHTML = ICN.eye;
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.toggle);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.innerHTML = show ? ICN.eyeOff : ICN.eye;
  });
});
function authError(msg) {
  const box = document.getElementById('authErr');
  box.textContent = msg;
  box.classList.remove('hidden');
}

// Field-level validation reads as a small callout anchored right above the
// offending input (caret pointing down at it) instead of a banner at the
// top of the form — one shared element, repositioned per field.
let _fieldTipEl = null, _fieldTipTimer = null;
function fieldTip(input, msg) {
  if (!input) return;
  if (!_fieldTipEl) {
    _fieldTipEl = document.createElement('div');
    _fieldTipEl.className = 'field-tip';
    document.body.appendChild(_fieldTipEl);
  }
  _fieldTipEl.textContent = msg;
  const r = input.getBoundingClientRect();
  _fieldTipEl.style.left = r.left + 'px';
  _fieldTipEl.style.top = (r.top - 8) + 'px';
  _fieldTipEl.classList.add('show');
  clearTimeout(_fieldTipTimer);
  _fieldTipTimer = setTimeout(hideFieldTip, 3200);
}
function hideFieldTip() {
  if (_fieldTipEl) _fieldTipEl.classList.remove('show');
  clearTimeout(_fieldTipTimer);
}

// The +256 prefix is already shown beside the field, so a leading 0 is
// almost always the local "0771..." habit typed on top of it. Warn the
// instant it happens instead of waiting for submit.
function guardNoLeadingZero(input) {
  input.addEventListener('input', () => {
    if (input.value.trim().startsWith('0')) fieldTip(input, 'Phone number cannot start with 0');
    else hideFieldTip();
  });
}
['liPhone', 'liPass', 'rgPhone', 'rgPass', 'rgPass2'].forEach((id) => {
  document.getElementById(id)?.addEventListener('input', hideFieldTip);
});
guardNoLeadingZero(document.getElementById('liPhone'));
guardNoLeadingZero(document.getElementById('rgPhone'));

// Capture a referral code from ?reg= the INSTANT the app opens and store it
// durably. This is what stops "joined by a link but not recorded": if the user
// installs the PWA or reopens later (when the URL no longer carries ?reg=), the
// stored code is still applied at sign-up. Prefill the field from the URL or,
// failing that, from the stored code. Old links already shared with ?ref= still
// work — read whichever is present, preferring the new name.
(() => {
  try {
    const qs = new URLSearchParams(location.search);
    let ref = qs.get('reg') || qs.get('ref');
    if (ref) { ref = ref.trim(); try { localStorage.setItem('fg_pending_ref', ref); } catch (_) {} }
    if (!ref) { try { ref = (localStorage.getItem('fg_pending_ref') || '').trim(); } catch (_) {} }
    const el = document.getElementById('rgRef');
    if (ref && el && !el.value) el.value = ref;
  } catch (_) {}
})();

// Resolves to null on success, or the caught error on failure — lets the
// caller chain attempts without nested try/catch.
async function signInEmailPass(email, pass) {
  try { await signInWithEmailAndPassword(auth, email, pass); return null; }
  catch (e) { return e; }
}

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const phoneInput = document.getElementById('liPhone');
  const passInput = document.getElementById('liPass');
  const phone = phoneInput.value.trim();
  const pass = passInput.value;
  if (!phone) return fieldTip(phoneInput, 'Please fill out this field.');
  if (!pass) return fieldTip(passInput, 'Please fill out this field.');
  if (phone.startsWith('0')) return fieldTip(phoneInput, 'Phone number cannot start with 0');
  document.getElementById('authErr').classList.add('hidden');
  const restore = setBusy(document.getElementById('liSubmit'), 'Please wait');
  try {
    let err = await signInEmailPass(phoneToEmail(phone), pass);
    // Backward-compat: accounts created before "no leading 0" existed were
    // stored under the phone WITH the 0 — retry once against that identity
    // before failing, so those users can still log in typing it either way.
    if (err && /user-not-found|invalid-credential/.test(err.code || '')) {
      const altErr = await signInEmailPass(phoneToEmail('0' + phone), pass);
      if (!altErr) err = null;
      // A network hiccup DURING the retry is a real connectivity problem, not
      // proof the account doesn't exist — surface that, not the stale
      // user-not-found from the first attempt, so it still falls through to
      // the server-side fallback below instead of a misleading "incorrect
      // phone or password".
      else if (altErr.code === 'auth/network-request-failed') err = altErr;
    }
    if (err && err.code === 'auth/network-request-failed') {
      const r = await api('/auth/login', { method: 'POST', body: { phone, password: pass } });
      if (r.status !== 'success') throw new Error(r.message || 'Login failed');
      await signInWithCustomToken(auth, r.customToken);
      err = null;
    }
    if (err) throw err;
    toast('Login successful', true);
  } catch (err) {
    restore();
    const msg = /user-not-found|wrong-password|invalid-credential/.test(err.code || '')
      ? 'Incorrect phone or password.' : (err.message || 'Login failed.');
    authError(msg);
  }
});

// Keep the Firebase credential across a retry so a post-signup username
// collision doesn't try to re-register the phone.
let _pendingCred = null;
document.getElementById('registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const phoneInput = document.getElementById('rgPhone');
  const passInput = document.getElementById('rgPass');
  const pass2Input = document.getElementById('rgPass2');
  const phone = phoneInput.value.trim();
  const pass = passInput.value;
  const pass2 = pass2Input.value;
  let ref = document.getElementById('rgRef').value.trim();
  // If the field was somehow empty (PWA reopen cleared it), fall back to the code
  // we stored the moment the link was opened — never silently lose the referral.
  if (!ref) { try { ref = (localStorage.getItem('fg_pending_ref') || '').trim(); } catch (_) {} }
  if (!phone) return fieldTip(phoneInput, 'Please fill out this field.');
  if (!pass) return fieldTip(passInput, 'Please fill out this field.');
  if (phone.startsWith('0')) return fieldTip(phoneInput, 'Phone number cannot start with 0');
  if (pass.length < 6) return fieldTip(passInput, 'Password must be at least 6 characters.');
  if (pass !== pass2) return fieldTip(pass2Input, 'The two passwords do not match.');
  // The invitation code is REQUIRED: nobody can sign up without one (the same words the owner's screenshot shows).
  if (!ref) return toast('Invitation code is required');
  document.getElementById('authErr').classList.add('hidden');
  const restore = setBusy(document.getElementById('rgSubmit'), 'Please wait');
  try {
    // Pre-check the invite code — a code that doesn't belong to a real user
    // stops registration HERE, before any account is created.
    if (ref) {
      const rchk = await api('/auth/check-referral', { method: 'POST', body: { referralCode: ref } });
      if (rchk.status === 'success' && !rchk.valid) { restore(); return authError(rchk.reason || 'That invite code does not exist.'); }
    }

    if (!_pendingCred) {
      try {
        _pendingCred = await createUserWithEmailAndPassword(auth, phoneToEmail(phone), pass);
      } catch (primaryErr) {
        if (primaryErr.code === 'auth/network-request-failed') {
          const r = await api('/auth/register', { method: 'POST', body: { phone, password: pass } });
          if (r.status !== 'success') throw new Error(r.message || 'Registration failed');
          _pendingCred = await signInWithCustomToken(auth, r.customToken);
        } else throw primaryErr;
      }
    }
    // The referral code travels WITH profile creation (stored server-side as
    // pendingReferral), so an interrupted sign-up can never lose the referral.
    try { if (ref) localStorage.setItem('fg_pending_ref', ref); } catch (_) {}
    const prof = await api('/account/create-profile', { method: 'POST', body: { phone: cleanPhone(phone).replace('+', ''), referralCode: ref } });
    if (prof.status !== 'success') { restore(); return authError(prof.message || 'Could not create your profile.'); }
    // Register applies the welcome bonus AND records the referral link. It is
    // idempotent server-side (registrationDone guard), so retry it a few times on
    // a network blip — otherwise a referral could be silently lost at sign-up.
    // The code was already pre-validated, so a BAD_REFERRAL here is almost always
    // transient — keep sending the real code for the first tries; only the very
    // last attempt finishes without it so the account is never left half-created.
    // We DON'T wipe fg_pending_ref unless the referrer was actually linked, so the
    // server-side reconciler can still attach it later.
    for (let attempt = 0; attempt < 4; attempt++) {
      const useCode = attempt < 3 ? ref : '';
      const reg = await api('/register', { method: 'POST', body: { referralCode: useCode } });
      if (reg.status === 'success' || reg.status === 'already_done') {
        if (reg.referrerId) { try { localStorage.removeItem('fg_pending_ref'); } catch (_) {} }
        break;
      }
      await new Promise(r => setTimeout(r, 700 * (attempt + 1)));
    }
    _pendingCred = null; // success — onAuthStateChanged takes over
  } catch (err) {
    restore();
    const msg = err.code === 'auth/email-already-in-use'
      ? 'This phone number is already registered.' : (err.message || 'Registration failed.');
    authError(msg);
  }
});

document.getElementById('mainView').addEventListener('click', (e) => {
  const logoutBtn = e.target.closest('#logoutBtn');
  if (logoutBtn) doLogout();
});
async function doLogout() {
  await signOut(auth);
  _user = null; _account = null;
  // Remove the maintenance/banned blocker if it's up, or it would cover the auth view.
  document.getElementById('blockerView')?.remove();
  showView('auth');
}

// ══════════════════════════════════════════════
// BOOT / DATA LOAD
// ══════════════════════════════════════════════
let _publicSettings = null;

// Paint the dashboard immediately for a device that was already signed in, before
// auth or any network call resolves. Empty state is a valid state for every panel.
try {
  if (localStorage.getItem('fg_wasAuthed') === '1') {
    _booting = true;
    render();
    // Safety release. If auth never resolves (Firebase blocked, no network) the
    // loader must not spin forever; the dashboard falls back to its empty state.
    setTimeout(() => { if (_booting) { _booting = false; if (!_pageOpen) render(); } }, 12000);
  }
} catch (_) {}

onAuthStateChanged(auth, async (user) => {
  _user = user;
  if (!user) { _booting = false; showView('auth'); return; }
  // Reveal at once. If this is a fresh login (not the localStorage fast path
  // above) the panels have no content yet — show the loader immediately so
  // there's no dark, empty-looking gap while essential data is in flight.
  showView('main');
  _booting = true; render();
  startRealtime();
  // Keep the branded syncing screen up and load the ESSENTIAL data — balance,
  // watches, transactions AND settings (banner images) — BEFORE revealing the
  // dashboard, so it appears already populated: no "UGX 0 → real" flash and no
  // default banners flashing before the admin images. Capped so a slow network
  // can't hang the sync screen forever; anything still loading finishes in the
  // background. Products used to carry a base64 image per item (100s of KB each), now short cached addresses, so
  // it's reliably the slowest of these six on a weak connection — the cap is
  // generous specifically so the loader waits for it instead of releasing
  // early and showing an empty Products tab that only fills in a few seconds
  // later once you happen to tap over to it.
  const essential = Promise.all([loadAccount(), loadPublicSettings(), loadTxns(), loadProducts(), loadTeam(), loadActivityFeed()]);
  await Promise.race([essential, new Promise(r => setTimeout(r, 20000))]);
  _booting = false;
  if (checkGate()) return;
  // SELF-HEAL: an interrupted sign-up (app closed / network died between the
  // two registration calls) leaves the account unfinished — no welcome bonus,
  // referral not linked. Finish it now; the server reads the stored referral.
  if (_account && !_account.registrationDone) {
    let backupRef = ''; try { backupRef = localStorage.getItem('fg_pending_ref') || ''; } catch (_) {}
    api('/register', { method: 'POST', body: { referralCode: backupRef } }).then(async (r) => {
      if (r.status === 'success' || r.status === 'already_done') {
        if (r.referrerId) { try { localStorage.removeItem('fg_pending_ref'); } catch (_) {} }
        await loadAccount(); if (!_pageOpen) render();
      }
    }).catch(() => {});
  }
  render();
  maybeShowAnnouncement();
  // If the 8s cap fired before data was ready, repaint the moment it lands.
  essential.then(() => { if (checkGate()) return; if (!_pageOpen) render(); }).catch(() => {});
});

// Returns true (and shows a blocker) if the app should be gated off.
function checkGate() {
  if (_publicSettings?.maintenanceMode) {
    showBlocker('Chronova is being serviced',
      _publicSettings.maintenanceMsg || 'Every fine watch needs servicing now and then. We’ll be back shortly — thank you for your patience.');
    return true;
  }
  if (_account?.status === 'banned') {
    showBlocker('Account access paused', 'Your account access has been paused. Reach out to Customer Service if you believe this isn’t right.', 'Log out', doLogout);
    return true;
  }
  return false;
}

// ── REAL-TIME REFRESH ──
// Silently re-pulls balance, transactions, team and public settings every 4s
// (and the moment the app regains focus) and re-renders the visible tab — so
// a commission landing, a deposit clearing, a daily payout, or maintenance
// mode being switched on all show up on their own, no manual reload.
// Pauses while the tab is hidden or a full-page/modal is open (M0-friendly).
let _realtimeTimer = null, _realtimeSig = '', _tickN = 0;
function dataSig() {
  // Per-row statuses (not just counts): a deposit flipping pending→success or a
  // withdrawal being processed MUST repaint recent activity without a reload.
  // referralCode + the team-stats block are included too: a slow/cold first
  // load can leave the Team tab painted as "not ready yet" / all-zero while
  // _account and _teamStats quietly finish loading in the background — without
  // these in the signature that real data never triggers a repaint (nothing
  // else on the tab necessarily changed), so it looked "stuck" until the user
  // manually reloaded the page.
  const ts = _teamStats;
  return [_account?.walletBalance, _account?.totalEarned, _account?.commissionEarned,
    _account?.totalWithdrawn, _account?.totalDeposited, _account?.teamL1Count,
    _account?.referralCode, _account?.status,
    ts?.counts?.l1, ts?.counts?.l2, ts?.counts?.l3, ts?.earned?.commissions, ts?.earned?.teamRewards,
    _txns.length, _txns.slice(0, 30).map(t => t.status).join(''), _investments.length,
    _investments.map(i => i.status).join(''), _members.length].join('|');
}
async function realtimeTick() {
  if (document.hidden || !_user || _pageOpen) return;
  _tickN++;
  try {
    await Promise.all([loadPublicSettings(), loadAccount(), loadTxns(),
      (_activeTab === 'team' ? loadTeam() : Promise.resolve())]);
  } catch (_) { return; }
  if (_pageOpen || document.hidden) return; // state changed during the await
  // Maintenance mode (or a ban) flipped on the server while this tab sat open
  // must take effect right away — not only for someone opening the app fresh.
  if (checkGate()) return;
  // Only re-render when something actually changed — no needless flicker.
  const sig = dataSig();
  if (sig === _realtimeSig) return;
  _realtimeSig = sig;
  if (_activeTab === 'home') renderHome();
  else if (_activeTab === 'account') renderAccount();
  else if (_activeTab === 'team') renderTeam();
}
function startRealtime() {
  if (_realtimeTimer) return;
  _realtimeTimer = setInterval(realtimeTick, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) realtimeTick(); });
}

// Full-screen blocker (maintenance / banned) — replaces the app entirely.
// actionLabel/action are optional — omit both for a blocker with no button
// (maintenance: there's nothing useful to tap, it just needs to pass).
function showBlocker(title, msg, actionLabel, action) {
  document.getElementById('authView')?.classList.add('hidden');
  document.getElementById('mainView')?.classList.add('hidden');
  const old = document.getElementById('blockerView'); if (old) old.remove();
  const el = document.createElement('div');
  el.id = 'blockerView'; el.className = 'blocker';
  el.innerHTML = `<div class="blocker-card"><div class="blocker-logo">${WATCH_LOGO}</div>
    <h2>${esc(title)}</h2><p>${esc(msg)}</p>${actionLabel ? `<button class="btn" id="blockerBtn">${esc(actionLabel)}</button>` : ''}</div>`;
  document.body.appendChild(el);
  if (actionLabel) document.getElementById('blockerBtn').addEventListener('click', action);
}

// Pictures: ask the server for short picture ADDRESSES (?img=url) instead of the pictures themselves as base64 text. The browser then downloads each
// picture once and keeps it (the server marks them cacheable for a year and changes the address when the admin uploads a new one), so reopening the
// app, and the background refresh every few seconds, no longer re-download hundreds of KB. An older server ignores ?img=url and sends base64 as
// before; imgAbs() leaves such text alone, so both work.
const imgAbs = u => (typeof u === 'string' && u.startsWith('/img/')) ? SERVER + u : u;
async function loadPublicSettings() {
  const r = await api('/settings/public?img=url');
  if (r.status === 'success') {
    if (r.banners) r.banners = Object.fromEntries(Object.entries(r.banners).map(([k, v]) => [k, imgAbs(v)]));
    r.announcementBg = imgAbs(r.announcementBg);
    if (Array.isArray(r.slideshowImages)) r.slideshowImages = r.slideshowImages.map(imgAbs);
    _publicSettings = r;
  }
  return _publicSettings;
}

const WATCH_LOGO = `<svg viewBox="0 0 100 100"><defs><radialGradient id="watchLogoGrad" cx="35%" cy="30%" r="75%">
  <stop offset="0%" stop-color="#f7e6b4"/><stop offset="60%" stop-color="#d9ad4e"/><stop offset="100%" stop-color="#a97f22"/>
  </radialGradient></defs>
  <circle cx="50" cy="50" r="48" fill="url(#watchLogoGrad)"/>
  <circle cx="50" cy="50" r="28" fill="none" stroke="#1c1403" stroke-width="6"/>
  <path d="M50 34v16l11 7" fill="none" stroke="#1c1403" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// Turns bare URLs inside already-escaped text into live inline links, so a
// link the admin pastes into the body reads in line with the sentence
// instead of only working via the separate CTA button below.
function linkifyEscaped(escapedText) {
  return escapedText.replace(/(https?:\/\/[^\s<]+)/g, (m) => {
    const clean = m.replace(/[.,!?)]+$/, '');
    const trail = m.slice(clean.length);
    return `<a class="ann-inline-link" href="${clean}" target="_blank" rel="noopener">${clean}</a>${trail}`;
  });
}
// Multi-line announcements read as a plain numbered list — items 1 through
// 5 at most, so a long admin post never turns into a wall of text. A single
// line (no breaks) stays as plain text; nothing to number.
function announcementBodyHtml(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 5);
  if (lines.length > 1) return `<ol class="ci-rules ann-list">${lines.map(l => `<li>${linkifyEscaped(esc(l))}</li>`).join('')}</ol>`;
  return `<div class="ann-text">${linkifyEscaped(esc(text))}</div>`;
}
function maybeShowAnnouncement() {
  const ann = _publicSettings?.announcement;
  if (!ann || !ann.enabled || !ann.body) return;
  // Shows on EVERY visit while enabled (owner's choice) — no "seen" memory.
  const root = document.getElementById('modalRoot');
  document.body.classList.add('no-scroll'); // freeze the dashboard while the dialog is up
  root.style.alignItems = 'center';
  const ctaIsTelegram = /(?:^|\/\/)(?:t\.me|telegram\.me|telegram\.org)\//i.test(ann.ctaUrl || '');
  const bg = _publicSettings?.announcementBg || '';
  root.innerHTML = `
    <div class="modal-backdrop" data-close></div>
    <div class="ann-card">
      <button class="ann-x" id="annClose" aria-label="Close">${SVG_CLOSE}</button>
      <div class="ann-hero"${bg ? ` style="background-image:url('${esc(bg)}')"` : ''}>
        <span class="ann-htitle">${esc(ann.title || 'Notice')}</span>
        ${bg ? '' : `<div class="ann-logo">${WATCH_LOGO}</div>`}
      </div>
      <div class="ann-body">
        ${announcementBodyHtml(ann.body)}
        ${ann.ctaUrl && ann.ctaLabel ? `<a class="ann-cta" href="${esc(ann.ctaUrl)}" target="_blank" rel="noopener">${ctaIsTelegram ? `<span class="ann-cta-ic">${TG_MARK}</span>` : ''}${esc(ann.ctaLabel)}</a>` : ''}
      </div>
    </div>`;
  root.classList.remove('hidden');
  const dismiss = () => { root.style.alignItems = ''; closeModal(); };
  root.querySelector('#annClose').addEventListener('click', dismiss);
  root.querySelector('[data-close]').addEventListener('click', dismiss);
}

async function loadAccount() {
  const [accR, invR] = await Promise.all([
    api('/account'),
    api('/account/investments'),
  ]);
  if (accR.status === 'success') _account = accR.account;
  if (invR.status === 'success') _investments = invR.investments || [];
}
let _productsLoadFailed = false;
async function loadProducts() {
  if (_products.length) return;
  const r = await api('/products?img=url');
  if (r.status === 'success') { _products = (r.products || []).map(p => ({ ...p, image: imgAbs(p.image) })); _productsLoadFailed = false; }
  else _productsLoadFailed = true;
}
let _teamStats = null;
// Client-side copy of the milestone ladder so the Task Center renders instantly
// (0% / unclaimed) before /team/stats returns — no loader. Server is source of
// truth for what's actually claimable; these fill in the moment stats arrive.
// Target = a COUNT of active level-1 referrals (not a currency amount).
const TEAM_MILESTONES = [
  { target:   5, reward:    5000 },
  { target:  10, reward:   10000 },
  { target:  20, reward:   20000 },
  { target:  50, reward:   50000 },
  { target: 100, reward:  100000 },
  { target: 200, reward:  200000 },
  { target: 500, reward:  400000 },
];
// Same ladder pattern, on level 1 team deposit TOTALS instead of a count.
const TEAM_DEPOSIT_MILESTONES = [
  { target:  100000, reward:  1000 },
  { target:  250000, reward:  2500 },
  { target:  500000, reward:  5000 },
  { target: 1000000, reward: 10000 },
  { target: 2000000, reward: 20000 },
];
async function loadTeam() {
  const [r, s] = await Promise.all([api('/team/members'), api('/team/stats')]);
  if (r.status === 'success') _members = r.members || [];
  if (s.status === 'success') _teamStats = s;
}
async function loadTxns() {
  const r = await api('/account/transactions');
  if (r.status === 'success') { _txns = r.transactions || []; _recordsLoaded.income = true; }
}

// ══════════════════════════════════════════════
// TAB NAVIGATION
// ══════════════════════════════════════════════
document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});
// The raised centre button opens what the user already owns, not the shop.
document.querySelector('.tab-fab')?.addEventListener('click', () => openHoldingsModal());
async function switchTab(name) {
  const prevTab = _activeTab;
  _activeTab = name;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('hidden', p.id !== 'panel-' + name));
  document.getElementById('topbarTitle').textContent = { home: 'Home', products: 'Products', team: 'Team', account: 'Account' }[name];
  // INSTANT tabs: paint whatever is cached NOW, refresh silently in the
  // background and repaint when fresh data lands — never block the switch.
  // Only re-show the announcement on an actual arrival at Home from another
  // tab — tapping Home while already there must not retrigger it.
  if (name === 'home' && prevTab !== 'home') maybeShowAnnouncement();
  if (name === 'products' && !_products.length)
    loadProducts().then(() => { if (_activeTab === 'products') renderProducts(); }).catch(() => {});
  if (name === 'team')
    loadTeam().then(() => { if (_activeTab === 'team') renderTeam(); }).catch(() => {});
  if (name === 'account')
    Promise.all([loadAccount(), loadTxns()]).then(() => { if (_activeTab === 'account') renderAccount(); }).catch(() => {});
}

function render() {
  renderHome();
  renderProducts();
  renderTeam();
  renderAccount();
}

// ══════════════════════════════════════════════
// HOME
// ══════════════════════════════════════════════
// ══════════════════════════════════════════════
// HOLDING HELPERS
// No bars, no rings, no graphs, no countdowns anywhere in Chronova. A holding
// pays every 24h from its own purchase instant and the SERVER decides when —
// the app only ever states what has already been settled.
// ══════════════════════════════════════════════

// Purchase stamp, owner's format: 07/24/2026 09:55:24
function fmtStamp(ms) {
  if (!ms) return 'not started';
  const d = new Date(ms), p = n => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
// "1/120 days" — the day of the cycle, taken from payouts the server has
// actually settled, never estimated from the local clock.
function cycleLabel(inv) {
  const total = Number(inv.payoutsTotal) || Number(inv.cycle) || 0;
  const made  = Number(inv.payoutsMade)  || 0;
  if (!total) return 'not started';
  const day = inv.status === 'active' ? Math.min(made, total) : total;
  return `${day}/${total} days`;
}
function dailyReturnOf(inv) {
  return Number(inv.dailyPayout) || Math.round((Number(inv.expectedReturn) || 0) / (Number(inv.cycle) || 1));
}
// Income this holding has actually paid out so far.
function accruedOf(inv) {
  return Number(inv.paidOut) || (Number(inv.payoutsMade) || 0) * dailyReturnOf(inv);
}
function todayKey() {
  return new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10); // UTC+3, Kampala
}

function openHoldingsModal() {
  const list = _investments.slice().sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt));
  const rowHtml = inv => {
    const done = inv.status === 'matured' || inv.status === 'claimed';
    return `<div class="hold-row">
      <div class="hold-top"><b>${esc(inv.tierLabel || 'Timepiece')}</b>
        <span class="badge ${done ? 'on' : 'off'}">${done ? 'Completed' : 'Running'}</span></div>
      <div class="hold-grid">
        <span>Price</span><b>${ugx(inv.amount)}</b>
        <span>Daily return</span><b>${ugx(dailyReturnOf(inv))}</b>
        <span>Accumulated income</span><b>${ugx(accruedOf(inv))}</b>
        <span>Total revenue</span><b>${ugx(inv.expectedReturn)}</b>
        <span>Purchase date</span><b>${fmtStamp(tsMs(inv.createdAt))}</b>
        <span>Cycle</span><b>${cycleLabel(inv)}</b>
      </div></div>`;
  };
  openModal(`
    <div class="modal-head"><h2>My products</h2><button class="modal-close">${ICN.close}</button></div>
    ${list.map(rowHtml).join('')}
    <div class="empty-note">No more data</div>
  `);
}

// ══════════════════════════════════════════════
// LIVE ACTIVITY WIRE
// Deliberately synthetic movement, not anyone's real history: masked MSISDNs
// against plausible amounts. Recharges follow the admin's real price list so
// the wire never advertises an amount the Products tab does not sell;
// withdrawals step in 10,000s. Both stop at 1,000,000.
// ══════════════════════════════════════════════
// Simulated activity — NOT real transactions — but generated once server-side
// and cached there, so every user sees the exact SAME feed at the same time
// (refreshed every 25s), never fabricated independently per device.
let _activityFeed = [];
const WIRE_EPOCH = Date.now();   // marquee resumes from here after any re-render
const WIRE_CYCLE = 120;           // seconds, must match the cvWire keyframes
async function loadActivityFeed() {
  const r = await api('/public/activity-feed');
  if (r.status === 'success') _activityFeed = r.feed || [];
}
function wireHtml() {
  if (!_activityFeed.length) return '';
  const one = f => `<span class="wire-item">${esc(f.phone)} <em>${esc(f.kind)}</em> ${ugx(f.amount)}</span>`;
  const s = _activityFeed.map(one).join('');
  return s + s; // doubled so the -50% marquee loops seamlessly
}
let _wireTimer = null;
function startWire() {
  if (_wireTimer) return;
  _wireTimer = setInterval(() => {
    if (_activeTab !== 'home' || document.hidden) return;
    loadActivityFeed().then(() => {
      const track = document.getElementById('wireTrack');
      if (track) track.innerHTML = wireHtml();
    }).catch(() => {});
  }, 25000);
}

// ══════════════════════════════════════════════
// HOME
// Order is fixed by the owner: hero banner → actions → activity wire →
// balance cards. Nothing else belongs on this screen.
// ══════════════════════════════════════════════

// Every image on this screen is admin-supplied. There are deliberately NO
// built-in fallback banners — an empty slot renders as an empty frame so a
// missing upload is obvious in the panel instead of being papered over.
function bannerUrl(slot) {
  const b = _publicSettings?.banners;
  return (b && b[slot]) ? String(b[slot]) : '';
}

// Action glyphs live in ONE place. The dashboard and the account screen must
// never drift apart: whatever the owner uploads is what both show, and the
// inline fallback is only used when nothing has been uploaded.
function actionIcon(key, fallback) {
  const src = (window.CHRONOVA_ICONS || {})[key];
  return src ? `<img src="${src}" alt="">` : fallback;
}

function renderHome() {
  const el = document.getElementById('panel-home');
  if (!el) return;
  if (_booting) { el.innerHTML = `<div class="load-wrap">${SPINNER}</div>`; return; }
  const checkedInToday = _account?.lastCheckinDate === todayKey();

  const statCard = (slot, label, value) => {
    const img = bannerUrl(slot);
    return `<div class="stat-card">
      ${img ? `<img class="stat-bg" src="${esc(img)}" alt="">` : ''}
      <div class="stat-veil"></div>
      <div class="stat-in"><span class="stat-l">${label}</span><b class="stat-v">${value}</b></div>
    </div>`;
  };
  const money = v => _hideBal ? '••••••' : ugx(v);
  const hero = bannerUrl('hero');

  el.innerHTML = `
    <div class="hero-static${hero ? '' : ' is-empty'}">${hero ? `<img src="${esc(hero)}" alt="">` : ''}</div>

    <div class="act-row">
      <button class="act" id="qaRecharge"><span class="act-ic">${actionIcon('deposit', ICN.down)}</span><span class="act-t">Recharge</span></button>
      <button class="act" id="qaWithdraw"><span class="act-ic">${actionIcon('withdraw', ICN.up)}</span><span class="act-t">Withdrawal</span></button>
      <button class="act${checkedInToday ? ' is-done' : ''}" id="qaCheckin"><span class="act-ic">${actionIcon('checkin', ICN.checkin)}</span><span class="act-t">Check-in</span></button>
      <button class="act" id="qaContact"><span class="act-ic">${actionIcon('contact', ICN.phone)}</span><span class="act-t">Contact Us</span></button>
    </div>

    ${_activityFeed.length ? `<div class="wire">
      <span class="wire-cap left">${WATCH_LOGO}</span>
      <div class="wire-view"><div class="wire-track" id="wireTrack" style="animation-delay:-${(((Date.now() - WIRE_EPOCH) / 1000) % WIRE_CYCLE).toFixed(2)}s">${wireHtml()}</div></div>
      <span class="wire-cap right">${ICN.bell}</span>
    </div>` : ''}

    <div class="stat-grid">
      ${statCard('balance',    'Account Balance',   money(_account?.walletBalance || 0))}
      ${statCard('income',     "Today's Income",    money(todayIncome()))}
      ${statCard('cumulative', 'Cumulative Income', money(_account?.totalEarned || 0))}
      ${statCard('withdrawn',  'Total Withdrawals', money(_account?.totalWithdrawn || 0))}
    </div>
  `;

  el.querySelector('#qaRecharge').addEventListener('click', openRechargeSheet);
  el.querySelector('#qaWithdraw').addEventListener('click', openWithdrawSheet);
  el.querySelector('#qaContact').addEventListener('click', openContactPage);
  el.querySelector('#qaCheckin').addEventListener('click', openCheckinPage);
  startWire();
}

// Income credited today, from settled transactions (server is the source of
// truth for the all-time figure; this is only the day slice).
function todayIncome() {
  const EARN = ['gem_payout', 'product_income', 'commission', 'checkin', 'team_reward', 'redeem'];
  const key = todayKey();
  return _txns.reduce((sum, t) => {
    if (!EARN.includes(t.type)) return sum;
    const amt = Number(t.amount) || 0;
    if (amt <= 0) return sum;
    const ms = tsMs(t.createdAt);
    if (!ms) return sum;
    const k = new Date(ms + 3 * 3600000).toISOString().slice(0, 10);
    return k === key ? sum + amt : sum;
  }, 0);
}

// Premium record card — gradient icon chip, clean title, tag, amount + status pill.
const REC_META = {
  topup:         { label: 'Recharge' },
  withdrawal:    { label: 'Withdrawal' },
  commission:    { label: 'Commission' },
  team_reward:   { label: 'Team reward' },
  checkin:       { label: 'Daily bonus' },
  gem_payout:    { label: 'Product income' },
  product_income:{ label: 'Product income' },
  investment:    { label: 'Product purchase' },
  redeem:        { label: 'Code redeemed' },
  admin_credit:  { label: 'Credit' },
  admin_debit:   { label: 'Adjustment' },
  refund:        { label: 'Refund' },
};
function recMeta(type) { return REC_META[type] || { label: 'Transaction' }; }
function statusInfo(s) {
  s = String(s || 'success').toLowerCase();
  if (['success', 'processed', 'matched'].includes(s)) return { label: 'Successful', cls: 'ok' };
  if (['pending', 'processing', 'claimed', 'awaiting_payment'].includes(s)) return { label: 'Processing', cls: 'proc' };
  if (['failed', 'cancelled', 'rejected', 'expired'].includes(s)) return { label: 'Failed', cls: 'bad' };
  return { label: s.charAt(0).toUpperCase() + s.slice(1), cls: 'mut' };
}
function recTag(t) {
  if (t.type === 'commission' && t.level) return `<span class="rec-tag">Level ${t.level} · ${commPct(t.level)}%</span>`;
  if (t.type === 'withdrawal' && (t.netAmount != null)) return `<span class="rec-tag">Received ${ugx(t.netAmount)}</span>`;
  if (t.type === 'redeem' && t.code) return `<span class="rec-tag">${esc(t.code)}</span>`;
  return '';
}

async function doCheckin() {
  const btn = document.getElementById('qaCheckin');
  const restore = setBusy(btn, 'Please wait');
  const r = await api('/checkin', { method: 'POST' });
  restore();
  if (r.status === 'success') {
    toast('Checked in successfully ✔️');
    await loadAccount(); await loadTxns();
    renderHome(); renderAccount();
  } else {
    toast(r.message || 'Could not check in');
  }
}

// ══════════════════════════════════════════════
// DEPOSIT / WITHDRAW MODALS
// ══════════════════════════════════════════════
// ══════════════════════════════════════════════
// THREE-QUARTER SHEET
// Recharge and Withdrawal are dialogs, not pages: they rise from the bottom
// and cover three quarters of the viewport, leaving the dashboard visible
// behind. openModal() stays for full-screen pages.
// ══════════════════════════════════════════════
const SVG_RECORDS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 2h8l5 5v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"/><path d="M15 2v5h5"/><path d="M10 13h6M10 17h4"/></svg>';
const SVG_TICK    = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5 9.5 18 20 6.5"/></svg>';
const SVG_CHEV    = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>';
const SVG_CLOSE   = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

// Bring a bottom button into view once its sheet has grown too tall for the
// screen (a chip pick or a typed amount can push it below the fold, and on a
// phone the keyboard covers the rest) — 'nearest' is a no-op if it's already
// visible, so this is safe to call on every keystroke.
function revealBtn(id) {
  const el = document.getElementById(id);
  if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
}
function openSheet({ title, body, onRecords }) {
  const root = document.getElementById('modalRoot');
  root.style.alignItems = 'center';
  root.innerHTML = `
    <div class="modal-backdrop" data-close></div>
    <div class="sheet">
      <div class="sheet-head">
        <button class="sheet-x" data-close-sheet aria-label="Close">${SVG_CLOSE}</button>
        <h2>${esc(title)}</h2>
        ${onRecords ? `<button class="sheet-rec" id="sheetRecords" aria-label="Records">${SVG_RECORDS}</button>` : '<span class="sheet-rec-sp"></span>'}
      </div>
      <div class="sheet-body">${body}</div>
    </div>`;
  root.classList.remove('hidden');
  document.body.classList.add('no-scroll');
  root.querySelector('[data-close]').addEventListener('click', () => closeModal());
  root.querySelector('[data-close-sheet]').addEventListener('click', () => closeModal());
  if (onRecords) root.querySelector('#sheetRecords').addEventListener('click', onRecords);
  if (!_pageOpen) { _pageOpen = true; try { history.pushState({ fgPage: 1 }, ''); } catch (_) {} }
  return root;
}

// ══════════════════════════════════════════════
// RECHARGE  (MarzPay collection — no admin approval step)
// ══════════════════════════════════════════════

// Quick-select amounts are the admin's real product prices, so a shortcut can
// never offer a figure that buys nothing. No hardcoded ladder.
function rechargeChips() {
  const min = Number(_publicSettings?.minDeposit) || 0;
  return [...new Set(_products.map(p => Number(p.price)).filter(n => n > 0 && n >= min))]
    .sort((a, b) => a - b).slice(0, 6);
}
function netOf(phone) {
  const n = String(phone || '').replace(/\D/g, '').replace(/^256/, '').replace(/^0/, '');
  return ['70', '73', '74', '75'].includes(n.slice(0, 2)) ? 'Airtel' : 'MTN';
}

// RECHARGE is by Uganda Pay only (owner, 2026-12-30). This sheet takes the amount; Continue opens the full Uganda Pay page, where the member picks MTN or Airtel and
// types the number they pay from (see the UGANDA PAY section below). Nothing is sent to a payment company from here.
function openRechargeSheet() {
  const chips = rechargeChips();
  const min = Number(_publicSettings?.minDeposit) || 0;
  const max = Number(_publicSettings?.maxDeposit) || 0;
  const have = ugpKinds().length > 0;

  openSheet({
    title: 'Recharge',
    onRecords: () => openRecordsPage('deposits'),
    body: `
      <label class="fld-l">Select amount</label>
      <div class="chip-grid" id="rcChips">
        ${chips.length
          ? chips.map(a => `<button class="chip" data-amt="${a}">${Number(a).toLocaleString('en-UG')}</button>`).join('')
          : '<div class="empty-note" style="grid-column:1/-1">No products available yet.</div>'}
      </div>

      <label class="fld-l">Amount</label>
      <div class="fld"><span class="fld-pre">UGX</span><input id="rcAmt" type="tel" inputmode="numeric" placeholder="${min ? Number(min).toLocaleString('en-UG') : '0'}"></div>

      <label class="fld-l">Payment method</label>
      <div class="pm-row">
        <span class="pm-ic">${_svg('<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>')}</span>
        <span class="pm-label">Uganda Pay</span>
        <span class="pm-check">${SVG_TOAST_CHECK}</span>
      </div>

      <ol class="ci-rules">
        <li>Minimum recharge is ${min ? ugx(min) : 'not set'}${max ? ` and the maximum is ${ugx(max)}` : ''}.</li>
        <li>Choose MTN or Airtel on the next page and enter the number you will pay from.</li>
        <li>Pay the Merchant ID shown, then tap I have paid.</li>
        <li>Your balance is updated once the payment is checked and approved.</li>
      </ol>
      ${have ? '' : '<div class="empty-note" style="margin-top:12px">Recharge is not available right now. Please try again later.</div>'}

      <button class="btn" id="rcGo"${have ? '' : ' disabled'}>Continue</button>
    `
  });

  const amtEl = document.getElementById('rcAmt');
  document.querySelectorAll('#rcChips .chip').forEach(c => c.addEventListener('click', () => {
    document.querySelectorAll('#rcChips .chip').forEach(x => x.classList.remove('on'));
    c.classList.add('on');
    amtEl.value = Number(c.dataset.amt).toLocaleString('en-UG');
    revealBtn('rcGo');
  }));
  amtEl.addEventListener('input', () => {
    const raw = amtEl.value.replace(/\D/g, '');
    amtEl.value = raw ? Number(raw).toLocaleString('en-UG') : '';
    document.querySelectorAll('#rcChips .chip').forEach(x =>
      x.classList.toggle('on', Number(x.dataset.amt) === Number(raw)));
    revealBtn('rcGo');
  });
  document.getElementById('rcGo').addEventListener('click', () => {
    const amount = parseInt(amtEl.value.replace(/\D/g, ''), 10);
    if (!amount || amount <= 0) return toast('Enter an amount');
    if (min && amount < min)    return toast(`Minimum recharge is ${ugx(min)}`);
    if (max && amount > max)    return toast(`Maximum recharge is ${ugx(max)}`);
    openUgPay(amount);   // the full page; the sheet stays under it, so Back lands here
  });
}

const UGP_ART = {"flag":"data:image/png;base64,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","flagS":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADUAAAAoCAMAAABpcEIHAAABMmlDQ1BJQ0MgUHJvZmlsZQAAeJx9kD9Lw0AYxn+Wgv8H0dEhYxelKuigLlUsOkmNYHVK0zQVmhiSlCK4+QX8EIKzowi6CjoIgpvgRxAH1/qkQdIlvsd797vnHu7ufaEwhqJYBs+Pw1q1YhzVj43RT0Y0BmHZUUB+yPXznnrfFv7x5cV404lsrV/KZqjHdaUpnnNTbifcSPki4V4cxOKrhEOztiW+FpfcIW4MsR2Eif9FvOF1unb2b6Yc//BA645ynm1OiQjoYHGOwT4rmqvaeXSJxT05YtqiiJpOKiKTUA5fSgtHTNK/9InLD9h86Pf795m29wi3azBxl2mldZiZhKfnTMt6GlihNZCKykKrBd83MF2H2Vfdc/LXyJzajEFtVc40XNXmSNnVf20WRcuUWWL1Fx+iTfmvd1mpAAABgFBMVEUHAgDm5ef41SjGCgK0Fwb81Rvs1UuRgi342dn/vTOXHBvzgiT/xce7DAslAAD9+fJHAADq5M3aXw/8/P6NJiX25qnUYhH+yDLm02aPJAvOyMj7xkv++Mn0ynCNhU7+ubn/2rD6+vsrJQ325pzs6uypIACsOzLIcm3/yLvq5ef59/mpmpvf034gICJxLC5nZ19lZmiBNzeTQRGPRCeEfnuZkY+7bRWzbDmwchu0hzChkzS0pkevqpamp6m0sKrHZSPfiT3LjlXBnkbUnGvJvbvpgX7xq5f/vEHt3uHn4uX29/kpHwBNOzudj4/f04H0n6L1oaH0294AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABGT3TKAAAAgHRSTlP//v////////7////////+////A/////////////////9o///N/////7e3/////////////////////////v//////////////aMr///////3QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIE/eUEAAAHQSURBVHjavZZnU4NAFEV344pPTEBkQyghzRQ1xd577+3//xnfI+M4CSuyXzwfGGYvh8cw3FmY67rNNs+N/dREg7nuKtdjjSxdiTT2yHm4MWQ5GW6EqDVZm58yLU45bzMeMk1wGnPWda11B62WrtVyHObU5jSpoVV+8w0t/EEZLd8oaGH4aC37eDabn0LBX8ZZsVFBUE0Of1IxYpzViKP7+WnwNhFRqaSi+yhuoLV/7i0hXnIcn3ne3sHh1dXhwZ73s/ydne83gK0EppimE2xdl6vV8vVW0EmFQbBClhAzkwjRvXNs2646d11FSFZRitLkekmIW7AJDrcincoiWeknlHVOTj/kdZkKTbJgJANzAik3E4m/9DlsSnMKOQK0LGtxCstCK+y/3qCqSuGBAX7F1iRYIbR2d9EKFSEDzriqDDs45ewMH3NHlVIrlRU6oRdv2yfK8jm/WKxVqyK1Z2WY0cqj4+OjjFYO/reVs/qtpFk6khEnXY7S1csiSrp8ebGgxcUlthK2Fc3LoBNs09fbM1PNywCb0iOLKpRbKlH50PqED2peKRfU2HeANnsEqPe6Zk66PZyEu567CgDF3ODFtMO6iZafh/FurvfnwJM/hy+3NEtslzg2PAAAAABJRU5ErkJggg==","globe":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACwAAAAsCAMAAAApWqozAAABgFBMVEUWfrUWfrUWfrUWfrUWfrUWfrUWfrUWfrUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADSjPtdAAAAgHRSTlMI97ktdErMkQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADMMe0UAAAExSURBVHja7VRZssQgCDQscv8bP5Elakwm9X5nqEpKSQsdwC7l+wyZQBhfIFmOMKAPUDgme4JbVDtQa3/fsUH9XJk1oj6Whu+xhAj6VjSiuXbgaklRYaWQoWQfW5xgOyO6b6hwX+tgAXvg7vDQBfzwaODfGhjM4wuntQSucQgDnCnkwpgmyMljcJU5DCcLXVIEmgqSTPms6+iThTL1WrTcMW8Kxvmfk18FNR2NsFwvpabj2f4PHjmTccbgjCtnjB+WF9UokWlXOlrHNLt8psRw1XU4cgAgewveOF4oW79xzhkYuI4/OeskHZRpN/3DDZEhIG/vFTqK8g6CY2UnMEfvgvUFLaCehK0W9J6bCqhkAHbhgDvx6iIkrkhku0/6NQwQP8rtCAd+IbrQCIAQlp892R8RrAVX0DaUtQAAAABJRU5ErkJggg==","mtn":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAD8AAAA/CAMAAABggeDtAAABMmlDQ1BJQ0MgUHJvZmlsZQAAeJx9kD9Lw0AYxn+Wgv8H0dEhYxelKuigLlUsOkmNYHVK0zQVmhiSlCK4+QX8EIKzowi6CjoIgpvgRxAH1/qkQdIlvsd797vnHu7ufaEwhqJYBs+Pw1q1YhzVj43RT0Y0BmHZUUB+yPXznnrfFv7x5cV404lsrV/KZqjHdaUpnnNTbifcSPki4V4cxOKrhEOztiW+FpfcIW4MsR2Eif9FvOF1unb2b6Yc//BA645ynm1OiQjoYHGOwT4rmqvaeXSJxT05YtqiiJpOKiKTUA5fSgtHTNK/9InLD9h86Pf795m29wi3azBxl2mldZiZhKfnTMt6GlihNZCKykKrBd83MF2H2Vfdc/LXyJzajEFtVc40XNXmSNnVf20WRcuUWWL1Fx+iTfmvd1mpAAABgFBMVEX92E/z2Gv87aX9+db//ddsVAD+8Kf//+7Rt1NlTQDy2G7ly2mCaQiPdhN6ZAqtlTLGrEjcwVf87ajy2G+ljCvoy1rw13P87ab+8KdcSgCsmESbhCO7oTnVvWPcxmn72FXz2Gv212Tr1oT87ab//df//+6LeSudhB64pVH62Fr52F372VT52F3976b77qr+8Kf+8Kf+8Kf//dj//dX//dj//+///+7//+55ZyXBpTrs14QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADaCCVaAAAAgHRSTlP+/v4A/v/+/v//BP////////8F2f//fdQF////////jUSNAU3PBf///wFHf9p8mVGdy1F+nVOZyv///wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAH2HvTwAAAIESURBVHja7ZdtU9swDMctjJntOInTpC3pI32g7YCxAQO2ff8Phmw3QEdonfjNbtf/pT0755+UqLIrEWrVwWtx2z/xUf920bGEEbHfkspeDv7Ke0i88vIrvbohzXRzRaV0POLXpLmurQHLT0kbTR0vaTuckBkGkZzTi5Y4gQv0fy7z1nyO/mkPSGsD39B/HsD3KfkOrXmAk3vyI4j/Se6C+CU5C+JPj/z/y1enXXPeUN1Mj9KiSFOddeutfMbj4pFiQgiWKJXYgdpA3bo6HoArxoZ6ElXPH030kDHFP66s4SGLWcw/Hvkcb2dwkAfOVFb/p4GGORzgEU/dM9tPhNoOjdJdA3U8G5o5cBHDQHATu0IxAAsCDNl+Ht3bKfLlhpV8krIJJGXyR1jHWzt7eL3lx2JV/sLFgwQgWbEBq3gNfv4ZrMaGx3ky2JSe/vH91+79kYtw8Qj9qwJi4d5/zcAz/iZlu3ijS9zQxV8cir+JQJz9le5vv7+GJvm3w3vmX5X/a5295X+mC+/8391/KDMQ6rf3/qtMRGOduv0/juCTRXvOn929czy/j/y/yYfWX6H1X2j9GVD/gql/A+pvsPV3YP0f2n+E9j/Yf8kZaREDmMm57d/mEmPYXD06dzztdOjCr/V91wQvDFb1v6iH5am/lg8VtuUv8Xp8ev7io+enx0tLGL0Arvciebcc+BsAAAAASUVORK5CYII=","airtel":"data:image/png;base64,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","ckY":"data:image/png;base64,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","ckR":"data:image/png;base64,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","shield":"data:image/png;base64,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","warn":"data:image/png;base64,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","logo":"data:image/png;base64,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"};

// ══════════════════════════════════════════════
// UGANDA PAY  (the only way to recharge; owner, 2026-12-30)
// A full page of its own, built from the owner's screenshots: form (operator + the phone the member pays from, checked live against the network's number
// prefixes) -> confirm -> loading -> transfer page (Merchant ID, account name, USSD steps, "I have paid"). The page never adds money: "I have paid" marks the
// order 'claimed', the admin's Deposits tab lists it, and the admin's Approve is what credits the wallet (see /deposit/ugpay/* in server.js).
// English and Kiswahili (the EN pill). Resumes after the app is closed: the order is remembered in localStorage until it is credited or closed.
// ══════════════════════════════════════════════
const UGP_LS = 'chronova_ugp_order', UGP_LANG = 'chronova_ugp_lang', UGP_COOL = 10, UGP_OPEN_MS = 700;
// The first three digits of a Ugandan number tell the network. MUST equal UGPAY_PREFIXES in server.js (a test compares them).
const UGP_PFX = { mtn: ['076', '077', '078', '079'], airtel: ['070', '073', '074', '075'] };
const UGP_EG = { mtn: '0771234567', airtel: '0701234567' };
const UGP_I18N = {
  en: {
    amount: 'AMOUNT', selectOp: 'Select operator', enterPhone: 'Enter payment phone number', phPh: 'Enter phone number', pay: 'Pay {amt} UGX', protect: 'Your payment is protected',
    cTitle: 'Confirm payment', cSub: 'Check operator and phone number.', cOp: 'Operator', cNum: 'Your Number', cAmt: 'Amount', cancel: 'Cancel', confirm: 'Confirm', loading: 'Loading', loadingDots: 'Loading...',
    transferTo: 'Transfer to', merchant: 'Merchant ID', copy: 'Copy', copied: 'Copied', acct: 'Account name', yourNum: 'Your number', dialThis: '1. Dial this code', dialCopy: 'Dial & Copy',
    s2: '2. Enter your PIN and confirm', s3: '3. Wait for the success message', dialNote: 'If the dialer does not open, the code is already copied. Paste it into the phone dialer.',
    how: 'How to transfer?', tap: 'Tap to view', h1: 'Dial the USSD code above from your {op} phone.', h1m: 'Dial the USSD code above from your {op} phone, choose merchant payment, then enter the Merchant ID and the amount shown above.',
    h2: 'Check the amount and name, then enter your PIN and confirm.', h3: 'Wait until the phone shows the payment success message.', h4: 'Come back here and tap \u201CI have paid\u201D to check the result.',
    ussdTitle: 'How to transfer with USSD', u1: '1. Copy Merchant ID', u2: '2. Dial this code', u3: '3. Enter the Merchant ID', u4: '4. Enter the amount', u5: '5. Enter your PIN and tap Send', dial: 'Dial',
    dialNote2: 'If Dial does not open, dial {code} yourself on your phone.',
    m1: 'Copy the Merchant ID first. After dialing, you may not be able to return to this page.', m2: 'Dial {code} from your {op} phone.', m3: 'When asked for Merchant ID, paste or enter the Merchant ID you copied.',
    m4: 'Enter the same amount shown on this page.', m5: 'Check the name and Merchant ID, then enter your PIN and tap Send.', m6: 'Wait until the phone shows the transaction was successfully processed.',
    m7: 'Come back here and tap \u201CI have paid\u201D to check the result.',
    paid: 'I have paid', notRecv: 'Payment not received yet. Please try again later.', backAlready: 'Back already? If you have paid, tap \u201CI have paid\u201D.',
    badPhone: 'Enter a valid phone number, for example {eg}.', needPhone: 'Please enter your phone number.', procPay: 'Processing payment...', submitting: 'Submitting\u2026', wrongNet: 'This is not a valid {op} Uganda number.', invalidNum: 'This is not a valid Uganda phone number.', looks: 'This number looks like {op}', switchTo: 'Switch to {op}',
    noOp: 'This payment option is not available right now.', expired: 'This payment order has closed. Please start again.',
    arrived: 'Your payment has arrived.', received: 'Amount received',
    closed: 'Your payment could not be confirmed. Please contact customer service.', failed: 'Could not start the payment. Please try again.', credited: 'Deposit successfully \u2714\uFE0F', english: 'English', swahili: 'Kiswahili',
  },
  // UGP-SW-START (Kiswahili)
  sw: {
    amount: 'KIASI', selectOp: 'Chagua mtandao', enterPhone: 'Weka namba ya simu ya malipo', phPh: 'Weka namba ya simu', pay: 'Lipa {amt} UGX', protect: 'Malipo yako yako salama',
    cTitle: 'Thibitisha malipo', cSub: 'Angalia mtandao na namba ya simu.', cOp: 'Mtandao', cNum: 'Namba yako', cAmt: 'Kiasi', cancel: 'Ghairi', confirm: 'Thibitisha', loading: 'Inapakia', loadingDots: 'Inapakia...',
    transferTo: 'Tuma kwa', merchant: 'Merchant ID', copy: 'Nakili', copied: 'Imenakiliwa', acct: 'Jina la akaunti', yourNum: 'Namba yako', dialThis: '1. Piga msimbo huu', dialCopy: 'Piga na Nakili',
    s2: '2. Weka PIN yako na uthibitishe', s3: '3. Subiri ujumbe wa mafanikio', dialNote: 'Simu isipofungua kipiga simu, msimbo tayari umenakiliwa. Ubandike kwenye kipiga simu.',
    how: 'Jinsi ya kutuma?', tap: 'Gusa kuona', h1: 'Piga msimbo wa USSD ulio hapo juu kutoka kwa simu yako ya {op}.', h1m: 'Piga msimbo wa USSD ulio hapo juu kutoka kwa simu yako ya {op}, chagua malipo ya mfanyabiashara, kisha weka Merchant ID na kiasi kilichoonyeshwa hapo juu.',
    h2: 'Angalia kiasi na jina, kisha weka PIN yako na uthibitishe.', h3: 'Subiri hadi simu ionyeshe ujumbe wa malipo yaliyofanikiwa.', h4: 'Rudi hapa na ugonge \u201CNimelipa\u201D kuangalia matokeo.',
    ussdTitle: 'Jinsi ya kutuma kwa USSD', u1: '1. Nakili Merchant ID', u2: '2. Piga msimbo huu', u3: '3. Weka Merchant ID', u4: '4. Weka kiasi', u5: '5. Weka PIN yako kisha gusa Tuma', dial: 'Piga',
    dialNote2: 'Ikiwa Piga haifunguki, piga {code} mwenyewe kwenye simu yako.',
    m1: 'Nakili Merchant ID kwanza. Baada ya kupiga, huenda usiweze kurudi kwenye ukurasa huu.', m2: 'Piga {code} kutoka kwa simu yako ya {op}.', m3: 'Ukiulizwa Merchant ID, ibandike au iandike Merchant ID uliyonakili.',
    m4: 'Weka kiasi kilekile kinachoonyeshwa kwenye ukurasa huu.', m5: 'Angalia jina na Merchant ID, kisha weka PIN yako na uguse Tuma.', m6: 'Subiri hadi simu ionyeshe kuwa muamala umekamilika.',
    m7: 'Rudi hapa na ugonge \u201CNimelipa\u201D kuangalia matokeo.',
    paid: 'Nimelipa', notRecv: 'Malipo hayajapokelewa bado. Tafadhali jaribu tena baadaye.', backAlready: 'Umerudi tayari? Kama umelipa, gusa \u201CNimelipa\u201D.',
    badPhone: 'Weka namba sahihi ya simu, kwa mfano {eg}.', needPhone: 'Tafadhali weka namba yako ya simu.', procPay: 'Inachakata malipo...', submitting: 'Inatuma\u2026', wrongNet: 'Hii si namba sahihi ya {op} Uganda.', invalidNum: 'Hii si namba sahihi ya simu ya Uganda.', looks: 'Namba hii inaonekana ni ya {op}', switchTo: 'Badili kwenda {op}',
    noOp: 'Chaguo hili la malipo halipatikani sasa hivi.', expired: 'Agizo hili la malipo limefungwa. Tafadhali anza tena.',
    arrived: 'Malipo yako yamefika.', received: 'Kiasi kilichopokelewa',
    closed: 'Malipo yako hayakuweza kuthibitishwa. Tafadhali wasiliana na huduma kwa wateja.', failed: 'Haikuweza kuanza malipo. Tafadhali jaribu tena.', credited: 'Amana imefanikiwa \u2714\uFE0F', english: 'English', swahili: 'Kiswahili',
  },
  // UGP-SW-END
};
const UGP_OPS = { mtn: { name: 'MTN', img: UGP_ART.mtn, ck: UGP_ART.ckY }, airtel: { name: 'Airtel', img: UGP_ART.airtel, ck: UGP_ART.ckR } };
var _ugp = { on: false, stage: '', lang: 'en', amount: 0, kind: '', payer: '', order: null, claimed: false, busy: false, langOpen: false, howOpen: false, banner: false, confirm: false, loading: false, opening: false,
  forceErr: false, msg: '', cool: 0, dialAt: 0, pushed: false, copied: false, next: null, toastT: 0, tickT: 0, pollT: 0, coolT: 0 };
function ugpT(k, v) {
  const L = UGP_I18N[_ugp.lang] || UGP_I18N.en; let s = L[k] != null ? L[k] : (UGP_I18N.en[k] != null ? UGP_I18N.en[k] : k);
  if (v) s = s.replace(/\{(\w+)\}/g, (m, n) => (v[n] != null ? v[n] : m));
  return s;
}
const ugpEl = (id) => document.getElementById(id);
function ugpNum(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function ugpKinds() { const k = (_publicSettings || {}).ugandaPayKinds; return Array.isArray(k) ? k.filter(x => UGP_OPS[x]) : []; }
function ugpRoot() { let el = ugpEl('ugp'); if (!el) { el = document.createElement('div'); el.id = 'ugp'; el.className = 'ugp'; document.body.appendChild(el); } return el; }
function ugpClock() { const left = Math.max(0, Math.floor(((_ugp.order && _ugp.order.expiresAt) - Date.now()) / 1000)); return String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0'); }
// What the member typed -> '0' + 9 digits (from 07.., +256.., 256.. or the 9 digits), or '' when it is not a whole number yet. Same rule as ugLocalNumber in server.js.
function ugpPhoneNorm(raw) {
  let d = String(raw || '').replace(/[\s()-]/g, '');
  if (!/^\+?\d+$/.test(d)) return '';
  d = d.replace(/^\+/, '');
  if (d.length === 12 && d.indexOf('256') === 0) d = '0' + d.slice(3);
  else if (d.length === 9) d = '0' + d;
  return /^0\d{9}$/.test(d) ? d : '';
}
function ugpNetOf(local) { const p = String(local || '').slice(0, 3); return ['mtn', 'airtel'].find(k => UGP_PFX[k].indexOf(p) >= 0) || ''; }
// What the field shows while it is typed: { err, looks }. Nothing until the first three digits are there; then a number whose prefix is not the chosen network's is wrong
// (and "looks like" the other network when it is on that one's list); a number longer than ten digits is wrong; a short number with a good prefix is not wrong YET.
function ugpFeedback() {
  const k = _ugp.kind, op = (UGP_OPS[k] || {}).name || '';
  let d = String(_ugp.payer || '').replace(/[^0-9]/g, '');
  if (d && '256'.indexOf(d) === 0) return { err: '', looks: '' };   // the start of +256 is not a mistake yet
  if (d.indexOf('256') === 0 && String(_ugp.payer || '').replace(/[\s()-]/g, '').replace(/^\+/, '').length > 3) d = '0' + d.slice(3);
  else if (d.length && d[0] !== '0') d = '0' + d;
  // The owner's rule: nothing is judged until the 10th digit is typed. Then the page says which it is: this network, the other network (with the Switch card), or no valid Uganda number at all.
  if (d.length > 10) return { err: ugpT('badPhone', { eg: UGP_EG[k] }), looks: '' };
  if (d.length === 10) {
    const own = ugpNetOf(d);
    if (own === k) return { err: '', looks: '' };
    if (own) return { err: ugpT('wrongNet', { op }), looks: own };
    return { err: ugpT('invalidNum'), looks: '' };
  }
  if (_ugp.forceErr) return { err: ugpT('badPhone', { eg: UGP_EG[k] }), looks: '' };
  return { err: '', looks: '' };
}
function ugpSaveOrder() { try { if (_ugp.order) localStorage.setItem(UGP_LS, JSON.stringify({ u: String((_account || {}).referralCode || ''), id: _ugp.order.depositId, amount: _ugp.order.amount, at: Date.now() })); } catch (_) {} }
function ugpForget() { try { localStorage.removeItem(UGP_LS); } catch (_) {} }
function ugpSavedOrder() {
  try { const o = JSON.parse(localStorage.getItem(UGP_LS) || 'null'); if (!o || !o.id || o.u !== String((_account || {}).referralCode || '') || Date.now() - Number(o.at || 0) > 65 * 60000) return null; return o; } catch (_) { return null; }
}
const UGP_CHEV = '<svg class="ugp-chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.4 4.4 6 8l3.6-3.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function ugpHeaderHtml() {
  const timer = _ugp.stage === 'transfer' && _ugp.order ? '<span class="ugp-timer" id="ugpTimer">' + ugpClock() + '</span>' : '';
  return '<header class="ugp-hd' + (_ugp.opening ? ' op' : '') + '"><img class="ugp-flag" src="' + UGP_ART.flag + '" alt=""><b class="ugp-ttl">UGANDA PAY</b><span class="ugp-hr">'
    + '<button type="button" class="ugp-lang' + (_ugp.langOpen ? ' open' : '') + '" onclick="ugpLangToggle(event)"><img src="' + UGP_ART.globe + '" alt=""><b>' + (_ugp.lang === 'sw' ? 'SW' : 'EN') + '</b>' + UGP_CHEV + '</button>' + timer + '</span></header>'
    + (_ugp.langOpen ? '<div class="ugp-menu"><button type="button" class="' + (_ugp.lang === 'en' ? 'on' : '') + '" onclick="ugpSetLang(\'en\')"><b>EN</b><span>' + ugpT('english') + '</span>' + (_ugp.lang === 'en' ? '<i>\u2713</i>' : '') + '</button>'
    + '<button type="button" class="' + (_ugp.lang === 'sw' ? 'on' : '') + '" onclick="ugpSetLang(\'sw\')"><b>SW</b><span>' + ugpT('swahili') + '</span>' + (_ugp.lang === 'sw' ? '<i>\u2713</i>' : '') + '</button></div>' : '');
}
function ugpOpTile(kind, sel) {
  const o = UGP_OPS[kind], on = ugpKinds().indexOf(kind) >= 0;
  return '<button type="button" class="ugp-op ' + kind + (sel ? ' sel' : '') + (on ? '' : ' off') + '" onclick="ugpPick(\'' + kind + '\')"' + (on ? '' : ' disabled') + '><img class="ugp-opimg" src="' + o.img + '" alt=""><b>' + o.name + '</b>' + (sel ? '<img class="ugp-ck" src="' + o.ck + '" alt="">' : '') + '</button>';
}
// The words under the number field: the red reason, and (when the number is on the OTHER network's list) the "looks like" card with its Switch button.
function ugpFeedbackHtml(f) {
  let h = f.err ? '<p class="ugp-err">' + esc(f.err) + '</p>' : '';
  if (f.err && f.looks && UGP_OPS[f.looks] && ugpKinds().indexOf(f.looks) >= 0) {
    const o = UGP_OPS[f.looks].name;
    h += '<div class="ugp-hint"><span>' + esc(ugpT('looks', { op: o })) + '</span><button type="button" onclick="ugpSwitch(\'' + f.looks + '\')">' + esc(ugpT('switchTo', { op: o })) + '</button></div>';
  }
  return h;
}
function ugpFormHtml() {
  const f = ugpFeedback();
  return (_ugp.opening ? '' : '<section class="ugp-amt"><small>' + ugpT('amount') + '</small><div><i>UGX</i><b>' + esc(ugpNum(_ugp.amount)) + '</b></div></section>')
    + '<section class="ugp-card" id="ugpMain">' + (_ugp.loading ? '<div class="ugp-spin' + (_ugp.opening ? ' op' : '') + '"><span></span><em>' + ugpT('loadingDots') + '</em></div>' : (
      '<div class="ugp-step"><u>1</u><b>' + ugpT('selectOp') + '</b></div><div class="ugp-seg">' + ugpOpTile('mtn', _ugp.kind === 'mtn') + ugpOpTile('airtel', _ugp.kind === 'airtel') + '</div>'
      + '<div class="ugp-step two"><u>2</u><b>' + ugpT('enterPhone') + '</b></div>'
      + '<label class="ugp-phone' + (f.err ? ' err' : '') + '" id="ugpField"><img class="ugp-fs" src="' + UGP_ART.flagS + '" alt=""><b>+256</b><s></s><input id="ugpPhone" type="tel" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="' + esc(ugpT('phPh')) + '" value="' + esc(_ugp.payer) + '" oninput="ugpPhoneIn(this)"></label>'
      + '<div id="ugpFb">' + ugpFeedbackHtml(f) + '</div>'
      + '<button type="button" class="ugp-pay" onclick="ugpStartTap()">' + esc(ugpT('pay', { amt: ugpNum(_ugp.amount) })) + ' <span>\u2192</span></button>'
      + '<div class="ugp-prot"><img src="' + UGP_ART.shield + '" alt=""><span>' + ugpT('protect') + '</span></div>')) + '</section>';
}
// The transfer page. When the dial code already holds the Merchant ID (the MTN one-line code) it is the short page: dial, PIN, wait. Otherwise (the Airtel menu code) the member
// has to enter the Merchant ID and the amount by hand, so the page lists those steps one by one, with Copy and Dial beside the first two.
function ugpMenuMode(o) { return String(o.dial || '').indexOf(String(o.merchantCode)) < 0; }
function ugpTransferHtml() {
  const o = _ugp.order, op = UGP_OPS[o.kind] || UGP_OPS.mtn, menu = ugpMenuMode(o), cool = _ugp.cool > 0;
  const head = '<section class="ugp-card ugp-c1"><span class="ugp-chip"><img src="' + op.img + '" alt=""><b>' + op.name + '</b></span>'
    + '<div class="ugp-tt">' + (menu ? '' : '<b>' + ugpT('transferTo') + '</b>') + '<em>' + ugpT('merchant') + '</em></div>'
    + '<div class="ugp-code"><b id="ugpMerchant">' + esc(o.merchantCode) + '</b><button type="button" id="ugpCopyBtn" onclick="ugpCopyMerchant()">' + (_ugp.copied ? ugpT('copied') : ugpT('copy')) + '</button></div>'
    + '<div class="ugp-amtbar"><b>' + ugpT('cAmt') + '</b><span><i>UGX</i><em>' + esc(ugpNum(o.amount)) + '</em></span></div>'
    + '<div class="ugp-row"><span>' + ugpT('acct') + '</span><b>' + esc(o.accountName) + '</b></div>'
    + '<div class="ugp-you">' + ugpT('yourNum') + ' \u00B7 ' + esc(o.payer) + '</div></section>';
  let mid;
  if (menu) {
    const m = esc(o.merchantCode), code = esc(o.dial);
    mid = '<section class="ugp-card ugp-c2 ' + o.kind + '"><h3 class="ugp-h3">' + ugpT('ussdTitle') + '</h3>'
      + '<div class="ugp-st two"><span>' + ugpT('u1') + ' <em>' + m + '</em></span><button type="button" class="ugp-sb" onclick="ugpCopyMerchant()">' + ugpT('copy') + '</button></div>'
      + '<div class="ugp-st two"><span>' + ugpT('u2') + ' <em class="mono">' + code + '</em></span><button type="button" class="ugp-sb dial" onclick="ugpDialTap(true)">' + ugpT('dial') + '</button></div>'
      + '<div class="ugp-st"><span>' + ugpT('u3') + ' <em>' + m + '</em></span></div>'
      + '<div class="ugp-st"><span>' + ugpT('u4') + ' <em>UGX ' + esc(ugpNum(o.amount)) + '</em></span></div>'
      + '<div class="ugp-st"><span>' + ugpT('u5') + '</span></div>'
      + '<p class="ugp-note">' + esc(ugpT('dialNote2', { code: o.dial })) + '</p><hr>'
      + '<button type="button" class="ugp-how' + (_ugp.howOpen ? ' open' : '') + '" onclick="ugpHowToggle()"><b>' + ugpT('how') + '</b>' + UGP_CHEV + '</button>'
      + (_ugp.howOpen ? '<ol class="ugp-steps menu"><li>' + ugpT('m1') + '</li><li>' + esc(ugpT('m2', { code: o.dial, op: op.name })) + '</li><li>' + ugpT('m3') + '</li><li>' + ugpT('m4') + '</li><li>' + ugpT('m5') + '</li><li>' + ugpT('m6') + '</li><li>' + ugpT('m7') + '</li></ol>' : '') + '</section>';
  } else {
    mid = '<section class="ugp-card ugp-c2"><h4>' + ugpT('dialThis') + '</h4><div class="ugp-dial">' + esc(o.dial) + '</div>'
      + '<button type="button" class="ugp-dbtn" onclick="ugpDialTap()">' + ugpT('dialCopy') + '</button>'
      + '<h4 class="s">' + ugpT('s2') + '</h4><h4 class="s">' + ugpT('s3') + '</h4><p class="ugp-note">' + ugpT('dialNote') + '</p><hr>'
      + '<button type="button" class="ugp-how' + (_ugp.howOpen ? ' open' : '') + '" onclick="ugpHowToggle()"><b>' + ugpT('how') + '</b><span>' + (_ugp.howOpen ? '' : ugpT('tap')) + '</span>' + UGP_CHEV + '</button>'
      + (_ugp.howOpen ? '<ol class="ugp-steps"><li>' + esc(ugpT('h1', { op: op.name })) + '</li><li>' + ugpT('h2') + '</li><li>' + ugpT('h3') + '</li><li>' + ugpT('h4') + '</li></ol>' : '') + '</section>';
  }
  return head + mid
    + '<section class="ugp-card ugp-c3"><button type="button" id="ugpPaidBtn" class="ugp-paid' + (cool ? ' cool' : '') + '"' + (cool || _ugp.busy ? ' disabled' : '') + ' onclick="ugpPaidTap()">' + ugpT('paid') + ' <span>\u2192</span>' + (cool ? ' (' + _ugp.cool + 's)' : '') + '</button>'
    + '<p class="ugp-msg" id="ugpMsg">' + esc(_ugp.msg) + '</p></section>';
}
function ugpConfirmHtml() {
  const o = UGP_OPS[_ugp.kind] || UGP_OPS.mtn;
  return '<div class="ugp-cbg"><div class="ugp-cbox"><div class="ugp-cin"><div class="ugp-ch"><b>' + ugpT('cTitle') + '</b></div><p>' + ugpT('cSub') + '</p>'
    + '<div class="ugp-cr"><span>' + ugpT('cOp') + '</span><b class="op ' + _ugp.kind + '"><img src="' + o.img + '" alt="">' + o.name + '</b></div>'
    + '<div class="ugp-cr"><span>' + ugpT('cNum') + '</span><b class="num">' + esc(ugpPhoneNorm(_ugp.payer)) + '</b></div>'
    + '<div class="ugp-cr"><span>' + ugpT('cAmt') + '</span><b>UGX ' + esc(ugpNum(_ugp.amount)) + '</b></div></div>'
    + '<div class="ugp-cb"><button type="button" class="c" onclick="ugpConfirmNo()"' + (_ugp.submitting ? ' disabled' : '') + '>' + ugpT('cancel') + '</button>' + (_ugp.submitting ? '<button type="button" class="ok sub" disabled><span class="ugp-sp"></span>' + ugpT('submitting') + '</button>' : '<button type="button" class="ok" onclick="ugpConfirmYes()">' + ugpT('confirm') + '</button>') + '</div></div></div>';
}
function ugpSplashHtml() {
  return '<div class="ugp-splash"><div class="ugp-lg"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="25" fill="none" stroke="rgba(60,150,200,.35)" stroke-width="1.5"/><path d="M26 1a25 25 0 0 1 25 25" fill="none" stroke="#2f9bd3" stroke-width="1.8" stroke-linecap="round"/></svg><img src="' + UGP_ART.logo + '" alt=""></div>'
    + '<b>UGANDA PAY</b><em>' + ugpT('loading') + '</em><i class="bar"></i><i class="bars"><s></s><s></s><s></s></i></div>';
}
// The owner's screenshot: going to the payment page first shows a dark rounded card with a 12-spoke spinner and "Processing payment..." over the dimmed Recharge sheet.
function ugpProcHtml() {
  let sp = '';
  for (let i = 0; i < 12; i++) sp += '<line x1="24" y1="6" x2="24" y2="14" transform="rotate(' + (i * 30) + ' 24 24)" opacity="' + (0.2 + 0.8 * (i / 11)).toFixed(2) + '"/>';
  return '<div class="ugp-proc" role="status"><svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true" stroke="#e8e8e8" stroke-width="4.2" stroke-linecap="round">' + sp + '</svg><p>' + ugpT('procPay') + '</p></div>';
}
function ugpRender(keepScroll) {
  const el = ugpRoot(), top = keepScroll ? el.scrollTop : 0;
  if (_ugp.opening) { el.classList.add('pre'); el.innerHTML = ugpProcHtml(); return; }
  el.classList.remove('pre');
  el.innerHTML = '<div class="ugp-wrap' + (_ugp.opening ? ' op' : '') + '">' + ugpHeaderHtml() + (_ugp.banner && _ugp.stage === 'transfer' ? '<div class="ugp-back"><span>' + ugpT('backAlready') + '</span><button type="button" onclick="ugpBannerX()" aria-label="Close">\u00D7</button></div>' : '')
    + (_ugp.stage === 'done' ? ugpDoneHtml() : (_ugp.stage === 'transfer' && _ugp.order ? ugpTransferHtml() : ugpFormHtml())) + '</div>'
    + (_ugp.confirm ? ugpConfirmHtml() : '') + (_ugp.loading ? ugpSplashHtml() : '') + '<button type="button" class="ugp-x" onclick="ugpCloseTap()" aria-label="Close"><span></span></button><div class="ugp-toast" id="ugpToast"></div>';
  if (keepScroll) el.scrollTop = top;
}
function ugpToast(msg) {
  const t = ugpEl('ugpToast'); if (!t) return;
  t.innerHTML = '<img src="' + UGP_ART.warn + '" alt=""><span>' + esc(msg) + '</span>'; t.classList.add('show');
  clearTimeout(_ugp.toastT); _ugp.toastT = setTimeout(() => { const x = ugpEl('ugpToast'); if (x) x.classList.remove('show'); }, 3600);
}
// ── opening, closing, Back ──
// Called by the Recharge sheet's Process button with the amount typed there.
window.openUgPay = function (amount) {
  if (!ugpKinds().length) return toast(ugpT('noOp'));
  const min = Number((_publicSettings || {}).minDeposit) || 0, max = Number((_publicSettings || {}).maxDeposit) || 0;
  if (!amount || amount <= 0) return toast('Enter an amount');
  if (min && amount < min) return toast('Minimum recharge is ' + ugx(min));
  if (max && amount > max) return toast('Maximum recharge is ' + ugx(max));
  ugpStart(amount);
};
async function ugpStart(amount) {
  try { _ugp.lang = localStorage.getItem(UGP_LANG) === 'sw' ? 'sw' : 'en'; } catch (_) { _ugp.lang = 'en'; }
  const kinds = ugpKinds();
  Object.assign(_ugp, { on: true, stage: 'form', amount, kind: kinds[0] || 'mtn', payer: '', order: null, claimed: false, busy: false, langOpen: false, howOpen: false, banner: false, confirm: false, loading: false, forceErr: false, msg: '', cool: 0, dialAt: 0, copied: false, next: null });
  try { history.pushState({ ugp: 1 }, ''); _ugp.pushed = true; } catch (_) { _ugp.pushed = false; }
  document.body.classList.add('ugp-open');
  // The owner's screenshot: tapping Continue shows the Uganda Pay loader (blurred page, spinning ring, logo, "Loading") and only then the form. It stays at least UGP_OPEN_MS so it never flashes.
  _ugp.opening = true; _ugp.loading = true; ugpRender();
  const t0 = Date.now();
  // The same payment again: an order this member already made for this amount (still open, or claimed and waiting for the admin) carries on where it was.
  const sv = ugpSavedOrder();
  let r = null;
  if (sv && Number(sv.amount) === Number(amount)) r = await api('/deposit/ugpay/check', { method: 'POST', body: { depositId: sv.id } });
  const wait = UGP_OPEN_MS - (Date.now() - t0); if (wait > 0) await new Promise(res => setTimeout(res, wait));
  _ugp.loading = false; _ugp.opening = false;
  if (!_ugp.on) return;
  if (sv && Number(sv.amount) === Number(amount)) {
    if (r && r.status === 'success' && r.state === 'credited') return ugpCredited(r);
    if (r && r.status === 'success' && (r.state === 'open' || r.state === 'waiting') && r.order) { _ugp.order = r.order; _ugp.claimed = r.state === 'waiting'; _ugp.stage = 'transfer'; _ugp.howOpen = ugpMenuMode(r.order); ugpArm(); ugpRender(); return; }
    ugpForget();
  }
  ugpRender();
}
function ugpTeardown() {
  clearInterval(_ugp.tickT); clearInterval(_ugp.pollT); clearInterval(_ugp.coolT); clearTimeout(_ugp.toastT);
  _ugp.on = false; _ugp.pushed = false; _ugp.stage = ''; _ugp.order = null; _ugp.confirm = false; _ugp.loading = false; _ugp.opening = false; _ugp.langOpen = false;
  document.body.classList.remove('ugp-open');
  const el = ugpEl('ugp'); if (el) el.remove();
}
// Back (the phone's, or the X) closes only this page: the Recharge sheet underneath stays open. `next` runs once the page is gone (after the history step is popped).
function ugpExit(next) {
  _ugp.next = next || null;
  if (_ugp.pushed) { try { history.back(); return; } catch (_) {} }
  ugpTeardown(); const n = _ugp.next; _ugp.next = null; if (n) n();
}
window.ugpHandlePop = function () {
  if (!_ugp.on) return false;
  const n = _ugp.next || (_ugp.stage === 'done' ? ugpDoneClose : null); _ugp.next = null; ugpTeardown(); if (n) setTimeout(n, 0);
  return true;
};
window.ugpCloseTap = function () { ugpExit(_ugp.stage === 'done' ? ugpDoneClose : null); };
// ── the form ──
window.ugpPick = function (k) { if (ugpKinds().indexOf(k) < 0) return; _ugp.kind = k; _ugp.forceErr = false; ugpRender(true); };
window.ugpSwitch = function (k) { if (ugpKinds().indexOf(k) < 0) return; _ugp.kind = k; _ugp.forceErr = false; ugpRender(true); };
window.ugpPhoneIn = function (el) {
  const v = el.value.replace(/[^0-9+]/g, ''); if (v !== el.value) el.value = v;
  _ugp.payer = v; _ugp.forceErr = false;
  const f = ugpFeedback(), fb = ugpEl('ugpFb'), fld = ugpEl('ugpField');
  if (fb) fb.innerHTML = ugpFeedbackHtml(f);
  if (fld) fld.classList.toggle('err', !!f.err);
};
window.ugpLangToggle = function (e) { if (e) e.stopPropagation(); _ugp.langOpen = !_ugp.langOpen; ugpRender(true); };
window.ugpSetLang = function (l) { _ugp.lang = l === 'sw' ? 'sw' : 'en'; _ugp.langOpen = false; try { localStorage.setItem(UGP_LANG, _ugp.lang); } catch (_) {} ugpRender(true); };
window.ugpHowToggle = function () { _ugp.howOpen = !_ugp.howOpen; ugpRender(true); };
window.ugpBannerX = function () { _ugp.banner = false; ugpRender(true); };
window.ugpStartTap = function () {
  const inp = ugpEl('ugpPhone'); if (inp) _ugp.payer = inp.value;
  if (!ugpPhoneNorm(_ugp.payer)) { _ugp.forceErr = true; ugpRender(true); ugpToast(ugpT('needPhone')); return; }
  const f = ugpFeedback();
  if (f.err) { ugpRender(true); return; }
  _ugp.confirm = true; ugpRender(true);
};
window.ugpConfirmNo = function () { _ugp.confirm = false; ugpRender(true); };
window.ugpConfirmYes = async function () {
  if (_ugp.busy) return;
  // The owner's screenshot: the dialog stays, Cancel goes pale and Confirm turns to a spinner with "Submitting..." until the order is made.
  _ugp.busy = true; _ugp.submitting = true; ugpRender(true);
  const t0 = Date.now();
  const r = await api('/deposit/ugpay/order', { method: 'POST', body: { amount: _ugp.amount, kind: _ugp.kind, payer: ugpPhoneNorm(_ugp.payer) } });
  const wait = 700 - (Date.now() - t0); if (wait > 0) await new Promise(res => setTimeout(res, wait));
  _ugp.busy = false; _ugp.loading = false; _ugp.submitting = false; _ugp.confirm = false;
  if (!_ugp.on) return;
  if (!r || r.status !== 'success' || !r.order) {
    _ugp.stage = 'form'; ugpRender(true);
    return ugpToast((r && r.message) || ugpT('failed'));
  }
  _ugp.order = r.order; _ugp.stage = 'transfer'; _ugp.claimed = false; _ugp.msg = ''; _ugp.cool = 0; _ugp.howOpen = ugpMenuMode(r.order); _ugp.banner = false;
  ugpSaveOrder(); ugpArm(); ugpRender(); ugpRoot().scrollTop = 0;
};
// ── the transfer page ──
function ugpArm() {
  clearInterval(_ugp.tickT); clearInterval(_ugp.pollT);
  _ugp.tickT = setInterval(() => {
    if (!_ugp.on || !_ugp.order) return;
    const t = ugpEl('ugpTimer'); if (t) t.textContent = ugpClock();
    if (_ugp.order.expiresAt - Date.now() <= 0 && !_ugp.claimed) { ugpForget(); _ugp.order = null; _ugp.stage = 'form'; ugpRender(); ugpToast(ugpT('expired')); clearInterval(_ugp.tickT); clearInterval(_ugp.pollT); }
  }, 1000);
  // Once the payment is claimed, look quietly every 12 seconds: the page turns to "successful" by itself when the admin approves it.
  _ugp.pollT = setInterval(async () => {
    if (!_ugp.on || !_ugp.order || !_ugp.claimed) return;
    const r = await api('/deposit/ugpay/check', { method: 'POST', body: { depositId: _ugp.order.depositId } });
    if (!_ugp.on || !r || r.status !== 'success') return;
    if (r.state === 'credited') ugpCredited(r);
    else if (r.state === 'closed' || r.state === 'expired') ugpClosedOrder(r);
  }, 12000);
}
function ugpCopy(text) {
  try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).catch(() => ugpCopyOld(text)); return; } } catch (_) {}
  ugpCopyOld(text);
}
function ugpCopyOld(text) { try { const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); } catch (_) {} }
window.ugpCopyMerchant = function () {
  if (!_ugp.order) return; ugpCopy(String(_ugp.order.merchantCode)); _ugp.copied = true;
  document.querySelectorAll('#ugpCopyBtn, .ugp-st .ugp-sb:not(.dial)').forEach(b => { b.textContent = ugpT('copied'); });
  setTimeout(() => { _ugp.copied = false; document.querySelectorAll('#ugpCopyBtn, .ugp-st .ugp-sb:not(.dial)').forEach(b => { b.textContent = ugpT('copy'); }); }, 1500);
};
// The one-line (MTN) code is copied as well as dialled, so a phone that cannot open the dialer still has it. The Airtel menu code is only dialled: the clipboard keeps the Merchant ID
// the member copied first (they paste it into the menu).
window.ugpDialTap = function (noCopy) {
  if (!_ugp.order || !_ugp.order.dial) return;
  if (!noCopy) ugpCopy(_ugp.order.dial);
  _ugp.dialAt = Date.now();
  try { window.location.href = 'tel:' + _ugp.order.dial.replace(/#/g, '%23'); } catch (_) {}
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !_ugp.on || _ugp.stage !== 'transfer' || !_ugp.dialAt) return;
  if (Date.now() - _ugp.dialAt < 10 * 60000 && !_ugp.banner) { _ugp.banner = true; _ugp.dialAt = 0; ugpRender(true); }
});
function ugpCoolStart() {
  clearInterval(_ugp.coolT); _ugp.cool = UGP_COOL;
  _ugp.coolT = setInterval(() => {
    _ugp.cool = Math.max(0, _ugp.cool - 1);
    const b = ugpEl('ugpPaidBtn'); if (b) { b.innerHTML = ugpT('paid') + ' <span>\u2192</span>' + (_ugp.cool ? ' (' + _ugp.cool + 's)' : ''); b.disabled = _ugp.cool > 0 || _ugp.busy; b.classList.toggle('cool', _ugp.cool > 0); }
    if (!_ugp.cool) clearInterval(_ugp.coolT);
  }, 1000);
  const b = ugpEl('ugpPaidBtn'); if (b) { b.innerHTML = ugpT('paid') + ' <span>\u2192</span> (' + _ugp.cool + 's)'; b.disabled = true; b.classList.add('cool'); }
}
window.ugpPaidTap = async function () {
  if (_ugp.busy || _ugp.cool > 0 || !_ugp.order) return;
  _ugp.busy = true; const b = ugpEl('ugpPaidBtn'); if (b) b.disabled = true;
  const r = await api('/deposit/ugpay/check', { method: 'POST', body: { depositId: _ugp.order.depositId, claim: true } });
  _ugp.busy = false;
  if (!_ugp.on) return;
  if (!r || r.status !== 'success') { if (b) b.disabled = false; return ugpToast((r && r.message) || ugpT('failed')); }
  if (r.state === 'credited') return ugpCredited(r);
  if (r.state === 'closed' || r.state === 'expired') return ugpClosedOrder(r);
  if (r.state === 'wait') return ugpToast(r.message || ugpT('notRecv'));
  _ugp.claimed = true; _ugp.msg = ugpT('notRecv');
  const m = ugpEl('ugpMsg'); if (m) m.textContent = _ugp.msg;
  ugpCoolStart(); ugpToast(ugpT('notRecv'));
};
function ugpClosedOrder(r) {
  ugpForget(); const expired = r.state === 'expired'; _ugp.order = null; _ugp.stage = 'form'; _ugp.claimed = false; _ugp.msg = ''; ugpRender();
  ugpToast(expired ? ugpT('expired') : ugpT('closed'));
}
// The order is credited: the page and the Recharge sheet under it close, the wallet is refreshed and the member is told.
// The owner's screenshot: the Uganda Pay page turns to a success card (green tick, "Your payment has arrived.", "Amount received: 1,000 UGX") and stays until the member leaves it.
async function ugpDoneClose() {
  closeModal();
  try { await Promise.all([loadAccount(), loadTxns()]); renderHome(); renderAccount(); } catch (_) {}
}
function ugpCredited(r) {
  ugpForget();
  clearInterval(_ugp.tickT); clearInterval(_ugp.pollT);
  const amt = Number(r && r.amount) || Number(_ugp.order && _ugp.order.amount) || Number(_ugp.amount) || 0;
  Object.assign(_ugp, { stage: 'done', doneAmt: amt, order: null, claimed: false, busy: false, confirm: false, loading: false, opening: false, banner: false, langOpen: false });
  ugpRender();
  Promise.all([loadAccount(), loadTxns()]).then(() => { renderHome(); renderAccount(); }).catch(() => {});
}
function ugpDoneHtml() {
  return '<div class="ugp-done"><div class="ugp-dc"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#2f8a57" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.6 4.6L19 7.4"/></svg></div>'
    + '<h2>' + ugpT('arrived') + '</h2><span class="ugp-da">' + ugpT('received') + ': ' + Number(_ugp.doneAmt || 0).toLocaleString('en-US') + ' UGX</span></div>';
}

// ══════════════════════════════════════════════
// WITHDRAWAL
// ══════════════════════════════════════════════
function feeRate() {
  const f = Number(_publicSettings?.liquidityFee);
  return (f > 0 && f < 1) ? f : 0.17;
}

// The bank pick is deliberately NOT remembered — bankIdx stays null until the
// user actually taps a card this trip, on every fresh Withdrawal, even if
// only one account is on file. It only survives the round trip to the Bind
// Bank Card screen and back within the SAME open sheet.
let _wdDraft = { amount: '', bankIdx: null };

function openWithdrawSheet() {
  _wdDraft = { amount: '', bankIdx: null };
  renderWithdrawSheet();
}

function renderWithdrawSheet() {
  const bal  = Number(_account?.walletBalance) || 0;
  const min  = Number(_publicSettings?.minWithdrawal) || 0;
  const rate = feeRate();
  const banks = _account?.bankAccounts || [];
  const invested = (Number(_account?.totalInvested) || 0) > 0 || _investments.length > 0;
  const picked = _wdDraft.bankIdx != null ? banks[_wdDraft.bankIdx] : null;

  openSheet({
    title: 'Withdrawal',
    onRecords: () => openRecordsPage('withdrawals'),
    body: `
      <div class="wd-bal"><span>Available balance</span><b>${ugx(bal)}</b></div>

      <label class="fld-l">Receiving account</label>
      <button class="pick-nav" id="wdBankPick" type="button">
        <span class="pick-nav-tx">${picked
          ? `${esc(picked.network || netOf(picked.phone))} · ${esc(String(picked.phone || '').replace(/^(\d{3}).*(\d{3})$/, '$1…$2'))}`
          : 'Please select your bank card'}</span>
        ${SVG_CHEV}
      </button>

      <label class="fld-l">Withdrawal amount</label>
      <div class="fld"><span class="fld-pre">UGX</span><input id="wdAmt" type="tel" inputmode="numeric" placeholder="${min ? Number(min).toLocaleString('en-UG') : '0'}" value="${esc(_wdDraft.amount)}"></div>
      <div class="calc" id="wdCalc">
        <span>You receive <b id="wdNet">${ugx(0)}</b></span>
        <span class="calc-fee">Fee ${Math.round(rate * 100)}%</span>
      </div>

      <ol class="ci-rules">
        <li>Minimum withdrawal is ${min ? ugx(min) : 'not set'}.</li>
        <li>The ${Math.round(rate * 100)}% charge is already taken off the figure above.</li>
        <li>You need at least one product before you can withdraw.</li>
        <li>Withdrawals are processed between 7:00 AM and 6:00 PM. A request placed in that window is sent within 15 minutes if it isn't already handled sooner; outside those hours it waits until 7:00 AM.</li>
      </ol>

      <button class="btn" id="wdGo"${invested ? '' : ' disabled'}>${invested ? 'Process' : 'Buy a product first'}</button>
    `
  });

  const amtEl = document.getElementById('wdAmt');
  const paint = () => {
    const v = parseInt(amtEl.value.replace(/\D/g, ''), 10) || 0;
    document.getElementById('wdNet').textContent = ugx(Math.max(0, Math.round(v * (1 - rate))));
  };
  paint();
  amtEl.addEventListener('input', () => {
    const raw = amtEl.value.replace(/\D/g, '');
    amtEl.value = raw ? Number(raw).toLocaleString('en-UG') : '';
    _wdDraft.amount = amtEl.value;
    paint();
    revealBtn('wdGo');
  });

  document.getElementById('wdBankPick').addEventListener('click', () => {
    _wdDraft.amount = amtEl.value;
    // Same Bind Bank Card screen used from Account — picking a saved card
    // returns straight to Withdrawal; with none saved yet, that screen's own
    // add-card form is right there, so there's nowhere else to be sent.
    openBanksModal((idx) => { _wdDraft.bankIdx = idx; renderWithdrawSheet(); });
  });

  const go = document.getElementById('wdGo');
  if (!invested) return;
  go.addEventListener('click', async () => {
    const amount = parseInt(amtEl.value.replace(/\D/g, ''), 10);
    if (!amount || amount <= 0) return toast('Enter an amount');
    if (min && amount < min)    return toast(`Minimum withdrawal is ${ugx(min)}`);
    if (amount > bal)           return toast('Amount exceeds your balance');
    if (!banks.length)          return toast('Bind a receiving account first');
    if (_wdDraft.bankIdx == null) return toast('Select a receiving account');
    const bank = banks[_wdDraft.bankIdx];

    const restore = setBusy(go);
    const r = await api('/withdraw/request', { method: 'POST', body: {
      amount, phone: bank.phone, network: bank.network || netOf(bank.phone), accountName: bank.holderName || ''
    }});
    if (r.status !== 'success') { restore(); return toast(r.message || 'Could not submit'); }
    closeModal();
    await Promise.all([loadAccount(), loadTxns()]);
    renderHome(); renderAccount();
    openRecordsPage('withdrawals');
    toast('Withdrawal request submitted successfully ✔️');
  });
}

// ══════════════════════════════════════════════
// RECORDS  — Income · Recharges · Withdrawals
// ══════════════════════════════════════════════
let _recordsTab = 'income';
const RECORD_TABS = [
  { key: 'income',      label: 'Income' },
  { key: 'deposits',    label: 'Recharges' },
  { key: 'withdrawals', label: 'Withdrawals' },
];
const INCOME_TYPES = ['gem_payout', 'product_income', 'commission', 'checkin', 'team_reward', 'redeem', 'admin_credit'];
// Tracks whether each tab's data has ever landed this session, so paintRecords
// knows to show the loader instead of a premature (empty-looking) list on
// first entry, but never re-flashes it once real data is already cached.
let _recordsLoaded = { income: false, deposits: false, withdrawals: false };

function openRecordsPage(tab) {
  _recordsTab = tab || 'income';
  openModal(`
    <div class="modal-head"><h2>Records</h2><button class="modal-close"></button></div>
    <div class="rtabs" id="rTabs">
      ${RECORD_TABS.map(t => `<button class="rtab" data-rt="${t.key}">${t.label}</button>`).join('')}
    </div>
    <div id="rList"></div>
  `);
  document.querySelectorAll('#rTabs .rtab').forEach(b => b.addEventListener('click', () => {
    _recordsTab = b.dataset.rt; paintRecords(); refreshRecords(_recordsTab);
  }));
  paintRecords();
  refreshRecords(_recordsTab);
}

// A record is a boxed card carrying its ID, timestamp and the number it moved
// on. An empty list says "No more data" — same wording in every tab.
// One timestamp rule for every record. createdAt is authoritative and always
// present; the stored strings are only a fallback for rows that predate it.
function recStamp(r) {
  const ms = tsMs(r.createdAt);
  if (ms) return fmtStamp(ms);
  return `${esc(r.date || '')}${r.time ? ' ' + esc(r.time) : ''}`.trim();
}

// A record reads as a small statement: reference and status on the top line,
// then one labelled line per fact. Deposits carry the number they came from,
// withdrawals carry what actually landed after the charge.
function recordCard(r) {
  const st  = statusInfo(r.status);
  const net = (r.netAmount != null) ? Number(r.netAmount) : null;
  const stamp = recStamp(r);
  const line = (k, v) => v ? `<div class="rec-line"><span>${k}</span><b>${v}</b></div>` : '';
  return `<div class="rec-card">
    <div class="rec-head">
      <span class="rec-ref">${esc(String(r.ref || r.id || 'pending'))}</span>
      <span class="rec-st ${st.cls}">${st.label}</span>
    </div>
    ${line('Amount',   ugx(Math.abs(Number(r.amount) || 0)))}
    ${net != null ? line('Received', ugx(net)) : ''}
    ${line('Number',   esc(r.phone || r.withdrawalPhone || ''))}
    ${line('Date',     stamp)}
  </div>`;
}

// Income uses the same statement shape so every tab reads alike.
function incomeRow(t) {
  const st = statusInfo(t.status);
  const stamp = recStamp(t);
  const line = (k, v) => v ? `<div class="rec-line"><span>${k}</span><b>${v}</b></div>` : '';
  return `<div class="rec-card">
    <div class="rec-head">
      <span class="rec-ref">${esc(recMeta(t.type).label)}</span>
      <span class="rec-st ${st.cls}">${st.label}</span>
    </div>
    ${line('Amount', '+' + ugx(Math.abs(Number(t.amount) || 0)))}
    ${t.level ? line('Level', 'Level ' + t.level) : ''}
    ${line('Date', stamp)}
  </div>`;
}

function paintRecords() {
  document.querySelectorAll('#rTabs .rtab').forEach(b => b.classList.toggle('on', b.dataset.rt === _recordsTab));
  const host = document.getElementById('rList');
  if (!host) return;
  if (!_recordsLoaded[_recordsTab]) { host.innerHTML = `<div class="load-wrap">${SPINNER}</div>`; return; }
  if (_recordsTab === 'income') {
    const rows = _txns.filter(t => INCOME_TYPES.includes(t.type) && (Number(t.amount) || 0) > 0);
    host.innerHTML = rows.map(incomeRow).join('') + `<div class="empty-note">No more data</div>`;
    return;
  }
  const rows = _recordsTab === 'deposits' ? _deposits : _withdrawals;
  host.innerHTML = rows.map(recordCard).join('') + `<div class="empty-note">No more data</div>`;
}

// Fetching is kept OUT of paintRecords: if painting triggers a request and the
// response repaints, the two call each other forever. Fetch once per tab entry
// and once more when a recharge resolves.
async function loadRecords(kind) {
  if (kind === 'income') return loadTxns();
  const path = kind === 'deposits' ? '/account/deposits' : '/account/withdrawals';
  const r = await api(path);
  if (r.status !== 'success') return;
  if (kind === 'deposits') _deposits = r.deposits || [];
  else _withdrawals = r.withdrawals || [];
  _recordsLoaded[kind] = true;
}
function refreshRecords(kind) {
  loadRecords(kind)
    .then(() => { if (_recordsTab === kind && document.getElementById('rList')) paintRecords(); })
    .catch(() => {});
}

// ══════════════════════════════════════════════
// CHECK-IN  (its own page, opened from Home)
// ══════════════════════════════════════════════
function openCheckinPage() {
  const bonus = Number(_publicSettings?.checkinBonus) || 0;
  const earned = Number(_account?.checkinEarned) || 0;
  const days   = Number(_account?.checkinDays) || 0;
  const done   = _account?.lastCheckinDate === todayKey();
  const title  = bannerUrl('checkin');
  const back   = bannerUrl('checkinBg');

  openModal(`
    <div class="modal-head"><h2>Check-in</h2><button class="modal-close"></button></div>
    ${back ? `<div class="page-bg"><img src="${esc(back)}" alt=""></div>` : ''}
    ${title ? `<div class="page-banner"><img src="${esc(title)}" alt=""></div>` : ''}

    <div class="ci-total">
      <b>${ugx(earned)}</b>
      <span>Cumulative bonus</span>
    </div>

    <div class="ci-pair">
      <div class="ci-cell"><b>${ugx(bonus)}</b><span>Daily reward</span></div>
      <div class="ci-cell"><b>${days}</b><span>Check-in days</span></div>
    </div>

    <button class="btn" id="ciGo"${done ? ' disabled' : ''}>${done ? 'Checked in today' : 'Check in'}</button>

    <ol class="ci-rules">
      <li>Your daily reward is ${ugx(bonus)}.</li>
      <li>Check in once a day.</li>
      <li>The next one opens after midnight.</li>
    </ol>
  `);
  if (done) return;
  document.getElementById('ciGo').addEventListener('click', async () => {
    const btn = document.getElementById('ciGo');
    const restore = setBusy(btn);
    const r = await api('/checkin', { method: 'POST' });
    if (r.status !== 'success') { restore(); return toast(r.message || 'Could not check in'); }
    await Promise.all([loadAccount(), loadTxns()]);
    renderHome(); renderAccount();
    closeModal();
    openCheckinPage();
    toast('Checked in successfully ✔️');
  });
}

// ══════════════════════════════════════════════
// CONTACT US  (its own page — Telegram group, channel, direct)
// ══════════════════════════════════════════════

// ══════════════════════════════════════════════
// PRODUCTS
// The catalogue is whatever the admin publishes — there is no built-in tier
// list and no fallback. An empty catalogue renders as an empty catalogue.
// ══════════════════════════════════════════════

// Card-edge tint, gold family, chosen by position in the catalogue. A stored
// per-product colour is deliberately IGNORED: rows seeded before the palette was
// fixed still carry purple hexes, and one of those would put a violet edge on a
// gold card. Position is the only input.
const TIER_TINTS = ['#c9a86a', '#d9ad4e', '#e0b95a', '#c9932e', '#f4d98a', '#b8862b', '#f0c360'];
function tierTint(_p, i) {
  return TIER_TINTS[i % TIER_TINTS.length];
}

function renderProducts() {
  const el = document.getElementById('panel-products');
  if (!el) return;
  if (_booting) { el.innerHTML = `<div class="load-wrap">${SPINNER}</div>`; return; }
  const owned = _investments.length;

  const cumIncome = Number(_account?.totalEarned) || 0;
  const bg = slot => bannerUrl(slot) ? ` style="background-image:url('${esc(bannerUrl(slot))}')"` : '';
  const shortcut = `
    <div class="pstat-row${bannerUrl('hero') ? ' has-bg' : ''}"${bg('hero')} id="pdMine">
      <div class="pstat-txt"><span class="pstat-l">My products</span><b class="pstat-v">${owned}</b></div>
      <span class="pstat-go">${SVG_CHEV}</span>
    </div>
    <div class="pstat-row${bannerUrl('cumulative') ? ' has-bg' : ''}"${bg('cumulative')} id="pdCumulative">
      <div class="pstat-txt"><span class="pstat-l">Cumulative income</span><b class="pstat-v">${ugx(cumIncome)}</b></div>
      <span class="pstat-go">${SVG_CHEV}</span>
    </div>`;

  if (!_products.length) {
    // A failed fetch (connection hiccup) and a genuinely empty catalogue look
    // identical unless we say otherwise — showing "No products yet" for a
    // load FAILURE reads as "the admin published nothing", when the truth is
    // just "couldn't reach the server that time".
    el.innerHTML = shortcut + `<div class="shop-empty">
      <span class="shop-empty-ic">${MENU_ICONS.records}</span>
      <b>${_productsLoadFailed ? 'Could not load products' : 'No products yet'}</b>
      <span>${_productsLoadFailed ? 'Check your connection — retrying automatically.' : 'The shop is empty. New products appear here as soon as they are published.'}</span>
    </div>`;
    el.querySelector('#pdMine').addEventListener('click', openHoldingsModal);
    el.querySelector('#pdCumulative').addEventListener('click', () => openRecordsPage('income'));
    loadProducts().then(() => { if (_activeTab === 'products') renderProducts(); }).catch(() => {});
    return;
  }

  el.innerHTML = shortcut + _products.map((p, i) => {
    const tint  = tierTint(p, i);
    const daily = Math.round((Number(p.expectedReturn) || 0) / (Number(p.cycle) || 1));
    const soon  = !!p.comingSoon;
    return `
      <div class="pcard${soon ? ' is-soon' : ''}" style="--tint:${tint}">
        <div class="pcard-art">
          ${p.image ? `<img src="${esc(p.image)}" alt="">` : '<span class="pcard-noimg"></span>'}
          ${soon ? '<span class="pcard-soon">Sold out</span>' : ''}
        </div>
        <div class="pcard-in">
          <div class="pcard-name">${esc(p.label || '')}</div>
          <div class="pcard-grid">
            <span>Price</span><b>${ugx(p.price)}</b>
            <span>Daily return</span><b>${ugx(daily)}</b>
            <span>Cycle</span><b>${Number(p.cycle) || 0} days</b>
            <span>Total revenue</span><b>${ugx(p.expectedReturn)}</b>
          </div>
          ${soon
            ? `<button class="pcard-cta" disabled>Sold out</button>`
            : `<button class="pcard-cta" data-tier="${esc(p.key)}">Purchase</button>`}
        </div>
      </div>`;
  }).join('');

  el.querySelector('#pdMine').addEventListener('click', openHoldingsModal);
  el.querySelector('#pdCumulative').addEventListener('click', () => openRecordsPage('income'));
  el.querySelectorAll('.pcard-cta[data-tier]').forEach(b =>
    b.addEventListener('click', () => confirmBuy(b.dataset.tier)));
}

// Tapping Purchase on a card buys straight away. A compact centred confirm sits
// over the list so an accidental tap never spends money, but there is no detail
// page to step into.
function confirmBuy(key) {
  const idx = _products.findIndex(t => t.key === key);
  const p = _products[idx];
  if (!p) return;
  const bal   = Number(_account?.walletBalance) || 0;
  const daily = Math.round((Number(p.expectedReturn) || 0) / (Number(p.cycle) || 1));
  const tint  = tierTint(p, idx);
  const root  = document.getElementById('pickerRoot');
  root.innerHTML = `
    <div class="pick-backdrop" data-pc></div>
    <div class="buy-card">
      <div class="buy-art">${p.image ? `<img src="${esc(p.image)}" alt="">` : `<div class="buy-fill" style="background:linear-gradient(135deg,${tint},#100d08)"></div>`}</div>
      <h3 class="buy-name">${esc(p.label || '')}</h3>
      <div class="buy-grid">
        <span>Price</span><b>${ugx(p.price)}</b>
        <span>Daily return</span><b>${ugx(daily)}</b>
        <span>Cycle</span><b>${Number(p.cycle) || 0} days</b>
        <span>Total revenue</span><b>${ugx(p.expectedReturn)}</b>
      </div>
      <div class="buy-bal"><span>Your balance</span><b>${ugx(bal)}</b></div>
      <div class="buy-actions">
        <button class="buy-cancel" data-pc>Cancel</button>
        <button class="btn" id="buyGo">Purchase</button>
      </div>
    </div>`;
  root.classList.remove('hidden');
  const close = () => { root.classList.add('hidden'); root.innerHTML = ''; };
  root.querySelectorAll('[data-pc]').forEach(b => b.addEventListener('click', close));
  document.getElementById('buyGo').addEventListener('click', async () => {
    if (bal < p.price) { close(); return toast(`You need ${ugx(p.price)} to buy this`); }
    const btn = document.getElementById('buyGo');
    const restore = setBusy(btn);
    const r = await api('/invest/create', { method: 'POST', body: { tierKey: key } });
    if (r.status !== 'success') { restore(); return toast(r.message || 'Purchase failed'); }
    close();
    toast('Product activated successfully');
    await Promise.all([loadAccount(), loadTxns()]);
    renderHome(); renderProducts(); renderAccount();
  });
}

// ══════════════════════════════════════════════
// TEAM
// ══════════════════════════════════════════════
// Masks a phone the same visual way the activity wire does: keep enough of it
// to recognise, hide the middle.
function maskPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  return d.length >= 7 ? d.slice(0, 3) + '****' + d.slice(-3) : d;
}
function teamMemberRow(m) {
  return `<div class="rec-card">
    <div class="rec-head">
      <span class="rec-ref">${esc(m.name || 'Member')}</span>
    </div>
    <div class="rec-line"><span>Number</span><b>${esc(maskPhone(m.phone))}</b></div>
    <div class="rec-line"><span>Deposited</span><b>${ugx(m.deposited)}</b></div>
  </div>`;
}
function paintTeamMembers() {
  const host = document.getElementById('tmList');
  if (!host) return;
  host.innerHTML = _members.map(teamMemberRow).join('') + `<div class="empty-note">No more data</div>`;
}
function openTeamMembersModal() {
  openModal(`
    <div class="modal-head"><h2>My team</h2><button class="modal-close"></button></div>
    <div id="tmList"></div>
  `);
  paintTeamMembers();
  loadTeam().then(() => { if (document.getElementById('tmList')) paintTeamMembers(); }).catch(() => {});
}

function referralLink(code) {
  try { return location.origin + location.pathname.replace(/index\.html$/, '') + '?reg=' + encodeURIComponent(code); }
  catch (_) { return 'https://www.chronova-plaform.com/?reg=' + code; }
}
function commPct(level) {
  const s = _publicSettings || {};
  const raw = level === 1 ? (s.commL1 ?? 0.30) : level === 2 ? (s.commL2 ?? 0.03) : (s.commL3 ?? 0.01);
  return Math.round(raw * 100);
}
// ── Option picker: a sheet that slides up over the page with Cancel / Confirm
// and a scrollable list. Selection is only committed on Confirm. ──
function openPicker({ title, options, selected, onConfirm }) {
  let pick = selected || options[0]?.value;
  const root = document.getElementById('pickerRoot');
  root.innerHTML = `
    <div class="pick-backdrop" data-pc></div>
    <div class="pick-sheet">
      <div class="pick-bar">
        <button class="pick-cancel" data-pc>Cancel</button>
        <span>${esc(title)}</span>
        <button class="pick-ok" id="pkOk">Confirm</button>
      </div>
      <div class="pick-list">
        ${options.map(o => `<button class="pick-opt${o.value === pick ? ' on' : ''}" data-v="${esc(o.value)}">${esc(o.label)}</button>`).join('')}
      </div>
    </div>`;
  root.classList.remove('hidden');
  const close = () => { root.classList.add('hidden'); root.innerHTML = ''; };
  root.querySelectorAll('[data-pc]').forEach(b => b.addEventListener('click', close));
  root.querySelectorAll('.pick-opt').forEach(b => b.addEventListener('click', () => {
    pick = b.dataset.v;
    root.querySelectorAll('.pick-opt').forEach(x => x.classList.toggle('on', x === b));
  }));
  root.querySelector('#pkOk').addEventListener('click', () => { close(); onConfirm(pick); });
}

function openRedeemModal() {
  const group = (_publicSettings || {}).telegramGroup || '';
  openModal(`
    <div class="modal-head"><h2>Redeem gift</h2><button class="modal-close"></button></div>
    ${bannerUrl('gift') ? `<div class="page-banner"><img src="${esc(bannerUrl('gift'))}" alt=""></div>` : ''}

    <p class="gift-lead">Gift codes are posted in our Telegram group.</p>
    ${group ? `<a class="gift-group" href="${esc(group)}" target="_blank" rel="noopener">
        <span class="gift-tg">${TG_MARK}</span>
        <span class="gift-name">Chronova group</span>
        <span class="gift-go">${SVG_CHEV}</span>
      </a>` : ''}

    <label class="gift-label"><i>*</i>Gift code</label>
    <input id="mCode" class="gift-input" type="text" autocomplete="off" placeholder="Enter your gift code">

    <button class="btn" id="mSubmit">Claim</button>
  `);
  document.getElementById('mSubmit').addEventListener('click', async () => {
    const code = document.getElementById('mCode').value.replace(/[\s-]/g, '');
    if (!code) return toast('Enter a gift code');
    const btn = document.getElementById('mSubmit');
    const restore = setBusy(btn);
    const r = await api('/redeem', { method: 'POST', body: { code } });
    restore();
    if (r.status !== 'success') return toast(r.message || 'That code could not be claimed');
    closeModal();
    toast('Gift code claimed successfully ✔️');
    await Promise.all([loadAccount(), loadTxns()]);
    renderHome(); renderAccount();
  });
}

// ══════════════════════════════════════════════
// BIND BANK CARD
// ══════════════════════════════════════════════
const NETWORKS = [{ value: 'Airtel', label: 'Airtel' }, { value: 'MTN', label: 'MTN' }];

// onPick is only ever a function when this is opened as a picker (from
// Withdrawal); the Account-menu entry point wires this straight to a click
// listener, so it must never be treated as a picker just for being truthy.
function openBanksModal(onPick) {
  const picking = typeof onPick === 'function';
  let network = '';
  const paint = () => {
    const host = document.getElementById('bankList');
    if (host) host.innerHTML = bankRowsHtml(_account?.bankAccounts || [], !picking, picking);
    bindDeletes();
    bindPicks();
  };
  const bindDeletes = () => {
    document.querySelectorAll('#bankList [data-del]').forEach(b => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const r = await api('/account/remove-bank', { method: 'POST', body: { phone: b.dataset.del } });
      if (r.status !== 'success') return toast(r.message || 'Could not remove');
      toast('Account removed');
      await loadAccount(); paint();
    }));
  };
  const bindPicks = () => {
    if (!picking) return;
    document.querySelectorAll('#bankList [data-pick]').forEach(row => row.addEventListener('click', () => {
      onPick(Number(row.dataset.pick));
    }));
  };

  openModal(`
    <div class="modal-head"><h2>${picking ? 'Select bank card' : 'Bind bank card'}</h2><button class="modal-close"></button></div>
    <div id="bankList" class="bank-list">${bankRowsHtml(_account?.bankAccounts || [], !picking, picking)}</div>

    <div class="bind-card">
      <button class="bind-row" id="bkNet">
        <span class="bind-l"><i>*</i>Network</span>
        <span class="bind-v" id="bkNetV">Tap to choose</span>
        <span class="bind-go">${SVG_CHEV}</span>
      </button>
      <div class="bind-row is-field">
        <span class="bind-l"><i>*</i>Account name</span>
        <input id="bkName" type="text" placeholder="Name registered on the SIM">
      </div>
      <div class="bind-row is-field">
        <span class="bind-l"><i>*</i>Number</span>
        <input id="bkPhone" type="tel" inputmode="numeric" placeholder="Mobile money number">
      </div>
    </div>

    <button class="btn" id="bkAdd">Confirm</button>
  `);
  bindDeletes();
  bindPicks();

  document.getElementById('bkNet').addEventListener('click', () => openPicker({
    title: 'Choose network', options: NETWORKS, selected: network,
    onConfirm: v => { network = v; document.getElementById('bkNetV').textContent = v;
                      document.getElementById('bkNetV').classList.add('is-set'); }
  }));

  document.getElementById('bkAdd').addEventListener('click', async () => {
    const holderName = document.getElementById('bkName').value.trim();
    const phone = document.getElementById('bkPhone').value.trim();
    if (!network)    return toast('Select a bank');
    if (!holderName) return toast('Enter the account holder name');
    if (!phone)      return toast('Enter the account number');
    const btn = document.getElementById('bkAdd');
    const restore = setBusy(btn);
    const r = await api('/account/add-bank', { method: 'POST', body: { holderName, phone, network } });
    restore();
    if (r.status !== 'success') return toast(r.message || 'Could not save');
    toast('Account saved successfully');
    await loadAccount();
    // Picking mode: the freshly-added card is the obvious choice — apply it
    // and go straight back to Withdrawal instead of waiting for another tap.
    if (picking) return onPick((_account.bankAccounts || []).length - 1);
    document.getElementById('bkName').value = '';
    document.getElementById('bkPhone').value = '';
    paint();
  });
}

// ══════════════════════════════════════════════
// CUSTOMER CARE
// ══════════════════════════════════════════════
// The real Telegram mark, on its brand-blue disc.
const TG_MARK = `<svg viewBox="0 0 48 48" aria-hidden="true">
  <circle cx="24" cy="24" r="24" fill="#2AABEE"/>
  <path fill="#fff" d="M36.6 14.2 32.4 34c-.3 1.4-1.2 1.7-2.4 1.1l-6.6-4.9-3.2 3.1c-.35.35-.65.65-1.33.65l.47-6.7 12.2-11c.53-.47-.12-.74-.82-.27L15.6 25.6l-6.5-2c-1.42-.45-1.45-1.42.3-2.1l25.4-9.8c1.18-.43 2.2.27 1.8 2.5z"/></svg>`;

function openContactPage() {
  const S = _publicSettings || {};
  const tile = (label, url) => url
    ? `<a class="tg-row" href="${esc(url)}" target="_blank" rel="noopener">
         <span class="tg-art">${TG_MARK}</span>
         <span class="tg-tx"><b>${label}</b><button class="tg-jump">Open</button></span>
       </a>`
    : '';
  const rows = [
    tile('Support desk', S.supportTelegram),
    tile('Community group', S.telegramGroup),
    tile('News channel', S.telegramChannel),
  ].filter(Boolean).join('');

  openModal(`
    <div class="modal-head"><h2>Customer care</h2><button class="modal-close"></button></div>
    ${S.supportHours ? `<div class="cc-hours"><span>Support hours</span><b>${esc(S.supportHours)}</b></div>` : ''}
    ${bannerUrl('contact') ? `<div class="page-banner"><img src="${esc(bannerUrl('contact'))}" alt=""></div>` : ''}
    ${rows ? `<div class="cc-label">Reach us on Telegram</div>${rows}` : `<div class="empty-note">No contact channels published yet.</div>`}
    <ol class="ci-rules">
      <li>Use any link above and an agent will pick it up.</li>
      <li>Nobody from Chronova will ever ask for your password.</li>
      <li>These are the only links we publish.</li>
    </ol>
  `);
}

// ══════════════════════════════════════════════
// TEAM
// ══════════════════════════════════════════════
function renderTeam() {
  const el = document.getElementById('panel-team');
  if (!el) return;
  if (_booting) { el.innerHTML = `<div class="load-wrap">${SPINNER}</div>`; return; }
  const code = _account?.referralCode || _account?.username || 'not ready yet';
  const link = code !== 'not ready yet' ? referralLink(code) : '';
  const ts = _teamStats;
  const LVL = [
    { n: 1, count: ts?.counts?.l1 ?? _account?.teamL1Count ?? 0, earned: ts?.earned?.l1 || 0 },
    { n: 2, count: ts?.counts?.l2 ?? _account?.teamL2Count ?? 0, earned: ts?.earned?.l2 || 0 },
    { n: 3, count: ts?.counts?.l3 ?? _account?.teamL3Count ?? 0, earned: ts?.earned?.l3 || 0 },
  ];
  const people  = LVL.reduce((s, l) => s + l.count, 0);
  const rewards = (ts?.earned?.commissions || _account?.commissionEarned || 0) + (ts?.earned?.teamRewards || 0);
  const bg = slot => bannerUrl(slot) ? ` style="background-image:url('${esc(bannerUrl(slot))}')"` : '';

  el.innerHTML = `
    <div class="tm-share">
      <div class="tm-slab${bannerUrl('inviteCode') ? ' has-bg' : ''}"${bg('inviteCode')}>
        <div class="tm-slab-in">
          <b class="tm-code">${esc(code)}</b>
          <span>Invitation code</span>
        </div>
      </div>
      <div class="tm-slab${bannerUrl('inviteLink') ? ' has-bg' : ''}"${bg('inviteLink')}>
        <div class="tm-slab-in">
          <b class="tm-link">${esc(link || 'not ready yet')}</b>
          <span>Invitation link</span>
        </div>
      </div>
      <button class="tm-cp" id="cpCode">Copy code</button>
      <button class="tm-cp" id="cpLink">Copy link</button>
    </div>

    <div class="tm-title">
      <h3>Team levels</h3>
      <span>Grow your team, earn more</span>
    </div>
    <button class="tm-task-link" id="tmTaskLink">Task Center <span class="tm-task-chev">›</span></button>

    <div class="tm-card">
      ${LVL.map(l => `
        <div class="tm-lvl">
          <span class="tm-tag">LV${l.n}</span>
          <div class="tm-grid">
            <div class="tm-col"><b>${commPct(l.n)}%</b><span>Commission</span></div>
            <div class="tm-col"><b>${l.count}</b><span>Members</span></div>
            <div class="tm-col"><b>${ugx(l.earned)}</b><span>Rewards</span></div>
          </div>
        </div>`).join('')}
    </div>

    <div class="tm-totals">
      <button class="tm-total${bannerUrl('team') ? ' has-bg' : ''}"${bg('team')} id="tmPeople">
        <span class="tm-total-in"><b>${people}</b><em>Total members</em></span>
      </button>
      <button class="tm-total${bannerUrl('hero') ? ' has-bg' : ''}"${bg('hero')} id="tmRewards">
        <span class="tm-total-in"><b>${ugx(rewards)}</b><em>Total rewards</em></span>
      </button>
    </div>

    <ol class="ci-rules">
      <li>Anyone joining on your code becomes level one, and pays you ${commPct(1)}% of every recharge.</li>
      <li>Level two pays ${commPct(2)}% and level three pays ${commPct(3)}%.</li>
      <li>Rewards reach your balance the moment a recharge clears.</li>
    </ol>
  `;

  const copy = (text, msg) => {
    if (!text || text === 'not ready yet') return;
    try { navigator.clipboard.writeText(text); toast(msg); } catch (_) {}
  };
  el.querySelector('#cpCode').addEventListener('click', () => copy(code, 'Code copied'));
  el.querySelector('#cpLink').addEventListener('click', () => copy(link, 'Link copied'));
  el.querySelector('#tmPeople').addEventListener('click', () => openTeamMembersModal());
  el.querySelector('#tmRewards').addEventListener('click', () => openRecordsPage('income'));
  el.querySelector('#tmTaskLink').addEventListener('click', openTaskCenterPage);
}

// Task Center — one row per milestone: a target, a box progress bar, a claim
// button. Deliberately no extra design. Server governs every number here:
// current count, whether it's reached, and whether it's already claimed.
function openTaskCenterPage() {
  if (_teamStats) {
    // Already-cached numbers are current enough to paint instantly — this is
    // the normal path since Team tab refreshes _teamStats on every visit.
    renderTaskCenterPage();
    // The background refresh below rebuilds the whole screen, which resets
    // scroll to the top — with nothing actually changed that reads as the
    // screen randomly "reshowing" a moment after it opened. Only repaint if
    // the numbers genuinely moved, and keep the reader's scroll position
    // when it does.
    const before = JSON.stringify(_teamStats?.milestones || []);
    loadTeam().then(() => {
      if (!document.getElementById('tkList')) return;
      const after = JSON.stringify(_teamStats?.milestones || []);
      if (after === before) return;
      const scroller = document.querySelector('.modal-card');
      const y = scroller ? scroller.scrollTop : 0;
      renderTaskCenterPage();
      const scroller2 = document.querySelector('.modal-card');
      if (scroller2) scroller2.scrollTop = y;
    }).catch(() => {});
    return;
  }
  // Nothing cached yet (a cold open before Team has ever loaded): show a
  // loading state instead of zeroed rows, so the screen doesn't visibly
  // paint once and then get overwritten a moment later.
  renderTaskCenterPage(true);
  loadTeam().then(() => { if (document.querySelector('.tk-loading')) renderTaskCenterPage(); }).catch(() => {});
}
function renderTaskCenterPage(loading) {
  if (loading) {
    openModal(`
      <div class="modal-head"><h2>Task Center</h2><button class="modal-close">${ICN.close}</button></div>
      <div class="load-wrap tk-loading">${SPINNER}</div>
    `);
    return;
  }
  const ts = _teamStats;
  const row = (m, type) => {
    const s = ts?.milestones?.find(x => x.target === m.target && x.type === type);
    const current  = Math.min(s?.current ?? 0, m.target);
    const claimed  = !!s?.claimed;
    const achieved = !!s?.achieved;
    const pillClass = claimed ? 'is-done' : (achieved ? 'is-ready' : '');
    const pillLabel = claimed ? 'Received' : (achieved ? 'Claim' : 'In Progress');
    const desc = type === 'deposit'
      ? `Level 1 team deposits <b>${ugx(m.target)}</b> to get: <em>${ugx(m.reward)}</em>`
      : `Invite <b>${m.target}</b> Level 1 investors to get: <em>${ugx(m.reward)}</em>`;
    // Money targets are too long to repeat in full as "X/Y" without wrapping,
    // so the Progress column shows a percentage there instead of the count
    // ladder's "current/target" — the Current/Target columns still carry the
    // full UGX figures.
    const curTxt = type === 'deposit' ? ugx(current) : current;
    const tgtTxt = type === 'deposit' ? ugx(m.target) : m.target;
    const progTxt = type === 'deposit' ? `${Math.min(100, Math.floor(current / m.target * 100))}%` : `${current}/${m.target}`;
    return `
      <div class="tk-row">
        <div class="tk-desc">${desc}</div>
        <div class="tk-stats">
          <div><b>${curTxt}</b><span>Current</span></div>
          <div><b>${tgtTxt}</b><span>Target</span></div>
          <div><b>${progTxt}</b><span>Progress</span></div>
        </div>
        <button class="tk-pill ${pillClass}" data-target="${m.target}" data-type="${type}"${(claimed || !achieved) ? ' disabled' : ''}>${pillLabel}</button>
      </div>`;
  };
  const rows = TEAM_MILESTONES.map(m => row(m, 'count')).join('')
    + TEAM_DEPOSIT_MILESTONES.map(m => row(m, 'deposit')).join('');

  openModal(`
    <div class="modal-head"><h2>Task Center</h2><button class="modal-close">${ICN.close}</button></div>
    <p class="tk-lead">Invite friends with your referral code. Once enough of them activate a watch tier, claim the reward for that milestone.</p>
    <div id="tkList">${rows}</div>
  `);

  document.querySelectorAll('.tk-pill[data-target]').forEach(b => {
    b.addEventListener('click', async () => {
      if (b.disabled) return;
      const target = Number(b.dataset.target);
      const type = b.dataset.type;
      const restore = setBusy(b);
      const r = await api('/team/milestone/claim', { method: 'POST', body: { target, type } });
      if (r.status !== 'success') { restore(); return toast(r.message || 'Could not claim'); }
      await loadTeam();
      renderTeam();
      renderTaskCenterPage();
      toast(`${ugx(r.amount)} added to your wallet`);
    });
  });
}

// ══════════════════════════════════════════════
// ACCOUNT
// Laid out from the approved mockup: gold disc avatar, phone, VIP badge, one
// balance card, four actions, mission centre, then a flat menu. The menu icons
// are gold outlines on nothing — no tinted chips behind them, and every row has
// its own glyph.
// ══════════════════════════════════════════════
const _mi = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const MENU_ICONS = {
  about:    _mi('<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v18H6.5A2.5 2.5 0 0 1 4 18.5z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v18h5.5a2.5 2.5 0 0 0 2.5-2.5z"/>'),
  care:     _mi('<path d="M21 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z"/><path d="M13 8.7 9.6 11.5 13 14.3"/><path d="M9.6 11.5H14a2.6 2.6 0 0 1 2.6 2.6v.9"/><path d="M17.3 17.6c1.8.4 3.2 1.7 3.6 3.4"/>'),
  records:  _mi('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h6M7 13h10M7 17h4"/>'),
  bank:     _mi('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/><path d="M6 15h4"/>'),
  password: _mi('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
  gift:     _mi('<rect x="3" y="8" width="18" height="13" rx="1.5"/><path d="M3 12h18M12 8v13"/><path d="M12 8c-2.5 0-4-1-4-2.5S9.5 3 12 8zM12 8c2.5 0 4-1 4-2.5S14.5 3 12 8z"/>'),
  install:  _mi('<path d="M12 3v12"/><path d="M7.5 11 12 15.5 16.5 11"/><path d="M4 19h16"/>'),
  logout:   _mi('<path d="M12 3a9 9 0 1 0 6.5 2.8"/><path d="M12 2v9"/>'),
};

// Level reflects the HIGHEST vip tier actually owned — the admin sets each
// product's VIP level explicitly (Products tab), frozen onto the investment
// record at purchase time, so the app never has to guess it from the
// product's display name. Two VIP1 watches still shows Level 1; one VIP4
// purchase shows Level 4 even if it's the only product owned. No product
// with a level set, no badge.
function memberLevel() {
  let max = 0;
  for (const inv of _investments) max = Math.max(max, Number(inv.level) || 0);
  return max;
}

function renderAccount() {
  const el = document.getElementById('panel-account');
  if (!el) return;
  if (_booting) { el.innerHTML = `<div class="load-wrap">${SPINNER}</div>`; return; }
  const level = memberLevel();
  const bal  = Number(_account?.walletBalance) || 0;
  const done = _account?.lastCheckinDate === todayKey();

  // A tile grid, not a stack of chevron rows — the row list is exactly the
  // pattern the owner is moving away from. Six tiles, then the two utilities.
  const tile = (id, icon, label) =>
    `<button class="atile" id="${id}"><span class="ati">${MENU_ICONS[icon]}</span><span class="atl">${label}</span></button>`;

  el.innerHTML = `
    <div class="acc-head">
      <div class="acc-disc">${WATCH_LOGO}</div>
      <div class="acc-id">
        <div class="acc-num">${esc(_account?.phone || '')}</div>
        <div class="acc-badges">
          ${level ? `<span class="vip">Level ${level}</span>` : ''}
        </div>
      </div>
    </div>

    <div class="acc-bal">
      <span>My balance</span>
      <b>${_hideBal ? '••••••' : ugx(bal)}</b>
    </div>

    <div class="acc-acts">
      <button class="aact" id="acRecharge"><span class="aact-ic">${actionIcon('deposit', ICN.down)}</span><span>Recharge</span></button>
      <button class="aact" id="acWithdraw"><span class="aact-ic">${actionIcon('withdraw', ICN.up)}</span><span>Withdrawal</span></button>
      <button class="aact${done ? ' is-done' : ''}" id="acCheckin"><span class="aact-ic">${actionIcon('checkin', ICN.checkin)}</span><span>Check-in</span></button>
      <button class="aact" id="acContact"><span class="aact-ic">${actionIcon('contact', ICN.phone)}</span><span>Contact Us</span></button>
    </div>

    <button class="mission" id="acMission">
      <span class="mission-txt"><b>Task Center</b><span>Claim your referral rewards</span></span>
      <span class="mission-go">${SVG_CHEV}</span>
    </button>

    <div class="atiles">
      ${tile('mnAbout',    'about',    'About Us')}
      ${tile('mnSupport',  'care',     'Customer Care')}
      ${tile('mnHistory',  'records',  'Records')}
      ${tile('mnBanks',    'bank',     'Bind Bank Card')}
      ${tile('mnPassword', 'password', 'Change Password')}
      ${tile('mnRedeem',   'gift',     'Redeem Gift Code')}
    </div>

    <button class="aflat" id="mnDownload"><span class="ati">${MENU_ICONS.install}</span><span>Install App</span></button>
    <button class="aflat is-exit" id="logoutBtn"><span class="ati">${MENU_ICONS.logout}</span><span>Logout</span></button>
  `;

  el.querySelector('#acRecharge').addEventListener('click', openRechargeSheet);
  el.querySelector('#acWithdraw').addEventListener('click', openWithdrawSheet);
  el.querySelector('#acCheckin').addEventListener('click', openCheckinPage);
  el.querySelector('#acContact').addEventListener('click', openContactPage);
  el.querySelector('#acMission').addEventListener('click', openTaskCenterPage);
  el.querySelector('#mnRedeem').addEventListener('click', openRedeemModal);
  el.querySelector('#mnHistory').addEventListener('click', () => openRecordsPage('income'));
  el.querySelector('#mnBanks').addEventListener('click', openBanksModal);
  el.querySelector('#mnPassword').addEventListener('click', openPasswordModal);
  el.querySelector('#mnSupport').addEventListener('click', openContactPage);
  el.querySelector('#mnDownload').addEventListener('click', installApp);
  el.querySelector('#mnAbout').addEventListener('click', openAboutModal);
}

// Download / install screen — app details are server-driven (settings/public).
// Tapping Install runs the browser's own install flow. No intermediate page:
// if the prompt is not available the user is told why in one line.
async function installApp() {
  if (isInstalled()) return toast('Chronova is already installed');
  if (!_installPrompt) return toast('Open the browser menu and choose Install app');
  _installPrompt.prompt();
  try { await _installPrompt.userChoice; } catch (_) {}
  _installPrompt = null;
}

function openDownloadModal() {
  const s = _publicSettings || {};
  const installed = isInstalled();
  openModal(`
    <div class="modal-head"><h2>Download app</h2><button class="modal-close">${ICN.close}</button></div>
    <div class="about-hero">
      <div class="about-logo">${WATCH_LOGO}</div>
      <div class="about-name">Chronova</div>
      <div class="about-tag">Install Chronova on your phone</div>
    </div>
    <div class="dl-meta">
      <div class="dl-row"><span>Version</span><b>${esc(s.appVersion || '1.0.0')}</b></div>
      <div class="dl-row"><span>Developer</span><b>${esc(s.appDeveloper || 'Chronova Developers')}</b></div>
      <div class="dl-row"><span>Size</span><b>${esc(s.appSize || 'unknown')}</b></div>
      <div class="dl-row"><span>Platform</span><b>Android · iPhone · Web</b></div>
    </div>
    ${installed
      ? `<div class="info-note"><span class="in-ic">${ICN.info}</span><div class="in-tx">Chronova is already installed on this device. Open it from your home screen.</div></div>`
      : `<button class="btn" id="dlInstall">${ICN.download} Install Chronova</button>
         <div class="info-note" style="margin-top:14px"><span class="in-ic">${ICN.info}</span><div class="in-tx">If the install button does nothing, open your browser menu and tap <b>Add to Home screen</b> (or <b>Install app</b>).</div></div>`}
  `);
  const btn = document.getElementById('dlInstall');
  if (btn) btn.addEventListener('click', async () => {
    if (_installPrompt) {
      _installPrompt.prompt();
      try { await _installPrompt.userChoice; } catch (_) {}
      _installPrompt = null;
      closeModal();
    } else {
      toast('Open your browser menu → Add to Home screen', '');
    }
  });
}

// About page — content is admin-managed (settings.aboutText). Falls back to a
// short default so the page is never empty before the admin writes their own.
function openAboutModal() {
  const raw = (_publicSettings?.aboutText || '').trim();
  const tagline = _publicSettings?.brandTagline || 'Grow your money with watches.';
  const paras = raw
    ? raw.split(/\n{2,}|\r\n\r\n/).map(p => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('')
    : `<p>Chronova is a mobile-money savings and rewards platform. You buy a watch tier, and it pays out in full when it matures. A simple, fixed return with no daily claiming.</p>
       <p>Invite friends with your referral code to earn rewards across three levels, redeem codes for instant wallet credit, and check in daily for a bonus.</p>`;
  openModal(`
    <div class="modal-head"><h2>About Chronova</h2><button class="modal-close">${ICN.close}</button></div>
    <div class="about-hero">
      <div class="about-logo">${WATCH_LOGO}</div>
      <div class="about-name">Chronova</div>
      <div class="about-tag">${esc(tagline)}</div>
    </div>
    <div class="about-body">${paras}</div>
    <button class="btn outline" id="aboutRules" style="margin-top:14px">Read the regulation</button>
  `);
  document.getElementById('aboutRules').addEventListener('click', openRulesPage);
}

function openRulesPage() {
  const raw = (_publicSettings?.rulesText || '').trim();
  const body = raw
    ? raw.split(/\n{2,}|\r\n\r\n/).map(t => `<p>${esc(t.trim()).replace(/\n/g, '<br>')}</p>`).join('')
    : `<div class="empty-note">No regulation published yet.</div>`;
  openModal(`
    <div class="modal-head"><h2>Regulation</h2><button class="modal-close"></button></div>
    <div class="about-body">${body}</div>
  `);
}

function bankRowsHtml(accounts, withRemove, pickable) {
  if (!accounts.length) return `<div class="empty-note">No saved accounts yet — add one below.</div>`;
  return accounts.map((a, i) => `
    <div class="bank-row${pickable ? ' is-pick' : ''}" data-phone="${esc(a.phone)}"${pickable ? ` data-pick="${i}"` : ''}>
      <span class="mi">${ICN.bank}</span>
      <div class="bank-info"><div class="t">${esc(a.holderName || a.label || 'Account')}</div><div class="s">${esc(a.network || '')} · 0${esc(a.phone)}</div></div>
      ${withRemove ? `<button class="bank-del" data-del="${esc(a.phone)}">${ICN.trash}</button>` : ''}
      ${pickable ? `<span class="bank-go">${SVG_CHEV}</span>` : ''}
    </div>`).join('');
}

function openPasswordModal() {
  openModal(`
    <div class="modal-head"><h2>Change password</h2><button class="modal-close">${ICN.close}</button></div>
    <div class="field"><label>Current password</label><input id="pwCur" type="password" placeholder="Current password"></div>
    <div class="field"><label>New password</label><input id="pwNew" type="password" placeholder="At least 6 characters"></div>
    <div class="field"><label>Confirm new password</label><input id="pwNew2" type="password" placeholder="Re-enter new password"></div>
    <button class="btn" id="mSubmit">Update password</button>
  `);
  document.getElementById('mSubmit').addEventListener('click', async () => {
    const cur = document.getElementById('pwCur').value;
    const nw = document.getElementById('pwNew').value;
    const nw2 = document.getElementById('pwNew2').value;
    if (!cur || !nw) return toast('Fill in both password fields');
    if (nw.length < 6) return toast('New password must be at least 6 characters');
    if (nw !== nw2) return toast('The new passwords do not match');
    const restore = setBusy(document.getElementById('mSubmit'), 'Please wait');
    try {
      const cred = EmailAuthProvider.credential(_user.email, cur);
      await reauthenticateWithCredential(_user, cred);
      await updatePassword(_user, nw);
      closeModal();
      toast('Password updated');
    } catch (err) {
      restore();
      const msg = /wrong-password|invalid-credential/.test(err.code || '') ? 'Current password is incorrect' : (err.message || 'Could not update password');
      toast(msg);
    }
  });
}

// Admin may type a bare phone number or a full link — always produce a real, clickable URL.
function waLink(v) {
  v = String(v || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  const digits = v.replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}` : '';
}
function tgLink(v) {
  v = String(v || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  return `https://t.me/${v.replace(/^@/, '')}`;
}

