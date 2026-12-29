// ── CHRONOVA'S OWN SIGN-IN (VPS build only) ──────────────────────────────────────────────────────────────────────────────────────────────
// The app was written against the Firebase sign-in SDK. On the VPS the same names exist here, but they talk to THIS server (/auth/login,
// /auth/register, /local/*) and keep a session token in localStorage. Nothing is loaded from Google. The Render build never includes this file.
const __LS = 'chr_session_v1';
let __cur = null, __lastPass = '';
const __subs = [];
const __err = (code, message) => { const e = new Error(message || code); e.code = code; return e; };
const __mk = s => ({ uid: s.uid, email: s.email || '', getIdToken: async () => s.token, __s: s });
function __read() { try { const s = JSON.parse(localStorage.getItem(__LS) || 'null'); return s && s.token && s.uid ? s : null; } catch (_) { return null; } }
function __write(s) { try { if (s) localStorage.setItem(__LS, JSON.stringify(s)); else localStorage.removeItem(__LS); } catch (_) {} }
async function __post(path, body, token) {
  let r;
  try {
    r = await fetch(SERVER + path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(body || {}) });
  } catch (_) { throw __err('auth/network-request-failed', 'Network error. Check your connection.'); }
  let j = {}; try { j = await r.json(); } catch (_) {}
  j.__http = r.status; return j;
}
const __phoneOf = email => String(email || '').split('@')[0];
function __set(s) { __write(s); __cur = s ? __mk(s) : null; __subs.slice().forEach(f => { try { f(__cur); } catch (_) {} }); }
function getAuth() { return { get currentUser() { return __cur; } }; }
function onAuthStateChanged(_auth, f) {
  __subs.push(f);
  const s = __read();
  if (s && !__cur) __cur = __mk(s);
  (async () => {
    if (!s) { f(null); return; }
    // is the stored session still good? A network failure (or a busy server) keeps the member signed in: being offline is not being signed out.
    let ok = true;
    try { const r = await __post('/local/session', {}, s.token); ok = r.status === 'success' || r.__http !== 401; } catch (_) { ok = true; }
    if (!ok) { __write(null); __cur = null; f(null); } else f(__cur);
  })();
  return () => { const i = __subs.indexOf(f); if (i >= 0) __subs.splice(i, 1); };
}
async function signInWithEmailAndPassword(_auth, email, password) {
  const r = await __post('/auth/login', { phone: __phoneOf(email), password });
  if (r.status !== 'success') throw __err(/too many/i.test(r.message || '') ? 'auth/too-many-requests' : 'auth/invalid-credential', r.message || 'Incorrect phone or password');
  __set({ uid: r.uid, email, token: r.customToken });
  return { user: __cur };
}
async function createUserWithEmailAndPassword(_auth, email, password) {
  const r = await __post('/auth/register', { phone: __phoneOf(email), password });
  if (r.status !== 'success') throw __err(/already registered/i.test(r.message || '') ? 'auth/email-already-in-use' : 'auth/invalid-credential', r.message || 'Registration failed');
  __set({ uid: r.uid, email, token: r.customToken });
  return { user: __cur };
}
async function signInWithCustomToken(_auth, token) {
  const r = await __post('/local/session', {}, token);
  if (r.status !== 'success') throw __err('auth/invalid-credential', 'Sign-in failed');
  __set({ uid: r.uid, email: '', token });
  return { user: __cur };
}
async function signOut() {
  const s = __cur && __cur.__s;
  if (s) { try { await __post('/local/logout', {}, s.token); } catch (_) {} }
  __set(null);
}
const EmailAuthProvider = { credential: (email, password) => ({ email, password }) };
async function reauthenticateWithCredential(user, cred) {
  const r = await __post('/local/check-password', { password: cred.password }, user.__s.token);
  if (r.status !== 'success' || !r.ok) throw __err('auth/invalid-credential', 'Current password is incorrect');
  __lastPass = cred.password;
}
async function updatePassword(user, next) {
  const r = await __post('/local/change-password', { current: __lastPass, password: next }, user.__s.token);
  __lastPass = '';
  if (r.status !== 'success') throw __err(r.code === 'bad_credentials' ? 'auth/wrong-password' : 'auth/weak-password', r.message || 'Could not update password');
}
