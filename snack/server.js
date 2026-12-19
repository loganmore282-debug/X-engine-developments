// Password hashing (scrypt) and other helper work runs on Node's helper threads (4 by default). Set before anything uses them, so the auto-deploy's
// plain `pm2 reload` picks it up too: twice the CPU count, between 4 and 16 (an environment value, if one is set, wins).
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = String(Math.min(16, Math.max(4, require('os').cpus().length * 2)));
const sessionPolicy = require('./session-policy');
const { createFailGuard } = require('./security-guard');
const totp = require('./totp');
const passwordVault = require('./password-vault');
const captcha = require('./captcha');
const bankpay = require('./bankpay');
const express     = require('express');
const admin       = require('firebase-admin');
const cors        = require('cors');
const crypto      = require('crypto');
const fs          = require('fs');
const path        = require('path');
const os          = require('os'); // used by /admin/system-health below
const helmet      = require('helmet');
const compression = require('compression');
const rateLimit   = require('express-rate-limit');
const { execFile } = require('child_process'); // used by the auto-deploy webhook, see /deploy/webhook below
if (!globalThis.fetch) { globalThis.fetch = (...a) => import('node-fetch').then(m => m.default(...a)); }

process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));
process.on('uncaughtException',  (err)    => { console.error('Uncaught exception:', err); process.exit(1); });

const app = express();
// /Withdraw/request must not reach /withdraw/request: the maintenance gate, the nginx walls and fail2ban all match paths case-sensitively.
app.set('case sensitive routing', true);
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(compression());
app.use(helmet({
  contentSecurityPolicy: false,
  hsts: { maxAge: 31536000, includeSubDomains: true },
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'no-referrer' },
  noSniff: true,
  crossOriginResourcePolicy: { policy: 'same-site' }
}));

// This process is reached ONLY via api.SNACK_DOMAIN now (see
// deploy/nginx-snack.conf.template -- app./qumx. each get their own nginx
// `root`, straight off disk, independent of this backend). Serving the
// member app's static files here too was a leftover from the bare-IP-only
// era, before that split existed, when this process had to double as the
// static host. Owner: "why also api visits website? is it normal" -- it
// isn't needed anymore, and having api. quietly mirror the whole app
// undercuts the point of hardening it (noindex/nofollow, hidden server
// version, etc. -- see CLAUDE.md's Follow-up 33) by making it look like
// just another copy of the site to a scanner or a curious visitor.

// ── RATE LIMITERS ──
// Money endpoints are keyed per signed-in member (a hash of the session
// token), not shared IP -- carrier-NAT puts many real users behind
// one IP. The token is random, never decoded; an invalid one just gets its
// own bucket, and ipOnlyLimiter below caps what a fake-token flood can do.
function rlKeyByUser(req) {
  const auth = req.headers.authorization || '';
  // Pre-sign-in routes (OTP sms, reset, sign-up) stay keyed by IP: a caller
  // there could attach a made-up token to every request to dodge the cap.
  const open = /^\/(auth|register)\b/.test(req.originalUrl || '');
  if (!open && auth.startsWith('Bearer ') && auth.length > 7) {
    return 'u:' + crypto.createHash('sha256').update(auth.slice(7)).digest('hex').slice(0, 16);
  }
  return req.ip;
}
const globalLimiter = rateLimit({ windowMs: 60 * 1000, max: 400, keyGenerator: rlKeyByUser,
  standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests. Slow down.' } });
// A second, IP-only limiter that can't be evaded by claiming a fresh fake
// uid every request (rlKeyByUser trusts the CLAIMED uid in an unverified
// token — real verification happens later, inside each handler).
const ipOnlyLimiter = rateLimit({ windowMs: 60 * 1000, max: 900, standardHeaders: false, legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests from this network. Slow down.' } });
// /health is exempted from BOTH limiters above because Render's own platform
// health checks must never be throttled -- a 429 to the health checker reads
// as "this service is down" and takes the whole backend out of rotation.
// But exempt-from-everything was too blunt: /health is unauthenticated, it is
// the one route whose URL is guessable by design, and it calls pingDb() on
// every hit, so it was the cheapest way in to make this server hammer Mongo.
// Its own limiter is set far above any real health-check cadence (Render
// polls on the order of once every few seconds, and this allows 5/second
// sustained) while still putting a ceiling on a flood.
const healthLimiter = rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: false, legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests.' } });
// Owner: "let it poll every 1 second, we have a VPS KVM1 and MongoDB flex" --
// these are exactly the read-only routes user-src/original_module.js's
// live-refresh loop hits every tick (see liveRefreshVisible()). At 1s, one
// actively open Assets-page session alone can generate ~3 requests/second
// (180/min) from polling ALONE, before the member has tapped anything
// themselves -- that would have quietly eaten most of globalLimiter's
// 400/min-per-user budget, the SAME shared budget apiLimiter-protected money
// routes below also draw from, so a member's own background polling could
// have started rate-limiting their own withdraw/invest taps. And since
// Mobile carriers NAT many real members behind one IP (see
// ipOnlyLimiter's own comment above), a couple of concurrently-open sessions
// on the same carrier IP could approach ipOnlyLimiter's 900/min ceiling from
// polling alone too. Either would silently produce exactly the "stale data"
// complaint this loop exists to fix -- a 429 here just makes liveTick() back
// off quietly, not error loudly, so it would have looked like the app "isn't
// updating" all over again. Own, more generously-sized limiters instead of
// sharing the general-purpose ones, same "route-specific limiter sized for
// what that route actually does" precedent apiLimiter already established
// for the money-moving POSTs below -- 1200/min-per-user and 3600/min-per-IP
// give roughly 5x headroom over the 1s-poll worst case on top of normal
// use, not an unbounded exemption. /public/settings and /public/products are
// the two unauthenticated routes in this set, which is a real widened-abuse-
// surface question in isolation -- but both are already served from
// getSettings()/getProducts()'s own 60s in-process cache (see their own
// comments), so a flood here costs cheap memory reads, not repeated Mongo
// hits, regardless of how generous this ceiling is.
const LIVE_POLL_ROUTES = new Set(['/events', '/account', '/public/settings', '/investments', '/public/products', '/team/stats', '/transactions', '/messages']);
const livePollLimiter = rateLimit({ windowMs: 60 * 1000, max: 1200, keyGenerator: rlKeyByUser,
  standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests. Slow down.' } });
const livePollIpLimiter = rateLimit({ windowMs: 60 * 1000, max: 3600, standardHeaders: false, legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests from this network. Slow down.' } });
app.use((req, res, next) => (req.path === '/health' ? healthLimiter(req, res, next) : LIVE_POLL_ROUTES.has(req.path) ? livePollIpLimiter(req, res, next) : ipOnlyLimiter(req, res, next)));
app.use((req, res, next) => (req.path === '/health' ? next() : LIVE_POLL_ROUTES.has(req.path) ? livePollLimiter(req, res, next) : globalLimiter(req, res, next)));

const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, keyGenerator: rlKeyByUser,
  standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests. Slow down.' } });
// ── PASSWORD-GUESSING WALLS ──
// Each guard counts FAILURES only, per source address, so many honest members behind one mobile-carrier address are never slowed down.
//  * ownerKeyGuard: wrong admin key (or wrong 6-digit code) from one address: 5 in 15 minutes locks that address for 15 minutes.
//    It used to be ONE global lock, so anybody on the internet could lock the owner out of the panel just by guessing wrongly.
//  * ownerKeyGlobalGuard: only if 200 wrong keys arrive from everywhere (a botnet) does the key screen close, for 5 minutes.
//  * adminBadCredGuard: a wrong master key sent to any other admin route, or a wrong staff login: 20 in 15 minutes locks the address.
//  * memberLoginIpGuard: 40 wrong member logins from one address in 10 minutes (credential stuffing) locks LOGIN from it for 15 minutes.
const ownerKeyGuard = createFailGuard({ max: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000 });
const ownerKeyGlobalGuard = createFailGuard({ max: 200, windowMs: 15 * 60 * 1000, lockMs: 5 * 60 * 1000 });
const adminBadCredGuard = createFailGuard({ max: 20, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000 });
const memberLoginIpGuard = createFailGuard({ max: 40, windowMs: 10 * 60 * 1000, lockMs: 15 * 60 * 1000 });
// Optional second factor for the owner's admin key: set ADMIN_TOTP_SECRET (base32) in the secrets file and the key alone is no longer enough.
const ADMIN_TOTP_SECRET = (() => {
  const raw = String(process.env.ADMIN_TOTP_SECRET || '').trim();
  if (!raw) return '';
  const dec = totp.base32Decode(raw);
  if (!dec || dec.length < 10) { console.warn('ADMIN_TOTP_SECRET is set but is not a valid base32 secret, so the admin 6-digit code is NOT being asked for.'); return ''; }
  return raw;
})();
let _lastTotpStep = -1;
const adminLoginLimiter = rateLimit({ windowMs: 60 * 1000, max: 8, standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', message: 'Too many attempts. Try again in a minute.' } });
const adminLimiter = rateLimit({ windowMs: 60 * 1000, max: 200, standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests. Slow down.' } });
app.use('/admin/check-key', adminLoginLimiter);
app.use('/admin/login', adminLoginLimiter);
// The panel's once-a-second "has anything changed?" check (/admin/live) has its own allowance, so it never eats into the 200 a minute
// that the real reads and actions use.
const adminLiveLimiter = rateLimit({ windowMs: 60 * 1000, max: 240, standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests. Slow down.' } });
app.use('/admin/', (req, res, next) => ((req.path === '/live' || req.path === '/events') ? adminLiveLimiter(req, res, next) : adminLimiter(req, res, next)));
// If a Bearer token is a valid staff session, attach req.adminUser so
// verifyAdmin()/verifyOwner() below can recognise it. A raw master-key
// Authorization header skips the DB lookup entirely and falls through
// untouched. A transient DB hiccup must never look like "your session is
// invalid" — it's just left unresolved, and verifyAdmin() falls through to
// the legacy-key check (which fails closed).
app.use('/admin/', async (req, _res, next) => {
  const header = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (adminBadCredGuard.locked(req.ip)) return _res.status(429).json({ status: 'error', message: 'Too many attempts. Try again in a few minutes.' });
  if (header && !(ADMIN_KEY && !ADMIN_TOTP_SECRET && safeEqual(header, ADMIN_KEY))) {
    try { req.adminUser = await resolveSession(header, req.path === '/session/activity'); }
    catch (e) { console.error('Admin session resolve error:', e.message); return _res.status(503).json({ status:'error', message:'Session service unavailable. Try again.' }); }
    // Not a session and not the key: a guess at the master key. (A stale SESSION token has the exact shape of a session token, 64 hex
    // characters, and is not counted, so an expired tab polling the panel can never lock the owner out.)
    if (!req.adminUser && !/^[a-f0-9]{64}$/.test(header)) adminBadCredGuard.fail(req.ip);
  }
  next();
});
// These routes move or pay real money, so they get the strict 60/min per-user cap rather than only the 400/min global one.
['/withdraw/request', '/invest/create', '/deposit/manual/submit', '/bank/save', '/register',
 '/account/transaction-pin/change', '/redeem']
  .forEach(p => app.use(p, apiLimiter));
// ── BODY PARSING ──
// A tight 64kb cap by default; admin routes that carry a base64 product
// photo get the larger parser instead of loosening the limit for everything.
const smallJsonParser  = express.json({ limit: '64kb' });
const bigJsonParser    = express.json({ limit: '4mb' });
// The About page article can carry several embedded images at once (owner:
// "I will not put one image, no I will put many images"), well past a
// single-image upload -- gets its own larger cap instead of loosening
// bigJsonParser for the single-image routes that don't need it.
const hugeJsonParser   = express.json({ limit: '13mb' });
// Real bug fixed: this used to list '/admin/banners/set' (plural), which
// doesn't match the actual route below ('/admin/banner/set', singular) --
// every real banner image upload (always >64kb as base64) was silently
// hitting the small parser and failing with "request too large." Same bug
// class space8's CLAUDE.md documents hitting its own home-banner-slides
// route once, before that route was added here too.
// /admin/app-icon/set carries TWO PNGs (512 and 192) in one body, so it
// needs the image parser even though each one on its own is small.
const IMAGE_BODY_ROUTES = new Set(['/admin/pay-channels/save', '/admin/products/save', '/admin/banner/set', '/admin/help-banner/set', '/admin/announcement-image/set', '/admin/snack-image/set', '/admin/app-icon/set', '/admin/messages/save', '/admin/bot/howto1-image', '/admin/bot/howto2-image']);
// the welcome / treasure message media (a GIF, a video or a file up to 5 MB, sent as base64) needs more room than a single picture
const HUGE_JSON_ROUTES = new Set(['/admin/bot/welcome-image', '/admin/bot/drop-image']);
// The GitHub deploy webhook and PesaJet's webhook are signed over the RAW request payload, so the raw buffer is kept for those paths only.
const RAW_BODY_ROUTES = new Set(['/deploy/webhook', '/pesajet/webhook']);
const keepRawBody = (req, res, buf) => { if (RAW_BODY_ROUTES.has(req.path)) req.rawBody = buf; };
const rawJsonParser = express.json({ limit: '1mb', verify: keepRawBody });   // GitHub's push payload (up to 20 commits with file lists) is larger than 64 kB
app.use((req, res, next) => (RAW_BODY_ROUTES.has(req.path) ? rawJsonParser : HUGE_JSON_ROUTES.has(req.path) ? hugeJsonParser : IMAGE_BODY_ROUTES.has(req.path) ? bigJsonParser : smallJsonParser)(req, res, next));
app.use(express.urlencoded({ extended: true, limit: '64kb' }));

// Snack runs entirely on one Hostinger VPS -- backend (pm2, :3000) and both
// static frontends (nginx, app./admin. subdomains) on the same box. The
// browser still treats app./admin. as cross-origin from api. (different
// subdomains are different origins), so their exact origins must be listed
// here. Get this wrong and the failure is deeply misleading: the `cors`
// middleware answers an unlisted origin with NO CORS headers at all, the
// browser blocks the response, and the app reports its own generic "Network
// error. Check your connection." -- identical to a real connectivity
// problem, on a backend that is actually up and healthy. If a Snack screen
// ever reports a network error while the server is fine, check this list
// FIRST.
//
// Snow's own live domain (chn-snow2beer.com) was deliberately dropped from
// this copy -- it has no business reaching Snack's database.
const CORS_ALLOWED_ORIGINS = new Set([
  'https://snack-platform.com', 'https://www.snack-platform.com',
  // The real domain the owner actually bought (2026-09-29). app./qumx.
  // are the two frontend subdomains nginx-snack.conf.template serves;
  // api. itself never needs to be in this list (a same-origin API call
  // carries no Origin header requiring a CORS allowance). qumx. is the
  // admin panel's own subdomain -- deliberately a random 4-letter string,
  // not "admin", per the owner's own request once the domain went public
  // (see nginx-snack.conf.template's matching comment); if it's ever
  // regenerated, this entry, the template, and the live certbot cert all
  // have to agree.
  // The live address (owner, 2026-10-07): app.snack.example.com. mysnack. was the planned name and stays allowed.
  'https://app.snack.example.com', 'https://mysnack.snack.example.com',
  // Owner, 2026-10-11: the member app moved to app.snack.example.com (app. stays as an extra address of the same app).
  'https://app.snack.example.com',
  // Direct VPS frontend used while Snack is served/tested on port 8080.
  // Different ports are different browser origins, so without this exact
  // entry the member page loads but every API call to :3000 is blocked by CORS.
  'http://179.198.197.114:8110',
]);
// Suffix-matched hosts, for a platform that hands out subdomains under one
// shared suffix (Vercel's *.vercel.app, Cloudflare Pages' *.pages.dev,
// etc.) rather than a fixed origin -- not needed for Snack's own fixed VPS
// domains, which live in CORS_ALLOWED_ORIGINS/_corsExtraHosts above/below
// instead, but kept here (empty) as the mechanism to add one back through
// if this ever moves off a single fixed VPS again.
const CORS_ALLOWED_SUFFIXES = [];
// Extra hostnames the owner adds from the admin panel (settings.allowedOrigins),
// for custom domains that no built-in suffix covers. Kept as a plain
// synchronous snapshot, refreshed by getSettings() whenever its own 60s cache
// refreshes and immediately on save, because the CORS check runs on EVERY
// request including preflights -- it must never wait on a database read.
//
// These are ADDED to the two lists above; they can never replace or remove
// them. That is deliberate. If a typo here could drop the built-in hosts, one
// bad save would CORS-block the admin panel itself, and the only place to
// undo it is... the admin panel. The baseline guarantees a way back in.
let _corsExtraHosts = [];
// One hostname, as the CORS check will compare it: lowercased, scheme and any
// path/port stripped, so the owner can paste "https://snack-platform.com/" or
// type "snack-platform.com" and get the same result.
// Matching is EXACT hostname only -- no wildcards, no suffix matching. A
// suffix entry typed as ".com" would hand every site on the internet access
// to this backend, and there is no phrasing of that field that makes the
// mistake obvious enough to risk.
function normalizeAllowedHost(raw) {
  let s = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!s) return { skip: true };
  s = s.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
  if (!s) return { error: 'Enter a domain such as snack-platform.com' };
  if (s.length > 253) return { error: `"${raw}" is too long to be a domain.` };
  if (s.includes('*')) return { error: `Wildcards are not allowed ("${raw}"). Add each domain on its own line.` };
  const labels = s.split('.');
  if (labels.length < 2) return { error: `"${raw}" is not a full domain. Use something like snack-platform.com.` };
  if (!labels.every(l => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(l)))
    return { error: `"${raw}" is not a valid domain name.` };
  return { host: s };
}
// Accepts the raw admin input (an array of lines, or one newline/comma
// separated string) and returns a clean, de-duplicated host list, or the
// first problem found so the owner is told exactly which line is wrong
// instead of having the whole save silently drop it.
function sanitizeAllowedOrigins(raw) {
  const lines = Array.isArray(raw) ? raw : String(raw == null ? '' : raw).split(/[\n,]/);
  if (lines.length > 50) return { error: 'That is more domains than this list is meant to hold (max 50).' };
  const hosts = [];
  for (const line of lines) {
    const r = normalizeAllowedHost(line);
    if (r.skip) continue;
    if (r.error) return { error: r.error };
    if (!hosts.includes(r.host)) hosts.push(r.host);
  }
  return { hosts };
}
// ── WHY EVERY SHORT ADDRESS WAS REFUSED BY THE BACKEND ──
// Owner: "other country domains are not working, no fetching images".
//
// This used to be an EXACT hostname match, and that is why: the owner types
// the domain he registered into the allowlist, but the short addresses are
// GENERATED (g26e, b5dh, ...) and never typed anywhere. So the root domain
// worked and every subdomain of it was refused -- and a refused origin means
// the browser throws the reply away before any of our code sees it, so the
// app just reports a network error. Practically everything on screen comes
// through this API, including every photo (they travel as data: URLs inside
// the JSON), which is exactly what "no fetching images" looks like.
//
// So a host the owner allowed now covers its SUBDOMAINS too. That is the
// whole premise of a wildcard DNS record: every label under his domain is
// his. Matched on '.' + domain, which cannot be spoofed from outside --
// "snack-platform.com.evil.com" ends with ".evil.com", not
// ".snack-platform.com".
//
// Deliberately NOT dependent on the base domain being set correctly: that
// is a separate setting for a separate job (deciding which COUNTRY a label
// belongs to), and reaching the backend at all must not be gated on it.
function corsHostAllowed(host) {
  const h = String(host || '').trim().toLowerCase();
  if (!h) return false;
  return _corsExtraHosts.some(d => h === d || h.endsWith('.' + d));
}
// See _decodeAuth(): when a token could not be CHECKED (as opposed to being
// found invalid), every route that answers 401 for it is rewritten here, in
// one place, to a 503 the app reads as "try again" rather than "logged out".
// Routes need no changes, and nothing is touched unless _decodeAuth() flagged
// this exact request.
// The server's clock on every reply (milliseconds since 1970): the app's countdown to the next settlement follows the SERVER's time, not the phone's.
app.use((req, res, next) => { if (typeof res.setHeader === 'function') res.setHeader('X-Server-Time', String(Date.now())); next(); });
app.use((req, res, next) => {
  const send = res.json.bind(res);
  res.json = function (body) {
    if (req._authTransient && res.statusCode === 401) {
      res.status(503);
      body = { status: 'error', code: 'AUTH_UNAVAILABLE', message: 'We could not check your sign-in just now. Please try again in a moment.' };
    }
    return send(body);
  };
  next();
});
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (CORS_ALLOWED_ORIGINS.has(origin)) return cb(null, true);
    try {
      const h = new URL(origin).hostname.toLowerCase();
      if (CORS_ALLOWED_SUFFIXES.some(sfx => h.endsWith(sfx))) return cb(null, true);
      // Owner-added custom domains, checked LAST and only ever additive --
      // see _corsExtraHosts.
      if (corsHostAllowed(h)) return cb(null, true);
      if (h === 'localhost' || h === '127.0.0.1') return cb(null, true);
    } catch (_) {}
    cb(null, false);
  },
  exposedHeaders: ['X-Server-Time'],   // the app reads the server's clock from it, so the Orders countdown to the next settlement is right even on a phone whose own clock is wrong
  // ── WHY maxAge IS SET ──
  // A preflight is a whole extra round trip, and Chromium caches one for
  // only FIVE SECONDS by default -- so every POST paid for two requests,
  // over and over, on a phone where the round trip is the expensive part.
  // A day is safe here because the answer barely changes: the allowed
  // methods and headers are fixed, and the origin decision is per-URL-and-
  // origin, so a newly allowed domain is unaffected (it has no cached
  // preflight to go stale).
  //
  // This does NOT fix the reads: a GET carrying Content-Type: application/
  // json is preflighted at all, which is a thing the app should not be doing
  // -- see api() in user-src/original_module.js, where that header is now
  // sent only with a body.
  maxAge: 86400
}));

app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    'Cache-Control': 'no-store',
    // helmet has no permissionsPolicy setting, so this is set by hand, to
    // match what render.yaml sends from the two static sites. It matters
    // less here than on the panels (this origin serves JSON, not a page
    // anyone browses), but a few endpoints DO return HTML/images, and
    // matching headers across all three origins means there is one posture
    // to reason about instead of three.
    'Permissions-Policy': 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()',
  });
  next();
});

// ── NoSQL-INJECTION GUARD ──
function stripMongoOperators(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return;
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.')) { delete obj[key]; continue; }
    const v = obj[key];
    if (v && typeof v === 'object') stripMongoOperators(v, depth + 1);
  }
}
app.use((req, _res, next) => { try { stripMongoOperators(req.body); } catch (_) {} next(); });

// ── FIREBASE: NOT USED FOR SIGN-IN ANY MORE ──
// Member login is our own (see "MEMBER LOGIN" below): passwords and sessions
// live in MongoDB. firebase-admin is kept ONLY for the admin push alerts (FCM)
// until Web Push replaces them, and only when a service account is supplied --
// the server starts and members sign in with no Firebase at all.
let pushAdminReady = false;
// Why admin alerts cannot go out, in plain words -- shown in the admin panel when
// Notify is switched on, so "Notify: on" never hides a server that sends nothing.
let pushAdminWhy = 'The server has no push key: FIREBASE_SERVICE_ACCOUNT is not set in the secrets file. On the VPS run: ' + (String(process.env.SNACK_REGION || '').toLowerCase() === 'ug' ? 'SNACK_APP=ug ' : '') + 'bash /srv/snack-src/snack/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT   (it restarts the server by itself)';
// The Firebase project the admin panel gets its device tokens from. The push
// key must belong to the SAME project, or every alert is refused.
const PUSH_PROJECT = 'chnpetrol';
if (process.env.FIREBASE_SERVICE_ACCOUNT) {
  try {
    const { sa: pushSa, fatal: pushFatal } = require('./service-account').loadServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT);
    if (pushFatal) throw new Error(pushFatal);
    if (pushSa.project_id !== PUSH_PROJECT)
      throw new Error('the push key is for the Firebase project "' + pushSa.project_id + '" but the admin panel uses "' + PUSH_PROJECT + '". Copy the key from the ' + PUSH_PROJECT + ' project instead.');
    admin.initializeApp({ credential: admin.credential.cert(pushSa) });
    pushAdminReady = true; pushAdminWhy = '';
    console.log('Admin push alerts: on (Firebase project ' + pushSa.project_id + ')');
  } catch (e) { pushAdminWhy = 'Admin alerts are off: ' + e.message; console.warn('Admin push (FCM) disabled:', e.message); }
} else console.warn('Admin push alerts: off -- FIREBASE_SERVICE_ACCOUNT is not set');

// ── MONGODB ──
const { connectMongo, db, FieldValue, pingDb, writeVersions, closeDb, backupNow, usesLocalDb, storeHandle } = require('./db');
const realtime = require('./realtime');

// ── CONFIG ──
const ADMIN_KEY   = process.env.ADMIN_KEY   || '';
// The domain whose random subdomains carry invite links (deploy/set-wildcard.sh saves it as SHARE_DOMAIN): https://tg9s.<domain>/invitecode=CODE.
// Empty = invite links keep the address the app is open on.
const SHARE_DOMAIN = (() => {
  const d = String(process.env.SHARE_DOMAIN || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^\*\./, '').replace(/\/.*$/, '');
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d) ? d : '';
})();
// Snack runs for ONE country: Cameroon (+237, the Central African CFA franc, XAF; owner: "it will be Cameroon, even the country code and the time"). A mobile number is +237
// then 9 digits that start with 6 (MTN 650-654 / 67x / 68x, Orange 655-659 / 69x); there is no trunk 0. The currency CODE stays XAF in storage; what a member READS is FCFA
// (currencySymbol / currencyLabel()). Cameroon is on West Africa Time, UTC+1 all year (no daylight saving). There is no other region. English and French.
//
// UGANDA (the Telegram Mini App copy): the SAME code runs a second deployment with SNACK_REGION=ug (its own port, database, secrets and sub-domain). Uganda is +256 with nine digits
// starting with 7 (MTN 77/78/76, Airtel 70/75/74; a typed leading 0 is a trunk zero and is dropped), the Uganda shilling UGX, East Africa Time (UTC+3, no daylight saving), English
// only, and MarzPay (not BankPay) moves the money: `gateway` says which. Cameroon stays the default, so a server started without SNACK_REGION behaves exactly as before.
const SNACK_REGIONS = {
  cm: { key: 'cm', name: 'Cameroon', currency: 'XAF', currencySymbol: 'FCFA', dialCode: '237', localLength: 9, localLengths: [9], prefixes: ['6'], utcOffsetMin: 60,
        active: true, isDefault: true, languages: ['en', 'fr'], defaultLang: 'en', gateway: 'bankpay', wallets: ['MTN Money', 'Orange Money'], amountScale: 1 },
  ug: { key: 'ug', name: 'Uganda', currency: 'UGX', currencySymbol: 'UGX', dialCode: '256', localLength: 9, localLengths: [9], prefixes: ['7'], utcOffsetMin: 180,
        active: true, isDefault: true, languages: ['en'], defaultLang: 'en', gateway: 'marzpay', wallets: ['MTN Money', 'Airtel Money'], amountScale: 6 },
};
const DEFAULT_REGION_KEY = SNACK_REGIONS[String(process.env.SNACK_REGION || 'cm').trim().toLowerCase()] ? String(process.env.SNACK_REGION || 'cm').trim().toLowerCase() : 'cm';
const DEFAULT_REGION = Object.freeze(Object.assign({}, SNACK_REGIONS[DEFAULT_REGION_KEY], { isDefault: true }));
// The starting amounts below are Cameroon's FCFA figures. For another region they are multiplied by its `amountScale` (about what 1 FCFA is in that money) and rounded to a tidy
// number, so a fresh Uganda install starts with sensible UGX amounts. They are only the first-boot fallback: everything is edited in Admin afterwards.
function regionAmt(n) {
  const v = Number(n) * (DEFAULT_REGION.amountScale || 1);
  if (!(v > 0) || (DEFAULT_REGION.amountScale || 1) === 1) return Number(n);
  const step = v < 10000 ? 500 : v < 100000 ? 1000 : v < 1000000 ? 5000 : 10000;
  return Math.max(step, Math.round(v / step) * step);
}
const REGION_IS_UG = DEFAULT_REGION_KEY === 'ug';
// "Forgot password?" by a 6-digit text message (MarzSMS) belongs to the UGANDA copy only: the Cameroon copy has no "Forgot password?" and none of the routes.
const VERIFY_FEATURE = REGION_IS_UG || process.env.SNACK_VERIFY_FEATURE === '1';   // the number check at the Bind Bank Address screen (MarzPay Phone Verification): the Uganda copy only; the env switch is for the tests
const WALLET_LOCKED_MSG = 'Your withdrawal number is saved and cannot be changed here. To change it, contact customer service.';
const WALLET_LOCK = REGION_IS_UG || process.env.SNACK_WALLET_LOCK === '1';   // a saved withdrawal number cannot be changed by the member (only the admin removes it): the Uganda copy only; the env switch is for the tests
const RESET_FEATURE = REGION_IS_UG || process.env.SNACK_RESET_FEATURE === '1';   // the env switch exists only so the tests can run the screens in the default (Cameroon) region
let _mainAllowedHosts = [];
let _baseDomain = 'snack-platform.com';
let _blockRootDomain = true;
let _parkedHosts = [];
function refreshCorsSnapshot() {
  const all = _mainAllowedHosts.concat(_parkedHosts, _baseDomain ? [_baseDomain, 'www.' + _baseDomain] : [], SHARE_DOMAIN ? [SHARE_DOMAIN] : []);
  _corsExtraHosts = all.filter((h, i) => h && all.indexOf(h) === i);
}
function refreshHostPolicy(sett) {
  const bd = normalizeAllowedHost(sett && sett.baseDomain);
  if (bd.host) _baseDomain = bd.host;
  _blockRootDomain = (sett && sett.blockRootDomain) !== false;
  _parkedHosts = sanitizeAllowedOrigins(sett && sett.parkedHosts).hosts || [];
  refreshCorsSnapshot();
}
function hostOnly(raw) {
  return String(raw || '').trim().toLowerCase()
    .replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
}
function isInfraHost(h) {
  if (!h) return false;
  if (h === 'localhost' || h === '127.0.0.1' || /^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
  return CORS_ALLOWED_SUFFIXES.some(sfx => h.endsWith(sfx));
}
function hostIsParked(rawHost) {
  const h = hostOnly(rawHost);
  if (!h || isInfraHost(h)) return false;
  if (_parkedHosts.includes(h)) return true;
  return !!(_blockRootDomain && _baseDomain && (h === _baseDomain || h === 'www.' + _baseDomain));
}
function requestHost(req) {
  return hostOnly((req && req.headers && (req.headers.origin || req.headers.host)) || '');
}
function currentRegion() { return DEFAULT_REGION; }
function currentRegionKey() { return DEFAULT_REGION_KEY; }
app.use(async (req, res, next) => {
  await getSettings();
  next();
});
// ── THE ROOT DOMAIN DOES NOT SERVE THE APP ──
// Owner: "l didn't want root domain to work."
//
// The real fix is not attaching the root domain to the static site at all,
// and that is what should be done at the host. This covers it being
// attached anyway, and it covers a direct API call made from it: the app
// gets a definite answer it can act on rather than a silent CORS failure,
// which looks identical to the server being down.
//
// CORS is deliberately NOT used to do this. A refused origin means the
// browser drops the reply before any code sees it, so the app could not
// tell "this address is parked" from "the network is broken" and would show
// the wrong screen. Answering 403 with a code is what lets it say the right
// thing.
//
// GUARD_EXEMPT is honoured for the same reason the maintenance gate honours
// it: those are the deploy webhook, the SMS forwarder and the health check,
// reporting money that has already moved. None of them arrives with a
// browser Origin anyway, but a domain rule must never be the thing that
// loses a payment.
app.use((req, res, next) => {
  if (GUARD_EXEMPT.has(req.path)) return next();
  if (!hostIsParked(requestHost(req))) return next();
  return res.status(403).json({
    status: 'error', code: 'HOST_PARKED',
    message: 'This address does not serve the app. Please open the correct Snack link.',
  });
});

// ── MAINTENANCE GATE ──
const MAINTENANCE_BLOCK = ['/account', '/invest', '/deposit', '/withdraw', '/register', '/bank', '/team', '/redeem', '/salary', '/gifts', '/app'];
const GUARD_EXEMPT = new Set(['/', '/health']);
// The platform's name, as the owner last set it in Admin -> Settings. Every
// server-side string that names the app goes through here rather than
// spelling it out, so renaming the app is one field and not a code change.
// Falls back to DEFAULT_SETTINGS' own value, so a settings read that failed
// still produces a sentence with a name in it.
function brandName(s) {
  const n = s && typeof s.brandName === 'string' ? s.brandName.trim() : '';
  return n || DEFAULT_SETTINGS.brandName;
}
app.use(async (req, res, next) => {
  if (GUARD_EXEMPT.has(req.path)) return next();
  if (!MAINTENANCE_BLOCK.some(p => req.path.startsWith(p))) return next();
  try {
    const s = await getSettings();
    if (s && s.maintenanceMode) {
      return res.status(503).json({ status: 'error', code: 'MAINTENANCE',
        message: s.maintenanceMsg || (brandName(s) + ' is under maintenance. Please come back in a moment.') });
    }
  } catch (_) {}
  next();
});

// ── PLATFORM DEFAULTS ──
// Owner-supplied 2026-08-26 (see snow/CLAUDE.md "Platform rates" / "Product
// ladder"). Admin panel overrides live in the settings/products collections;
// these are only the boot fallback.
const DEFAULT_SETTINGS = {
  withdrawFeePct: 15, minWithdraw: regionAmt(140), minDeposit: regionAmt(780),
  // BankPay (Cameroon, XAF). The merchant id and key are NOT here: they live only in the server's secrets (BANKPAY_MEMBER_ID / BANKPAY_KEY).
  tutorialOn: true,           // the guided tutorial (coach marks) shown once on each page and on the payment pages
  telegramAutoLogin: true,    // the Telegram Mini App signs a linked member in by itself
  telegramOnly: process.env.SNACK_TELEGRAM_ONLY === '1',   // the Uganda copy: sign-up and sign-in work only inside Telegram (the pm2 file sets SNACK_TELEGRAM_ONLY=1 for it); a normal browser sees one screen that points to the bot
  marzpayEnabled: true, marzpayPayoutEnabled: false,   // Uganda: mobile-money recharges / payouts on or off (the gateway keys live in the server's secrets: MARZPAY_KEY, PESAJET_API_KEY)
  payMethodName: '',   // the name on the Recharge page's payment-method button (blank = the built-in name: Uganda Pay)
  ugDepositGateway: 'marzpay', ugPayoutGateway: 'marzpay',   // Uganda: which gateway takes NEW recharges / sends NEW payouts: 'marzpay' or 'pesajet' (a payment is always asked about at the gateway that holds it)
  bankpayEnabled: DEFAULT_REGION.gateway === 'bankpay', bankpayBankcode: 'bank', bankpayPayoutEnabled: false, bankpayPayoutBankcode: 'bank', bankpayPayoutEmail: 'payout@example.com', bankpayPayoutZero: true,
  welcomeBonus: 0, commL1: 25, commL2: 3, commL3: 2,
  // Reward tiers (Myteam > Reward tab): the team's total purchases decide which tiers are reached; each reached tier is claimed ONCE, for good.
  // Edited in the admin panel under Settings > Reward tiers. `id` stays with a row when its numbers are edited, so an edit can never
  // let a member claim the same tier twice.
  salaryTiers: [
    { id: 's1', target: regionAmt(500000), reward: regionAmt(2000) }, { id: 's2', target: regionAmt(1000000), reward: regionAmt(4000) }, { id: 's3', target: regionAmt(3000000), reward: regionAmt(6000) },
    { id: 's4', target: regionAmt(5000000), reward: regionAmt(8000) }, { id: 's5', target: regionAmt(10000000), reward: regionAmt(10000) }, { id: 's6', target: regionAmt(30000000), reward: regionAmt(12000) },
    { id: 's7', target: regionAmt(50000000), reward: regionAmt(14000) },
  ],
  // Not yet confirmed by the owner — a reasonable Snow-scaled default,
  // admin-editable like every other rate here.
  // Owner: "let the withdrawal multiple be set from admin, so default
  // multiple should be 5000, ie one withdrawals 5000,10000,25000,30000,
  // 35000 like that." Set to 0 to turn the rule off entirely and allow any
  // amount above the minimum.
  // Owner: "remove multiplier of with multiples of withdrawal settings" --
  // 0 means any amount above the minimum is allowed (see the check at
  // /withdraw/request). Admin control for this removed; left settable only
  // by editing this default or writing to the setting directly.
  withdrawMultiple: 0,
  // Login / Sign Up backdrops: fully opaque and unblurred, so an
  // uploaded image shows exactly as supplied until the owner dials it
  // back. With no image set these do nothing at all.
  // The My page banner (Admin > Banners > My page banner): 100 = as uploaded, 0 blur = sharp.
  myBannerOpacity: 100, myBannerBlur: 0,
  giftCodeHint: 'Enter treasure chest key',
  withdrawWindowEnabled: true, withdrawOpenFrom: '08:00', withdrawOpenTo: '17:00',
  // AUTOMATIC WITHDRAWALS (Admin > Settings, like Tap Duel). While ON (and withdrawals go through BankPay), every pending withdrawal is sent to BankPay by the server after its OWN
  // random wait of autoApproveMinSec..autoApproveMaxSec seconds (so payouts do not leave in one burst). autoApproveMaxAmount: 0 = no limit; a bigger one waits for a person.
  // autoApproveEnabledAt is stamped by the server when the switch goes from off to on. Off = the owner presses Approve (BankPay) on each one.
  autoApproveWithdrawalsEnabled: false, autoApproveMinSec: 60, autoApproveMaxSec: 300, autoApproveMaxAmount: 0, autoApproveEnabledAt: 0,
  // The welcome popup members see after signing in (white card, red X, a picture, these lines and a Join group button).
  welcomeTitle: '{app}',
  welcomeLines: 'Recharge from ' + DEFAULT_REGION.currencySymbol + ' ' + regionAmt(780).toLocaleString('en-US') + ' and buy a vip product.\nYour earnings are credited to your balance every hour.\nInvite friends and earn 25%, 3% and 2%.\nWithdraw between 08:00 and 17:00.',
  // What "Claim" on the Download App page pays (once per member); 0 hides the button.
  appClaimAmount: 0,
  // The sign-up captcha picture is off: the owner's Create Account screen has none. Sign-up is guarded by the rate limits instead.
  signupOtp: process.env.SNACK_SIGNUP_OTP !== '0',
  // Forgot password: a member gets a 6-digit code by text message at the phone number that is their login (Admin > Settings can switch it off and caps how many texts go out
  // a day, because every text costs money; the MarzSMS key is set once on the VPS with deploy/set-sms.sh). 0 = send none.
  resetFeature: RESET_FEATURE, smsReset: RESET_FEATURE, smsDailyCap: 300,
  // Withdrawal number check: when a member adds a mobile-money number to withdraw to, they tap Verify and MarzPay answers the name registered on it (that name becomes the account holder).
  // A number with no registered name cannot be saved. If the check is unavailable (not subscribed, key not allowed, service busy) the member types the name and saving still works.
  // Each lookup is billed, so a day's total is capped (0 = none) and a member may check only a few new numbers a day.
  verifyFeature: VERIFY_FEATURE, walletVerify: VERIFY_FEATURE, verifyDailyCap: 300, walletLock: WALLET_LOCK,
  // Multi-account guard: members who share an IP address with another member, who tried a withdrawal number another member already has, or who pay from the same number as another member earn no referral rewards.
  referralAntiAbuse: true,
  // An invitation code is needed to sign up, except for the very first member (checked on the server only; nothing in the app says so). Admin > Settings can lift it.
  requireInvitation: process.env.SNACK_REQUIRE_INVITE !== '0',
  santaHat: true,
  earningsHourly: true,   // true: a product's earnings are credited to the wallet every hour (1/24 of the daily earning); false: recorded at midnight but credited only when the product matures (Admin > Settings)
  commEveryPurchase: true,   // Level 1/2/3 rewards on EVERY purchase a referral makes (off = only their first purchase, as before) (Admin > Settings)
  christmasSale: true,   // the hanging "Christmas SALE" ornament on every product card (Admin > Settings)
  // What Telegram shows when a link to the app is pasted (title and text; the picture is the 'linkpreview' image). Empty = the app's own defaults.
  linkPreviewTitle: '', linkPreviewText: '',
  tgAppName: 'register',   // Uganda: the short name of the bot's Direct Link (t.me/<bot>/<name>?startapp=CODE); its card (title, description, picture) is set in BotFather
  // One opacity for EVERY product picture (Admin > Banners > Product pictures): 100 = as uploaded.
  // Background treatment for signed-in Home/Assets/Network/Profile and
  // secondary pages. Authentication screens keep their own controls above.
  // Extra frontend domains allowed to call this backend, set from the admin
  // panel (Settings -> Allowed website domains). ADDED to the built-in
  // allowlist, never replacing it -- see _corsExtraHosts.
  allowedOrigins: [],
  // ── WHERE THE APP IS ALLOWED TO BE OPENED FROM ──
  // Owner: "l wanted like subdomains of different countries, ie g26e for
  // Uganda, shy for another... l didn't want root domain to work."
  //
  // The domain every country's short address hangs off. A country lists
  // LABELS ('g26e', 'shy') and the server builds the hostname from them and
  // this, so adding an address is four characters typed, not a full domain
  // spelled out in two places.
  baseDomain: 'snack-platform.com',
  // The bare domain and its www. form serve nobody: every member arrives on
  // their own country's subdomain. With this on, a request from the root
  // domain is refused with HOST_PARKED and the app shows a short notice
  // instead of booting. Belt to the braces of simply not attaching the root
  // domain to the site at all, which is the real fix -- this is what covers
  // it being attached anyway, and direct API calls made from it.
  blockRootDomain: true,
  // Extra hostnames that must never serve the app, beyond the root domain --
  // an old address being retired, a domain parked for later.
  parkedHosts: [],
  maintenanceMode: false, maintenanceMsg: '',
  // Owner: "let's establish a timer ie like saying snow opening in
  // 23:59:34... just near maintenance mode." A pre-launch gate, separate
  // from maintenanceMode -- an admin-set future instant (0 = not scheduled)
  // nobody can use the app before, shown to the member as a live countdown
  // right after the loading screen. See the MAINTENANCE GATE section below
  // for the actual server-side enforcement.
  maxWithdrawalsPerDay: 0, requireInvestToWithdraw: true,
  // The hours withdraw is open. Owner: "one withdrawal time should be
  // SETTABLE IN ADMIN, such that when one tries to withdrawal he sees, that
  // withdrawals start from this time to this time, nothing much ie 6pm to
  // 5pm."
  //
  // Stored as "HH:MM" 24-hour strings in EAT, and the window is allowed to
  // WRAP past midnight -- his own example, 18:00 to 17:00, is a 23-hour
  // window that does, and a from<=to-only check would have read it as
  // "closed always".
  //
  // Off by default: a fresh install must not lock withdraw behind hours
  // nobody has set yet.
  // What every NEW mobile-money recharge / withdrawal reference starts with (snack2610111048053568). Admin > Settings; existing references never change.
  referencePrefix: 'S',
  supportTelegram: '', telegramGroup: '',
  // Owner: "l would like to also to edit the app name snack, so make it when
  // it can be editable everywhere." The platform's own name, previously
  // written into about a dozen strings across the client by hand. It has a
  // real DEFAULT (unlike brandTagline, which is stored only if set) because
  // every screen that shows the name needs SOMETHING: a blank here would
  // paint an app with no name on it during the first boot after a bad save.
  // Length is capped in the update route -- the name goes into the Home
  // wordmark and the Account profile mark, where a long one wraps the layout.
  brandName: 'Snack',
  // Home announcement dialog, owner: "put it back... opens from middle...
  // background as that of activity checker [ticker]... OK button... triggers
  // link and joins telegram group... X button top right." A real feature
  // that was flagged as a deferred gap when the admin panel was ported from
  // Space8 (Round 14) -- Space8's version needed its own admin-uploaded
  // image + blur/tint sliders; this one deliberately didn't at first (owner
  // wanted the same solid dark pill look the Home activity ticker uses, no
  // photo) -- an optional image was added later (owner: "introduce
  // announcement dialog image, up of dialog message and scrollable"), kept
  // as its own separate 'banners'/'announcement' doc (see getAnnouncementImage())
  // rather than a settings field, same reasoning as the Home/Help Centre
  // banners: a base64 image doesn't belong bloating the /public/settings
  // payload every client fetches on every boot.
};
// Daily Cashback × 150 = Total Return = Investment × 30, per tier — every
// figure below is stamped explicitly rather than derived, matching the
// owner-supplied table exactly.
// Placeholder catalog — Snack has no confirmed product names/images yet (see
// CLAUDE.md "Product config"). Formula reused from Snow: expectedReturn = price * 30
// over a 150-day cycle. Rename/replace images once the owner supplies real ones.
// Snack starts with NO built-in assets. The twelve placeholder "Product-N" rows this list used to
// carry came from another app (x30 over 150 days) and showed up in front of members until each one
// was deleted by hand. Every asset a member sees is now one the admin created in Products.
const DEFAULT_PRODUCTS = [
// vip-1, vip-3, vip-9 and vip-10 are the owner's own figures; the others are a rising ladder to be edited in Admin > Products.
  { key: 'vip1', name: 'vip-1', vip: 1, order: 0, price: regionAmt(780), cycle: 30, multiplier: 5.384615384615385, buyLimit: 3 },
  { key: 'vip2', name: 'vip-2', vip: 2, order: 1, price: regionAmt(1980), cycle: 40, multiplier: 8.484848484848484, buyLimit: 3, comingSoon: true },
  { key: 'vip3', name: 'vip-3', vip: 3, order: 2, price: regionAmt(4980), cycle: 50, multiplier: 11.04417670682731, buyLimit: 3, comingSoon: true },
  { key: 'vip4', name: 'vip-4', vip: 4, order: 3, price: regionAmt(9880), cycle: 60, multiplier: 13.785425101214575, buyLimit: 3, comingSoon: true },
  { key: 'vip5', name: 'vip-5', vip: 5, order: 4, price: regionAmt(19880), cycle: 70, multiplier: 16.795774647887324, buyLimit: 3, comingSoon: true },
  { key: 'vip6', name: 'vip-6', vip: 6, order: 5, price: regionAmt(29880), cycle: 80, multiplier: 20.0, buyLimit: 3, comingSoon: true },
  { key: 'vip7', name: 'vip-7', vip: 7, order: 6, price: regionAmt(39880), cycle: 90, multiplier: 23.40270812437312, buyLimit: 3, comingSoon: true },
  { key: 'vip8', name: 'vip-8', vip: 8, order: 7, price: regionAmt(59880), cycle: 100, multiplier: 27.004008016032063, buyLimit: 3, comingSoon: true },
  { key: 'vip9', name: 'vip-9', vip: 9, order: 8, price: regionAmt(88880), cycle: 110, multiplier: 33.663366336633665, buyLimit: 3, comingSoon: true },
  { key: 'vip10', name: 'vip-10', vip: 10, order: 9, price: regionAmt(98800), cycle: 120, multiplier: 38.8663967611336, buyLimit: 3, comingSoon: true }
];

// The active settings document is settings/main.
let _settingsCache = null, _settingsCacheTs = 0;
async function getSettings() {
  if (_settingsCache && Date.now() - _settingsCacheTs < 60 * 1000) return _settingsCache;
  try {
    const snap = await db.collection('settings').doc('main').get();
    const stored = snap.exists ? snap.data() : {};
    _settingsCache = Object.assign({}, DEFAULT_SETTINGS, stored);
    // The currency is written FCFA. Texts the owner (or the first install) saved with the old "CFA" read FCFA too, without anyone re-saving them.
    if (_settingsCache.giftCodeHint === 'Enter gift code (T-XXXX)') _settingsCache.giftCodeHint = DEFAULT_SETTINGS.giftCodeHint;   // Potato's wording, saved by the first install: Snack's page is the Treasure Chest
    if (_settingsCache.welcomeTitle === 'Welcome to {app}') _settingsCache.welcomeTitle = '{app}';   // the welcome popup's title is just the app name
    const EARN_LINE = _settingsCache.earningsHourly === false ? 'Your daily earnings are added at midnight and credited when your product matures.' : 'Your earnings are credited to your balance every hour.';   // the welcome text follows the admin switch
    for (const k of ['welcomeTitle', 'welcomeLines', 'giftCodeHint']) if (typeof _settingsCache[k] === 'string') _settingsCache[k] = _settingsCache[k].replace(/\bCFA\b/g, 'FCFA').replace(/Your daily profit is paid at 00:00\./g, EARN_LINE).replace(/Your daily profit is paid every 24 hours\./g, EARN_LINE).replace(/Your daily earnings are (?:added at midnight and credited when your product matures|credited to your balance at midnight|credited to your balance every hour)\./g, EARN_LINE);
    _mainAllowedHosts = sanitizeAllowedOrigins(stored.allowedOrigins).hosts || [];
    refreshHostPolicy(_settingsCache);
    _settingsCacheTs = Date.now();
    return _settingsCache;
  } catch (_) {
    // A failed read must not be retried by every request (each would wait out the database's own timeout): serve what we hold and try again in about 5 s.
    _settingsCacheTs = Date.now() - 55 * 1000;
    return _settingsCache || DEFAULT_SETTINGS;
  }
}
let _productsCache = null, _productsCacheTs = 0;
async function getProductsRaw() {
  if (Date.now() - _productsCacheTs < 60 * 1000 && _productsCache) return _productsCache;
  try {
    const snap = await db.collection('products').orderBy('order', 'asc').get();
    const saved = snap.docs.map(d => d.data());
    const touchedKeys = new Set(saved.map(p => p.key));
    const merged = saved.filter(p => !p.deleted)
      .concat(DEFAULT_PRODUCTS.filter(p => !touchedKeys.has(p.key)));
    merged.sort((a, b) => (a.order || 0) - (b.order || 0) || (a.price || 0) - (b.price || 0));
    _productsCache = merged;
  } catch (_) { _productsCache = _productsCache || DEFAULT_PRODUCTS.slice(); }
  _productsCacheTs = Date.now();
  return _productsCache;
}
async function getProducts() {
  const raw = await getProductsRaw();
  return raw.map(p => { const { regions, ...product } = p; return product; });
}
async function getProductByKey(key) {
  const list = await getProducts();
  return list.find(p => p.key === key) || null;
}
// Single admin-configurable Home banner (per snow/CLAUDE.md Nav/IA). Kept
// deliberately minimal compared to space8's many-slot system — Snow's
// design has exactly one banner surface right now. Used to also carry an
// optional video (Home.dc.html's "ADMIN VIDEO BANNER") -- removed entirely,
// owner: "video banner remove it" -- along with the /public/banner-video
// streaming route, the home-video Mongo doc, and the up-to-4s preload wait
// it cost the client's loading screen on a first open after every upload.
let _bannerCache = null, _bannerCacheTs = 0;
async function getHomeBanner() {
  if (Date.now() - _bannerCacheTs < 60 * 1000 && _bannerCache !== null) return _bannerCache;
  try {
    const snap = await db.collection('banners').doc('home').get();
    const d = snap.exists ? snap.data() : {};
    _bannerCache = { image: d.image || null };
  } catch (_) { _bannerCache = _bannerCache || { image: null }; }
  _bannerCacheTs = Date.now();
  return _bannerCache;
}
// The admin-uploaded pictures (Admin > Banners): Login banner (authhero) and circle logo (authlogo), Home slides 2 and 3 (banner2, banner3;
// slide 1 is the Home banner), Share banner (promobanner), brand logo (logo), My page avatar (profilelogo), loading-screen box picture
// (loaderbg), link preview picture (linkpreview), Myteam / My / About banners (teambanner, mybanner, aboutbanner) and the About circle logo
// (aboutlogo). Stored in the 'banners' collection as `snack-<slot>`, cached for 60 s. Only the pictures the owner's screenshots show exist.
// Transparent cut-out ICONS the owner uploads in the admin panel (Banners > Icons); the panel removes each picture's background and crops it
// tight before saving, so these are always PNGs. To add an icon, add its name here AND its label in admin-src (SNACK_ICON_LABELS).
const SNACK_ICON_SLOTS = ['navhome', 'navincome', 'navteam', 'navshare', 'navmy', 'recharge', 'withdraw', 'service', 'channel', 'ordergift', 'downloadapp', 'payicon'];
const SNACK_IMAGE_SLOTS = ['logo', 'authhero', 'authlogo', 'banner2', 'banner3', 'promobanner', 'profilelogo', 'loaderbg', 'linkpreview', 'teambanner', 'mybanner', 'aboutbanner', 'aboutlogo', 'downloadbg', 'loaderwall', 'paylogo', 'payhead', 'paymtn', 'payairtel', ...SNACK_ICON_SLOTS];
const PAY_PIC_SLOTS = ['paylogo', 'payhead', 'paymtn', 'payairtel'];
// Which network a Uganda number belongs to (the payment pages show that network's instructions). The prefix decides; a number on both (073) or an unknown prefix keeps the member's choice.
function netOfPhone(phone, chosen) {
  const m = /^\+?256(\d{2})\d{7}$/.exec(String(phone || '').replace(/[^\d+]/g, ''));
  if (m) { if (['77', '78', '76', '79', '86', '31', '39'].includes(m[1])) return 'MTN'; if (['70', '75', '74', '20'].includes(m[1])) return 'Airtel'; }
  return chosen === 'Airtel' ? 'Airtel' : 'MTN';
}
const _snackImageCache = {};
const LEGACY_IMAGE_PREFIX = ['c','h','i','p','z','-'].join('');
async function getSnackImage(slot) {
  if (!SNACK_IMAGE_SLOTS.includes(slot)) return null;
  const cached = _snackImageCache[slot];
  if (cached && Date.now() - cached.ts < 60 * 1000) return cached.image;
  let image = null;
  try {
    const ref = db.collection('banners').doc('snack-' + slot);
    const snap = await ref.get();
    image = (snap.exists && snap.data().image) || null;
    // One-time data migration only: older uploads lived under the fork's
    // document prefix. If Snack has no value yet, copy that image into the
    // Snack document and delete the obsolete source document.
    if (!snap.exists) {
      const legacyRef = db.collection('banners').doc(LEGACY_IMAGE_PREFIX + slot);
      const legacy = await legacyRef.get();
      if (legacy.exists) {
        const d = legacy.data() || {};
        await ref.set({ image: d.image || null });
        await legacyRef.delete();
        image = d.image || null;
      }
    }
  } catch (_) { image = cached ? cached.image : null; }
  _snackImageCache[slot] = { image, ts: Date.now() };
  return image;
}
// ── BRAND ASSETS: the installed-app icon ──
//
// Unlike every other admin image in this file, this is NOT read by the
// app's own JavaScript -- it's read by Android/Chrome out of manifest.json
// when a member installs the app. That consumer can't use a data: URI and
// runs no line of our code, so it has to be a real image FILE at a fixed,
// permanent URL. That is what this serves, and it is why it can't just be
// one more slot on /public/snack-images.
//
// The bytes live in their own document and are never part of any per-boot
// payload, for the same two reasons the banner video isn't: Mongo caps a
// document at 16 MB, and no member's phone should download it on app
// start. Members' phones never fetch this at all.
//
// Used to also hold a 'link-preview' slot for the og:image share card, with
// its own admin upload and enable toggle -- owner: "remove stuffs of link
// preview, here there will be no link preview." Removed entirely, along
// with the toggle (DEFAULT_SETTINGS.linkPreviewEnabled), the admin upload
// UI, the /public/link-preview.jpg route, and the og:image/twitter:image
// tags in index.html's <head>.
const BRAND_ASSET_SLOTS = {
  'app-icon-512': { mime: 'image/png',  w: 512,  h: 512, max: 600 * 1024, file: 'icon-512.png' },
  'app-icon-192': { mime: 'image/png',  w: 192,  h: 192, max: 300 * 1024, file: 'icon-192.png' },
};
const _brandAssetCache = {}, _bundledAssetCache = {};
// The icon that ships inside the static build, read off disk. snack-server's
// rootDir is `snack/`, so `user/icon-512.png` is right there beside this
// file. It exists so the manifest's icon URL ALWAYS resolves to a real PNG:
// before the owner has ever uploaded one, and if the database is unreachable.
// An install prompt with a broken icon is worse than one with the old icon.
function bundledBrandAsset(slot) {
  if (slot in _bundledAssetCache) return _bundledAssetCache[slot];
  const spec = BRAND_ASSET_SLOTS[slot];
  let a = null;
  try {
    const buf = fs.readFileSync(path.join(__dirname, 'user', spec.file));
    a = { buf, mime: spec.mime, version: 'stock-' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12) };
  } catch (_) { a = null; }
  _bundledAssetCache[slot] = a;
  return a;
}
async function getBrandAsset(slot) {
  const spec = BRAND_ASSET_SLOTS[slot];
  if (!spec) return null;
  const c = _brandAssetCache[slot];
  if (c && Date.now() - c.ts < 60 * 1000) return c.a;
  let a = null, custom = false;
  try {
    const snap = await db.collection('banners').doc('brand-' + slot).get();
    const d = snap.exists ? snap.data() : null;
    if (d && d.data) { a = { buf: Buffer.from(d.data, 'base64'), mime: d.mime || spec.mime, version: d.version || '0' }; custom = true; }
  } catch (_) { if (c) return c.a; }
  if (!a && spec.file) a = bundledBrandAsset(slot);
  if (a) a.custom = custom;
  _brandAssetCache[slot] = { a, ts: Date.now() };
  return a;
}
// Pixel dimensions read straight out of the file header -- PNG's IHDR chunk,
// or a JPEG's SOFn segment. Worth the twenty lines: without it the only thing
// between a wrong-sized upload and a blurry launcher icon is the admin
// panel's own canvas, and a size rule that exists only in the client is not
// a rule. No image library needed for either format.
function imageSize(buf) {
  if (!buf || buf.length < 24) return null;
  if (buf.readUInt32BE(0) === 0x89504e47 && buf.toString('ascii', 12, 16) === 'IHDR')
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      // SOF0..SOF15 carry the frame size. c4/c8/cc sit in the same numeric
      // range but are DHT/JPG/DAC, which do not.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      const len = buf.readUInt16BE(i + 2);
      if (len < 2) return null;
      i += 2 + len;
    }
  }
  return null;
}
const BRAND_SLOT_LABEL = { 'app-icon-512': 'app icon', 'app-icon-192': 'app icon' };
function readBrandUpload(raw, slot) {
  const spec = BRAND_ASSET_SLOTS[slot], what = BRAND_SLOT_LABEL[slot];
  const m = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(String(raw || ''));
  if (!m) return { error: `The ${what} must be a PNG or JPEG image.` };
  const mime = m[1].toLowerCase();
  if (mime !== spec.mime)
    return { error: `The ${what} must be a ${spec.mime === 'image/png' ? 'PNG' : 'JPEG'}.` };
  let buf; try { buf = Buffer.from(m[2], 'base64'); } catch (_) { buf = null; }
  if (!buf || !buf.length) return { error: 'That image could not be read.' };
  if (buf.length > spec.max)
    return { error: `That ${what} is ${Math.round(buf.length / 1024)} KB. Keep it under ${Math.round(spec.max / 1024)} KB.` };
  const size = imageSize(buf);
  if (!size) return { error: 'That image could not be read.' };
  if (size.w !== spec.w || size.h !== spec.h)
    return { error: `That image is ${size.w} × ${size.h}. The ${what} must be exactly ${spec.w} × ${spec.h}.` };
  return { buf, mime };
}
async function writeBrandAsset(slot, buf, mime) {
  const version = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
  await db.collection('banners').doc('brand-' + slot).set({ data: buf.toString('base64'), mime, bytes: buf.length, version });
  delete _brandAssetCache[slot];
  return version;
}
// Optional image for the Home announcement dialog (owner: "introduce
// announcement dialog image, it will be up of dialog message and
// scrollable") -- same independent-slot/independent-cache pattern as the
// Home and Help Centre banners above, its own 'banners'/'announcement' doc
// so none of the three can ever step on each other.
let _announceImageCache = null, _announceImageCacheTs = 0;
async function getAnnouncementImage() {
  if (Date.now() - _announceImageCacheTs < 60 * 1000 && _announceImageCache !== null) return _announceImageCache;
  try {
    const snap = await db.collection('banners').doc('announcement').get();
    _announceImageCache = (snap.exists && snap.data().image) || null;
  } catch (_) { _announceImageCache = _announceImageCache || null; }
  _announceImageCacheTs = Date.now();
  return _announceImageCache;
}
// ── HELPERS ──
// Gift-code rewards carry cents (owner: "make gift codes to have decimal places
// ie 647.72, 212.36 instead of whole number"): the random roll is made in whole
// cents and paid as e.g. 647.72. Every other money amount (deposits, asset
// prices, withdrawals) stays a whole shilling. fmtMoney shows cents only when
// the figure has them.
// Labelled in the CURRENCY OF THE REGION THIS REQUEST BELONGS TO -- see the
// REGIONS section. A member never sees an amount in another country's
// currency, including in the descriptions stored against their own
// transactions, because those are written inside their own region's context
// (request-scoped for anything they do themselves, withUserRegion() for
// maturity payouts and referral commissions).
// What a person READS in front of an amount: XAF (and the older XOF rows) are written FCFA (the stored/sent code stays XAF); every other code is printed as it is.
function currencyLabel(code) {
  const c = String(code || '').toUpperCase();
  return (c === 'XAF' || c === 'XOF') ? 'FCFA' : c;
}
function fmtMoney(n, currency) {
  const v = Number(n) || 0;
  const hasCents = Math.round(v * 100) % 100 !== 0;
  const cur = currencyLabel(currency || currentRegion().currency || 'XAF');
  // Grouping only -- 'en-US' is a digit-grouping locale here, not a
  // currency, so the same "1,234,567" shape is right for every region and
  // the label in front of it is what changes.
  return cur + ' ' + v.toLocaleString('en-US', hasCents ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
}
// Rounds to the nearest UGX cent (2 decimal places). Used by gift codes and reporting math.
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
// Cut the text first: the tag-stripping pattern is quadratic on a long run of '<' with no '>', so an unbounded string could freeze the one-process server.
function stripHtml(s) { return String(s || '').slice(0, 5000).replace(/<[^>]*>/g, '').trim(); }
// The region's own wall clock. Cameroon (West Africa Time, UTC+1, no daylight saving), and whatever
// utcOffsetMin the admin set for any other country -- a withdraw window of
// "09:00 to 17:00" has to mean nine in the morning where the member lives,
// not nine in Kampala. Named eatNow() still because every caller and every
// stored date/time field was written against EAT and Uganda is still the
// only region with data in it.
function tzOffMs() { return (currentRegion().utcOffsetMin != null ? currentRegion().utcOffsetMin : 0) * 60000; }
function eatNow()  { return new Date(Date.now() + tzOffMs()); }
function nowStr() {
  const d = eatNow();
  const pad = n => String(n).padStart(2, '0');
  return {
    date: pad(d.getUTCMonth() + 1) + '/' + pad(d.getUTCDate()) + '/' + d.getUTCFullYear(),
    time: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds())
  };
}
// Public member-facing transaction reference. Format:
// B2 + YYMMDDHHMMSS + 4 digits, for example B2609220514561788.
// New rows receive a cryptographically-random suffix server-side. Older
// ledger rows predate this field, so /transactions derives the SAME stable
// B2 reference from the immutable transaction document id instead of
// inventing a different id on every read.
function statementStamp(ts) {
  const ms = tsMillis(ts) || Date.now();
  const d = new Date(ms + tzOffMs());
  const pad = n => String(n).padStart(2, '0');
  return String(d.getUTCFullYear()).slice(-2)
    + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate())
    + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds());
}
function newStatementId() {
  return 'B2' + statementStamp(Date.now()) + String(crypto.randomInt(0, 10000)).padStart(4, '0');
}
function statementIdFor(doc) {
  const row = doc.data() || {};
  if (/^B2\d{16}$/.test(String(row.statementId || ''))) return row.statementId;
  const digest = crypto.createHash('sha256').update(String(doc.id)).digest();
  const suffix = String(digest.readUInt32BE(0) % 10000).padStart(4, '0');
  let stamp = '';
  const createdMs = tsMillis(row.createdAt);
  if (createdMs) {
    stamp = statementStamp(row.createdAt);
  } else {
    // Some very old ledger rows predate createdAt but still carry the
    // immutable MM/DD/YYYY + HH:MM:SS fields. Use them so their public
    // statement reference remains stable instead of borrowing "now".
    const dm = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(row.date || ''));
    const tm = /^(\d{2}):(\d{2}):(\d{2})/.exec(String(row.time || ''));
    if (dm && tm) stamp = dm[3].slice(-2) + dm[1] + dm[2] + tm[1] + tm[2] + tm[3];
  }
  if (!stamp) {
    // Last-resort stable numeric segment for malformed legacy rows.
    const a = digest.readUInt32BE(4).toString().padStart(10, '0').slice(-10);
    const b = String(digest.readUInt16BE(8) % 100).padStart(2, '0');
    stamp = a + b;
  }
  return 'B2' + stamp + suffix;
}
function tsMillis(v) {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  return 0;
}
function eatDayKey(ts) {
  const d = new Date(tsMillis(ts) + tzOffMs());
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}
// UTC ms instant of the next EAT (UTC+3) midnight strictly after `ts`.
function eatNextMidnight(ts) {
  const dayStart = Math.floor((ts + tzOffMs()) / 86400000) * 86400000;
  return dayStart + 86400000 - tzOffMs();
}
// ── Earnings timing: daily earnings come at MIDNIGHT, the money reaches the balance only at MATURITY ──
// Owner: "make earnings credit at maturity ... daily earnings are added at midnight, so no putting them on the account balance until mature."
// The k-th daily earning of a product is due at the k-th local midnight (the region's own clock, Cameroon UTC+1 / Uganda UTC+3) after the day it was
// bought: bought at 15:03 on the 4th, the first earning is due at 00:00 on the 5th, the second at 00:00 on the 6th, and so on, `total` earnings in all.
// Each earning is only RECORDED (it counts as "locked earnings"); the last one is the maturity, and that is the moment the whole payout is credited
// to the wallet in one go. A day is a constant 86,400,000 ms here (neither Cameroon nor Uganda has daylight saving). Every day counts, no weekend rest.
function payoutDayStartMs(createdMs) {
  const off = tzOffMs();
  return Math.floor((createdMs + off) / 86400000) * 86400000 - off;   // 00:00 (region clock) of the day the product was bought
}
function payoutDueAtMs(createdMs, k) {
  return payoutDayStartMs(createdMs) + Math.max(1, k) * 86400000;
}
function payoutsDueCount(createdMs, now, total) {
  const n = Math.floor((now - payoutDayStartMs(createdMs)) / 86400000);
  return Math.max(0, Math.min(total, n));
}
// HOURLY crediting (Admin > Settings "Credit earnings every hour", the default): a product of `total` days pays in total*24 steps, one at each full clock hour after the hour it was
// bought in (bought 15:20 -> the first step is at 16:00, the last exactly `total` days after 15:00). Region offsets are whole hours, so the UTC hour is the local hour.
const HOUR_MS = 3600000;
function hourAnchorMs(createdMs) { return Math.floor(createdMs / HOUR_MS) * HOUR_MS; }
function hourDueAtMs(createdMs, j) { return hourAnchorMs(createdMs) + Math.max(1, j) * HOUR_MS; }
function hoursDueCount(createdMs, now, H) { return Math.max(0, Math.min(H, Math.floor((now - hourAnchorMs(createdMs)) / HOUR_MS))); }
// How many hourly steps a product has already been paid. Products that never ran hourly have no `hoursMade`: it is read from what they were paid (paidOut of the return, in hours).
function hoursMadeOf(inv, H) {
  if (Number.isInteger(inv.hoursMade) && inv.hoursMade >= 0) return Math.min(inv.hoursMade, H);
  const expected = Number(inv.expectedReturn) || 0, paid = Number(inv.paidOut) || 0;
  return expected > 0 && paid > 0 ? Math.min(H, Math.max(0, Math.floor(paid * H / expected + 1e-9))) : 0;
}
// The instants of the first `total` earnings, in one pass (analytics asks for every contract).
function payoutInstants(createdMs, total) {
  const out = [], d0 = payoutDayStartMs(createdMs);
  for (let i = 1; i <= total; i++) out.push(d0 + i * 86400000);
  return out;
}
function eatParts(ts) {
  const ms = tsMillis(ts) || Date.now();
  const d = new Date(ms + tzOffMs());
  const pad = n => String(n).padStart(2, '0');
  return { day: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, hour: d.getUTCHours() };
}
// The local (national) part of a number, for whatever region is in force --
// the digits with the dialling code or the leading 0 taken off, and nothing
// else. Returns null unless the number reduces to EXACTLY that region's
// length, so a garbled or wrong-country number never reaches a payment
// provider.
function localDigits(raw, region) {
  const r = region || currentRegion();
  return localDigitsRaw(raw, r);
}
function localDigitsRaw(raw, r) {
  const dial = String(r.dialCode || '237');
  // A region may allow more than one length (some countries allow 9 or 10 digits); `localLength` alone is the one-length case.
  const lens = (Array.isArray(r.localLengths) && r.localLengths.length ? r.localLengths : [r.localLength || 9]).map(Number).filter(n => n > 0);
  const s = String(raw || '').replace(/\D/g, '');
  if (s.startsWith(dial) && lens.some(l => s.length === dial.length + l)) return s.slice(dial.length);
  // A region whose numbers START WITH the 0 keeps it (the 0 is part of the number); Cameroon's start with 6, so a typed leading 0 is a trunk zero and is dropped.
  const keepsZero = (Array.isArray(r.prefixes) && r.prefixes.filter(Boolean).length > 0 && r.prefixes.filter(Boolean).every(x => String(x).startsWith('0')));
  if (!keepsZero && s.startsWith('0') && lens.some(l => s.length === l + 1)) return s.slice(1);
  if (lens.includes(s.length)) return s;
  return null;
}
// Synthetic login email — same convention as space8's phoneToEmail, using
// the domain already established in Snow's own design (referral links use
// snow-platform.com).
//
// MULTI-REGION: the same local number exists in more than one country
// (the same local digits can exist in more than one country), so once there is a
// second region the local digits alone are no longer a unique account name --
// a member of another country would land straight inside another member's Firebase
// account. Every region except the founding one therefore carries its
// dialling code in the email. Uganda keeps the bare-digits form it has
// always had, so no existing member's login changes, and it cannot collide
// with a prefixed one: a Ugandan address is exactly 9 digits, a prefixed one
// is always longer. Regions are refused at save time if they share a
// dialling code, which is what keeps the prefixed forms distinct too.
// The client builds this same string to sign in with (see phoneToEmail in
// user-src/original_module.js) -- the two MUST agree exactly.
// Whether a region's accounts use the BARE local digits as their login
// address, or carry the dialling code in front.
//
// Keyed on the DIALLING CODE, not on `isDefault`. This looked like a
// harmless detail and was a real lockout: `isDefault` means "key === 'ug'",
// so the moment a SECOND region was configured with Uganda's +256 -- which
// is exactly what happens if a short address gets attached to the wrong
// country, or a country is re-created under a different id -- every deployed
// Ugandan account's address changed from 769968158@ to 256769968158@ and
// the password that had always worked started reading "Incorrect phone
// number or password". Reported from a live subdomain.
//
// Tied to the founding region's dial code, ANY region configured for Uganda
// keeps producing the address every existing account already has, whatever
// its id is.
function regionUsesBareLocal(region) {
  const r = region || currentRegion();
  const founding = DEFAULT_REGION;
  return String(r.dialCode || '') === String(founding.dialCode || '');
}
function phoneToEmail(phone, region) {
  const r = region || currentRegion();
  const keepsZero = (Array.isArray(r.prefixes) && r.prefixes.filter(Boolean).length > 0 && r.prefixes.filter(Boolean).every(x => String(x).startsWith('0')));
  const local = localDigits(phone, r) || (keepsZero ? String(phone).replace(/\D/g, '') : String(phone).replace(/\D/g, '').replace(/^0+/, ''));
  return (regionUsesBareLocal(r) ? local : String(r.dialCode || '') + local) + '@snack-platform.com';
}
// STRICT on purpose — for Cameroon every real mobile number is 237 + exactly 9
// digits starting with 6, and each other region declares its own length and
// allowed leading digits in the admin panel. Rejects anything that doesn't
// reduce to exactly that, so a garbled/wrong-country number never reaches a
// payment provider.
// Request fields arrive as JSON, so a caller can send an object, an array or a number where a text is expected. String() would turn those into
// "[object Object]" or "123456" and the value would be treated as real input (a password of "[object Object]" was accepted at sign-up, an array
// passed the 6-digit PIN check). These accept only what a real client sends.
function textOf(v) { return typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''); }
function passwordOf(v) { return typeof v === 'string' ? v : ''; }
// A password pasted from WhatsApp or a note often carries a space, a line break or an invisible character at either end, and some
// keyboards add one after a suggestion. The exact text is always tried first; this gives the same text without those edges (and in
// the composed Unicode form) as a second try at login, so a correct password is not refused for something nobody can see.
const _pwEdge = /^[\s\u00a0\u200b-\u200d\u2060\ufeff]+|[\s\u00a0\u200b-\u200d\u2060\ufeff]+$/g;
function tidyPassword(p) { return String(p || '').replace(_pwEdge, ''); }   // what is stored when a password is created: no stray edge characters
function passwordRetries(p) {
  const out = []; const add = x => { if (x && x !== p && !out.includes(x)) out.push(x); };
  const t = p.replace(_pwEdge, ''); add(t); try { add(t.normalize('NFC')); add(p.normalize('NFC')); } catch (_) {}
  return out;
}
// Failed sign-ins are logged with WHY (never the password, and only the last three digits of the number), so the owner can tell a
// mistyped password from an unknown number from a blocked request: pm2 logs snack-server | grep "Login failed".
function logLoginFailure(reason, phone, extra) {
  console.warn(`Login failed (${reason}) number ***${String(phone || '').slice(-3)}${extra ? ' ' + extra : ''}`);
}
function cleanPhone(raw, region) {
  const r = region || currentRegion();
  // A number may be typed with spaces, dashes, dots, brackets and a leading +, but not with other text around it ("0770000001; drop" was
  // read as 0770000001): anything else is not a phone number.
  if (/[^0-9+\-\s().]/.test(String(raw == null ? '' : raw))) return null;
  const local = localDigits(raw, r);
  if (!local) return null;
  const prefixes = Array.isArray(r.prefixes) ? r.prefixes.filter(Boolean) : [];
  // No prefix list means the region has not narrowed it -- any number of the
  // right length passes. An empty list is deliberately permissive rather
  // than deliberately closed: a region saved without prefixes should still
  // be able to take deposits.
  if (prefixes.length && !prefixes.some(p => local.startsWith(p))) return null;
  return '+' + String(r.dialCode || '') + local;
}
// The two shapes a number may be typed in, spelled out for THIS region, so
// "use the format 6XXXXXXXX or +2376XXXXXXXX" is right in Cameroon and right
// everywhere else without a second sentence to maintain.
function phoneFormatHint(region) {
  const r = region || currentRegion();
  const len = Number(r.localLength) || 9;
  const lead = (Array.isArray(r.prefixes) && r.prefixes[0]) || '';
  const body = lead + 'X'.repeat(Math.max(0, len - lead.length));
  const keepsZero = (Array.isArray(r.prefixes) && r.prefixes.filter(Boolean).length > 0 && r.prefixes.filter(Boolean).every(x => String(x).startsWith('0')));
  return { local: keepsZero ? body : '0' + body, intl: '+' + String(r.dialCode || '') + body, name: r.name || '' };
}
function badPhoneMessage(region) {
  const h = phoneFormatHint(region);
  return `That number is not a valid Mobile Money number for ${h.name}. Use the format ${h.local} or ${h.intl}.`;
}
// Does a cleaned number look like a MOBILE line in this region -- i.e. does
// it start with one of the prefixes the admin listed? Used when picking the
// payer's number out of a free-text SMS field, where digits of every kind
// turn up.
function looksLikeRegionMobile(cleaned, region) {
  const r = region || currentRegion();
  if (!cleaned) return false;
  const prefixes = Array.isArray(r.prefixes) ? r.prefixes.filter(Boolean) : [];
  if (!prefixes.length) return true;
  return prefixes.some(p => cleaned.startsWith('+' + String(r.dialCode || '') + p));
}
// Which number a deposit should charge, and the loophole this closes.
//
// Both deposit routes used to read `cleanPhone(req.body.phone || <account
// phone>)`. That `||` means an EMPTY field is falsy, so a member who left the
// number blank did not get refused -- the deposit was quietly created against
// whatever number the account was registered with, the route answered success,
// and the app went on to poll a payment prompt nobody had asked for. Owner:
// "l tried to leave not putting number and clicked confirm deposit but it
// didn't reject it just continued to go to poll page."
//
// The distinction that matters: a field SENT but empty or malformed is a
// member who has not filled the form in, and must be told so. A field not sent
// at all is a caller that never had one to send, and the account's own number
// is a sound answer for it -- so that fallback stays, and only that.
//
// Returns { phone } or { error }.
function depositSenderPhone(body, accountPhone, keys) {
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(body || {}, k)) continue;
    const v = body[k];
    if (v === undefined || v === null) continue;
    const cleaned = cleanPhone(v);
    return cleaned ? { phone: cleaned }
                   : { error: 'Enter a valid Mobile Money number.' };
  }
  const fallback = cleanPhone(accountPhone || '');
  return fallback ? { phone: fallback }
                  : { error: 'Enter a valid Mobile Money number.' };
}
// Withdrawal ("Bind bank card") accounts for Cameroon: a mobile wallet, MTN or Orange (a phone number, +237, 9 digits) -- the two BankPay can pay out to (its Cameroon list: MTN CM0001,
// ORANGE CM0002). The admin can pay one by hand or send it through BankPay. Accounts saved under an older network name (Wave and the rest) stay in the database but cannot be chosen again.
const PAYOUT_ACCOUNT_TYPES = Object.freeze(Object.fromEntries((DEFAULT_REGION.wallets || ['MTN Money', 'Orange Money']).map(w => [w, 'wallet'])));
const NETWORK_NAMES = new Set(Object.keys(PAYOUT_ACCOUNT_TYPES));
const ALL_PAYOUT_NETWORKS = new Set([...NETWORK_NAMES, 'Wave', 'Moov Money', 'Afriland First Bank', 'Banque Atlantique', 'BICICI', 'Bridge Bank', 'Coris Bank', 'Ecobank', 'NSIA Banque', 'Orabank', 'Société Générale', 'Stanbic Bank', 'UBA', 'Versus Bank']);
const PAYOUT_CHOICE_MSG = 'Please choose a bank or wallet from the list.';
function isBankNetwork(network) { return PAYOUT_ACCOUNT_TYPES[String(network || '')] === 'bank'; }
const MAX_MONEY_AMOUNT = 999_999_999;
function finiteMoney(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
// Owner, 2026-09-28 (second round the same day, this time with two
// reference screenshots of the exact target shapes): referral codes are
// now one flat 8-character block with no dashes (e.g. "mrxwpqr3"); gift
// codes keep their existing 3-groups-of-4 dash shape (e.g.
// "5sr3-4ao5-zi3g") but lowercase now instead of uppercase. Both
// alphabets stay the unambiguous set (no i/l/o/0/1) -- just lowercased,
// not widened to include them -- because a code read off a screenshot
// must never require guessing between o and 0, the same requirement
// that has held across every previous format change; the reference
// screenshots (which happened to mix in a few 0s/o's, being generic
// examples rather than hand-picked for this) were read as a length/
// case/grouping style to copy, not a request to drop that guarantee.
//
// "make sure fixed character" -- every referral code generated from now
// on is EXACTLY 8 characters, full stop, never longer. The alphabet is
// wide enough on its own (31 characters ^ 8 places is ~852 billion) that
// the old escalate-past-collision fallback (5 -> 6 -> 7 characters) is
// no longer needed at all -- length is now a guarantee, not a starting
// point that can grow.
//
// /redeem already accepted dashes in its input regex before this round
// (`[A-Za-z0-9-]+`), and tolerates a member typing a gift code WITHOUT
// the dashes too -- see /redeem's own fallback below, now rewritten to
// match case-insensitively via codeLower regardless of which case a
// given code happens to be stored in (old uppercase ones and new
// lowercase ones alike).
const GIFTCODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
const GIFTCODE_GROUP_LEN = 4;
const GIFTCODE_GROUPS = 3;
const GIFTCODE_LENGTH = GIFTCODE_GROUP_LEN * GIFTCODE_GROUPS; // 12 meaningful characters, unchanged
// Gift codes are written in CAPITAL letters (owner: "make gift codes be capital letters"). The alphabet constant above stays lowercase because
// referral codes share it; matching a code when it is redeemed is case-insensitive (codeLower), so older lowercase codes still work.
const GIFTCODE_UPPER = GIFTCODE_CHARS.toUpperCase();
// TREASURE CODES (owner): 10 characters, capital letters and digits, no dashes, e.g. HPDABM8C5L. Every character comes from the operating
// system's secure random generator (crypto.randomInt, no modulo bias), so a code is 36^10 (about 3.6 x 10^15, 51 bits) -- not derivable from
// any other code and not guessable; /redeem also locks a member out after a few wrong keys. At rest a new code is never written in clear:
// it is looked up by its SHA-256 (`codeLower` holds the hash, so the unique index still guarantees one code, one document) and kept only as an
// AES-256-GCM copy (`codeEnc`) for the admin list. The key comes from TREASURE_CODE_KEY, else the admin key; if that ever changes the admin
// list cannot show OLD codes any more, but redeeming does not depend on it. Codes made before this rule (12 characters with dashes) still work.
const TREASURE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const TREASURE_CODE_LENGTH = 10;
const TC_KEY = crypto.createHash('sha256').update('snack-treasure-codes-v1|' + (process.env.TREASURE_CODE_KEY || process.env.ADMIN_KEY || 'snack-dev')).digest();
function tcHash(codeUpper) { return crypto.createHash('sha256').update('snack-tc|' + String(codeUpper)).digest('hex'); }
function tcEncrypt(code) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', TC_KEY, iv);
  const enc = Buffer.concat([c.update(String(code), 'utf8'), c.final()]);
  return 'v1.' + [iv, c.getAuthTag(), enc].map(b => b.toString('base64url')).join('.');
}
function tcDecrypt(blob) {
  try {
    const [v, iv, tag, enc] = String(blob || '').split('.');
    if (v !== 'v1') return '';
    const d = crypto.createDecipheriv('aes-256-gcm', TC_KEY, Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
  } catch (_) { return ''; }
}
function genGiftCode() {
  let s = '';
  for (let i = 0; i < TREASURE_CODE_LENGTH; i++) s += TREASURE_ALPHABET[crypto.randomInt(TREASURE_ALPHABET.length)];
  return s;
}
// One flat block, no dashes -- the previous round's own reasoning for
// referral codes (spoken aloud more often than typed) still holds; a
// dash in a code someone is reading out over a phone call is one more
// thing to mishear ("dash" vs "hyphen" vs a pause). Owner: CAPITAL LETTERS ONLY, 5 characters, e.g. KQMZB, TRVAD (no digits): 26^5 = 11.9 million codes. A code typed in any case still finds its owner (referralCodeLower), and members who already
// have an older (longer, lowercase) code keep it: it still works as a link and as a typed code.
const REFERRAL_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const REFERRAL_LENGTH = 5;
function randFromAlphabet(alphabet, n) {
  let s = '';
  for (let i = 0; i < n; i++) s += alphabet[crypto.randomInt(alphabet.length)];
  return s;
}
function randCode(n = REFERRAL_LENGTH) { return randFromAlphabet(REFERRAL_CHARS, n); }
// Finds the owner of a referral code, ignoring case. Safe precisely because
// generateUniqueReferralCode() below refuses to issue two codes whose
// lowercase forms match -- so at most one user can ever answer to a given
// spelling, and matching case-insensitively cannot pick the wrong one.
// Codes are mixed case and only 4 characters now, so "Gy2f" typed as "gy2f"
// is a typo, not a different code; rejecting it would turn a real invite
// into "that referral code does not exist".
async function findUserByReferralCode(code) {
  const raw = String(code || '').trim();
  if (!raw) return null;
  const exact = await db.collection('users').where('referralCode', '==', raw).limit(1).get();
  if (!exact.empty) return exact.docs[0];
  const lower = raw.toLowerCase();
  const byLower = await db.collection('users').where('referralCodeLower', '==', lower).limit(1).get();
  return byLower.empty ? null : byLower.docs[0];
}
async function generateUniqueGiftCode() {
  return withLock('giftcode-gen', async () => {
    for (let attempt = 0; attempt < 30; attempt++) {
      const code = genGiftCode();
      const dup = await db.collection('promoCodes').where('codeLower', '==', tcHash(code)).limit(1).get();
      if (dup.empty) return code;
    }
    throw new Error('Could not generate a unique gift code');
  });
}
// Check-and-claim as one atomic step, under a process-local lock — this
// app runs as a single Node process, so that's a real guarantee.
async function generateUniqueReferralCode(userId) {
  return withLock('referral-code-gen', async () => {
    const tryClaim = async (code) => {
      const codeLower = code.toLowerCase();
      const [exact, byLower] = await Promise.all([
        db.collection('users').where('referralCode', '==', code).limit(1).get(),
        db.collection('users').where('referralCodeLower', '==', codeLower).limit(1).get(),
      ]);
      if (!exact.empty || !byLower.empty) return null;
      await db.collection('users').doc(userId).update({ referralCode: code, referralCodeLower: codeLower });
      return code;
    };
    // No length-escalation fallback: every new referral code is 5 characters, always. The space (31^5, about 28.6 million) is crowded only
    // after millions of members, so a few collisions are simply drawn again; 50 in a row would mean something is actually broken, and that
    // case throws rather than silently handing out a longer code.
    for (let attempt = 0; attempt < 50; attempt++) {
      const claimed = await tryClaim(randCode(REFERRAL_LENGTH));
      if (claimed) return claimed;
    }
    throw new Error('Could not generate a unique referral code');
  });
}
// Random, server-issued account number ("ID: 57356"). Owner: random ids, server-side, global, never repeated for any account.
//   - Drawn on the server only, by the operating system's secure random generator (crypto.randomInt), never from anything the phone sends.
//   - Five digits, 10000-99999 (no leading zero, like 57356). If the five-digit pool were ever (nearly) used up, the next ids are six digits
//     (100000-999999) instead of failing a sign-up.
//   - Never repeated: the id is CLAIMED first, as the _id of a document in `publicIds` (creating a document that already exists fails, so two
//     sign-ups at the same instant can never get the same number, even before the member's own record is written), and it must also not be held
//     by any existing member (accounts numbered before this rule, 00001 and up, keep their number). The database's unique index on
//     users.publicId is the last wall. A claimed number whose sign-up then fails is simply never used again.
// An id is a label that members read out to support, not a secret or a login: nothing authenticates with it.
const PUBLIC_ID_DIGITS = 5;
async function nextRandomPublicId() {
  return withLock('publicid-gen', async () => {
    const draw = wide => String(wide ? crypto.randomInt(100000, 1000000) : crypto.randomInt(10000, 100000));
    for (let i = 0; i < 120; i++) {
      const id = draw(i >= 60);
      const held = await db.collection('users').where('publicId', '==', id).limit(1).get();
      if (!held.empty) continue;
      const claimed = await db.collection('publicIds').doc(id).createIfAbsent({ createdAt: FieldValue.serverTimestamp() });
      if (claimed) return id;
    }
    throw new Error('Could not assign a public id');
  });
}
function stampRef(letter) {
  const d = eatNow();
  const pad = (n, l = 2) => String(n).padStart(l, '0');
  return letter + d.getUTCFullYear().toString().slice(2) + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate())
    + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + pad(crypto.randomInt(10000), 4);
}
async function uniqueRef(letter) {
  for (let i = 0; i < 10; i++) {
    const ref = stampRef(letter);
    const [inDep, inWit] = await Promise.all([
      db.collection('pendingDeposits').where('ref', '==', ref).limit(1).get(),
      db.collection('withdrawals').where('ref', '==', ref).limit(1).get(),
    ]);
    if (inDep.empty && inWit.empty) return ref;
  }
  return letter + Date.now() + crypto.randomInt(1000);
}
// The owner-chosen start of a payment reference: 1-12 letters/digits, starting with a letter. '' = not acceptable (the caller falls back to 'S').
function sanitizeRefPrefix(v) {
  const t = String(v == null ? '' : v).trim();
  return /^[A-Za-z][A-Za-z0-9]{0,11}$/.test(t) ? t : '';
}
async function mobileMoneyRefPrefix() {
  try { return sanitizeRefPrefix((await getSettings()).referencePrefix) || 'S'; } catch (_) { return 'S'; }
}
// DAILY SALARY tiers: a list of (target team total, reward per day) rows, kept in the settings (defaults above, edited in
// Admin > Settings > Daily Salary). Same row rules the old Task Center lists had: whole numbers, one row per target, a stable id.
const TASK_MAX_ROWS = 30, TASK_MAX_REFERRALS = 100000;
// Validates what the admin sends. Whole numbers only, one row per target, a stable id per row (new rows get one).
function sanitizeTaskRows(rows, kind, history) {
  const label = kind === 'salary' ? 'Reward tiers' : kind === 'deposit' ? 'Deposits' : 'Referrals';
  if (!Array.isArray(rows)) return { error: `${label}: send a list of tasks.` };
  if (rows.length > TASK_MAX_ROWS) return { error: `${label}: at most ${TASK_MAX_ROWS} tasks.` };
  const maxTarget = kind === 'count' ? TASK_MAX_REFERRALS : MAX_MONEY_AMOUNT;
  const out = [], targets = new Set();
  for (const r of rows) {
    const target = Number(r && r.target), reward = Number(r && r.reward);
    if (!Number.isInteger(target) || target < 1 || target > maxTarget) return { error: `${label}: every target must be a whole number from 1 to ${maxTarget}.` };
    if (!Number.isInteger(reward) || reward < 1 || reward > MAX_MONEY_AMOUNT) return { error: `${label}: every reward must be a whole number from 1 to ${MAX_MONEY_AMOUNT}.` };
    if (targets.has(target)) return { error: `${label}: two tasks have the same target (${target}).` };
    targets.add(target);
    out.push({ id: String((r && r.id) || ''), target, reward });
  }
  // Ids the admin's rows already carry are kept. A row with no usable id first gets back the id this target ever had
  // (`history`, target -> id), so deleting a task and typing it again can never turn it into a new, claimable one;
  // only a target that has never existed gets a fresh id.
  const used = new Set();
  for (const r of out) { if (/^[a-z0-9]{1,16}$/.test(r.id) && !used.has(r.id)) used.add(r.id); else r.id = ''; }
  for (const r of out) {
    if (r.id) continue;
    const old = history && history[String(r.target)];
    if (typeof old === 'string' && /^[a-z0-9]{1,16}$/.test(old) && !used.has(old)) r.id = old;
    else { do { r.id = 't' + crypto.randomBytes(4).toString('hex'); } while (used.has(r.id)); }
    used.add(r.id);
  }
  out.sort((x, y) => x.target - y.target);
  return { rows: out };
}
// What the app and the claim route read: the stored list, with anything malformed quietly left out.
function taskRows(rows, kind) {
  const ok = (Array.isArray(rows) ? rows : []).filter(r => r && typeof r.id === 'string' && Number(r.target) > 0 && Number(r.reward) > 0);
  const r = sanitizeTaskRows(ok, kind);
  return r.rows || [];
}
// The WHOLE team (L1+L2+L3): how many members sit at each level and what they have deposited --
// powers Team's level cards and "Team deposits". The counts are read live from the same
// `referredBy` links the member lists use, so a card can never disagree with its list (the
// stored teamL1/L2/L3Count counters drift after a crash window or an admin re-attach).
async function wholeTeamStats(userId) {
  let parentIds = [userId];
  let deposits = 0, purchases = 0;
  const counts = [0, 0, 0];
  const levelDeposits = [0, 0, 0], levelPurchases = [0, 0, 0];
  const seen = new Set([userId]);
  for (let level = 0; level < 3; level++) {
    if (!parentIds.length) break;
    const snap = await db.collection('users').where('referredBy', 'in', parentIds).get();
    const nextIds = [];
    snap.forEach(d => {
      if (seen.has(d.id)) return; // a referral loop must never count anyone twice (or the member themself)
      seen.add(d.id);
      const v = d.data();
      nextIds.push(d.id);
      counts[level] += 1;
      if (v.status !== 'banned') {
        deposits += finiteMoney(v.totalDeposited); levelDeposits[level] += finiteMoney(v.totalDeposited);
        purchases += finiteMoney(v.totalInvested); levelPurchases[level] += finiteMoney(v.totalInvested);   // what the member BOUGHT (products), not what they recharged
      }
    });
    parentIds = nextIds;
  }
  return { deposits, purchases, counts, levelDeposits, levelPurchases };
}
async function wholeTeamDeposits(userId) { return (await wholeTeamStats(userId)).deposits; }

// ── PER-KEY MUTEX ──
// M0 has NO real transactions: two parallel requests can both read the same
// balance and both write it. Every debit/credit path serialises through
// this so a single Node instance gives real mutual exclusion per key.
const _lockTails = new Map();
function withLock(key, fn) {
  const prev = _lockTails.get(key) || Promise.resolve();
  const run  = prev.then(() => fn(), () => fn());
  const tail = run.then(() => {}, () => {});
  _lockTails.set(key, tail);
  tail.finally(() => { if (_lockTails.get(key) === tail) _lockTails.delete(key); });
  return run;
}
const _userBeingDeleted = new Set();
// Locks TWO keys for one operation, always acquiring them in the same
// deterministic (sorted) order regardless of call-site argument order --
// required so two operations that both need keyA+keyB can never deadlock
// by acquiring them in opposite orders (withLock's promise-chain "lock" has
// no timeout/detection, so an actual opposite-order acquisition would hang
// forever, not just contend). Only introduce this pattern where a single
// withLock(key) genuinely isn't enough — see /admin/user/attach-referrer's
// own comment for why it needs both users' keys.
function withLock2(keyA, keyB, fn) {
  if (keyA === keyB) return withLock(keyA, fn); // same key twice would deadlock (waits on its own tail)
  const [first, second] = [keyA, keyB].sort();
  return withLock(first, () => withLock(second, fn));
}

// Verifies the caller's login token ONCE per request and remembers the answer
// on the request object (the region middleware needs the member's uid before
// any handler runs, and every handler then asks again).
//
// Our own tokens: the app sends the random token it was given at login; the
// server looks up its SHA-256 in `memberSessions` (see session-policy.js). A
// token that is unknown, revoked, idle too long or past 8 hours is a plain
// 401. If the session store itself cannot be read, that says nothing about the
// member, so the request is flagged and answered 503 AUTH_UNAVAILABLE (see the
// response hook above) -- the app reads that as "try again", never "you are
// logged out".
async function _decodeAuth(req) {
  if (req && '_authDecoded' in req) return req._authDecoded;
  const header = (req && req.headers.authorization) || '';
  let decoded = null;
  if (header.startsWith('Bearer ')) {
    try { decoded = await sessionPolicy.checkMemberSession(db, header.slice(7), req.path === '/auth/session/activity'); }
    catch (e) {
      console.error('Session check failed:', e.message);
      decoded = null;
      if (req) req._authTransient = true;
    }
  }
  if (req) { try { req._authDecoded = decoded; } catch (_) {} }
  return decoded;
}
async function verifyAuth(req) {
  const decoded = await _decodeAuth(req);
  return decoded ? decoded.uid : null;
}
// `phone` is the phone number the account was created with (kept on the
// session), so /register and /account/create-profile never trust a phone the
// caller types in.
// For the routes that move money: the session is read from the database again (never from the 30-second memory copy), so a session that was ended, expired or went idle a moment ago
// cannot start a recharge, an order or a withdrawal.
async function verifyAuthFresh(req) {
  const header = (req && req.headers.authorization) || '';
  if (!header.startsWith('Bearer ')) return null;
  try { const d = await sessionPolicy.checkMemberSession(db, header.slice(7), false, Date.now()); return d ? d.uid : null; }
  catch (e) { console.error('Session check failed:', e.message); if (req) req._authTransient = true; return null; }
}
async function verifyAuthWithEmail(req) {
  const decoded = await _decodeAuth(req);
  return decoded ? { uid: decoded.uid, phone: cleanPhone(decoded.phone || '') || null, key: decoded.key } : null;
}
function paymentAmount(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return NaN;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : NaN;
}
// Compares SHA-256 digests, so the time taken never depends on how long the two values are or where they first differ.
function safeEqual(a, b) {
  const da = crypto.createHash('sha256').update(String(a || '')).digest();
  const db2 = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(da, db2) && String(a || '').length > 0 && String(b || '').length > 0;
}
// Accepts EITHER a resolved staff session (req.adminUser, attached by the
// '/admin/' middleware below) OR the owner's raw ADMIN_KEY — every existing
// `if (!verifyAdmin(req))` call site keeps working unchanged while
// multi-admin accounts sit on top of it.
function verifyAdmin(req) {
  if (req.adminUser) return true;
  // With the admin 6-digit code switched on (ADMIN_TOTP_SECRET) the raw key must NOT open admin routes by itself, or the second factor would
  // be pointless: only a session that /admin/check-key issued after the code was checked counts. (The key is never accepted in a request body.)
  if (!ADMIN_KEY || ADMIN_TOTP_SECRET) return false;
  const header = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return !!header && safeEqual(header, ADMIN_KEY);
}
// Owner-only actions (staff management, rates, products, gift codes, wallet
// credit/debit/ban/delete) must never be reachable with a staff login.
function verifyOwner(req) {
  if (!verifyAdmin(req)) return false;
  return !req.adminUser || req.adminUser.role === 'owner';
}
// Push notifications for admin — deposit/withdrawal alerts. Tokens are keyed
// by the token string itself (doc id == token) so re-registering the same
// device is a natural upsert and never creates duplicate rows.
//
// ── DATA-ONLY ON PURPOSE ──
// These used to carry a `notification` block. The Firebase web SDK shows any
// message that has one by itself when the page is in the background, and the
// admin service worker's own onBackgroundMessage ALSO showed one, so a single
// event produced two notifications on the same phone. (That was blamed on two
// registered tokens, which can also happen, but this alone doubled every
// alert.) The title and body now travel in `data`, and the service worker is
// the only thing that displays them -- which is also what lets it attach an
// Approve button and a per-event `tag` so a repeat replaces rather than stacks.
// `Urgency: high` asks the push service to deliver at once even when the phone
// is idle, and the TTL drops an alert nobody saw within two hours.
//
// Messages go out one per device (sendEach), not as one shared multicast,
// because an owner device's copy of a withdrawal alert carries that device's
// own quick-approve secret (see /admin/withdraw/quick-approve).
const ADMIN_PUSH_HEADERS = { Urgency: 'high', TTL: '7200' };
// How long an Approve button on an alert that was delivered before the device's
// push token rotated keeps working (the secret is tied to the retired token).
const PUSH_RETIRED_GRACE_MS = 48 * 60 * 60 * 1000;
function pushRetiredExpired(t) { return !!t.retiredAt && Date.now() - tsMillis(t.retiredAt) > PUSH_RETIRED_GRACE_MS; }
// A Firebase sending error in words the owner can act on.
function pushErrorText(err) {
  const code = String((err && err.code) || ''), msg = String((err && err.message) || '');
  if (code === 'messaging/mismatched-credential' || /SenderId mismatch/i.test(msg))
    return 'The push key on the server belongs to a different Firebase project than the admin panel (' + PUSH_PROJECT + '). Copy the key from the ' + PUSH_PROJECT + ' project.';
  if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token')
    return 'This device\'s registration has expired. Switch Notify off, then on again.';
  if (code === 'messaging/third-party-auth-error')
    return 'Google refused the alert for this browser (web push key problem). Switch Notify off, then on again.';
  if (code === 'app/invalid-credential' || /invalid_grant|invalid JWT|Invalid JWT/i.test(msg))
    return 'Google rejected the push key on the server (it was deleted or is wrong). Make a new key in the ' + PUSH_PROJECT + ' Firebase project and set FIREBASE_SERVICE_ACCOUNT again.';
  return (code ? code + ': ' : '') + (msg || 'unknown error');
}
async function sendAdminPush(title, body, data = {}, opts = {}) {
  if (typeof pushAdminReady !== 'undefined' && !pushAdminReady) return; // admin push needs its own setup (see the FIREBASE note near the top)
  try {
    const all = await db.collection('adminPushTokens').get();
    if (all.empty) return;
    // A token the browser replaced is "retired", not deleted: alerts already on
    // the phone keep working for a while (see PUSH_RETIRED_GRACE_MS) but nothing
    // new is sent to it, and it is purged once the grace is over.
    const snap = { docs: all.docs.filter(d => !d.data().retiredAt) };
    const purge = all.docs.filter(d => d.data().retiredAt && pushRetiredExpired(d.data()));
    if (purge.length) Promise.all(purge.map(d => db.collection('adminPushTokens').doc(d.id).delete().catch(() => {}))).catch(() => {});
    if (!snap.docs.length) return;
    const base = {};
    for (const [k, v] of Object.entries(data)) base[k] = String(v);
    base.title = String(title); base.body = String(body);
    const messages = snap.docs.map(d => {
      const t = d.data(), dd = Object.assign({}, base);
      // Only an owner device that has a secret is ever offered the button.
      // Staff devices get the same alert with no action at all.
      if (opts.quickApprove && t.role === 'owner' && t.quickApproveSecret) {
        dd.quickApprove = '1'; dd.pushToken = d.id; dd.secret = String(t.quickApproveSecret);
      }
      return { token: d.id, data: dd, webpush: { headers: ADMIN_PUSH_HEADERS } };
    });
    const stale = [];
    for (let i = 0; i < messages.length; i += 500) {
      const chunk = messages.slice(i, i + 500);
      const resp = await admin.messaging().sendEach(chunk);
      resp.responses.forEach((r, j) => {
        const code = r.success ? null : (r.error && r.error.code);
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token')
          stale.push(chunk[j].token);
        else if (code) console.warn('sendAdminPush: a device refused the alert:', pushErrorText(r.error));
      });
    }
    if (stale.length) await Promise.all(stale.map(t => db.collection('adminPushTokens').doc(t).delete().catch(() => {})));
  } catch (e) { console.warn('sendAdminPush failed (non-critical):', e.message); }
}
function scryptHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
// Non-blocking versions for everything a member waits on (log in, sign up, passwords, Trade Password): the
// hashing runs on the libuv thread pool, so one login no longer freezes every other request for ~50 ms.
// Same algorithm and parameters as the synchronous pair, so existing hashes verify unchanged.
const _scrypt = (password, salt) => new Promise((resolve, reject) => crypto.scrypt(String(password), salt, 64, (e, k) => e ? reject(e) : resolve(k)));
async function scryptHashAsync(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await _scrypt(password, salt)).toString('hex')}`;
}
async function scryptVerifyAsync(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const check = await _scrypt(password || '', salt);
  const a = Buffer.from(hash, 'hex');
  if (a.length !== check.length) return false;
  return crypto.timingSafeEqual(a, check);
}
function scryptVerify(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const check = crypto.scryptSync(String(password || ''), salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex'), b = Buffer.from(check, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
const _loginFails = new Map();
function loginLocked(key) {
  const f = _loginFails.get(key);
  return !!(f && f.lockedUntil && f.lockedUntil > Date.now());
}
function recordLoginFail(key) {
  const f = _loginFails.get(key) || { count: 0, lockedUntil: 0 };
  f.count++;
  if (f.count >= 5) { f.lockedUntil = Date.now() + 15 * 60 * 1000; f.count = 0; }
  f.ts = Date.now();
  _loginFails.set(key, f);
}
function clearLoginFails(key) { _loginFails.delete(key); }
function logAdminAction(req, action, meta) {
  db.collection('adminAuditLog').add({
    actor: req.adminUser?.username || 'owner-key', role: req.adminUser?.role || 'owner',
    action, meta: meta || {}, ip: req.ip || null, createdAt: FieldValue.serverTimestamp()
  }).catch(e => console.warn('audit log write failed:', e.message));
}

// ── MULTI-ADMIN ACCOUNTS + SESSIONS ──
// ADMIN_KEY stays the owner's own master credential, never handed to staff.
// Each other admin gets a username + scrypt-hashed password (adminUsers);
// logging in issues a random, short-lived session token (adminSessions)
// instead of resending a password on every request, so deactivating or
// resetting one account revokes only that person's access.
const ADMIN_SESSION_TTL_MS = sessionPolicy.MAX_MS; // 8h maximum, plus 2 hour idle expiry
// Used by /admin/login to run scryptVerify against SOMETHING even when the
// username doesn't exist, so that path costs the same as a real wrong-
// password attempt instead of returning near-instantly (timing side-channel).
const DUMMY_PASSWORD_HASH = scryptHash(crypto.randomBytes(24).toString('hex'));
async function createSession(username, role) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.collection('adminSessions').doc(token).set({
    username, role, createdAt: FieldValue.serverTimestamp(), lastActiveAt: new Date(),
    expiresAt: new Date(Date.now() + ADMIN_SESSION_TTL_MS)
  });
  return token;
}
async function resolveSession(token, touch = false) {
  if (!token) return null;
  const snap = await db.collection('adminSessions').doc(token).get();
  if (!snap.exists) return null;
  const s = snap.data();
  if (!sessionPolicy.validSession(s, Date.now(), sessionPolicy.ADMIN_IDLE_MS)) return null;
  if (touch && !(await db.collection('adminSessions').doc(token).updateIf({
    expiresAt: { $gt: new Date() }, lastActiveAt: { $gt: new Date(Date.now() - sessionPolicy.ADMIN_IDLE_MS) }
  }, { lastActiveAt: new Date() }))) return null;
  if (s.role !== 'owner') {
    const uSnap = await db.collection('adminUsers').doc(s.username).get();
    if (!uSnap.exists || uSnap.data().active === false) return null;
  }
  return { username: s.username, role: s.role };
}
async function invalidateSessionsFor(username) {
  const snap = await db.collection('adminSessions').where('username', '==', username).get();
  await Promise.all(snap.docs.map(d => d.ref.delete().catch(() => {})));
}

// ── DEPOSIT / WITHDRAWAL ABUSE GUARDS ──
const _depAttempts = new Map();       // userId -> [timestamps]
// Codex-caught real bug (2nd money-flow audit): this used to be a bare
// membership Set, added to once on any success and never re-scoped to a
// time window -- only cleared by sweepEphemeralState() once _depAttempts
// for that user goes fully empty (every attempt has aged out of the
// rolling 60s window). An active depositor who succeeds once and then
// keeps submitting at least one deposit attempt every <60s (completely
// normal usage for someone actively investing) never lets _depAttempts
// empty out, so this stayed set INDEFINITELY -- meaning the 5-rapid-
// attempts auto-ban was permanently bypassed for them, even for a much
// later, genuinely suspicious burst of failed attempts unrelated to that
// one old success. Storing the success TIMESTAMP instead lets the ban
// check verify the success actually falls within the SAME rolling window
// being evaluated -- matching this guard's own original intent ("this
// burst included a real success, don't ban for it") instead of "this
// user has EVER succeeded, don't ever ban them."
const _depAttemptsSucceededAt = new Map(); // userId -> last success timestamp
function recordDepositAttempt(userId) {
  const now = Date.now();
  const arr = (_depAttempts.get(userId) || []).filter(t => now - t < 60000);
  arr.push(now);
  _depAttempts.set(userId, arr);
  return arr.length;
}
function markDepositAttemptSucceeded(userId) { _depAttemptsSucceededAt.set(userId, Date.now()); }
function depositSucceededRecently(userId) {
  const at = _depAttemptsSucceededAt.get(userId);
  return !!at && (Date.now() - at < 60000);
}
// Lightweight, fire-and-forget log of a suspicious/rejected action -- feeds
// the owner-only "Suspicious activity" analytics (repeated insufficient-
// funds withdrawal attempts, gift/promo
// code guessing). This collection already existed (read by /admin/analytics/
// abuse and purged on account deletion) but nothing ever wrote to it --
// ported from the sibling Space8 project's own equivalent, which this
// analytics tab is being brought up to parity with. Deliberately NOT
// awaited at any call site: this is pure visibility, never on the critical
// path of the actual request, and a logging failure must never turn into a
// user-facing error.
function logSecurityEvent(userId, type, meta) {
  if (!userId) return;
  db.collection('securityEvents').add({ userId, type, meta: meta || null, createdAt: FieldValue.serverTimestamp() })
    .catch(e => console.error('logSecurityEvent error:', e.message));
}
function ipKey(ip) {
  ip = String(ip || '').split('%')[0].toLowerCase();
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (m) return m[1];
  if (!ip.includes(':')) return ip;
  const [h, t] = ip.split('::'), a = h ? h.split(':') : [], b = t ? t.split(':') : [];
  const g = ip.includes('::') ? a.concat(Array(Math.max(0, 8 - a.length - b.length)).fill('0'), b) : a;
  return g.slice(0, 4).map(x => parseInt(x || '0', 16).toString(16)).join(':') + '::/64';
}
// ── MULTI-ACCOUNT GUARD ──
// One person with several accounts (to earn the referral rewards of their own invitations) is stopped without touching any money: a member is FLAGGED
// (users.referralBlocked) when (1) another member has used the same IP address, (2) they tried to save a withdrawal number another member already
// has (the save is refused, that is the signal), or (3) the scan finds one withdrawal number on two accounts. A flagged member earns no level 1-3
// reward, their own first purchase pays their upline nothing, they get and cannot claim a team reward. The owner can allow a member
// (users.referralBlockOverride) from Admin > Referrals. Existing members are covered too: their IP is recorded the first time they open the app after
// this update, and the scan (at start-up, every 6 hours, and on the admin button) reads the saved/used withdrawal numbers already on file.
function referralBlockedOf(u, sett) {
  return !!u && u.referralBlocked === true && u.referralBlockOverride !== true && (!sett || sett.referralAntiAbuse !== false);
}
async function flagReferralBlock(userIds, reason, meta) {
  let n = 0;
  for (const uid of [...new Set((userIds || []).map(String))].filter(Boolean)) {
    try {
      const ref = db.collection('users').doc(uid), snap = await ref.get();
      if (!snap.exists) continue;
      const u = snap.data();
      if (u.referralBlockOverride === true || u.referralBlocked === true) continue;
      await ref.update({ referralBlocked: true, referralBlockReason: reason, referralBlockedAt: FieldValue.serverTimestamp() });
      logSecurityEvent(uid, 'referral_blocked', Object.assign({ reason }, meta || {}));
      n++;
    } catch (e) { console.error('flagReferralBlock error:', e.message); }
  }
  return n;
}
const _ipNoted = new Map();
function noteMemberIp(uid, rawIp, force) {
  const ip = ipKey(rawIp);
  if (!uid || !ip || /^127\./.test(ip) || ip === '0:0:0:0::/64') return;       // this machine itself (a direct local call), never a member's network
  const prev = _ipNoted.get(uid);
  if (!force && prev && prev.ip === ip && Date.now() - prev.t < 6 * 3600 * 1000) return;   // already written for this address a moment ago
  if (_ipNoted.size > 100000) _ipNoted.clear();
  _ipNoted.set(uid, { ip, t: Date.now() });
  _noteMemberIpNow(uid, ip).catch(e => { _ipNoted.delete(uid); console.error('noteMemberIp error:', e.message); });
}
async function _noteMemberIpNow(uid, ip) {
  const id = 'ip_' + crypto.createHash('sha256').update(ip).digest('hex').slice(0, 24);
  await withLock('mip:' + id, async () => {
    const ref = db.collection('memberIps').doc(id), snap = await ref.get();
    const users = snap.exists && Array.isArray(snap.data().users) ? snap.data().users : [];
    // Already listed: when the address is shared, make sure THIS member is flagged (at sign-up their record did not exist yet, so the first pass could not flag them).
    if (users.includes(uid)) { if (users.length >= 2) await flagReferralBlock([uid], 'same_ip', { ip }); return; }
    const next = users.concat(uid).slice(-50);
    if (snap.exists) await ref.update({ users: next, count: next.length, updatedAt: FieldValue.serverTimestamp() });
    else await ref.set({ ip, users: next, count: next.length, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    if (next.length >= 2) await flagReferralBlock(next, 'same_ip', { ip });
  });
}
// The number a member pays FROM (a mobile-money deposit's `phone`, a manual order's `senderPhone`). Two accounts paying from the same number are the same person
// in practice, so both are flagged. Written the same way whatever the format (0771.., +256771.., 256 771 ..): digits only, then the last 9 (the national part).
// Wallet addresses and anything shorter than 7 digits are not phone numbers and are ignored.
function depositNumberKey(raw) {
  const v = String(raw == null ? '' : raw);
  if (/[a-z]/i.test(v)) return '';
  const d = v.replace(/\D/g, '');
  if (d.length < 7 || d.length > 15) return '';
  return d.length > 9 ? d.slice(-9) : d;
}
function noteDepositNumber(uid, raw) {
  const key = depositNumberKey(raw);
  if (!uid || !key) return;
  _noteDepositNumberNow(String(uid), key).catch(e => console.error('noteDepositNumber', e && e.message));
}
async function _noteDepositNumberNow(uid, key) {
  const id = 'dn_' + crypto.createHash('sha256').update(key).digest('hex').slice(0, 24);
  await withLock('mdn:' + id, async () => {
    const ref = db.collection('depositNumbers').doc(id), snap = await ref.get();
    const users = snap.exists && Array.isArray(snap.data().users) ? snap.data().users : [];
    if (users.includes(uid)) { if (users.length >= 2) await flagReferralBlock([uid], 'same_deposit_number', { last4: key.slice(-4) }); return; }
    const next = users.concat(uid).slice(-50);
    if (snap.exists) await ref.update({ users: next, count: next.length, updatedAt: FieldValue.serverTimestamp() });
    else await ref.set({ last4: key.slice(-4), users: next, count: next.length, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    if (next.length >= 2) await flagReferralBlock(next, 'same_deposit_number', { last4: key.slice(-4) });
  });
}
let _referralScanning = false;
async function scanReferralAbuse() {
  if (_referralScanning) return { busy: true, ipGroups: 0, numberGroups: 0, depositGroups: 0, flagged: 0 };
  _referralScanning = true;
  const out = { busy: false, ipGroups: 0, numberGroups: 0, depositGroups: 0, flagged: 0 };
  try {
    const ips = await db.collection('memberIps').limit(100000).get();
    for (const d of ips.docs) {
      const u = d.data().users;
      if (Array.isArray(u) && u.length >= 2) { out.ipGroups++; out.flagged += await flagReferralBlock(u, 'same_ip', { ip: d.data().ip }); }
    }
    const byNumber = new Map();
    for (const coll of ['bankAccounts', 'withdrawals']) {
      const snap = await db.collection(coll).limit(200000).get();
      for (const d of snap.docs) {
        const x = d.data(), num = String(x.phone || '').replace(/\s+/g, '').toLowerCase();
        if (!x.userId || num.length < 7) continue;
        let set = byNumber.get(num); if (!set) byNumber.set(num, set = new Set());
        set.add(String(x.userId));
      }
    }
    for (const [num, set] of byNumber) {
      if (set.size >= 2) { out.numberGroups++; out.flagged += await flagReferralBlock([...set], 'same_wallet', { last4: num.slice(-4) }); }
    }
    // Deposits: every recharge ever started (any status), by the number paid from.
    const byPayer = new Map();
    const deps = await db.collection('pendingDeposits').limit(300000).get();
    for (const d of deps.docs) {
      const x = d.data(), key = depositNumberKey(x.method === 'manual' ? (x.walletNumber || x.senderPhone) : (x.phone || x.senderPhone));
      if (!x.userId || !key) continue;
      let set = byPayer.get(key); if (!set) byPayer.set(key, set = new Set());
      set.add(String(x.userId));
    }
    for (const [key, set] of byPayer) {
      if (set.size >= 2) { out.depositGroups++; out.flagged += await flagReferralBlock([...set], 'same_deposit_number', { last4: key.slice(-4) }); }
    }
  } finally { _referralScanning = false; }
  return out;
}
async function markDepositFailed(depRef, userId, reason, via) {
  return await _markDepositFailedNow(depRef, userId, reason, via);
}
async function _markDepositFailedNow(depRef, userId, reason, via) {
  // subagent-audit-caught HIGH bug: this used to overwrite status:'failed'
  // unconditionally, with no check that the deposit hadn't already been
  // credited by a DIFFERENT in-flight check (the client poll, the webhook,
  // and the reconciler can each run at once, and an admin can credit by
  // hand a moment after a rejection). If one path already credited the deposit
  // (status:'matched') right before a second, stale FAILED verdict from
  // another path landed here, this would silently flip it back to
  // 'failed' -- the recharge then reads "Failed" forever
  // (its own guard short-circuits once status is 'failed', never
  // rechecking), and an admin who trusts that and clicks force-credit
  // would credit the wallet a SECOND time (force-credit's only guard,
  // depositFullyCredited(), is false once status says 'failed', not
  // 'matched'). Locked + re-checked the same way creditDeposit() claims
  // before crediting, so whichever of "credited" vs "failed" lands first
  // wins permanently and the other is a clean no-op.
  let alreadyCredited = false;
  await withLock('dep:' + depRef.id, async () => {
    const fresh = await depRef.get();
    if (fresh.exists && (depositFullyCredited(fresh.data()) || (fresh.data().status === 'matched' && fresh.data().walletCredited === true))) { alreadyCredited = true; return; }
    // `failedVia` says WHICH path closed it (and the provider's own word), so a recharge that failed here but succeeded at the provider can be traced.
    await depRef.update({ status: 'failed', failureReason: reason, failedVia: String(via || '').slice(0, 160), failedAtMs: Date.now() }).catch(() => {});
    // Codex-caught real bug (2nd money-flow audit): this ledger-row update
    // used to run AFTER the dep:<id> lock above was released -- a
    // concurrent creditDeposit() call (a LATER poll/webhook/reconciler tick
    // reporting the SAME deposit as genuinely succeeded, which mobile-money
    // providers really can do after an initial timeout/expiry, per this
    // function's own comment above) could acquire the lock in that gap,
    // flip status back to 'matched', credit the wallet, and write the
    // ledger row to Success -- only for THIS call's now-stale "Failed"
    // ledger update to land on top of it moments later, permanently
    // mislabeling a successfully-credited deposit as failed/zeroed even
    // though the wallet was correctly paid. Moved inside the SAME dep:
    // lock as the status flip so the two can never straddle a concurrent
    // credit landing in between.
    //
    // Flip the ledger row created up front (see /deposit/manual/submit) from
    // "Processing" to "Failed" too, same as creditDeposit() does for a
    // successful match -- otherwise a failed deposit is stuck showing
    // "Processing" in Records forever. Also zero the row's `amount` --
    // subagent-audit-caught real bug: /admin/integrity's walletBalance check
    // sums EVERY transaction row's raw amount regardless of status, and
    // computeRealTotals's totalDeposited sum only filters by `type`, not
    // status -- so a failed deposit's nonzero amount permanently inflated
    // both, exactly the false-positive-that-writes-real-corruption class
    // Round 53 already fixed once for declined withdrawals
    // (finalizeWithdrawalTransactionRecord zeroes its row's amount the same
    // way, only once the outcome is final). "Recalculate totals"/"Repair
    // ledger" would otherwise bake this inflated totalDeposited into the
    // user's real document.
    try {
      const txSnap = await db.collection('transactions').where('depositId', '==', depRef.id).limit(5).get();
      await Promise.all(txSnap.docs.map(txDoc => {
        if (txDoc.data().status === 'failed') return null;   // a repeated FAILED verdict must not rewrite "Failed (UGX 30,000)" as "Failed (UGX 0)"
        const amt = Math.abs(Number(txDoc.data().amount) || 0);
        return txDoc.ref.update({ status: 'failed', description: `Deposit: Failed (${fmtMoney(amt)})`, amount: 0 });
      }));
    } catch (e) { console.warn('markDepositFailed: could not update ledger row:', e.message); }
  });
  if (alreadyCredited) {
    console.warn(`markDepositFailed: dep=${depRef.id} was already credited by another path -- ignoring this stale FAILED verdict.`);
    // Own test-caught follow-on bug: callers used to report "Failed" to the
    // member/reconciler regardless of what actually happened here -- a
    // stale FAILED verdict that lost this exact race would otherwise show
    // "Deposit failed" to someone whose money genuinely landed, via the
    // OTHER path, moments earlier. Returning false lets every call site
    // report the real outcome instead.
    return false;
  }
  return true;
}

// ── DAILY CASHBACK EVERY 24 HOURS (settle-on-read + a 0.5s background sweep) ──
// Owner: "make daily profit credit 24hrs". Each product pays expectedReturn / cycle days, one payment every 24 hours after its purchase
// (the first one 24 hours after it), using cumulative-target allocation
// (round(expectedReturn * paymentsDue / total)) so the payments always add up to EXACTLY expectedReturn on the last one, for any ratio.
// A product that is behind (a restart, a deploy) is caught up one payment at a time, each under its own token `<investmentId>:<k>`.
// The sweep looks at each product's own next payment time (`nextPayoutAt`).
const _creditingPayouts = new Set();
// Maturity payouts run from the reconciler, outside any request, so they
// have no region of their own -- and the description they stamp on the
// transaction carries a money amount. Run in the OWNER's region so the
// figure is labelled in the currency that member actually holds.
async function settleInvestmentIfDue(doc) {
  // One day is paid per pass, so a crash-and-retry always pays the SAME day under the same token (a retry that came after another
  // midnight used to pay for two days under a new token while the first day's credit was already in the wallet). A member who is
  // several days behind (a restart, a deploy) is caught up by repeating the pass right here.
  let paidAny = false;
  for (let i = 0; i < 800; i++) {   // up to 30 days of hourly steps in one go
    if (!(await _settleDueInvestmentNow(doc))) break;
    paidAny = true;
    const fresh = await doc.ref.get();
    if (!fresh.exists || fresh.data().status !== 'active') break;
    doc = fresh;
  }
  return paidAny;
}
async function _settleDueInvestmentNow(doc) {
  const inv = doc.data();
  if (inv.status !== 'active') return false;
  if ((await getSettings()).earningsHourly !== false) return _settleHourStep(doc);
  const total = Number(inv.payoutsTotal) || 0;
  const made  = Number(inv.payoutsMade) || 0;
  if (!total || made >= total) return false;
  const createdMs = tsMillis(inv.createdAt) || Date.now();
  const dueCount = payoutsDueCount(createdMs, Date.now(), total) - made;
  if (dueCount <= 0) {
    // Nothing is due, yet the sweep's hint says it is (a purchase a few milliseconds either side of the due instant, or a row
    // with no hint): put the hint at the real due time, or this product is re-read every 0.5 s until then.
    if (tsMillis(inv.createdAt) && !(tsMillis(inv.nextPayoutAt) > Date.now())) {
      doc.ref.update({ nextPayoutAt: new Date(payoutDueAtMs(createdMs, made + 1)) }).catch(() => {});
    }
    return false;
  }
  if (_creditingPayouts.has(doc.id)) return false;
  _creditingPayouts.add(doc.id);
  let paid = false;
  try {
    await withLock('payout:' + doc.id, async () => {
      const fresh = await doc.ref.get();
      if (!fresh.exists || fresh.data().status !== 'active') return;
      const f = fresh.data();
      // subagent-audit-caught HIGH bug: banning a member used to have zero
      // effect on their existing investments -- this reconciler runs every
      // second platform-wide and kept crediting earnings into a
      // banned account's wallet for the rest of the investment's cycle
      // regardless, defeating the entire point of a ban (every money-
      // moving/data-reading endpoint checks banned status; this background
      // engine never did). Skip the WHOLE settlement (never advance
      // payoutsMade) while banned -- since this function already "catches
      // up" any missed days from real elapsed time vs. payoutsMade rather
      // than a per-day cron, simply skipping here means it resumes and
      // catches up naturally the moment the account is unbanned, no
      // special-case resume logic needed.
      const uSnap = await db.collection('users').doc(f.userId).get();
      if (!uSnap.exists || uSnap.data().status === 'banned') {
        // Look again in 10 minutes rather than on every 0.5 s tick (the full pass every 5 minutes still sees it).
        await doc.ref.update({ nextPayoutAt: new Date(Date.now() + 10 * 60 * 1000) }).catch(() => {});
        return;
      }
      const fMade = Number(f.payoutsMade) || 0;
      const fTotal = Number(f.payoutsTotal) || 0;
      const fDue = payoutsDueCount(tsMillis(f.createdAt) || Date.now(), Date.now(), fTotal) - fMade;
      if (fDue <= 0) return;
      const newMade = fMade + 1;
      const willComplete = newMade >= fTotal;
      const fExpected = Number(f.expectedReturn) || 0;
      const fPaidOut = Number(f.paidOut) || 0;
      // Maturity mode (Admin > Settings "Credit earnings every hour" switched off): a daily step only RECORDS the day (payoutsMade moves on, and the day's share counts
      // as "locked earnings" in the app); NOTHING reaches the wallet until the last day, when everything still unpaid is credited at once. fPaidOut is whatever
      // was already paid (hourly, or by an older version day by day), so a product is topped up to its full return and never paid twice. (amount can also be 0 for
      // a tiny payout: the day still counts, the cursor moves on below without a credit.) The default, hourly mode, runs in _settleHourStep() instead.
      const amount = willComplete ? Math.max(0, fExpected - fPaidOut) : 0;
      // Credit first with a deterministic per-investment payout token in the
      // same atomic user-document update. If the process stops after the
      // wallet write but before the investment cursor advances, the active
      // investment is retried and this token prevents a second credit. The
      // reverse order can permanently lose a maturity payout: the investment
      // becomes `matured` before the wallet write, so the active-only sweep
      // never sees it after a crash.
      const payoutKey = `${doc.id}:${newMade}`;
      let payoutBlocked = false;
      await withLock('bal:' + f.userId, async () => {
        if (amount > 0) {
          const userRef = db.collection('users').doc(f.userId);
          const applied = await userRef.updateIf(
            { creditedPayoutKeys: { $ne: payoutKey }, status: { $ne: 'banned' } },
            {
              walletBalance: FieldValue.increment(amount), totalEarned: FieldValue.increment(amount),
              creditedPayoutKeys: FieldValue.arrayUnion(payoutKey)
            }
          );
          if (!applied) {
            const check = await userRef.get();
            if (!check.exists) throw new Error(`Maturity payout ${payoutKey} could not be verified -- user ${f.userId} is missing.`);
            if (!(check.data().creditedPayoutKeys || []).includes(payoutKey)) {
              if (check.data().status === 'banned') { payoutBlocked = true; return; }
              throw new Error(`Maturity payout ${payoutKey} could not be verified.`);
            }
          }
          const { date, time } = nowStr();
          await db.collection('transactions').doc(`cashback:${payoutKey}`).createIfAbsent({
            userId: f.userId, statementId: newStatementId(), type: 'cashback', description: `${f.tierLabel} earnings`,
            amount, status: 'success', date, time, investmentId: doc.id, createdAt: FieldValue.serverTimestamp()
          });
        }
        // Keep this inside bal:<userId> too: recountAllTotals() re-reads its
        // source ledger while holding that same lock, so it cannot snapshot
        // between the wallet increment and this deterministic transaction row.
        // Advancing the cursor comes only after both are durable.
        const createdMs = tsMillis(f.createdAt);
        await doc.ref.update({
          payoutsMade: newMade, paidOut: FieldValue.increment(amount),
          status: willComplete ? 'matured' : 'active',
          nextPayoutAt: willComplete || !createdMs ? null : new Date(payoutDueAtMs(createdMs, newMade + 1)),
        });
      });
      if (payoutBlocked) return;
      paid = true;
    });
    return paid;
  } finally { _creditingPayouts.delete(doc.id); }
}

// HOURLY crediting: ONE hour step per call (so a crash and retry pays the SAME hour under the same token `<investmentId>:h<j>`; a member who is behind is caught up by
// the loop in settleInvestmentIfDue). Step j pays the cumulative share due by then minus what was already paid (cumulative rounding: the steps add up to the exact
// return, and the last one tops up whatever is left, so a product that was paid by an older rule is never paid twice). The ledger keeps ONE row per product per day
// (`cashback:<id>:d<n>`) that grows through the day, each hour added once (its token is kept in the row), so the statement is not flooded by 24 rows a day.
async function _settleHourStep(doc) {
  const inv = doc.data();
  if (inv.status !== 'active') return false;
  const total = Number(inv.payoutsTotal) || 0, H = total * 24;
  const createdMs = tsMillis(inv.createdAt);
  if (!total || !createdMs) return false;
  const hMade0 = hoursMadeOf(inv, H);
  if (hoursDueCount(createdMs, Date.now(), H) - hMade0 <= 0) {
    // Nothing is due: put the hint at the real next step (a stale hint, e.g. from the midnight schedule, would be re-read on every sweep or wait for the 5-minute full pass).
    if (hMade0 < H && tsMillis(inv.nextPayoutAt) !== hourDueAtMs(createdMs, hMade0 + 1)) doc.ref.update({ nextPayoutAt: new Date(hourDueAtMs(createdMs, hMade0 + 1)) }).catch(() => {});
    return false;
  }
  if (_creditingPayouts.has(doc.id)) return false;
  _creditingPayouts.add(doc.id);
  let paid = false;
  try {
    await withLock('payout:' + doc.id, async () => {
      const fresh = await doc.ref.get();
      if (!fresh.exists || fresh.data().status !== 'active') return;
      const f = fresh.data();
      // A banned member is paid nothing and the cursor does not move; the product resumes (and catches up from real elapsed time) the moment the ban is lifted.
      const uSnap = await db.collection('users').doc(f.userId).get();
      if (!uSnap.exists || uSnap.data().status === 'banned') {
        await doc.ref.update({ nextPayoutAt: new Date(Date.now() + 10 * 60 * 1000) }).catch(() => {});
        return;
      }
      const fHMade = hoursMadeOf(f, H);
      if (hoursDueCount(createdMs, Date.now(), H) - fHMade <= 0) return;
      const j = fHMade + 1, willComplete = j >= H;
      const fExpected = Number(f.expectedReturn) || 0, fPaidOut = Number(f.paidOut) || 0;
      const cum = willComplete ? fExpected : Math.round(fExpected * j / H);
      const amount = Math.max(0, cum - fPaidOut);
      const payoutKey = `${doc.id}:h${j}`;
      const txRef = db.collection('transactions').doc(`cashback:${doc.id}:d${Math.floor((j - 1) / 24)}`);
      let payoutBlocked = false;
      await withLock('bal:' + f.userId, async () => {
        if (amount > 0) {
          const userRef = db.collection('users').doc(f.userId);
          const applied = await userRef.updateIf(
            { creditedPayoutKeys: { $ne: payoutKey }, status: { $ne: 'banned' } },
            { walletBalance: FieldValue.increment(amount), totalEarned: FieldValue.increment(amount), creditedPayoutKeys: FieldValue.arrayUnion(payoutKey) }
          );
          if (!applied) {
            const check = await userRef.get();
            if (!check.exists) throw new Error(`Hourly payout ${payoutKey} could not be verified -- user ${f.userId} is missing.`);
            if (!(check.data().creditedPayoutKeys || []).includes(payoutKey)) {
              if (check.data().status === 'banned') { payoutBlocked = true; return; }
              throw new Error(`Hourly payout ${payoutKey} could not be verified.`);
            }
          }
          const { date, time } = nowStr();
          const made = await txRef.createIfAbsent({
            userId: f.userId, statementId: newStatementId(), type: 'cashback', description: `${f.tierLabel} earnings`,
            amount, status: 'success', date, time, investmentId: doc.id, hourTokens: [payoutKey], createdAt: FieldValue.serverTimestamp()
          });
          if (!made) await txRef.updateIf({ hourTokens: { $ne: payoutKey } }, { amount: FieldValue.increment(amount), hourTokens: FieldValue.arrayUnion(payoutKey) });
        }
        // The cursor moves on only after the credit and its ledger line are durable (still inside bal:<userId>, like recountAllTotals() expects).
        await doc.ref.update({
          hoursMade: j, payoutsMade: Math.min(total, Math.floor(j / 24)), paidOut: FieldValue.increment(amount),
          status: willComplete ? 'matured' : 'active',
          nextPayoutAt: willComplete ? null : new Date(hourDueAtMs(createdMs, j + 1)),
        });
      });
      if (payoutBlocked) return;
      // The cursor is past this hour, so its once-only token is no longer needed: drop it, or a member's document would gather 24 tokens a day per product.
      if (amount > 0) db.collection('users').doc(f.userId).update({ creditedPayoutKeys: FieldValue.arrayRemove(payoutKey) }).catch(() => {});
      paid = true;
    });
    return paid;
  } finally { _creditingPayouts.delete(doc.id); }
}

// ── REFERRAL COMMISSION (L1/L2/L3, every product purchase; first only when the admin switch is off) ──
// A member's referrers are paid on EVERY product that member buys (Admin > Settings > "Rewards on every purchase"; off = only the FIRST product (a deposit pays nothing any more, and a product the admin
// gives is not a purchase). The reward is a percentage of that product's price. Rewards that were already earned on a first deposit before
// this rule changed (commissionBasis 'deposit', still pending) are still paid by the same code, so nobody loses what they had earned.
// Each wallet credit and its idempotency token are written atomically;
// ledger and source markers are repaired on retry without paying twice.
// Returns whether this call actually paid a NEW level (false for a no-op
// re-check, e.g. everything already paid, buyer/level ineligible, or no
// referrer at all) -- callers that report "commission credited" to an
// admin/owner should use this instead of assuming a qualifying investment
// existing means money moved.
// Same reasoning as settleInvestmentIfDue(): the reconciler pays these with
// no region in force. Referral teams never cross regions (see the
// BAD_REFERRAL_REGION check in completeRegistrationCore), so the buyer's
// region is every payee's region too.
async function creditReferralCommission(investmentId, buyerId, amount) {
  return _payReferralCommissionNow(investmentId, buyerId, amount);
}
async function creditDepositReferralCommission(depositId, buyerId) {
  return _payReferralCommissionNow(depositId, buyerId, 0, 'deposit');
}
async function _payReferralCommissionNow(investmentId, buyerId, amount, basis = 'investment') {
  const isDeposit = basis === 'deposit';
  // Keep commission linkage separate from the depositor's own ledger row.
  // Deposit status repair queries depositId and must never rewrite rewards.
  const sourceField = isDeposit ? 'referralDepositId' : 'investmentId';
  const eventKey = (isDeposit ? 'deposit:' : '') + investmentId;
  return withLock('comm:' + eventKey, async () => {
    let paidAny = false;
    const invRef = db.collection(isDeposit ? 'pendingDeposits' : 'investments').doc(investmentId);
    const invSnap = await invRef.get();
    if (!invSnap.exists) return paidAny;
    const source = invSnap.data();
    if (isDeposit) {
      // Only new deposit-based events participate. Historic deposits are not
      // retroactively paid, and provider success alone is not a wallet credit.
      if (source.commissionBasis !== 'deposit' || !source.walletCredited || !depositFullyCredited(source)) return false;
      amount = finiteMoney(source.amount);
    } else if (source.commissionBasis === 'deposit' || (source.isFirstInvestment !== true && source.commissionEvery !== true)) {
      await invRef.update({ commissionPending: false }); return paidAny;
    }
    const paidLevels = invSnap.data().commissionPaidLevels || [];

    const sett = await getSettings();
    const buyerSnap = await db.collection('users').doc(buyerId).get();
    if (!buyerSnap.exists) { await invRef.update({ commissionPending: false }); return paidAny; }
    if (isDeposit && buyerSnap.data().firstReferralDepositId !== investmentId) {
      await invRef.update({ commissionPending: false }); return false;
    }
    // Codex-caught real bug: banning the BUYER used to close commissionPending
    // permanently too, exactly the same class of bug the chain-level ban check
    // below was fixed for (Round 79) -- a buyer ban is a temporary block on
    // THAT account, not a fraud reversal of an already-genuine first purchase;
    // nothing in this codebase invalidates the investment doc itself when its
    // owner is banned. The referrer earned this commission on a real purchase
    // that already happened -- they should not permanently lose it just
    // because the buyer was later banned for something unrelated. Leave
    // commissionPending true so reconcileCommissions() retries once the
    // buyer is unbanned -- but mark commissionBanBlocked so that reconciler
    // (see its own comment) can skip re-querying this row every single tick
    // while nothing has changed.
    if (buyerSnap.data().status === 'banned') {
      await invRef.update({ commissionBanBlocked: true }).catch(() => {});
      return paidAny;
    }
    // Multi-account guard: a flagged buyer's purchase pays nobody upstream (the invitation is most likely their own second account).
    if (referralBlockedOf(buyerSnap.data(), sett)) {
      await invRef.update({ commissionPending: false, commissionBlocked: 'buyer' }).catch(() => {});
      logSecurityEvent(buyerId, 'referral_reward_blocked', { side: 'buyer', source: investmentId });
      return paidAny;
    }
    const l1Id = buyerSnap.data().referredBy;
    if (!l1Id) { await invRef.update({ commissionPending: false }); return paidAny; }
    const rates = [sett.commL1, sett.commL2, sett.commL3];
    const l1Snap = await db.collection('users').doc(l1Id).get();
    let chain = l1Id !== buyerId ? [{ id: l1Id, snap: l1Snap }] : [];
    const l2Id = l1Snap.exists ? l1Snap.data().referredBy : null;
    if (chain.length && l2Id && l2Id !== l1Id && l2Id !== buyerId) {
      const l2Snap = await db.collection('users').doc(l2Id).get();
      chain.push({ id: l2Id, snap: l2Snap });
      const l3Id = l2Snap.exists ? l2Snap.data().referredBy : null;
      if (l3Id && l3Id !== l2Id && l3Id !== l1Id && l3Id !== buyerId) {
        const l3Snap = await db.collection('users').doc(l3Id).get();
        chain.push({ id: l3Id, snap: l3Snap });
      }
    }
    let plan = source.commissionPlan;
    if (!Array.isArray(plan)) {
      plan = chain.map(({id}, i) => ({ id, reward: Math.max(0, Math.round(amount * (Number(rates[i]) || 0) / 100)) }));
      await invRef.update({ commissionPlan: plan });
    }
    chain = await Promise.all(plan.map(async item => ({ id: item.id, snap: await db.collection('users').doc(item.id).get() })));
    const { date, time } = nowStr();
    let anyLevelBlockedByBan = false;
    for (let i = 0; i < chain.length; i++) {
      if (paidLevels.indexOf(i) !== -1) continue;
      const { id, snap } = chain[i];
      if (!snap.exists) continue;
      // Codex-caught real bug: this used to check ban status BEFORE the
      // commission rate, so a banned account sitting at a level whose rate
      // is currently 0% would still mark anyLevelBlockedByBan -- keeping
      // commissionPending open forever for an investment that has nothing
      // left to actually pay at that level regardless of ban status. A
      // zero-rate level is permanently resolved (nothing owed) no matter
      // what the account's status is -- check that first.
      if (id === buyerId || chain.slice(0, i).some(parent => parent.id === id)) continue;
      // A referrer banned at this exact instant is a TEMPORARY block, not a
      // permanent forfeiture -- see the anyLevelBlockedByBan comment below.
      if (snap.data().status === 'banned') { anyLevelBlockedByBan = true; continue; }
      // Multi-account guard: a flagged referrer earns nothing. The level is closed (never retried); only the owner's "Allow" affects later rewards.
      if (referralBlockedOf(snap.data(), sett)) {
        await invRef.update({ commissionPaidLevels: FieldValue.arrayUnion(i), commissionBlockedLevels: FieldValue.arrayUnion(i) });
        logSecurityEvent(id, 'referral_reward_blocked', { side: 'referrer', level: i + 1, source: investmentId });
        continue;
      }
      const reward = Number(plan[i].reward) || 0;
      if (reward <= 0) continue;
      // A level is not considered paid merely because we STARTED paying it.
      // Put a durable idempotency token beside the wallet increment in the
      // same atomic user-document update. If anything after this line fails,
      // a retry sees the token and repairs history/metadata without crediting
      // the wallet twice; if this update itself fails, nothing was claimed.
      const commissionKey = eventKey + ':' + i;
      const payeeRef = db.collection('users').doc(id);
      const applied = await withLock('bal:' + id, () => payeeRef.updateIf(
        { creditedCommissionKeys: { $ne: commissionKey }, status: { $ne: 'banned' } },
        {
          walletBalance: FieldValue.increment(reward),
          teamCommission: FieldValue.increment(reward),
          totalEarned: FieldValue.increment(reward),
          creditedCommissionKeys: FieldValue.arrayUnion(commissionKey),
        }
      ));
      if (!applied) {
        const check = await payeeRef.get();
        if (!check.exists) continue;
        if (!(check.data().creditedCommissionKeys || []).includes(commissionKey)) {
          if (check.data().status === 'banned') { anyLevelBlockedByBan = true; continue; }
          throw new Error('Referral credit could not be verified');
        }
      }
      // History is idempotent too. A retry after the wallet landed but this
      // insert failed must fill the missing row, not append a duplicate.
      const priorCommissionTx = await db.collection('transactions')
        .where('userId', '==', id)
        .where('type', '==', 'commission')
        .where(sourceField, '==', investmentId)
        .where('commissionLevel', '==', i)
        .limit(1).get();
      if (priorCommissionTx.empty) {
        const commissionTxId = `commission:${eventKey}:${i}:${id}`;
        await db.collection('transactions').doc(commissionTxId).createIfAbsent({
          userId: id, statementId: newStatementId(), type: 'commission', description: `Level ${i + 1} reward`,
          amount: reward, status: 'success', date, time, [sourceField]: investmentId, commissionLevel: i,
          createdAt: FieldValue.serverTimestamp()
        });
      }
      // Mark the investment level resolved LAST. A failure here is harmless:
      // the next reconciler pass sees the wallet token/history and only
      // finishes this marker; it cannot pay again.
      await invRef.update({ commissionPaidLevels: FieldValue.arrayUnion(i) });
      if (applied) paidAny = true;
    }
    // Only close out commissionPending once every unpaid level has been
    // genuinely resolved (paid, or permanently ineligible -- a nonexistent
    // chain slot or a zero commission rate). A level skipped because that
    // referrer was BANNED at this exact instant is NOT resolved -- leave
    // commissionPending untouched (still true) so reconcileCommissions()
    // (runs every 30s) retries this investment and pays them the moment
    // they're unbanned. Mirrors settleInvestmentIfDue()'s own documented
    // "catches up naturally once unbanned" pattern for the identical class
    // of timing (see its own comment). Without this, a referrer banned at
    // the wrong instant would silently and PERMANENTLY forfeit commission
    // they were genuinely owed, even after being unbanned -- nothing would
    // ever look at this investment again once commissionPending flips false.
    if (anyLevelBlockedByBan) {
      // Codex-caught real bug: leaving commissionPending:true for every
      // ban-blocked investment (this one, and the buyer-banned branch
      // above) means the 30s reconciler's oldest-500-first query could, at
      // real scale, keep re-selecting the SAME long-stuck (still-banned)
      // rows every single tick forever, permanently starving genuinely new
      // pending commissions out of ever being reached once the backlog of
      // still-banned rows exceeds the query's own limit. commissionBanBlocked
      // lets reconcileCommissions() explicitly skip rows it already knows
      // are blocked (see that query's own comment) without needing this
      // investment to ever leave commissionPending, and without needing a
      // timestamp/backoff scheme that would risk silently excluding every
      // pre-existing pending investment that predates this field.
      await invRef.update({ commissionBanBlocked: true }).catch(() => {});
    } else {
      await invRef.update({ commissionPending: false });
    }
    return paidAny;
  });
}

// ═══════════════════════════════════════════
// TEAM
// ═══════════════════════════════════════════
// Validate member sessions once before protected routes. A DB outage is 503,
// not a false expired-session response that signs out an active member.
app.use(async (req, res, next) => {
  if (!req.headers.authorization || req.path.startsWith('/admin/') || req.path.startsWith('/public/') || GUARD_EXEMPT.has(req.path)) return next();
  try { const dec = await _decodeAuth(req); if (dec && dec.uid) noteMemberIp(dec.uid, req.ip); next(); }
  catch (_) { res.status(503).json({ status:'error', message:'Session service unavailable. Try again.' }); }
});
app.get('/team/members', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const level = Math.min(3, Math.max(1, parseInt(req.query.level, 10) || 1));
  try {
    // subagent-audit-caught: was missing the banned check every sibling
    // data-reading route (`/account`, `/investments`, `/team/stats`, etc.) has.
    const uSnap = await db.collection('users').doc(userId).get();
    if (uSnap.exists && uSnap.data().status === 'banned')
      return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    let parentIds = [userId];
    let members = [];
    for (let l = 1; l <= level; l++) {
      if (!parentIds.length) { members = []; break; }
      const snap = await db.collection('users').where('referredBy', 'in', parentIds).get();
      const nextIds = [];
      const rows = [];
      snap.forEach(d => {
        const v = d.data();
        nextIds.push(d.id);
        rows.push({ id: d.id, phoneMasked: maskDownlinePhone(v.phone), createdAt: v.createdAt || null, invested: finiteMoney(v.totalInvested), deposited: finiteMoney(v.totalDeposited) });
      });
      members = rows;
      parentIds = nextIds;
    }
    // (The old per-member 'active' flag was dropped: no screen reads it, and it cost a query on every 15-second refresh.)
    res.json({ status: 'success', level, members });
  } catch (e) {
    console.error('Team members error:', e.message);
    res.status(500).json({ status: 'error', message: 'Could not load your team' });
  }
});
app.get('/team/stats', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    // All the reads this screen needs go out together (they used to run one after another).
    const [uSnap, sett, teamNow, commSnap] = await Promise.all([
      db.collection('users').doc(userId).get(), getSettings(), wholeTeamStats(userId),
      db.collection('transactions').where('userId', '==', userId).where('type', '==', 'commission').get().catch(() => null),
    ]);
    if (!uSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    const u = uSnap.data();
    if (u.status === 'banned')
      return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    const deposits = teamNow.deposits, [n1, n2, n3] = teamNow.counts;
    // What the whole team has purchased, and what it has paid this member, per level (the Team page's three level cards).
    const levelPurchase = { l1: teamNow.levelPurchases[0], l2: teamNow.levelPurchases[1], l3: teamNow.levelPurchases[2] };
    const levelCommission = { l1: 0, l2: 0, l3: 0 };
    if (commSnap) commSnap.forEach(d => {
      const v = d.data(), n = Number(v.commissionLevel);
      if (n >= 0 && n <= 2) levelCommission['l' + (n + 1)] += finiteMoney(v.amount);
    });   // if that read failed the cards read 0.00 and the rest still loads
    res.json({
      status: 'success',
      referralCode: u.referralCode || null,
      commRates: { l1: sett.commL1, l2: sett.commL2, l3: sett.commL3 },
      team: { l1: n1, l2: n2, l3: n3 },
      totalTeam: n1 + n2 + n3,
      teamCommission: finiteMoney(u.teamCommission),
      teamDeposits: deposits, levelCommission, levelPurchase,
    });
  } catch (e) {
    console.error('Team stats error:', e.message);
    res.status(500).json({ status: 'error', message: 'Could not load team stats' });
  }
});
// ═══════════════════════════════════════════
// TEAM REWARDS (the Reward tab of Myteam): each tier is claimed ONCE, for good
// ═══════════════════════════════════════════
// Owner: the Reward tab must be claim-once, permanently -- not a reward that comes back tomorrow. The team's total purchases (levels 1-3, the
// same figure Team shows) decide which tiers are reached. Each reached tier can be claimed exactly one time per member; its button then
// reads "Claimed" for good. Money-safe the way a deposit credit is: one claim at a time per member, the live total is re-read here (the app's
// own figure is never trusted), and the credit, the tier's "already claimed" mark and the totals land in ONE atomic user update, so a double
// tap, two phones or a retry can never pay a tier twice. A tier keeps its id when the admin edits its numbers, so an edit never re-opens it.
// The ledger row is written (or repaired) afterwards under a key built from the tier.
function salaryTierFor(tiers, total) { let t = null; for (const x of tiers) if (total >= x.target) t = x; return t; }
// The tier ids this member has already claimed: ONLY what is written down in `claimedSalaryTiers`. (The old DAILY wage kept `salaryTierReward`
// on the account just for LOOKING at the tab, not for being paid, so it is never read as proof of payment. Real payments are the ledger rows;
// migrateRewardsToClaimOnce reads those.)
function salaryClaimedSet(u) {
  return new Set(Array.isArray(u.claimedSalaryTiers) ? u.claimedSalaryTiers : []);
}
// The one-time repair below runs at start-up. Until it has finished, a member's claimed list may still be the OLD (wrong or missing) one, so the Reward
// routes wait for it (and answer "try again in a moment" if it could not finish yet) instead of letting a tier be paid a second time.
let _rewardRepair = { done: false, promise: null };
async function rewardRepairReady() {
  if (!_rewardRepair.done && _rewardRepair.promise) { try { await _rewardRepair.promise; } catch (_) {} }
  return _rewardRepair.done;
}
function startRewardRepair() {
  _rewardRepair.promise = migrateRewardsToClaimOnce()
    .then(n => { _rewardRepair.done = true; if (n) console.log(`Reward tiers: ${n} members' claimed tiers were rewritten from their real payments`); })
    .catch(e => { console.error('Reward claim-once repair (retrying in 60 seconds):', e.message); const t = setTimeout(startRewardRepair, 60000); if (t.unref) t.unref(); });
}
const REWARD_REPAIR_BUSY = { code: 503, body: { status: 'error', message: 'Rewards are being updated. Please try again in a moment.' } };
async function salaryView(userId) {
  const [sett, teamNow] = await Promise.all([getSettings(), wholeTeamStats(userId)]);
  const tiers = taskRows(sett.salaryTiers, 'salary');
  // "Consumption Threshold": what the team has BOUGHT (the same figure as the Team page's Purchase tiles), not what it recharged.
  return { tiers, total: teamNow.purchases, tier: salaryTierFor(tiers, teamNow.purchases) };
}
app.get('/salary/status', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const uSnap = await db.collection('users').doc(userId).get();
    if (!uSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    const u = uSnap.data();
    if (u.status === 'banned') return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    if (!(await rewardRepairReady())) return res.status(REWARD_REPAIR_BUSY.code).json(REWARD_REPAIR_BUSY.body);
    const view = await salaryView(userId);
    const claimed = salaryClaimedSet(u);
    const tiers = view.tiers.map(t => ({ id: t.id, target: t.target, reward: t.reward, reached: view.total >= t.target, claimed: claimed.has(t.id) }));
    const open = tiers.filter(t => t.reached && !t.claimed);
    // `accruedDays` = how many rewards can be claimed right now (the name an older cached app still reads).
    res.json({ status: 'success', total: view.total, accruedDays: open.length, nextReward: open.length ? open[0].reward : 0, tierId: view.tier ? view.tier.id : null, tiers });
  } catch (e) { console.error('Salary status error:', e.message); res.status(500).json({ status: 'error', message: 'Could not load the rewards' }); }
});
app.post('/salary/claim', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const wantId = String((req.body && req.body.tierId) || '').slice(0, 40);
  if (!(await rewardRepairReady())) return res.status(REWARD_REPAIR_BUSY.code).json(REWARD_REPAIR_BUSY.body);
  try {
    const out = await withLock('salary:' + userId, async () => {
      const uRef = db.collection('users').doc(userId);
      const first = await uRef.get();
      if (!first.exists) return { code: 404, body: { status: 'error', message: 'User not found' } };
      const u = first.data();
      if (u.status === 'banned') return { code: 403, body: { status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' } };
      if (referralBlockedOf(u, await getSettings())) return { code: 403, body: { status: 'error', code: 'REFERRAL_BLOCKED', message: 'Team rewards are not available for this account.' } };
      const view = await salaryView(userId);
      const claimed = salaryClaimedSet(u);
      // The button names its tier; an older app that names none claims the lowest reward that is open.
      const tier = wantId ? view.tiers.find(t => t.id === wantId) : view.tiers.find(t => view.total >= t.target && !claimed.has(t.id));
      if (wantId && !tier) return { code: 400, body: { status: 'error', code: 'UNKNOWN_TIER', message: 'This reward is no longer available.' } };
      if (!tier) {
        if (!view.tier) {
          const lowest = view.tiers[0];
          return { code: 400, body: { status: 'error', code: 'NOT_REACHED', message: lowest ? `${fmtMoney(Math.max(0, lowest.target - view.total))} more needed to claim` : 'Rewards are not available yet.' } };
        }
        return { code: 400, body: { status: 'error', code: 'NOTHING_TO_CLAIM', message: 'You have already claimed every reward you have reached.' } };
      }
      if (view.total < tier.target) return { code: 400, body: { status: 'error', code: 'NOT_REACHED', message: `${fmtMoney(Math.max(0, tier.target - view.total))} more needed to claim` } };
      if (claimed.has(tier.id)) return { code: 409, body: { status: 'error', code: 'ALREADY_CLAIMED', message: 'You have already claimed this reward.' } };
      const { date, time } = nowStr();
      const ledger = () => db.collection('transactions').doc(`salary:${userId}:tier:${tier.id}`).createIfAbsent({
        userId, statementId: newStatementId(), type: 'mission_salary', description: 'Team reward',
        amount: tier.reward, salaryTier: tier.id, status: 'success', date, time, createdAt: FieldValue.serverTimestamp()
      });
      let balance = 0, applied = false;
      await withLock('bal:' + userId, async () => {
        applied = await uRef.updateIf({ claimedSalaryTiers: { $ne: tier.id }, status: { $ne: 'banned' } }, {
          walletBalance: FieldValue.increment(tier.reward), totalEarned: FieldValue.increment(tier.reward),
          claimedSalaryTiers: FieldValue.arrayUnion(tier.id)
        });
        const after = await uRef.get();
        balance = round2(Number(after.exists && after.data().walletBalance) || 0);
      });
      if (!applied) return { code: 409, body: { status: 'error', code: 'ALREADY_CLAIMED', message: 'You have already claimed this reward.' } };
      // The money is already in the wallet. If only the history row fails to write, say success (the row key is the tier, so it is never doubled).
      try { await ledger(); }
      catch (e1) { try { await ledger(); } catch (e2) { console.error('Reward ledger row failed (credit is applied):', e2.message); } }
      const left = view.tiers.filter(t => view.total >= t.target && t.id !== tier.id && !claimed.has(t.id)).length;
      return { code: 200, body: { status: 'success', amount: tier.reward, tierId: tier.id, walletBalance: balance, accruedDays: left, message: `${fmtMoney(tier.reward)} added to your wallet` } };
    });
    res.status(out.code).json(out.body);
  } catch (e) { console.error('Reward claim error:', e.message); res.status(500).json({ status: 'error', message: 'Could not claim the reward right now' }); }
});
// ONE-TIME, at start-up (marker meta/rewardClaimOnceV2): writes down, for each member, the tiers they were REALLY paid for, from the ledger and nothing
// else, and REPLACES what is on the account. This also repairs the first version of this migration, which trusted `salaryTierReward` (set by merely
// opening the old Reward tab) and so showed unpaid tiers as Claimed. A tier counts as claimed when (a) a 'Team reward' ledger row names it (a claim
// made since claim-once), or (b) it is at or below the largest amount an old DAILY 'Team reward' row paid that member. No payment row, no claim.
async function migrateRewardsToClaimOnce() {
  const marker = db.collection('meta').doc('rewardClaimOnceV2');
  if ((await marker.get()).exists) return 0;
  const tiers = taskRows((await getSettings()).salaryTiers, 'salary');
  // ORDER MATTERS (a member can claim while this runs): members are read FIRST, the ledger second, and each member is re-read under the claim lock
  // just before writing. A claim made after the first read is either in the ledger scan or shows up as a tier that was not on the account at the
  // first read, and that one is always kept.
  const users = await db.collection('users').limit(200000).get();
  const maxDaily = new Map(), named = new Map();
  const rows = await db.collection('transactions').where('type', '==', 'mission_salary').limit(500000).get();
  rows.forEach(d => {
    const t = d.data(); if (!t.userId) return;
    if (t.salaryTier) { if (!named.has(t.userId)) named.set(t.userId, new Set()); named.get(t.userId).add(t.salaryTier); }
    else { const a = Number(t.amount) || 0; if (a > (maxDaily.get(t.userId) || 0)) maxDaily.set(t.userId, a); }
  });
  let n = 0;
  for (const d of users.docs) {
    const had = Array.isArray(d.data().claimedSalaryTiers) ? d.data().claimedSalaryTiers : [];
    const ids = new Set(named.get(d.id) || []);
    const paid = maxDaily.get(d.id) || 0;
    if (paid > 0) for (const t of tiers) if (t.reward <= paid) ids.add(t.id);
    if (!had.length && !ids.size) continue;
    const changed = await withLock('salary:' + d.id, async () => {
      const fresh = await db.collection('users').doc(d.id).get();
      if (!fresh.exists) return false;
      const now = Array.isArray(fresh.data().claimedSalaryTiers) ? fresh.data().claimedSalaryTiers : [];
      const want = new Set(ids);
      for (const id of now) if (!had.includes(id)) want.add(id);
      if (now.length === want.size && now.every(x => want.has(x))) return false;
      await fresh.ref.update({ claimedSalaryTiers: [...want] });
      return true;
    });
    if (changed) n++;
  }
  await marker.set({ at: new Date(), members: n });
  return n;
}
// The old Task Center and Mission Center claim routes are gone from Snack (they are not on its screens). Rows they already paid
// stay in the ledger, and the labels that render them stay too (team_reward, mission_salary, mission_deposit_reward).

// ═══════════════════════════════════════════
// PUBLIC
// ═══════════════════════════════════════════
app.get('/health', async (_req, res) => {
  const dbUp = await pingDb();
  res.json({ status: dbUp ? 'ok' : 'degraded', db: dbUp });
});
// ── AUTO-DEPLOY (GitHub webhook -> git pull + npm install + pm2 reload) ──
// Owner: doing this by hand over Termux/SSH every single time is "tiresome"
// -- this closes that loop. A Claude Code session in this environment cannot
// SSH out (see snack/CLAUDE.md's "Hosting" section), so the only direction
// that ever worked here is the VPS pulling; this just makes the VPS do that
// pull BY ITSELF the moment something lands on the deploy branch, instead of
// a human running the same three commands over SSH every time.
//
// Authenticated the same way GitHub's own docs recommend, and the same
// pattern GitHub's own docs recommend: HMAC-SHA256
// over the RAW request body (see RAW_BODY_ROUTES / keepRawBody), checked
// with a constant-time compare. Nothing from the request is ever
// interpolated into a shell command either -- every command below is a
// fixed, literal argv array run via execFile (never exec / a shell string),
// so there is no injection surface even though this route's entire job is
// running commands. A leaked DEPLOY_WEBHOOK_SECRET lets an attacker trigger
// a pull+reload on demand, but only of whatever is actually sitting on
// DEPLOY_BRANCH in this repo -- it cannot run an arbitrary command.
const DEPLOY_WEBHOOK_SECRET = process.env.DEPLOY_WEBHOOK_SECRET || '';
const DEPLOY_BRANCH = process.env.DEPLOY_BRANCH || 'claude/snack-build';
// The sparse checkout root (git lives here) vs. the actual snack/ app
// directory inside it (npm/pm2 commands run from here) -- see
// snack/CLAUDE.md's "Hosting" section for why these are two different
// directories on this VPS.
const DEPLOY_GIT_DIR = process.env.DEPLOY_GIT_DIR || '/srv/snack-src';
const DEPLOY_APP_DIR = process.env.DEPLOY_APP_DIR || (DEPLOY_GIT_DIR + '/snack');
function verifyGithubWebhookSignature(rawBody, headerSig) {
  if (!DEPLOY_WEBHOOK_SECRET || !rawBody) return false;
  const sig = String(headerSig || '');
  if (!sig.startsWith('sha256=')) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', DEPLOY_WEBHOOK_SECRET).update(rawBody).digest('hex');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function runDeployCmd(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, timeout: 5 * 60 * 1000 }, (err, stdout, stderr) => {
      if (err) { err.stdout = stdout; err.stderr = stderr; return reject(err); }
      resolve(stdout);
    });
  });
}
// Only one at a time -- a second webhook firing mid-deploy (a rapid string
// of pushes) would otherwise overlap `npm install` with `pm2 reload`
// against a half-updated node_modules.
let _autoDeployRunning = false, _autoDeployAgain = false;
async function runAutoDeploy() {
  // A push that arrives while a deploy runs is NOT dropped: it is deployed right after (the first deploy may already have pulled before it).
  if (_autoDeployRunning) { _autoDeployAgain = true; console.warn('Auto-deploy: already running, will run once more afterwards'); return; }
  _autoDeployRunning = true;
  try {
    console.log('Auto-deploy: pulling', DEPLOY_BRANCH);
    await runDeployCmd('git', ['pull', '--ff-only', 'origin', DEPLOY_BRANCH], DEPLOY_GIT_DIR);
    await runDeployCmd('npm', ['install', '--omit=dev'], DEPLOY_APP_DIR);
    // Hands the running process off to a freshly-spawned one running the
    // code just pulled above. Zero-downtime by pm2's own design -- and safe
    // to fire from inside the very process being replaced: by the time this
    // line runs, git pull + npm install have already fully completed, and
    // the `pm2` CLI call only has to reach the separate pm2 daemon (a
    // systemd service, not a child of this process) before this process
    // itself goes away.
    // The Uganda copy (Telegram Mini App) is a second pm2 process on the same code: reload it FIRST (it may not exist on a VPS without it, which is fine),
    // then this one last, because reloading this process ends this function.
    try { await runDeployCmd('pm2', ['reload', 'snack-ug-server'], DEPLOY_APP_DIR); console.log('Auto-deploy: Uganda copy reloaded'); } catch (e) { /* no Uganda copy here */ }
    await runDeployCmd('pm2', ['reload', 'snack-server'], DEPLOY_APP_DIR);
    console.log('Auto-deploy: pulled + reloaded successfully');
  } catch (e) {
    console.error('Auto-deploy failed:', e.message, e.stderr || e.stdout || '');
  } finally {
    _autoDeployRunning = false;
    if (_autoDeployAgain) { _autoDeployAgain = false; setTimeout(() => runAutoDeploy().catch(() => {}), 1000); }
  }
}
app.post('/deploy/webhook', (req, res) => {
  if (!verifyGithubWebhookSignature(req.rawBody, req.get('x-hub-signature-256')))
    return res.status(401).json({ status: 'error', message: 'Bad signature' });
  const event = req.get('x-github-event');
  // GitHub fires this automatically the moment the webhook is created in its
  // UI -- answering it is what lets the owner see "green" there without
  // needing an actual push first.
  if (event === 'ping') return res.json({ status: 'success', message: 'pong' });
  if (event !== 'push') return res.json({ status: 'ignored', message: `Not handling GitHub event: ${event}` });
  const ref = (req.body && req.body.ref) || '';
  if (ref !== `refs/heads/${DEPLOY_BRANCH}`)
    return res.json({ status: 'ignored', message: `Push was to ${ref || '(unknown)'}, this VPS only redeploys on refs/heads/${DEPLOY_BRANCH}` });
  // ANSWER FIRST. GitHub retries a webhook delivery that doesn't respond
  // within 10 seconds, and git pull + npm install can easily run past that
  // -- respond immediately, run the actual deploy in the background exactly
  // like every other fire-and-forget side effect in this file
  // (sendAdminPush's own callers).
  res.json({ status: 'success', message: 'Deploy started' });
  runAutoDeploy();
});
// What the app is told about its region: the currency label it prints in
// front of every amount, the dialling code it shows beside the phone field,
// and the number shape it validates against. Hostnames are left out -- the
// app knows which one it was loaded from.
function publicRegionView(r) {
  const reg = r || currentRegion();
  return {
    key: reg.key, name: reg.name, currency: reg.currency, currencySymbol: reg.currencySymbol || reg.currency, dialCode: reg.dialCode,
    localLength: reg.localLength, localLengths: (reg.localLengths && reg.localLengths.length ? reg.localLengths : [reg.localLength]).slice(), prefixes: (reg.prefixes || []).slice(),
    utcOffsetMin: reg.utcOffsetMin, isDefault: !!reg.isDefault, wallets: (reg.wallets || []).slice(), gateway: reg.gateway || 'bankpay', languages: (reg.languages && reg.languages.length ? reg.languages : ['en', 'fr']).slice(),
    // Which login-address shape this region's accounts use. Sent rather than
    // worked out in the app: it depends on the FOUNDING region's dialling
    // code, which the app has no way of knowing, and the two must agree
    // exactly or a member creates one Firebase account and then signs in
    // looking for another.
    usesBareLocal: regionUsesBareLocal(reg),
  };
}
app.get('/public/settings', async (req, res) => {
  try {
    const s = await getSettings();
    // allowedOrigins is operator configuration, not app content -- there is
    // no reason to hand every member's phone the list of domains that can
    // reach this backend, so it is dropped here alongside maintenanceMsg.
    const { maintenanceMsg, allowedOrigins, ...rest0 } = s;
    // Operator settings the app never reads stay on the server: the automatic-withdrawal limits (a member could keep a request just under the
    // automatic cap), the payment-rail choice, the reference prefix and the host policy.
    const rest = {};
    for (const k of Object.keys(rest0)) {
      if (['referencePrefix', 'parkedHosts', 'baseDomain', 'linkPreviewTitle', 'linkPreviewText', 'marzpayEnabled', 'marzpayPayoutEnabled', 'ugDepositGateway', 'ugPayoutGateway', 'bankpayEnabled', 'bankpayBankcode', 'bankpayPayoutEnabled', 'bankpayPayoutBankcode', 'bankpayPayoutEmail', 'bankpayPayoutZero'].includes(k)) continue;
      rest[k] = rest0[k];
    }
    // Revalidated every time (no max-age): maintenance mode, the opening
    // countdown and every rate have to take effect on the next launch, not a
    // minute later. The ETag still removes the bytes when nothing changed.
    // Manual recharge (the Wave account numbers the owner typed into the admin panel): on as soon as there is at least one.
    const manualPayOn = (await activePayChannels()).length > 0;
    publicJson(req, res, { status: 'success', settings: {
      ...rest,
      maintenanceMsg: s.maintenanceMode ? maintenanceMsg : '',
      shareDomain: SHARE_DOMAIN,
      botUsername: (await telegramBot.username().catch(() => '')) || _tgMeName,   // the Telegram bot's @username: the Mini App invite links (t.me/<bot>?startapp=CODE) use it
      manualPay: manualPayOn,
      bankpayOn: bankpayOn(s),   // the Recharge page pays through BankPay when this is true
      telegramOnly: !!s.telegramOnly && !!String(process.env.TELEGRAM_BOT_TOKEN || '').trim(),   // the app shows only a "open this in Telegram" screen outside Telegram
      earningsHourly: s.earningsHourly !== false,   // earnings reach the balance every hour (true) or only at maturity (false)
      tutorialOn: s.tutorialOn !== false,   // the guided tutorial (shown once per page on a phone) can be switched off here
      marzpayOn: marzOn(s),      // Uganda: the Recharge page sends an approval request to the member's phone through MarzPay when this is true
      region: publicRegionView(),
      payoutManual: !(bankpayPayoutOn(s) || marzPayoutOn(s)),
      depositAvailable: manualPayOn || bankpayOn(s) || marzOn(s),
    // How many countries this platform runs in. The app only uses it to add
    // "if you signed up on another country's site, sign in there" to a
    // failed login -- an account belongs to one region and its synthetic
    // login address carries that region's dialling code, so signing in on
    // the wrong subdomain genuinely cannot find it.
    } });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Members must never be shown a payout the purchase won't actually honour,
// so this endpoint publishes RESOLVED figures instead of the raw stored
// fields. It resolves them with exactly the rules /invest/create uses:
// productExpectedReturn() (multiplier beats expectedReturn beats price x 3), then the product's cycle, then the same
// round(expectedReturn / cycle) daily figure that is stamped onto the
// investment doc. Before this, every client re-derived the payout with its
// own slightly different formula -- the product card preferred a stored
// expectedReturn over the multiplier and fell back to x3, the buy-confirm
// dialog ignored the multiplier entirely and fell back to x30. So setting a
// multiplier on a product that still had an inherited expectedReturn made
// the app quote one total and the server credit another.
// /admin/products deliberately still returns the RAW values, so the editor
// keeps round-tripping exactly what was typed into it.
// ── WHEN A PRODUCT IS OPEN ──
//
// Owner: "make when l can time any product on its opening duration ie it can
// say coming soon in hh:mm:ss, make when l can put that this and this product
// should be coming or opening at this time of day from this minute to this
// minute, or even just putting as it is that coming soon."
//
// Three ways to close a product, in this order of precedence:
//   1. comingSoon        — closed flat, no clock. The existing checkbox.
//   2. openAt            — closed UNTIL one specific moment, then open for good.
//   3. openFrom/openTo   — a DAILY window in EAT ("14:00" to "16:30"). Open
//                          inside it, closed outside, every day.
// Nothing set = open.
//
// This returns an ABSOLUTE epoch-ms `opensAt`, and the client counts down to
// that. It deliberately does not send "seconds remaining": the phone's clock
// and timezone are whatever the member has set them to, and a countdown
// computed on the phone from a wall-clock window would be wrong by hours for
// anyone not in EAT. The server owns the schedule; the phone owns only the
// ticking.
//
// A window is allowed to WRAP MIDNIGHT (22:00 to 02:00) -- that is a real
// thing to want, and treating from>to as invalid would silently reject it.
function hhmmToMin(v) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
// 18:00 -> "18:00" (24-hour, like every clock in the app).
function hhmmLabel(v) {
  const t = hhmmToMin(v);
  if (t == null) return '';
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
// Whether withdrawing is open right now (Settings > Withdrawal hours). The window may wrap midnight (18:00 to 17:00), and it is judged in the
// region's own local time: tzOffMs() is that region's offset.
function withdrawWindowState(sett, ts) {
  const from = hhmmToMin(sett && sett.withdrawOpenFrom);
  const to = hhmmToMin(sett && sett.withdrawOpenTo);
  const enabled = !!(sett && sett.withdrawWindowEnabled) && from != null && to != null && from !== to;
  const label = { from: hhmmLabel(sett && sett.withdrawOpenFrom), to: hhmmLabel(sett && sett.withdrawOpenTo) };
  if (!enabled) return { enabled: false, open: true, from: label.from, to: label.to };
  const at = typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? ts : Date.now();
  const d = new Date(at + tzOffMs());
  const now = d.getUTCHours() * 60 + d.getUTCMinutes();
  const open = from < to ? (now >= from && now < to) : (now >= from || now < to);
  return { enabled: true, open, from: label.from, to: label.to };
}
function productOpenState(p, nowMs) {
  const now = Number(nowMs) || Date.now();
  if (p && p.comingSoon === true) return { open: false, mode: 'soon', opensAt: null };
  const openAt = Number(p && p.openAt) || 0;
  if (openAt && now < openAt) return { open: false, mode: 'until', opensAt: openAt };
  const from = hhmmToMin(p && p.openFrom);
  const to = hhmmToMin(p && p.openTo);
  // Both halves are required for a window; one alone is not a schedule.
  if (from == null || to == null || from === to) return { open: true, mode: null, opensAt: null };
  const DAY = 86400000, MIN = 60000;
  // Minutes since EAT midnight, and the instant that midnight happened.
  const eatNow = now + tzOffMs();
  const eatMidnight = Math.floor(eatNow / DAY) * DAY - tzOffMs();
  const minsIn = Math.floor((eatNow - Math.floor(eatNow / DAY) * DAY) / MIN);
  const wraps = to < from;
  const inside = wraps ? (minsIn >= from || minsIn < to) : (minsIn >= from && minsIn < to);
  if (inside) {
    // When it shuts again -- today's `to`, or tomorrow's if the window wraps
    // and we are in the after-midnight half.
    const closeMin = to;
    let closesAt = eatMidnight + closeMin * MIN;
    if (closesAt <= now) closesAt += DAY;
    return { open: true, mode: 'window', opensAt: null, closesAt };
  }
  let opensAt = eatMidnight + from * MIN;
  if (opensAt <= now) opensAt += DAY;
  return { open: false, mode: 'window', opensAt };
}
function publicProductView(p, sett) {
  const cycle = Number(p.cycle) || 150;
  const expectedReturn = productExpectedReturn(p, sett);
  const st = productOpenState(p, Date.now());
  return { ...p, cycle, expectedReturn, dailyPayout: Math.round(expectedReturn / cycle),
    isOpen: st.open, openMode: st.mode, opensAt: st.opensAt || null, closesAt: st.closesAt || null };
}
// ── WHY THESE READS CARRY AN ETag ──
// Owner: "l also need faster loading."
//
// MEASURED, not assumed (test-boot-speed.py): the loading screen waits for
// about 1.3 MB of JSON on a first open, and 900 KB of that is
// /public/snack-images alone -- every admin-uploaded image travels as a
// base64 data: URL inside JSON, and none of these replies carried a single
// cache header, so every launch re-downloaded the lot.
//
// An ETag turns the repeat into a 304 with no body. `no-cache` means "always
// ask, but a 304 is enough": the bytes go away while an upload is still
// visible on the very next open, which matters for settings and prices.
// The image bundles take a short max-age on top, because artwork changes
// once a month and a round trip per launch for something unchanged is the
// thing being removed.
//
// The ETag is a hash of the body we were about to send, so it is correct by
// construction -- no version counter to forget to bump when a slot changes.
// Weak (`W/`), because the body is JSON built per request: two equal payloads
// may differ in key order across restarts, and a weak tag is the honest claim
// ("semantically the same"), not a byte-for-byte one.
//
// The browser only revalidates an HTTP/1.1 response, which is fine here and
// was a real trap in the harness -- see test-boot-speed.py's own note.
function publicJson(req, res, body, cacheControl, prebuilt) {
  let raw, etag;
  if (prebuilt) { raw = prebuilt.raw; etag = prebuilt.etag; }
  else {
    try { raw = JSON.stringify(body); } catch (_) { return res.json(body); }
    etag = 'W/"' + crypto.createHash('sha1').update(raw).digest('base64').slice(0, 22) + '"';
  }
  res.set('Cache-Control', cacheControl || 'no-cache');
  res.set('ETag', etag);
  // Vary on Origin: the CORS headers differ per origin and these replies are
  // per REGION, which is resolved from the hostname -- without this a shared
  // cache could hand one country's prices to another.
  res.vary('Origin');
  // Any tag in the browser's list, weak or strong, that names this body.
  const inm = String(req.headers['if-none-match'] || '');
  if (inm && inm.split(',').some(t => t.trim().replace(/^W\//, '') === etag.replace(/^W\//, ''))) return res.status(304).end();
  res.set('Content-Type', 'application/json; charset=utf-8');
  return res.send(raw);
}
// 60s for the artwork bundles. Long enough that opening the app twice in a
// row costs nothing, short enough that an admin who uploads a banner sees it
// on his own phone within a minute rather than wondering if it saved.
const IMAGE_CACHE = 'public, max-age=60';
app.get('/public/products', async (req, res) => {
  try {
    const [products, sett] = await Promise.all([getProducts(), getSettings()]);
    // Prices: revalidated every time, so a change is never served stale --
    // but unchanged prices cost a 304 instead of every product photo again.
    // The product list (with every picture, megabytes of base64) is serialised and hashed once per change, not once per poll: the key is
    // when the product cache, the settings cache and the clock-driven open/closed states last changed.
    const states = products.map(p => { const st = productOpenState(p, Date.now()); return (st.open ? 1 : 0) + ':' + (st.mode || ''); }).join(',');
    const key = _productsCacheTs + '|' + _settingsCacheTs + '|' + states;
    if (!_publicProductsBuilt || _publicProductsBuilt.key !== key) {
      const raw = JSON.stringify({ status: 'success', products: products.map(p => publicProductView(p, sett)) });
      _publicProductsBuilt = { key, raw, etag: 'W/"' + crypto.createHash('sha1').update(raw).digest('base64').slice(0, 22) + '"' };
    }
    publicJson(req, res, null, null, _publicProductsBuilt);
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
let _publicProductsBuilt = null;

app.get('/public/banner', async (req, res) => {
  try { publicJson(req, res, { status: 'success', ...(await getHomeBanner()) }, IMAGE_CACHE); }
  catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// The installed-app icon, as a real image file. Nothing in the app fetches
// this -- Chrome does, out of manifest.json at install time. Its URL is
// hard-coded in manifest.json and in index.html's <head>, so it must stay
// exactly what it is forever; changing a path here silently breaks the icon.
//
// Used to also serve a link-preview (og:image) card at a second slot, with
// its own admin toggle (linkPreviewEnabled) -- owner: "remove stuffs of
// link preview, here there will be no link preview." Removed entirely
// (the slot, the toggle, the admin upload UI, the og:image/twitter:image
// tags in index.html's <head>), not just switched off, per that request.
function serveBrandAsset(slot) {
  return async (req, res) => {
    try {
      const a = await getBrandAsset(slot);
      if (!a || !a.buf) return res.status(404).end();
      const etag = '"ba-' + slot + '-' + a.version + '"';
      // A manifest icon is a no-cors subresource load, which the global
      // same-site CORP default gates -- IP:port access during testing is
      // cross-site regardless of the real domain. Without this line the
      // browser drops the icon silently -- API calls keep working, so
      // nothing looks wrong except an install prompt with no icon on it.
      res.set('Cross-Origin-Resource-Policy', 'cross-origin');
      // Five minutes and revalidate: manifest.json and the og: tags are
      // static files with fixed hrefs, so the cache is the ONLY thing that
      // decides how long a stale icon survives. ETag keeps the repeat cost
      // at a 304 anyway.
      res.set('Cache-Control', 'public, max-age=300, must-revalidate');
      res.set('ETag', etag);
      res.set('Content-Type', a.mime);
      if (req.headers['if-none-match'] === etag) return res.status(304).end();
      res.set('Content-Length', String(a.buf.length));
      if (req.method === 'HEAD') return res.end();
      res.end(a.buf);
    } catch (e) { res.status(500).end(); }
  };
}
app.get('/public/app-icon-512.png', serveBrandAsset('app-icon-512'));
app.get('/public/app-icon-192.png', serveBrandAsset('app-icon-192'));
// Prefetched in boot()'s own Promise.all alongside /public/banner, so it's
// ready with zero added visible latency by the time the announcement dialog
// itself checks STATE.settings and decides to show (same reasoning as the
// Home banner) -- not lazy-loaded like the Help Centre banner, since that
// would reintroduce the "waits before appearing" complaint this dialog's
// own timing was already fixed for in an earlier round.
app.get('/public/announcement-image', async (req, res) => {
  try { publicJson(req, res, { status: 'success', image: await getAnnouncementImage() }, IMAGE_CACHE); }
  catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// The start-up loader's background, served as a real image (not JSON) so the
// browser can paint it from its own cache in the first frame of the next
// launch. stale-while-revalidate: it is painted from the cache at once and
// refreshed in the background, so it never delays the app; a re-upload
// shows on the open after next.
// One real image per start-up slot: the picture inside the ring (loaderbg) and the whole-screen background (loaderwall).
const sendLoaderPic = slot => async (req, res) => {
  try {
    const image = await getSnackImage(slot);
    const m = /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/.exec(image || '');
    if (!m) return res.status(404).end();
    const buf = Buffer.from(m[2], 'base64');
    const etag = '"' + crypto.createHash('sha1').update(buf).digest('hex') + '"';
    res.set({ 'Content-Type': m[1], 'Cache-Control': 'public, max-age=0, stale-while-revalidate=604800', ETag: etag });
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.send(buf);
  } catch (e) { res.status(500).end(); }
};
app.get('/public/loader-image', sendLoaderPic('loaderbg'));
app.get('/public/loader-wall', sendLoaderPic('loaderwall'));
// Snack artwork needed by the current member surfaces, fetched together.
// The path nginx puts in front of this server's routes (API in deploy/make-nginx.js and the app's own API base): a crawler needs the picture's full address.
const PUBLIC_API_PREFIX = 'k7x2';
// ── LINK PREVIEW (Telegram only) ──
// Pasting a link to the app into Telegram shows a card: the site name, the text and a wide picture underneath. The words and the picture are set in
// Admin > Banners > Link preview. nginx sends ONLY Telegram's crawler here (deploy/make-nginx.js); WhatsApp and every other crawler get an empty page,
// so they show no preview at all, and people get the app itself.
function htmlText(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
async function linkPreviewImage() {
  const image = await getSnackImage('linkpreview');
  const m = /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/.exec(image || '');
  if (m) { const buf = Buffer.from(m[2], 'base64'); return { buf, mime: m[1], custom: true, version: crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12) }; }
  const icon = await getBrandAsset('app-icon-512');
  return icon && icon.buf ? { buf: icon.buf, mime: icon.mime, custom: false, version: String(icon.version || 'icon') } : null;
}
app.get('/public/link-preview-image', async (req, res) => {
  try {
    const img = await linkPreviewImage();
    if (!img) return res.status(404).end();
    const etag = '"lp-' + img.version + '"';
    res.set({ 'Content-Type': img.mime, 'Cache-Control': 'public, max-age=300', ETag: etag, 'Cross-Origin-Resource-Policy': 'cross-origin' });
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.send(img.buf);
  } catch (e) { res.status(500).end(); }
});
app.get('/public/link-preview-page', async (req, res) => {
  try {
    const sett = await getSettings();
    const brand = brandName(sett);
    const title = String(sett.linkPreviewTitle || '').trim() || brand;
    const text = String(sett.linkPreviewText || '').trim() || `Join the ${brand} app and earn a steady income from daily earnings. Invite your friends and earn commissions.`;
    const img = await linkPreviewImage();
    const origin = `${req.protocol}://${req.get('host')}`;
    const imageUrl = img ? `${origin}/${PUBLIC_API_PREFIX}/public/link-preview-image?v=${encodeURIComponent(img.version)}` : '';
    // A picture the admin uploaded is a wide one (1200 x 630) and is shown large under the text; the app icon fallback is square, so it stays small.
    const wide = !!(img && img.custom);
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
    res.send(`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>${htmlText(title)}</title>
<meta name="description" content="${htmlText(text)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="${htmlText(brand)}">
<meta property="og:title" content="${htmlText(title)}"><meta property="og:description" content="${htmlText(text)}">
${imageUrl ? `<meta property="og:image" content="${htmlText(imageUrl)}"><meta property="og:image:width" content="${wide ? 1200 : 512}"><meta property="og:image:height" content="${wide ? 630 : 512}">\n` : ''}<meta name="twitter:card" content="${wide ? 'summary_large_image' : 'summary'}"><meta name="twitter:title" content="${htmlText(title)}"><meta name="twitter:description" content="${htmlText(text)}">
${imageUrl ? `<meta name="twitter:image" content="${htmlText(imageUrl)}">\n` : ''}</head><body></body></html>`);
  } catch (e) { res.status(500).end(); }
});
app.get('/public/snack-images', async (req, res) => {
  try {
    const [logo, authhero, authlogo, banner2, banner3, promobanner, profilelogo, teambanner, mybanner, aboutbanner, aboutlogo, downloadbg] = await Promise.all([
      getSnackImage('logo'),
      getSnackImage('authhero'), getSnackImage('authlogo'), getSnackImage('banner2'),
      getSnackImage('banner3'), getSnackImage('promobanner'),
      getSnackImage('profilelogo'),
      getSnackImage('teambanner'), getSnackImage('mybanner'), getSnackImage('aboutbanner'), getSnackImage('aboutlogo'), getSnackImage('downloadbg'),
    ]);
    const iconList = await Promise.all(SNACK_ICON_SLOTS.map(getSnackImage));
    const icons = {}; SNACK_ICON_SLOTS.forEach((k, n) => { icons[k] = iconList[n] || null; });
    const payList = await Promise.all(PAY_PIC_SLOTS.map(getSnackImage)), pay = {}; PAY_PIC_SLOTS.forEach((k, n) => { if (payList[n]) pay[k] = payList[n]; });   // the payment pages' own pictures (Admin > Banners > Payment pages)
    publicJson(req, res, { status: 'success', logo, authhero, authlogo, banner2, banner3, promobanner, profilelogo, teambanner, mybanner, aboutbanner, aboutlogo, downloadbg, icons, pay }, IMAGE_CACHE);
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// ═══════════════════════════════════════════
// REGISTRATION / ACCOUNT
// ═══════════════════════════════════════════
// A 6-digit trade password, per Snack's registration spec (Snow used 5) —
// rejects the weakest shape
// (all-same-digit) whenever a NEW PIN is being chosen, never when an
// existing one is being verified.
function isWeakPin(pin) { return /^(\d)\1{5}$/.test(String(pin || '')); }

// `regionKey` is stamped here, ONCE, from the region that owns the hostname
// the account was created on, and is never written again. Everything the
// member ever sees or is charged -- currency, product prices, minimums,
// withdraw hours, their number's shape -- is read from it for the life of
// the account, on whatever hostname they open next. See the REGIONS section
// for why it must not come from the request.
function defaultProfileDoc(phone, regionKey) {
  return {
    regionKey: String(regionKey || currentRegionKey() || DEFAULT_REGION_KEY),
    phone: phone || '', walletBalance: 0, totalDeposited: 0, totalEarned: 0, totalWithdrawn: 0, totalInvested: 0,
    teamL1Count: 0, teamL2Count: 0, teamL3Count: 0, teamCommission: 0,
    referredBy: null, referralCode: null, registrationDone: false, status: 'active',
    createdAt: FieldValue.serverTimestamp()
  };
}
// The owner's rule is that a referral code is a MUST. That cannot apply to
// the very first account: with no members there is no code in existence to
// type, so a hard requirement would make the platform impossible to launch
// (the owner's own question -- "how to create user account yet no referral
// code???"). So the requirement switches itself on the moment the first
// member completes registration, and the admin toggle can lift it again if
// someone ever needs onboarding with no upline.
// Shared by the member's own /register — the ONE place that ever assigns a
// referral code, links a referrer's team counts, sets the Trade Password,
// or credits the welcome bonus.
// `phone` is only used to create the profile doc if it's genuinely still
// missing -- creation MUST happen inside this same 'reg:'+userId lock, not
// before it (two concurrent /register calls for a brand-new user, e.g. a
// slow first load racing a page reload, both used to read "doc missing"
// and then unconditionally .set() a fresh default doc AFTER completion had
// already landed, wiping registrationDone/walletBalance/referralCode back
// to defaults and letting the second call register -- and pay the welcome
// bonus -- a second time).
// Automatic referral-target rewards (the Telegram bot's feature, see telegram.js referralChanged): called after something that can raise the number of
// friends who count for a member. Fire and forget: it never throws and never delays the answer to the member. Call sites test typeof first because
// some tests cut single functions out of this file.
function botReferralChanged(referrerUid) { if (!referrerUid) return; setTimeout(() => { try { telegramBot.referralChanged(String(referrerUid)).catch(() => {}); } catch (_) {} }, 300); }
function botReferralOfBuyer(buyerUid) { Promise.resolve().then(async () => { const d = await db.collection('users').doc(buyerUid).get(); if (d.exists && d.data().referredBy) botReferralChanged(d.data().referredBy); }).catch(() => {}); }
async function completeRegistrationCore(userId, referralCode, pin, phone, opts) {
  return withLock('reg:' + userId, async () => {
    const userRef = db.collection('users').doc(userId);
    const userSnap = await userRef.get();
    // A freshly-created doc's data is already known -- it's the exact
    // object we're about to write ourselves -- so there's no need to read
    // it back from Mongo a second time. Safe because the 'reg:'+userId
    // lock is held for the rest of this function, so nothing else can
    // touch this doc in between.
    let userData;
    if (!userSnap.exists) {
      userData = defaultProfileDoc(phone);
      await userRef.set(userData);
    } else {
      userData = userSnap.data();
    }
    if (userData.status === 'banned') return { code: 403, body: { status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' } };
    if (userData.registrationDone)
      return { code: 200, body: { status: 'already_done', referralCode: userData.referralCode || null } };

    // Registration saves the six-digit Trade Password as a server-side
    // scrypt hash. It is never returned to the client.
    const tradePin = String(pin || '');
    if (process.env.SNACK_TRADE_PIN === '1' && !/^\d{6}$/.test(tradePin))
      return { code: 400, body: { status: 'error', code: 'INVALID_TRADE_PIN', message: 'Trade Password must be exactly 6 digits.' } };
    const code = String(referralCode || '').trim();
    let referrerId = null;
    // Speed: the slow pieces start TOGETHER instead of one after another -- the Trade Password hash (CPU), this member's own referral code and
    // account number (database), and the look-up of the referrer's code (database). Only what the answer needs is awaited, where it is needed.
    const pinHash = /^\d{6}$/.test(tradePin) ? scryptHashAsync(tradePin) : Promise.resolve(null); pinHash.catch(() => {});
    const idsPromise = Promise.all([generateUniqueReferralCode(userId), nextRandomPublicId()]); idsPromise.catch(() => {});
    const refLookup = code ? findUserByReferralCode(code) : null; if (refLookup) refLookup.catch(() => {});
    // A sign-up that stops here must not use up the account number it just claimed: give it back (best effort).
    // The referral code written onto the unfinished profile is taken back too: an unregistered account must not answer to a referral code.
    const refuse = answer => {
      idsPromise.then(ids => Promise.all([
        db.collection('publicIds').doc(ids[1]).delete(),
        db.collection('users').doc(userId).update({ referralCode: FieldValue.delete(), referralCodeLower: FieldValue.delete() }),
      ])).catch(() => {});
      return answer;
    };
    // An invitation code is a MUST for everybody -- except the very first account, which has nobody to ask (nothing about this is shown in the app).
    // Counted on the server: while no other member has finished registering, an empty code is accepted and that member is the root of the tree.
    // (The empty-code path runs inside the 'first-account' lock, see /register, so two first sign-ups at once cannot both pass.) The owner finishing a
    // stuck sign-up from the admin panel is exempt.
    if (!code && !(opts && opts.allowNoCode) && (await getSettings()).requireInvitation !== false) {
      const done = await db.collection('users').where('registrationDone', '==', true).limit(2).get();
      if (done.docs.some(d => d.id !== userId))
        return refuse({ code: 400, body: { status: 'error', code: 'REFERRAL_REQUIRED', message: 'Invitation code is required' } });
    }
    // The referral code is optional only as far as the rule above lets it: an empty one just means no upline.
    if (code) {
      const refDoc = await refLookup;
      if (!refDoc)
        return refuse({ code: 400, body: { status: 'error', code: 'BAD_REFERRAL', message: 'That referral code does not exist.' } });
      if (refDoc.id === userId)
        return refuse({ code: 400, body: { status: 'error', code: 'BAD_REFERRAL', message: 'You cannot use your own referral code.' } });
      if (refDoc.data().status === 'banned')
        return refuse({ code: 400, body: { status: 'error', code: 'BAD_REFERRAL', message: 'That referral code is no longer active.' } });
      // A code from a country on a DIFFERENT CURRENCY is refused. Commission
      // is a percentage of what the new member spends, paid into the
      // referrer's wallet: pay 27% of a 30,000 KES purchase into a Ugandan
      // wallet and the figure is arithmetically right and worth roughly
      // eight times what it should be.
      //
      // Matched on CURRENCY, not on the region id. It used to refuse any
      // code from a different region id, and that made signing up
      // impossible: a short address pointing at the wrong country (or a
      // country re-created under a new id) puts the new member in a
      // different region from every existing member, so every real referral
      // code was refused -- and a referral code is required to sign up, so
      // the whole country was shut. Reported as "make sure referrals are
      // working". Two regions sharing a currency have no arithmetic problem,
      // which is the only thing this rule was ever protecting.
      if (String(refDoc.data().regionKey || DEFAULT_REGION_KEY) !== DEFAULT_REGION_KEY)
        return refuse({ code: 400, body: { status: 'error', code: 'BAD_REFERRAL_REGION', message: 'This referral code is unavailable. Ask for a ' + DEFAULT_REGION.name + ' referral code.' } });
      referrerId = refDoc.id;
    }

    const [myRefCode, myPublicId] = await idsPromise;
    const sett = await getSettings();
    const WELCOME = Number(sett.welcomeBonus) || 0;
    const commit = async () => {
      let refData = null;
      if (referrerId) {
        const refCheck = await db.collection('users').doc(referrerId).get();
        if (!refCheck.exists || refCheck.data().status === 'banned') referrerId = null;
        else refData = refCheck.data();
      }
      const update = {
        registrationDone: true, referralCode: myRefCode, publicId: myPublicId,
        walletBalance: FieldValue.increment(WELCOME),
      };
      if (/^\d{6}$/.test(tradePin)) update.transactionPinHash = await pinHash;
      if (referrerId) update.referredBy = referrerId;
      // The user's own doc is written FIRST, in one atomic single-document
      // update — a crash right after this leaves the member fully and
      // correctly paid and marked done; a retry hits registrationDone above
      // and stops. Referrer team-count increments run AFTER on purpose (see
      // the same pattern space8 uses) so a crash here can only under-count,
      // never double-count on a retry.
      await userRef.update(update);
      if (referrerId) {
        // referrerId's own referredBy (= L2's id) is already sitting in
        // refData from the fetch above, under this same referrer-guard
        // lock -- re-fetching the identical document a moment later just
        // to read that one field back was a wasted round trip. L1's own
        // count increment and L2's count increment + discovery read
        // (needed to find L3) touch three different documents with
        // nothing depending on each other, so they now run together
        // instead of one after another; only L3 genuinely has to wait,
        // since its id isn't known until L2's own doc comes back.
        const l2Id = refData ? refData.referredBy : null;
        const tasks = [db.collection('users').doc(referrerId).update({ teamL1Count: FieldValue.increment(1) })];
        if (l2Id && l2Id !== referrerId) {
          tasks.push(db.collection('users').doc(l2Id).update({ teamL2Count: FieldValue.increment(1) }));
          tasks.push(db.collection('users').doc(l2Id).get());
        }
        const results = await Promise.all(tasks);
        if (l2Id && l2Id !== referrerId) {
          const l2Snap = results[2];
          const l3Id = l2Snap.exists ? l2Snap.data().referredBy : null;
          if (l3Id && l3Id !== referrerId && l3Id !== l2Id) await db.collection('users').doc(l3Id).update({ teamL3Count: FieldValue.increment(1) });
        }
      }
    };
    if (referrerId) await withLock('referrer-guard:' + referrerId, commit);
    else await commit();
    if (WELCOME > 0) {
      const { date, time } = nowStr();
      // A fixed document id (one welcome gift per member, ever) so a repeat can never write a second row, and one
      // retry because the wallet is already paid: a missing row would show up as a wallet/ledger mismatch.
      const welcomeRow = () => db.collection('transactions').doc('welcome:' + userId).createIfAbsent({
        userId, statementId: newStatementId(), type: 'welcome_bonus', description: 'Welcome gift',
        amount: WELCOME, status: 'success', date, time, createdAt: FieldValue.serverTimestamp()
      });
      try { await welcomeRow(); } catch (e1) { await welcomeRow(); }
    }
    if (referrerId && typeof botReferralChanged === 'function') botReferralChanged(referrerId);
    return { code: 200, body: { status: 'success', referrerId, welcomeBonus: WELCOME, referralCode: myRefCode, publicId: myPublicId } };
  });
}
app.post('/register', async (req, res) => {
  const auth = await verifyAuthWithEmail(req);
  if (!auth) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = auth.uid;
  try {
    const phone = auth.phone;
    if (!phone) return res.status(400).json({ status: 'error', message: badPhoneMessage() });
    // Skip the ticket check on a retry of an ALREADY-completed registration
    // (network drop after success, client resubmits) -- completeRegistrationCore
    // is idempotent for that case on its own (registrationDone short-circuit
    // below), and the ticket from the original successful call is already
    // consumed, so requiring it again would fail a registration that in fact
    // already succeeded.
    const already = await db.collection('users').doc(userId).get();
    if (!already.exists || !already.data().registrationDone) {
      const tradePin = textOf(req.body.pin);
      if (process.env.SNACK_TRADE_PIN === '1' && !/^\d{6}$/.test(tradePin)) return res.status(400).json({ status: 'error', code: 'INVALID_TRADE_PIN', message: 'Trade Password must be exactly 6 digits.' });
    }
    const refIn = textOf(req.body.referralCode);
    // No code typed: run the whole registration inside one lock, so that of two simultaneous "first" sign-ups only one can be the first.
    const result = refIn.trim()
      ? await completeRegistrationCore(userId, refIn, textOf(req.body.pin), phone)
      : await withLock('first-account', () => completeRegistrationCore(userId, refIn, textOf(req.body.pin), phone));
    if (result.code === 200) noteMemberIp(userId, req.ip, true);   // the member's record exists now: an address shared at sign-up can be flagged
    const { referrerId, ...memberBody } = result.body;
    res.status(result.code).json(memberBody);
  } catch (e) {
    console.error('Register error:', e.message);
    res.status(500).json({ status: 'error', message: 'Could not complete your registration right now' });
  }
});
// VIP level = the highest VIP number among the assets the member owns (bought or
// given by the admin, running or finished). Read from the live asset list, so
// changing an asset's VIP in the admin panel applies to current owners too.
async function memberVipLevel(userId) {
  const [snap, products] = await Promise.all([
    db.collection('investments').where('userId', '==', userId).get(),
    getProducts(),
  ]);
  const vipByKey = new Map(products.filter(p => !p.deleted).map(p => [p.key, Number(p.vip) || 0]));
  let best = 0;
  snap.forEach(d => { best = Math.max(best, vipByKey.get(d.data().tierKey) || 0); });
  return best;
}
const _vipCache = new Map();               // uid -> { v, at }; dropped on a purchase, a gift or an asset edit
async function memberVipLevelCached(userId) {
  const hit = _vipCache.get(userId);
  if (hit && Date.now() - hit.at < 60 * 1000) return hit.v;
  const v = await memberVipLevel(userId).catch(() => null);
  if (v === null) return hit ? hit.v : 0;
  if (_vipCache.size > 20000) _vipCache.clear();
  _vipCache.set(userId, { v, at: Date.now() });
  return v;
}
app.get('/account', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    // subagent-audit-caught: this used to run settleAllForUser() (which
    // credits any due cashback) BEFORE checking banned status -- the banned
    // check only decided whether to show the result, not whether to credit
    // it. settleInvestmentIfDue() itself now refuses to credit a banned
    // account regardless of caller, so this reordering is defense-in-depth
    // (and skips the wasted settlement work entirely for a banned account),
    // not the only thing standing between a ban and a payout.
    const preSnap = await db.collection('users').doc(uid).get();
    if (!preSnap.exists) return res.status(404).json({ status: 'error', code: 'NOT_FOUND', message: 'User not found' });
    if (preSnap.data().status === 'banned')
      return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    if (preSnap.data().registrationDone === false) return res.status(409).json({ status: 'error', code: 'REGISTRATION_REQUIRED', message: 'Please finish signing up and verify your phone.' });
    // Cashback that fell due is paid by the 0.5-second sweep, so this read no longer settles it first
    // (that cost an investments query and a second user read on every refresh of every phone).
    const u = preSnap.data();
    // Owner: "no incomplete registration saying code not set." A finished
    // registration always assigns a referral code, but a member could still
    // be left without one -- an account created before codes existed, or a
    // registration that crashed between creating the profile doc and
    // generateUniqueReferralCode()'s write. Rather than showing that member a
    // blank Referral tab forever, issue one now. Costs a single extra read on
    // the rare account that needs it and nothing at all on every other.
    if (u.registrationDone && !u.referralCode) {
      try {
        u.referralCode = await generateUniqueReferralCode(uid);
        console.warn(`Backfilled missing referral code for ${uid}: ${u.referralCode}`);
      } catch (e) { console.error('Referral code backfill failed:', e.message); }
    }
    const vipLevel = await memberVipLevelCached(uid);
    res.json({ status: 'success', account: {
      phone: u.phone, walletBalance: round2(u.walletBalance), totalDeposited: u.totalDeposited || 0,
      totalEarned: round2(u.totalEarned), totalWithdrawn: u.totalWithdrawn || 0, totalInvested: u.totalInvested || 0,
      referralCode: u.referralCode || null, publicId: u.publicId || null, registrationDone: !!u.registrationDone,
      hasTradePin: !!u.transactionPinHash, vipLevel, withdrawAnytime: u.withdrawAnytime === true, appClaimed: u.appClaimed === true,
      team: { l1: u.teamL1Count || 0, l2: u.teamL2Count || 0, l3: u.teamL3Count || 0, commission: u.teamCommission || 0 }
    // The member's OWN region, which the middleware has already put in
    // force for this request. The app re-reads its currency, dialling code
    // and number rules from here on every account load, so a member who
    // opens another country's subdomain still sees their own figures.
    }, region: publicRegionView() });
  } catch (e) {
    console.error('Account error:', e.message);
    res.status(500).json({ status: 'error', code: 'SERVER_ERROR', message: 'Could not load your account' });
  }
});

// ═══════════════════════════════════════════
// INVESTMENTS
// ═══════════════════════════════════════════
app.post('/invest/create', async (req, res) => {
  const userId = await verifyAuthFresh(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const tier = await getProductByKey(req.body.tierKey);
  if (!tier) return res.status(400).json({ status: 'error', message: 'Unknown product' });
  if (tier.active === false || !productOpenState(tier, Date.now()).open)
    return res.status(400).json({ status: 'error', message: 'This product is not open right now.' });
  try {
    const sett = await getSettings();
    let invId, liveTier, cycle, expectedReturn, dailyPayout, isFirstInvestment = false, commissionEvery = false;
    // NOT db.runTransaction -- that helper just runs queued ops sequentially
    // with no rollback (M0 has no real multi-document transactions), so it
    // gave no real protection here anyway. Awaiting the debit directly lets
    // this catch a failure in the writes AFTER it and issue an exact
    // compensating refund, instead of silently leaving the user charged for
    // an investment that was never actually created.
    await withLock('bal:' + userId, async () => {
      liveTier = await getProductByKey(tier.key);
      // Re-checked against the LIVE product inside the lock, and against the
      // clock at this instant -- a member sitting on the screen as a window
      // closes must not slip a purchase through on a stale card.
      if (!liveTier || liveTier.active === false || !productOpenState(liveTier, Date.now()).open)
        throw new Error('This product is not open right now.');
      cycle = Number(liveTier.cycle) || 150;
      expectedReturn = productExpectedReturn(liveTier, sett);
      dailyPayout = Math.round(expectedReturn / cycle);
      const uRef = db.collection('users').doc(userId);
      const fresh = await uRef.get();
      if (!fresh.exists) throw new Error('User not found');
      if (fresh.data().status === 'banned') { const banErr = new Error('Account suspended. Contact customer service.'); banErr.code = 'BANNED'; throw banErr; }
      if (fresh.data().registrationDone === false) { const regErr = new Error('Finish your registration before buying.'); regErr.code = 'REGISTRATION_REQUIRED'; throw regErr; }
      const bal = fresh.data().walletBalance || 0;
      // Per-member purchase limit (admin-set per asset; 0 = none). Counted inside the
      // balance lock, from the investments themselves, so two quick taps cannot both pass.
      const limit = Number(liveTier.buyLimit) || 0;
      if (limit > 0) {
        const ownedSnap = await db.collection('investments').where('userId', '==', userId).where('tierKey', '==', liveTier.key).get();
        if (ownedSnap.size >= limit) {
          const limErr = new Error(`You can own at most ${limit} of this product and already have ${ownedSnap.size}.`);
          limErr.code = 'PURCHASE_LIMIT';
          throw limErr;
        }
      }
      // The price the member was shown must be the price charged: an admin may have changed it while the card was on screen.
      if (req.body.expectedPrice != null && Number(req.body.expectedPrice) !== liveTier.price) {
        const priceErr = new Error(`The price of this product is now ${fmtMoney(liveTier.price)}. Nothing was charged; please check and try again.`);
        priceErr.code = 'PRICE_CHANGED';
        throw priceErr;
      }
      // The payout and the length they saw must be the ones bought, too (an admin may change the multiplier or the days with the price unchanged).
      if ((req.body.expectedReturn != null && Math.abs(Number(req.body.expectedReturn) - Number(expectedReturn)) > 0.5) || (req.body.cycle != null && Number(req.body.cycle) !== Number(cycle))) {
        const retErr = new Error('The return of this product has changed. Nothing was charged; please check and try again.');
        retErr.code = 'PRICE_CHANGED';
        throw retErr;
      }
      // Carries a code so the app can react to this specific failure (send
      // the member to Deposit) instead of string-matching the message.
      if (round2(bal) < liveTier.price) {   // cents from gift codes can leave a wallet a hair under a whole amount
        const shortErr = new Error(`You need ${fmtMoney(liveTier.price)}, you have ${fmtMoney(bal)}`);
        shortErr.code = 'INSUFFICIENT_BALANCE';
        throw shortErr;
      }
      const wasFirstInvestmentDone = fresh.data().firstInvestmentDone === true;
      // The referral reward belongs to the member's FIRST PURCHASE. A product the admin gave is not a purchase, and a member who already got
      // the older first-deposit reward does not earn a second one. Read inside the balance lock, so two purchases made at once can never both
      // count as the first.
      const priorPlans = await db.collection('investments').where('userId', '==', userId).get();
      // `firstPurchaseDone` is the permanent mark: an admin removing the member's only product later must not make the next purchase a "first" one again.
      isFirstInvestment = !fresh.data().firstReferralDepositId && fresh.data().firstPurchaseDone !== true && !priorPlans.docs.some(d => d.data().granted !== true);
      // EVERY purchase (not only the first) pays the upline when the switch is on. Each purchase is its own reward event, keyed by its own investment id, so it can never be paid twice.
      commissionEvery = !isFirstInvestment && (await getSettings()).commEveryPurchase !== false && !!fresh.data().referredBy;
      const invRef = db.collection('investments').doc();
      invId = invRef.id;
      // Debited via increment(), not an absolute newBalance write, so a
      // concurrent credit from a different lock key (deposit, commission)
      // landing mid-transaction can never be silently overwritten.
      await uRef.update({ walletBalance: FieldValue.increment(-liveTier.price), totalInvested: FieldValue.increment(liveTier.price), firstInvestmentDone: true, ...(isFirstInvestment ? { firstPurchaseDone: true } : {}) });
      const { date, time } = nowStr();
      try {
        await invRef.set({
          userId, tierKey: liveTier.key, tierLabel: liveTier.name, amount: liveTier.price, cycle, expectedReturn,
          status: 'active', nextPayoutAt: new Date((await getSettings()).earningsHourly !== false ? hourDueAtMs(Date.now(), 1) : payoutDueAtMs(Date.now(), 1)), dailyPayout, payoutsTotal: cycle, payoutsMade: 0, paidOut: 0,
          isFirstInvestment, ...(commissionEvery ? { commissionEvery: true } : {}), commissionBasis: 'investment', commissionPaidLevels: [], commissionPending: isFirstInvestment || commissionEvery,
          date, time, createdAt: FieldValue.serverTimestamp()
        });
        await db.collection('transactions').add({
          userId, statementId: newStatementId(), type: 'investment', description: `Bought ${liveTier.name}`, amount: -liveTier.price,
          status: 'success', date, time, investmentId: invRef.id, createdAt: FieldValue.serverTimestamp()
        });
      } catch (createErr) {
        // Codex-caught real bug: invRef.set() can succeed while the
        // following transactions.add() throws -- the refund below fixes the
        // wallet, but WITHOUT this delete the investments doc stays behind
        // with status:'active', a free plan with no matching debit that
        // would still earn cashback and mature normally.
        await invRef.delete().catch(delErr => {
          console.error(`MONEY-SAFETY: investment ${invRef.id} ledger-row write failed AND the investment doc itself could not be deleted -- a free undebited active investment may be left behind for user ${userId}. Manual fix required.`, delErr.message);
        });
        await uRef.update({ walletBalance: FieldValue.increment(liveTier.price), totalInvested: FieldValue.increment(-liveTier.price), firstInvestmentDone: wasFirstInvestmentDone, ...(isFirstInvestment ? { firstPurchaseDone: false } : {}) }).catch(compErr => {
          console.error(`MONEY-SAFETY: investment ${invRef.id} creation failed AFTER debiting user ${userId} ${liveTier.price}, and the compensating refund ALSO failed -- wallet is short by ${liveTier.price}. Manual fix required.`, compErr.message);
        });
        throw createErr;
      }
    });
    // The referral reward (Level 1 / 2 / 3) is paid now, on the member's first purchase. A failure here must never fail a purchase the
    // member has already paid for: the row stays pending and the 30 second reconciler pays it.
    if (isFirstInvestment || commissionEvery) await creditReferralCommission(invId, userId, liveTier.price).catch(e => console.error('First purchase commission error:', e.message));
    _vipCache.delete(userId);
    if (typeof botReferralOfBuyer === 'function') botReferralOfBuyer(userId);
    res.json({ status: 'success', investmentId: invId, message: `${liveTier.name} purchased for ${fmtMoney(liveTier.price)}` });
  } catch (e) {
    res.status(400).json({ status: 'error', code: e.code, message: e.message });
  }
});
app.get('/investments', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    // subagent-audit-caught: this was the one route that read/settled a
    // member's investments with NO banned check at all, unlike /account,
    // /checkin, /invest/create, /withdraw/request, /bank/*, /redeem,
    // /mission/*. A banned member's still-valid session could keep polling
    // this directly to both see their full plan data and trigger the same
    // on-demand cashback settlement /account does.
    const uSnap = await db.collection('users').doc(uid).get();
    if (!uSnap.exists) return res.status(404).json({ status: 'error', code: 'NOT_FOUND', message: 'User not found' });
    if (uSnap.data().status === 'banned')
      return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    const [snap, products] = await Promise.all([
      db.collection('investments').where('userId', '==', uid).get(), getProducts()
    ]);
    const byKey = new Map(products.map(p => [p.key, p]));
    const investments = snap.docs.map(d => {
      const data = d.data();
      const live = byKey.get(data.tierKey);
      // The commission bookkeeping holds the UPLINE's account ids and amounts: it never goes to the member's phone.
      const { commissionPlan, commissionPaidLevels, commissionPending, commissionBanBlocked, isFirstInvestment, commissionEvery, grantedBy, requestId, ...shown } = data;
      return { id: d.id, ...shown, tierLabel: (live && live.name) || data.tierLabel };
    });
    res.json({ status: 'success', investments });
  } catch (e) {
    res.status(500).json({ status: 'error', message: 'Could not load your products' });
  }
});

// ═══════════════════════════════════════════
// DEPOSIT (the Wave recharge is further down; this part only credits)
// ═══════════════════════════════════════════
const _creditingDeposits = new Set();
// A deposit is only genuinely DONE once the wallet was actually credited --
// status alone reaching 'matched' is not enough, because CLAIM-BEFORE-CREDIT
// below deliberately flips status first and can leave it 'matched' with
// needsManualCredit:true if the wallet write itself then fails. Treating
// bare status==='matched' as "done" (the old behaviour) made that stuck
// state permanently unrecoverable: every future call here, and
// /admin/deposit/force-credit's own guard, both short-circuited on status
// alone and never retried the actual credit.
function depositFullyCredited(d) { return d.status === 'matched' && !d.needsManualCredit; }
// Credited from an approved manual order, a forwarded SMS or an
// admin's hand -- most of which arrive with no region of their own. The
// description stamped on the member's ledger row carries the amount, so it
// is written in the DEPOSITOR's currency.
async function creditDeposit(depDoc, source) {
  const userId = depDoc && depDoc.data() && depDoc.data().userId;
  const credited = await _creditDepositNow(depDoc, source);
  // Only a deposit made under the old rule (first-deposit reward, `commissionBasis: 'deposit'`) can still owe a commission; every newer deposit
  // pays nothing, so the extra database read is skipped.
  if (credited && depDoc && depDoc.data() && depDoc.data().commissionBasis === 'deposit') await creditDepositReferralCommission(depDoc.id, userId).catch(e => console.error('Deposit commission error:', e.message));
  return credited;
}
async function _creditDepositNow(depDoc, source) {
  const dep = depDoc.data();
  if (depositFullyCredited(dep)) return true;
  if (_creditingDeposits.has(depDoc.id)) return false;
  _creditingDeposits.add(depDoc.id);
  try {
    let credited = false, justCredited = false, creditedAmount = 0;
    await withLock('dep:' + depDoc.id, async () => {
      const fresh = await depDoc.ref.get();
      if (!fresh.exists) { credited = false; return; }
      const fd = fresh.data();
      if (depositFullyCredited(fd)) { credited = true; return; }
      const depUserId = fd.userId;
      const depAmount = Number(fd.amount) || 0;
      const retryingStuckCredit = fd.status === 'matched' && fd.needsManualCredit === true;
      // CLAIM-BEFORE-CREDIT: flip to 'matched' before touching the wallet, so
      // a retry from the webhook, the client poll, or the reconciler is a
      // clean no-op instead of a double credit. Skipped when we're already
      // retrying a stuck credit -- status is 'matched' already, re-setting
      // creditedAt would misreport when this deposit actually completed.
      if (!retryingStuckCredit) {
        await depDoc.ref.update({ status: 'matched', needsManualCredit: true, creditedAt: FieldValue.serverTimestamp() });
      }
      // subagent-audit-caught CRITICAL bug: `retryingStuckCredit` only ever
      // gated the status-flip above, never the wallet increment itself --
      // but `needsManualCredit` gets set for TWO different failure reasons
      // (the wallet increment throwing, below; OR the ledger-row step
      // throwing further down, AFTER the wallet was already credited). A
      // retry triggered by the SECOND reason (self-heal poll, reconciler,
      // webhook redelivery, admin force-credit) re-ran this whole function
      // body including the wallet increment -- crediting the same deposit
      // TWICE. `walletCredited` makes the increment itself idempotent
      // regardless of which reason triggered the retry, closing that
      // permanently.
      if (!fd.walletCredited) {
        try {
          // Codex-caught real bug: the wallet increment and the
          // walletCredited:true marker used to be TWO separate writes -- if
          // the increment landed but the process crashed (or this specific
          // write failed) before the marker write, needsManualCredit could
          // stay true with walletCredited still false, and a LATER retry
          // would re-run the increment a second time for the same deposit.
          // updateIf() makes this ONE atomic conditional update: the wallet
          // is only ever incremented if this exact depositId is not already
          // in creditedDepositIds, and the id is added in the SAME atomic
          // operation -- there is no window where one half landed without
          // the other. `applied:false` means this exact credit already
          // happened (a safe, idempotent retry), not an error.
          const applied = await withLock('bal:' + depUserId, async () => {
            const userRef = db.collection('users').doc(depUserId);
            // The member's record is read ONLY for the old first-deposit reward (a deposit made under that rule); every newer deposit skips this database trip.
            const user = fd.commissionBasis === 'deposit' ? await userRef.get() : null;
            const referral = {};
            if (fd.commissionBasis === 'deposit' && user && user.exists && !(user.data().creditedDepositIds || []).length && !user.data().firstReferralDepositId) {   // first REAL deposit: an admin credit also raises totalDeposited and must not use up the referrer's commission
              // Preserve existing first-investment commissions across the
              // changeover. Buying a new asset never creates a second bonus.
              const legacy = await db.collection('investments').where('userId', '==', depUserId).where('isFirstInvestment', '==', true).get();
              const alreadyQualified = legacy.docs.some(d => {
                const inv = d.data();
                return inv.commissionBasis !== 'deposit' && (inv.commissionPending === true || (inv.commissionPaidLevels || []).length > 0);
              });
              if (!alreadyQualified) referral.firstReferralDepositId = depDoc.id;
            }
            return userRef.updateIf({ creditedDepositIds: { $ne: depDoc.id } }, {
              walletBalance: FieldValue.increment(depAmount), totalDeposited: FieldValue.increment(depAmount),
              creditedDepositIds: FieldValue.arrayUnion(depDoc.id), ...referral,
            });
          });
          if (!applied) {
            // Codex-caught real bug (2nd money-flow audit): updateIf()
            // returning false means EITHER "already applied" (the idempotency
            // token is already there -- genuinely safe) OR "no document
            // matched _id at all" (the user was deleted) -- these are NOT the
            // same thing, but this used to treat every false as the safe
            // case. If the user document is gone, the money has nowhere to
            // go; blindly marking walletCredited:true here would silently
            // and permanently lose it with no further retry ever attempted.
            // Re-read to tell the two cases apart before trusting a false as
            // safe -- an extremely narrow window in practice (would require
            // /admin/user/delete's own in-flight-deposit guard to somehow
            // miss a deposit mid-credit), but a real distinction to make
            // regardless of how rarely it's hit.
            const recheck = await db.collection('users').doc(depUserId).get();
            const tokenPresent = recheck.exists && (recheck.data().creditedDepositIds || []).includes(depDoc.id);
            if (!tokenPresent) {
              throw new Error(`Deposit ${depDoc.id} wallet credit could not be verified -- user ${depUserId} document is missing (or the idempotency token is absent) after updateIf() reported no match.`);
            }
            console.warn(`Deposit ${depDoc.id} wallet credit already applied (idempotent retry) -- skipped re-incrementing.`);
          }
          await depDoc.ref.update({ walletCredited: true });
        } catch (creditErr) {
          await depDoc.ref.update({ needsManualCredit: true }).catch(() => {});
          console.error(`DEPOSIT CREDIT FAILED (needs manual credit) dep=${depDoc.id} user=${depUserId} amount=${depAmount}:`, creditErr.message);
          throw creditErr;
        }
      }
      // The ledger row was already created up front, at deposit-request
      // time (mirrors the withdrawal flow) -- find it by depositId and flip
      // it to Success rather than adding a second row. Idempotent by
      // design (find-or-create keyed on depositId, not on a one-shot
      // "did we already add a row" branch), so retrying this after a
      // transient failure -- the ledger write itself throwing right after
      // the wallet was already credited, or a very old deposit that
      // predates this row existing at all -- can never leave the deposit
      // permanently invisible in Records, which is exactly the bug the
      // owner hit ("deposits are not recorded why").
      try {
        const txSnap = await db.collection('transactions').where('depositId', '==', depDoc.id).limit(5).get();
        if (!txSnap.empty) {
          // Codex-caught real bug: if this row had already been zeroed by
          // markDepositFailed() (a stale FAILED verdict, later overridden
          // by a genuine success or an owner's force-credit), only status/
          // description were restored here -- amount stayed at the 0 that
          // failure left behind. computeRealTotals()/recountAllTotals() sum
          // `amount`, not `displayAmount`, so this deposit would silently
          // contribute nothing to totalDeposited even though the wallet was
          // just credited the full amount -- and a later "Recalculate
          // totals" run would then WRITE that too-low figure into the
          // user's real totalDeposited, turning a display-only gap into
          // stored corruption. Restore both fields explicitly so a success
          // outcome always means the ledger row reflects what actually
          // happened, regardless of what state it was in before.
          await Promise.all(txSnap.docs.map(txDoc => txDoc.ref.update({
            status: 'success', description: `Deposit: Success (${fmtMoney(depAmount)})`,
            amount: depAmount, displayAmount: depAmount,
          })));
        } else {
          const { date, time } = nowStr();
          await db.collection('transactions').add({
            userId: depUserId, statementId: newStatementId(), type: 'deposit', description: `Deposit: Success (${fmtMoney(depAmount)})`,
            amount: depAmount, displayAmount: depAmount, status: 'success', date, time, ref: fd.ref, depositId: depDoc.id,
            createdAt: FieldValue.serverTimestamp()
          });
        }
      } catch (ledgerErr) {
        // Wallet is already credited above -- never let a ledger-row
        // hiccup here look like the deposit never happened. Flag for
        // retry the same way a wallet-increment failure does; the
        // status-poll's own self-heal branch (and the periodic
        // reconciler) will retry this exact idempotent update next time.
        await depDoc.ref.update({ needsManualCredit: true }).catch(() => {});
        console.error(`DEPOSIT LEDGER ROW UPDATE FAILED (needs manual credit) dep=${depDoc.id} user=${depUserId} amount=${depAmount}:`, ledgerErr.message);
        throw ledgerErr;
      }
      await depDoc.ref.update({ needsManualCredit: FieldValue.delete() }).catch(() => {});
      credited = true; justCredited = true; creditedAmount = depAmount;
    });
    // Only on a REAL new credit (never an idempotent replay/no-op) -- a
    // retried webhook/poll must never fire a duplicate push for the same money.
    if (justCredited) {
      markDepositAttemptSucceeded(dep.userId);
      // One timing line per real credit, so the pm2 log shows how long after the member submitted it the money landed.
      try {
        const made = tsMillis(dep.createdAt);
        console.log(`Deposit ${dep.ref || depDoc.id} (${dep.provider || 'manual'}) credited` + (made ? ` ${((Date.now() - made) / 1000).toFixed(1)}s after it was submitted` : ''));
      } catch (_) {}
      // Names the member so the alert is useful on a lock screen; the lookup is
      // best-effort and never delays or blocks the credit that already happened.
      db.collection('users').doc(String(dep.userId)).get().then(u => {
        const who = u.exists && u.data().phone ? ' by ' + u.data().phone : '';
        return sendAdminPush('Deposit completed', `${fmtMoney(creditedAmount)} credited${who || ' to a wallet'}`, { type: 'deposit', depositId: depDoc.id });
      }).catch(() => sendAdminPush('Deposit completed', `${fmtMoney(creditedAmount)} credited to a wallet`, { type: 'deposit', depositId: depDoc.id })).catch(() => {});
    }
    return credited;
  } finally { _creditingDeposits.delete(depDoc.id); }
}

// ═══════════════════════════════════════════
// WITHDRAWAL (paid by hand by the admin: Wave)
// ═══════════════════════════════════════════
const _withdrawInFlight = new Set();
const _witRequestInFlight = new Set();
// The Trade Password set at registration is the ONLY PIN in Snack -- it
// gates every actual money-moving withdrawal request. It no longer gates
// binding/removing a withdrawal account (owner, Round 39: "remove pin
// putting here, only it will be on Withdrawals") -- saving/removing a
// payout destination doesn't move money by itself, see /bank/save and
// /bank/delete for that change.
const PIN_LOCK_MS = 15 * 60 * 1000;
const PIN_MAX_FAILS = 5;
// Snack has NO Trade Password (owner: "Remove trade password"): sign-up and the Withdraw page never ask for one, so the check always passes.
// SNACK_TRADE_PIN=1 turns the old behaviour back on (used only by the old pin tests).
async function pinCheck(userId, pin0) {
  if (process.env.SNACK_TRADE_PIN !== '1') return { ok: true };
  const pin = textOf(pin0);
  if (!/^\d{6}$/.test(pin))
    return { ok: false, code: 'INVALID_PIN', message: 'Enter your 6-digit Trade Password.' };
  return withLock('pin:' + userId, async () => {
    const uRef = db.collection('users').doc(userId);
    const snap = await uRef.get();
    if (!snap.exists) return { ok: false, code: 'NOT_FOUND', message: 'Account not found' };
    const u = snap.data();
    const now = Date.now();
    if (u.pinLockedUntil && tsMillis(u.pinLockedUntil) > now) {
      const mins = Math.ceil((tsMillis(u.pinLockedUntil) - now) / 60000);
      return { ok: false, code: 'LOCKED', message: `Too many wrong transaction password attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` };
    }
    if (!u.transactionPinHash) return { ok: false, code: 'NO_PIN', message: 'No Trade Password is set on this account.' };
    if (!(await scryptVerifyAsync(pin, u.transactionPinHash))) {
      const fails = (u.pinFailCount || 0) + 1;
      const update = { pinFailCount: fails };
      let locked = false;
      if (fails >= PIN_MAX_FAILS) { update.pinLockedUntil = new Date(now + PIN_LOCK_MS); update.pinFailCount = 0; locked = true; }
      await uRef.update(update);
      return { ok: false, code: locked ? 'LOCKED' : 'WRONG_PIN', message: locked ? `Too many wrong transaction password attempts. Try again in ${PIN_LOCK_MS / 60000} minutes.` : 'Wrong Trade Password.' };
    }
    await uRef.update({ pinFailCount: 0 });
    return { ok: true };
  });
}
// Caller holds bal:<userId>. A restart can finish a charged request, but
// must never charge an unconfirmed request on the member's behalf.
async function finishWithdrawalCreation(witRef, userId) {
  const snap = await witRef.get();
  if (!snap.exists || snap.data().status !== 'creating') return;
  const w = snap.data();
  const user = await db.collection('users').doc(userId).get();
  if (!user.exists) throw new Error('Withdrawal owner is unavailable');
  if (!(user.data().debitedWithdrawalIds || []).includes(witRef.id)) {
    await witRef.updateIf({ status: 'creating' }, { status: 'declined', failureReason: 'The request was not charged. No payment was sent.' });
    return;
  }
  await db.collection('transactions').doc('withdrawal:' + witRef.id).createIfAbsent({
    userId, statementId: newStatementId(), type: 'withdraw', description: `Withdrawal: Processing (${fmtMoney(w.amount)})`,
    amount: -w.amount, displayAmount: -w.amount, status: 'pending', date: w.date, time: w.time, ref: w.ref,
    withdrawalId: witRef.id, createdAt: FieldValue.serverTimestamp()
  });
  await witRef.updateIf({ status: 'creating' }, { status: 'pending' });
}
async function reconcileWithdrawalCreations() {
  const snap = await db.collection('withdrawals').where('status', '==', 'creating').orderBy('createdAt', 'asc').limit(100).get();
  for (const doc of snap.docs) {
    const userId = doc.data().userId;
    try { await withLock('bal:' + userId, () => finishWithdrawalCreation(doc.ref, userId)); }
    catch (e) { console.error('Withdrawal creation recovery failed:', doc.id, e.message); }
  }
}
app.post('/withdraw/request', async (req, res) => {
  const userId = await verifyAuthFresh(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  if (_witRequestInFlight.has(userId))
    return res.status(429).json({ status: 'error', message: 'A withdrawal is already being processed. Please wait a moment.' });
  if (_userBeingDeleted.has(userId))
    return res.status(400).json({ status: 'error', message: 'This account is currently being processed. Try again shortly.' });
  _witRequestInFlight.add(userId);
  let witId;
  try {
    const amt = paymentAmount(req.body.amount);
    if (isNaN(amt) || amt <= 0) return res.status(400).json({ status: 'error', message: 'Invalid amount' });
    if (amt > MAX_MONEY_AMOUNT) return res.status(400).json({ status: 'error', message: `The amount is too high (max. ${fmtMoney(MAX_MONEY_AMOUNT)}).` });
    const rawNetwork = String(req.body.network || '').trim();
    if (!rawNetwork) return res.status(400).json({ status: 'error', message: 'Bind a withdrawal account first.' });
    // A wallet (Wave) is a phone number; the bound-account lookup below is the real gate (it must be one of the member's saved cards).
    const destValue = NETWORK_NAMES.has(rawNetwork) ? cleanPhone(textOf(req.body.phone)) : (isBankNetwork(rawNetwork) ? String(textOf(req.body.phone) || '').replace(/\s+/g, '').trim() : '');
    if (!destValue) return res.status(400).json({ status: 'error', message: 'Bind a withdrawal account first.' });
    const sett = await getSettings();
    // The withdrawal hours, enforced here and not only shown in the app. A member the owner marked "withdraw any time" (Admin > Users) is not held
    // to the hours or to the daily number of withdrawals; every other rule still applies to them.
    const win = withdrawWindowState(sett, Date.now());
    const anyFlagSnap = await db.collection('users').doc(userId).get();
    const unrestricted = anyFlagSnap.exists && anyFlagSnap.data().withdrawAnytime === true;
    if (win.enabled && !win.open && !unrestricted)
      return res.status(400).json({ status: 'error', code: 'WINDOW_CLOSED',
        message: `Withdrawals are open from ${win.from} to ${win.to}. Please come back then.` });
    if (amt < sett.minWithdraw) return res.status(400).json({ status: 'error', message: `The minimum withdrawal is ${fmtMoney(sett.minWithdraw)}` });
    // Checked HERE, not only in the app: the client's own check is a
    // courtesy so a member sees the rule before submitting, but /withdraw/
    // request is a plain authenticated POST and the amount in its body is
    // whatever the caller chose to send.
    const wMult = Math.max(0, Math.floor(Number(sett.withdrawMultiple) || 0));
    if (wMult > 0 && amt % wMult !== 0) {
      const low = Math.floor(amt / wMult) * wMult, high = low + wMult;
      return res.status(400).json({ status: 'error',
        message: `The withdrawal must be a multiple of ${fmtMoney(wMult)}. Try ${fmtMoney(Math.max(low, sett.minWithdraw))} or ${fmtMoney(high)}.` });
    }
    // Trade Password gate. The six-digit Trade Password chosen at sign-up is asked
    // on the Withdraw screen and checked HERE, before anything is charged:
    // pinCheck() verifies the scrypt hash and locks the account for 15 minutes
    // after 5 wrong tries (a 6-digit code has only a million values, so the
    // lock is what makes it a real gate). The app's own check is a courtesy.
    const pinResult = await pinCheck(userId, req.body.pin);
    if (!pinResult.ok)
      return res.status(pinResult.code === 'LOCKED' ? 429 : 400).json({ status: 'error', code: pinResult.code, message: pinResult.message });
    const boundSnap = await db.collection('bankAccounts')
      .where('userId', '==', userId).where('network', '==', rawNetwork).where('phone', '==', destValue).limit(1).get();
    if (boundSnap.empty)
      return res.status(400).json({ status: 'error', code: 'UNBOUND_ACCOUNT', message: 'That withdrawal account isn\'t saved to your profile. Bind it first, then try again.' });
    const holder = boundSnap.docs[0].data().holder;

    const feePct = Number(sett.withdrawFeePct);
    if (!Number.isFinite(feePct) || feePct < 0 || feePct >= 100) throw new Error('Withdraw fees are unavailable. Contact support.');
    if (Number(sett.maxWithdraw) > 0 && amt > Number(sett.maxWithdraw)) throw new Error(`The maximum withdrawal is ${fmtMoney(sett.maxWithdraw)}`);
    const fee = Math.round(amt * feePct / 100);
    const net = amt - fee;
    if (net <= 0) throw new Error('The withdrawal amount is too low after the fee.');
    const ref = await uniqueRef(await mobileMoneyRefPrefix());
    // This adapter has no real multi-document rollback. Persist the request
    // first, then charge once with a durable token that recovery can inspect.
    await withLock('bal:' + userId, async () => {
      const uRef = db.collection('users').doc(userId);
      const fresh = await uRef.get();
      if (!fresh.exists) throw new Error('User not found');
      if (fresh.data().status === 'banned') { const banErr = new Error('Account suspended. Contact customer service.'); banErr.code = 'BANNED'; throw banErr; }
      if (fresh.data().registrationDone === false) throw new Error('Finish your registration before withdrawing.');
      if (sett.requireInvestToWithdraw !== false && (fresh.data().totalInvested || 0) <= 0)
        throw new Error('Buy at least one product before you can withdraw.');
      const bal = fresh.data().walletBalance || 0;
      if (round2(bal) < amt) {
        logSecurityEvent(userId, 'withdraw_insufficient_funds', { attempted: amt, balance: bal });
        throw new Error(`Insufficient balance, you have ${fmtMoney(bal)}`);
      }
      // ONE UNRESOLVED WITHDRAWAL AT A TIME. Owner: "no requesting another
      // withdrawal yet another one is on pending, so one should have got his
      // processing one to be paid then requests another."
      //
      // Inside the balance lock and before the debit, so two taps cannot both
      // find nothing pending. The three statuses are exactly the ones
      // /admin/withdrawals/list treats as unresolved -- 'processed' and
      // 'rejected' are finished and must not block anything, or a member's
      // first ever withdrawal would be their last.
      const openSnap = await db.collection('withdrawals')
        .where('userId', '==', userId).where('status', 'in', ['creating', 'pending', 'sending', 'processing'])
        .limit(1).get();
      if (!openSnap.empty) {
        const w = openSnap.docs[0].data();
        const e = new Error(`You already have a withdrawal of ${fmtMoney(w.amount || 0)} pending. Once it is paid, you can request another.`);
        e.code = 'WITHDRAW_PENDING';
        throw e;
      }
      const maxPerDay = Number(sett.maxWithdrawalsPerDay) || 0;
      if (maxPerDay > 0 && !unrestricted) {
        const today = nowStr().date;
        const todaySnap = await db.collection('withdrawals').where('userId', '==', userId).where('date', '==', today).get();
        // A declined request was refunded in full and paid nothing, so it must not
        // use up the member's allowance (a provider failure would otherwise lock
        // them out of trying again until tomorrow).
        const usedToday = todaySnap.docs.filter(d => d.data().status !== 'declined').length;
        if (usedToday >= maxPerDay)
          throw new Error(`You have reached the daily limit of ${maxPerDay} withdrawal${maxPerDay === 1 ? '' : 's'}. Try again tomorrow.`);
      }
      const witRef = db.collection('withdrawals').doc();
      witId = witRef.id;
      const { date, time } = nowStr();
      // Persist a non-payable recovery record before the debit. The debit and
      // its token are one atomic user update; ledger failures never refund a
      // request that an administrator could still send.
      await witRef.set({ userId, amount: amt, fee, net, holder, network: rawNetwork, phone: destValue, ref,
        status: 'creating', regionKey: currentRegionKey(), date, time, createdAt: FieldValue.serverTimestamp() });
      const debited = await uRef.updateIf({ walletBalance: { $gte: amt - 0.005 }, status: { $ne: 'banned' }, debitedWithdrawalIds: { $ne: witId } }, {
        walletBalance: FieldValue.increment(-amt), debitedWithdrawalIds: FieldValue.arrayUnion(witId)
      });
      if (!debited) {
        // Nothing was charged: close the row at once (it would block the next request until the reconciler declines it) and give the real reason.
        await witRef.updateIf({ status: 'creating' }, { status: 'declined', failureReason: 'Not charged: the balance or the account changed' }).catch(() => {});
        witId = undefined;
        const err = new Error('Your balance or account status changed. Please refresh and try again.');
        throw err;
      }
      await finishWithdrawalCreation(witRef, userId);
    });
    sendAdminPush('New withdrawal request', `${fmtMoney(amt)} requested via ${rawNetwork}`, { type: 'withdrawal', withdrawalId: witId }, { quickApprove: true }).catch(() => {});
    res.json({ status: 'success', withdrawalId: witId, reference: ref, net, message: 'Withdrawal requested, processing now' });
  } catch (e) {
    if (witId) return res.status(503).json({ status: 'error', code: 'WITHDRAWAL_RECOVERY_PENDING', withdrawalId: witId, message: 'Your withdrawal request is being checked. Check Transaction Statement before submitting again.' });
    res.status(400).json({ status: 'error', code: e.code, message: e.message });
  } finally { _witRequestInFlight.delete(userId); }
});
// `refunded` MUST be the real, confirmed result of the wallet-side refund
// (declineWithdrawalAndRefund's/completeWithdrawalRefund's own return value)
// -- not just "did the status become declined." Zeroing this row's amount
// is what tells /admin/integrity's ledger sum "this debit has been
// reversed"; doing that before the wallet refund has actually landed
// (e.g. it failed and fell through to the reconciler) makes the ledger
// claim the money's back when it isn't yet, producing exactly the
// walletBalance-vs-ledger mismatch this was found from. When refunded is
// false, the row is left as its real, still-outstanding debit (with an
// honest "refund pending" description) until a later call — from the
// reconciler, once completeWithdrawalRefund actually succeeds — finalizes
// it with refunded:true.
async function finalizeWithdrawalTransactionRecord(withdrawalId, outcome, refunded) {
  return _finalizeWithdrawalTxNow(withdrawalId, outcome, refunded);
}
async function _finalizeWithdrawalTxNow(withdrawalId, outcome, refunded) {
  try {
    const txSnap = await db.collection('transactions').where('withdrawalId', '==', withdrawalId).limit(10).get();
    if (txSnap.empty) return;
    const newStatus = outcome === 'processed' ? 'success' : 'failed';
    const statusLabel = outcome === 'processed' ? 'Success' : (refunded ? 'Failed, refunded' : 'Failed, refund pending');
    await Promise.all(txSnap.docs.map(txDoc => {
      // Rebuilt fresh from the row's own stored amount rather than editing
      // the old text -- simpler and no longer coupled to the exact
      // "processing" suffix the description used to always end with.
      const amt = Math.abs(Number(txDoc.data().amount) || 0);
      const update = { status: newStatus, description: `Withdrawal: ${statusLabel} (${fmtMoney(amt)})` };
      if (newStatus === 'failed' && refunded) update.amount = 0; // wallet was CONFIRMED refunded in full, zero this row so the ledger sum stays correct
      return txDoc.ref.update(update);
    }));
  } catch (e) { console.warn('finalizeWithdrawalTransactionRecord (non-critical):', e.message); }
}
// Applies the wallet-side refund recorded on a declined withdrawal
// (refundPending + refundAmount/refundNetToUnwind, set atomically together
// with the 'declined' status transition by declineWithdrawalAndRefund
// below) and clears refundPending once it lands. Idempotent and safe to
// call again on the same withdrawal -- re-reads the doc and does nothing if
// refundPending is already false, so both the original decline call and a
// later reconciler retry can safely call this without double-refunding.
// Returns true once refundPending is CONFIRMED false (whether it just now
// cleared it, or it was already clear) -- callers use this to know whether
// it's actually safe to zero this withdrawal's transaction-ledger row (see
// finalizeWithdrawalTransactionRecord's own comment for why that must wait).
async function completeWithdrawalRefund(witRef, userId) {
  try {
    const fresh = await witRef.get();
    if (!fresh.exists || !fresh.data().refundPending) return true;
    const fd = fresh.data();
    // Codex-caught real bug: this used to be TWO separate writes -- credit
    // the wallet, THEN (a separate call, its failure swallowed by .catch)
    // clear refundPending. If clearing the marker failed for any reason
    // (not just a crash -- any transient write error), refundPending
    // stayed true forever, and reconcileStuckWithdrawalRefunds() (which
    // scans for exactly refundPending:true every 30s) would call this
    // function again, see refundPending still true, and credit the SAME
    // refund a second time -- and again on every tick after that, with no
    // limit. updateIf() makes the wallet credit and the "this exact
    // withdrawal has been refunded" claim ONE atomic conditional update,
    // the same pattern creditDeposit() now uses: the wallet is only ever
    // credited if this withdrawalId is not already in
    // refundedWithdrawalIds, and the id is added in that same atomic
    // operation. `applied:false` means this exact refund already landed
    // (a safe, idempotent retry), not an error.
    const uRef = db.collection('users').doc(userId);
    const updates = { walletBalance: FieldValue.increment(fd.refundAmount || 0), refundedWithdrawalIds: FieldValue.arrayUnion(witRef.id) };
    if (fd.refundNetToUnwind) updates.totalWithdrawn = FieldValue.increment(-fd.refundNetToUnwind);
    const applied = await uRef.updateIf({ refundedWithdrawalIds: { $ne: witRef.id } }, updates);
    if (!applied) {
      // Codex-caught real bug (2nd money-flow audit): updateIf() returning
      // false means EITHER "already applied" (the token's already there --
      // genuinely safe) OR "no document matched _id at all" (the user was
      // deleted) -- treating every false as safe used to let this function
      // clear refundPending and return true even when the refund never
      // actually landed anywhere, which would then let the caller zero the
      // withdrawal's own ledger row (finalizeWithdrawalTransactionRecord),
      // permanently erasing any trace that a refund was ever owed. Re-check
      // which case this actually is before trusting it.
      const recheck = await uRef.get();
      const tokenPresent = recheck.exists && (recheck.data().refundedWithdrawalIds || []).includes(witRef.id);
      if (!tokenPresent) {
        console.error(`MONEY-SAFETY: withdrawal refund ${witRef.id} could not be verified -- user ${userId} document is missing (or the idempotency token is absent) after updateIf() reported no match. refundPending stays true.`);
        return false;
      }
      console.warn(`Withdrawal refund ${witRef.id} already applied (idempotent retry) -- skipped re-crediting.`);
    }
    await witRef.update({ refundPending: FieldValue.delete(), refundAmount: FieldValue.delete(), refundNetToUnwind: FieldValue.delete() }).catch(() => {});
    return true;
  } catch (e) {
    console.error(`MONEY-SAFETY: withdrawal refund failed for ${witRef.id} user ${userId} -- refundPending stays true, the reconciler will retry.`, e.message);
    return false;
  }
}
// Declines a withdrawal (only from one of fromStatuses, else a no-op — lets
// every caller pass the SAME status guard it already checked outside the
// lock without re-duplicating that logic) and refunds its full gross amount.
// The status flip + a durable refundPending marker land in ONE atomic
// single-document update (Mongo's updateOne is atomic per document even
// without M0's missing multi-document transactions); the wallet refund is a
// separate write right after it. If that second write fails -- a network
// blip, a process crash -- the withdrawal is left 'declined' with
// refundPending:true instead of silently declined-and-unrefunded with no
// trace: reconcileStuckWithdrawalRefunds (in the periodic reconciler) scans
// for exactly that and retries it.
// Returns { declined, refunded } -- `declined` is whether the status
// transition happened at all; `refunded` is the real signal callers need
// before they're allowed to zero the ledger row (see
// finalizeWithdrawalTransactionRecord). These used to be conflated into one
// boolean that only ever meant "declined" -- every call site either ignored
// it or (worse, at /admin/withdraw/reject) treated it AS "refunded", which
// was wrong the moment the wallet-side write failed and fell through to the
// reconciler: the ledger row got zeroed immediately regardless, silently
// telling /admin/integrity the money had already gone back when the wallet
// was still short by the full amount until the reconciler's later retry
// caught up -- a real, reproducible source of the "wallet balance ≠ ledger"
// mismatches the owner reported.
// declinedBy is only ever supplied by a real admin action (/admin/withdraw/
// reject) -- every other call site is a system/reconciler-driven decline
// (a provider-side failure, not a person's decision), so it's left unset
// there rather than attributed to a made-up actor.
async function declineWithdrawalAndRefund(witRef, userId, reason, fromStatuses, declinedBy) {
  let didDecline = false, refunded = false;
  await withLock('bal:' + userId, async () => {
    const fresh = await witRef.get();
    if (!fresh.exists || !fromStatuses.includes(fresh.data().status)) return;
    const fd = fresh.data();
    const netToUnwind = fd.status === 'processing' ? fd.net : 0;
    const updates = { status: 'declined', failureReason: reason, refundPending: true, refundAmount: fd.amount, refundNetToUnwind: netToUnwind };
    if (declinedBy) { updates.declinedBy = declinedBy; updates.declinedAt = FieldValue.serverTimestamp(); }
    await witRef.update(updates);
    didDecline = true;
    refunded = await completeWithdrawalRefund(witRef, userId);
  });
  return { declined: didDecline, refunded };
}
// Guarded transition to 'processed' — shares the SAME 'bal:'+userId lock key
// every failure/refund path already uses, so a success and a failure branch
// can never race each other into disagreeing about the final outcome.
async function markWithdrawalProcessed(witRef, userId) {
  let didTransition = false;
  await withLock('bal:' + userId, async () => {
    const fresh = await witRef.get();
    if (!fresh.exists) return;
    const status = fresh.data().status;
    // A row left on 'sending' by an older build can still be settled here, so 'sending' is accepted as well as 'processing'.
    if (status !== 'processing' && status !== 'sending') return;
    await witRef.update({ status: 'processed', processedAt: FieldValue.serverTimestamp() });
    didTransition = true;
    if (status === 'sending') {
      // A withdrawal reaching 'processed' straight from 'sending' skipped
      // the normal 'sending'->'processing' step, which is the ONLY place
      // totalWithdrawn is ordinarily incremented (processWithdrawalCore) --
      // without this, it would self-heal to 'processed' with totalWithdrawn
      // never touched, permanently missing this payout's net from the stat.
      try {
        await db.collection('users').doc(userId).update({ totalWithdrawn: FieldValue.increment(fresh.data().net || 0) });
      } catch (twErr) {
        console.error(`MONEY-SAFETY: totalWithdrawn increment failed after self-healing withdrawal ${witRef.id} from 'sending' -- user ${userId} is missing their net in totalWithdrawn. Backfill by hand.`, twErr.message);
      }
    }
  });
  return didTransition;
}
// Started by an ADMIN, whose own request region is whichever host the panel
// is on -- but every amount in the replies and in the member's ledger row
// belongs to the MEMBER. The region is switched to theirs as soon as the
// withdrawal document names them.
// ═══════════════════════════════════════════
// SEND (mark as paid): the admin pays the member by hand from the Wave app, then records it here.
// ═══════════════════════════════════════════
async function processWithdrawalCore(withdrawalId, processedBy) {
  try {
    const pre = await db.collection('withdrawals').doc(withdrawalId).get();
    if (!pre.exists) return { code: 404, body: { status: 'error', message: 'Withdrawal not found' } };
    return await _processWithdrawalNow(withdrawalId, processedBy);
  } catch (e) {
    console.error('Withdrawal processing failed:', e.message);
    return { code: 503, body: { status: 'error', message: 'Could not process the payout. Please retry shortly.' } };
  }
}
async function _processWithdrawalNow(withdrawalId, processedBy) {
  if (_withdrawInFlight.has(withdrawalId))
    return { code: 409, body: { status: 'error', message: 'Another admin is already acting on this withdrawal. Check the list in a moment.' } };
  _withdrawInFlight.add(withdrawalId);
  try {
    const witRef = db.collection('withdrawals').doc(withdrawalId);
    const witSnap = await witRef.get();
    if (!witSnap.exists) return { code: 404, body: { status: 'error', message: 'Withdrawal not found' } };
    const wit = witSnap.data();
    if (wit.status !== 'pending') return { code: 400, body: { status: 'error', message: `Cannot send, the status is '${wit.status}'` } };

    // Every payout is made by hand: the admin sends the money from their own Wave account and then records that here.
    // So this call never contacts any payment provider -- it only writes down a payment that has ALREADY happened outside the system.
    //
    // Everything after the status flip is identical to the sandbox path
    // just below (straight to 'processed', totalWithdrawn incremented once,
    // ledger row finalised), because the shape is the same: a payout that
    // is already final by the time we hear about it, with no 'processing'
    // stage to wait on and nothing for the reconcilers to poll.
    {
      // Atomic conditional flip, not read-then-write: this is the one place
      // a repeat call could double-count totalWithdrawn, and the status
      // check above ran outside any lock. updateIf only matches while the
      // withdrawal is still 'pending', so a second call writes nothing and
      // is told the status changed instead of incrementing again.
      const claimed = await witRef.updateIf({ status: 'pending' }, {
        status: 'processed', payoutMethod: 'manual',
        processedBy, processedAt: FieldValue.serverTimestamp(),
      });
      if (!claimed) {
        const now = await witRef.get();
        return { code: 400, body: { status: 'error', message: `Cannot mark paid, the status is '${now.exists ? now.data().status : 'missing'}'` } };
      }
      await withLock('bal:' + wit.userId, async () => {
        try {
          await db.collection('users').doc(wit.userId).update({ totalWithdrawn: FieldValue.increment(wit.net) });
        } catch (twErr) {
          console.error(`MONEY-SAFETY: totalWithdrawn increment failed AFTER manual withdrawal ${withdrawalId} was marked paid — user ${wit.userId} is missing +${wit.net} in their totalWithdrawn stat. Backfill by hand.`, twErr.message);
        }
      });
      await finalizeWithdrawalTransactionRecord(withdrawalId, 'processed');
      return {
        code: 200,
        body: { status: 'success', manual: true, message: `Recorded as paid by hand: ${fmtMoney(wit.net)} to ${wit.phone}` },
        meta: { amount: wit.net, dest: wit.phone, userId: wit.userId, payoutMethod: 'manual' },
      };
    }

  } catch (e) {
    console.error('Process withdrawal error:', e.message);
    return { code: 500, body: { status: 'error', message: e.message } };
  } finally { _withdrawInFlight.delete(withdrawalId); }
}
app.post('/admin/withdraw/process', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const withdrawalId = String(req.body.withdrawalId || '');
  if (!withdrawalId) return res.status(400).json({ status: 'error', message: 'withdrawalId required' });
  // Owner: "l can't see who manually approved the withdrawal, everywhere
  // shows owner, owner yet admins are available" -- this hardcoded the
  // literal string 'owner' regardless of which real staff account actually
  // clicked Send, so the "processed by X" line the admin UI already shows
  // was never telling the truth once more than one admin existed.
  const result = await processWithdrawalCore(withdrawalId, req.adminUser?.username || 'owner');
  if (result.code === 200) logAdminAction(req, 'withdrawal_processed', { withdrawalId, ...result.meta });
  res.status(result.code).json(result.body);
});
// ---------- WITHDRAWAL NUMBER CHECK (MarzPay Phone Verification; the Uganda copy only) ----------
// The member adds a mobile-money number and taps Verify: MarzPay answers the name registered on that number, and that name (not what was typed) becomes the account holder. A number with no
// registered name is refused. If the check itself is unavailable (the business is not subscribed, the key or server address is not allowed, the service is busy, the day's cap is reached)
// saving still works with the name the member typed, so a problem on the gateway never stops withdrawals. The server asks MarzPay itself when a number is saved: nothing the app says
// about a name is trusted. Every lookup is billed, so what was learned is cached (a name 90 days, "no name" 6 hours), a day's total is capped (Admin > Settings; 0 = none) and a member
// may look up only a few new numbers a day (a name lookup must not become a way to find out who owns any number).
const VERIFY_NAME_TTL = 90 * 24 * 3600 * 1000, VERIFY_NONE_TTL = 6 * 3600 * 1000;
const VERIFY_MEMBER_DAILY = Number(process.env.SNACK_VERIFY_MEMBER_DAILY) > 0 ? Math.floor(Number(process.env.SNACK_VERIFY_MEMBER_DAILY)) : 6;
const verifyOn = sett => VERIFY_FEATURE && !!sett && sett.walletVerify !== false && marz.configured();
const ugDayKey = () => new Date(Date.now() + DEFAULT_REGION.utcOffsetMin * 60000).toISOString().slice(0, 10);
async function takeVerifyBudget(cap) {
  const c = Math.max(0, Math.floor(Number(cap)));
  return withLock('verifybudget', async () => {
    const ref = db.collection('verifyLog').doc(ugDayKey()), snap = await ref.get(), used = snap.exists ? (Number(snap.data().count) || 0) : 0;
    if (!(used < c)) return false;
    await ref.set({ count: used + 1, day: ugDayKey() }); return true;
  });
}
async function giveBackVerifyBudget() {
  return withLock('verifybudget', async () => { const ref = db.collection('verifyLog').doc(ugDayKey()), snap = await ref.get(), used = snap.exists ? (Number(snap.data().count) || 0) : 0; if (used > 0) await ref.set({ count: used - 1, day: ugDayKey() }); });
}
async function verifyBudgetState() {
  const sett = await getSettings(), snap = await db.collection('verifyLog').doc(ugDayKey()).get();
  return { used: snap.exists ? (Number(snap.data().count) || 0) : 0, cap: Math.max(0, Math.floor(Number(sett.verifyDailyCap) || 0)) };
}
async function takeVerifyMember(userId) {
  return withLock('verifymember:' + userId, async () => {
    const ref = db.collection('verifyLog').doc(ugDayKey() + ':' + userId), snap = await ref.get(), used = snap.exists ? (Number(snap.data().count) || 0) : 0;
    if (used >= VERIFY_MEMBER_DAILY) return false;
    await ref.set({ count: used + 1, day: ugDayKey(), userId }); return true;
  });
}
async function giveBackVerifyMember(userId) {
  return withLock('verifymember:' + userId, async () => { const ref = db.collection('verifyLog').doc(ugDayKey() + ':' + userId), snap = await ref.get(), used = snap.exists ? (Number(snap.data().count) || 0) : 0; if (used > 0) await ref.set({ count: used - 1, day: ugDayKey(), userId }); });
}
// One lookup: { ok:true, name } | { ok:false, kind } where kind is not_registered | member_limit | cap | not_subscribed | bad_key | unavailable. `phone` is the cleaned +256 form.
async function lookupWalletName(userId, phone, sett) {
  const digits = String(phone).replace(/\D/g, '');
  return withLock('verifyphone:' + digits, async () => {
    const cref = db.collection('phoneNames').doc(digits), cs = await cref.get(), now = Date.now();
    if (cs.exists) {
      const c = cs.data() || {};
      if (c.name && now - (Number(c.at) || 0) < VERIFY_NAME_TTL) return { ok: true, name: String(c.name), cached: true };
      if (c.notRegistered && now - (Number(c.at) || 0) < VERIFY_NONE_TTL) return { ok: false, kind: 'not_registered', cached: true };
    }
    if (!(await takeVerifyMember(userId))) return { ok: false, kind: 'member_limit' };
    if (!(await takeVerifyBudget(sett.verifyDailyCap))) { await giveBackVerifyMember(userId).catch(() => {}); return { ok: false, kind: 'cap' }; }
    const r = await marz.verifyPhone(phone);
    if (r.ok) await cref.set({ name: r.name, at: now, notRegistered: false });
    else if (r.kind === 'not_registered') await cref.set({ notRegistered: true, at: now });
    else {   // a lookup that did not happen is not counted
      await giveBackVerifyBudget().catch(() => {}); await giveBackVerifyMember(userId).catch(() => {});
      console.warn('Number check: MarzPay answered "' + r.kind + '"' + (r.raw ? ' (' + String(r.raw).slice(0, 80) + ')' : ''));
    }
    return r;
  });
}
app.use(['/bank/verify', '/admin/verify'], (req, res, next) => VERIFY_FEATURE ? next() : res.status(404).json({ status: 'error', message: 'Not found' }));
const verifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { status: 'error', message: 'Too many number checks. Please wait a few minutes.' } });
// The member taps Verify. result: ok (name) | not_registered | unavailable (the app lets the member type the name) -- errors are real errors (sign-in, bad number, too many).
app.post('/bank/verify', verifyLimiter, async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const uSnap = await db.collection('users').doc(userId).get();
    if (uSnap.exists && uSnap.data().status === 'banned') return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    const phone = cleanPhone(textOf(req.body.phone));
    if (!phone) return res.status(400).json({ status: 'error', message: badPhoneMessage() });
    const sett = await getSettings();
    if (!verifyOn(sett)) return res.json({ status: 'success', result: 'unavailable' });
    const v = await lookupWalletName(userId, phone, sett);
    if (v.ok) return res.json({ status: 'success', result: 'ok', name: v.name });
    if (v.kind === 'not_registered') return res.json({ status: 'success', result: 'not_registered', message: 'This number has no registered mobile-money name. Check the number and try again.' });
    if (v.kind === 'member_limit') return res.status(429).json({ status: 'error', code: 'VERIFY_LIMIT', message: 'You have checked many numbers today. Please try again tomorrow.' });
    res.json({ status: 'success', result: 'unavailable' });
  } catch (e) { console.error('bank verify:', e.message); res.json({ status: 'success', result: 'unavailable' }); }
});
// Admin: is the check ready, is the business subscribed, how many lookups went today, and look one number up (counts like a member's).
app.get('/admin/verify/status', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const b = await verifyBudgetState(), sub = marz.configured() ? await marz.verifySubscribed() : { ok: false, kind: 'no_key', subscribed: null };
    res.json({ status: 'success', ready: marz.configured(), subscribed: sub.subscribed, used: b.used, cap: b.cap });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not read the number-check status.' }); }
});
let _lastVerifyTest = 0;
app.post('/admin/verify/test', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  if (!marz.configured()) return res.status(503).json({ status: 'error', message: 'The MarzPay key is not set on the server.' });
  if (Date.now() - _lastVerifyTest < 3000) return res.status(429).json({ status: 'error', message: 'Wait a few seconds before the next check.' });
  const phone = cleanPhone(textOf(req.body.to)); if (!phone) return res.status(400).json({ status: 'error', message: 'Type the phone number to check.' });
  _lastVerifyTest = Date.now();
  try {
    const v = await lookupWalletName('admin-check', phone, await getSettings());
    logAdminAction(req, 'verify_test', {});
    if (v.ok) return res.json({ status: 'success', message: 'Registered name: ' + v.name });
    const why = { not_registered: 'This number has no registered mobile-money name.', member_limit: 'The test limit for today is reached.', cap: 'The daily limit is reached (Settings > number checks per day).',
      not_subscribed: 'The business is not subscribed to Phone Number Verification. Subscribe in the MarzPay marketplace.', bad_key: 'MarzPay refused the key or this server\'s address. Check the key and the address whitelist.', unavailable: 'MarzPay did not answer. Try again in a moment.' }[v.kind] || 'The check did not work.';
    res.status(v.kind === 'not_registered' ? 200 : 502).json({ status: v.kind === 'not_registered' ? 'success' : 'error', message: why });
  } catch (e) { res.status(500).json({ status: 'error', message: 'The check failed.' }); }
});
// What /bank/save does with the number check: { name } when MarzPay gave the registered name (it becomes the holder), { refuse } to stop the save, or neither when the check is off or unavailable
// (the name the member typed stands). A number another member already holds is skipped (refused later without a billed lookup).
async function verifyForSave(userId, network, destValue) {
  if (PAYOUT_ACCOUNT_TYPES[network] !== 'wallet') return {};
  const sett = await getSettings();
  if (!verifyOn(sett)) return {};
  const heldBy = ((await db.collection('bankAccounts').where('phone', '==', destValue).get()).docs || []).some(d => ALL_PAYOUT_NETWORKS.has(d.data().network));
  if (heldBy) return {};
  const v = await lookupWalletName(userId, destValue, sett);
  if (v.ok) { const name = stripHtml(v.name).slice(0, 60); return name ? { name } : {}; }
  if (v.kind === 'not_registered') return { refuse: { status: 400, body: { status: 'error', code: 'NOT_REGISTERED', message: 'This number has no registered mobile-money name. Check the number and try again.' } } };
  if (v.kind === 'member_limit') return { refuse: { status: 429, body: { status: 'error', code: 'VERIFY_LIMIT', message: 'You have checked many numbers today. Please try again tomorrow.' } } };
  return {};   // not available right now: the typed name stands
}

// Owner-only "Approve" straight from a push notification, with the admin panel
// closed (no page, no login session). The device's own service worker posts the
// withdrawal id plus the token/secret pair that arrived inside the push it
// received (see sendAdminPush and /admin/push/register). It is checked here,
// constant-time; the credential can reach processWithdrawalCore and nothing
// else, and dies the moment the device unregisters. The account that
// registered the device must STILL be an active owner, so removing or
// demoting an admin cuts this off even though their device is still
// subscribed. Everything past the credential check is the same code path as
// the Send button in the panel (one-at-a-time lock, status must be pending,
// idempotent), so a double tap or a replay cannot pay twice.
const quickApproveLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests. Slow down.' } });
app.post('/admin/withdraw/quick-approve', quickApproveLimiter, async (req, res) => {
  try {
    const withdrawalId = String(req.body.withdrawalId || '').trim();
    const pushToken = String(req.body.pushToken || '').trim();
    const secret = String(req.body.secret || '');
    if (!withdrawalId || !pushToken || !secret || pushToken.length > 4096) return res.status(400).json({ status: 'error', message: 'Missing fields' });
    // Each refusal says WHY (still a 401, no money moves), because a bare
    // "Unauthorized" on a lock screen gives the owner nothing to act on. None of
    // these is a login expiry: this route does not use the panel's login at all,
    // only the per-device credential that came inside the notification.
    const refuse = (code, message) => res.status(401).json({ status: 'error', code, message });
    const tokDoc = await db.collection('adminPushTokens').doc(pushToken).get();
    const tok = tokDoc.exists && !pushRetiredExpired(tokDoc.data()) ? tokDoc.data() : null;
    if (!tok)
      return refuse('DEVICE_NOT_REGISTERED', 'This device is no longer registered for quick approve (its notification token changed). Open the admin panel once to turn it back on, then approve from the next alert. You can approve this one in the panel.');
    if (tok.role !== 'owner' || !tok.quickApproveSecret)
      return refuse('DEVICE_NOT_OWNER', 'Quick approve is only on for devices signed in as the owner. Open the admin panel signed in as owner, then approve from the next alert.');
    if (!safeEqual(String(tok.quickApproveSecret), secret))
      return refuse('ALERT_OUT_OF_DATE', 'This alert is out of date. Approve it in the admin panel; the next alert will have a working button.');
    const username = String(tok.username || 'owner-key');
    // The owner signing in with the master key gets a session named 'owner'
    // (see /admin/check-key; a device registered without a session is
    // 'owner-key'). Neither has an adminUsers row -- looking one up refused the
    // real owner as "no longer an owner". Those names are reserved (staff can
    // not be created with them), so a record with one of them can only have
    // come from the master-key owner. Any other name is a staff-table account
    // and must still be an active owner there.
    if (username !== 'owner-key' && username !== 'owner') {
      const u = await db.collection('adminUsers').doc(username).get();
      if (!u.exists || u.data().active === false || u.data().role !== 'owner')
        return refuse('NOT_OWNER_ANYMORE', 'The account this device was registered with is no longer an active owner. Sign in to the admin panel to check.');
    }
    const result = await processWithdrawalCore(withdrawalId, username + ' (notification)');
    if (result.code === 200)
      logAdminAction({ adminUser: { username, role: 'owner' }, ip: req.ip }, 'withdrawal_processed', { withdrawalId, via: 'push', ...result.meta });
    res.status(result.code).json(result.body);
  } catch (e) {
    console.error('Quick-approve error:', e.message);
    res.status(500).json({ status: 'error', message: 'Could not approve right now. Open the admin panel to check.' });
  }
});
// ═══════════════════════════════════════════
// WITHDRAWAL ACCOUNTS (mobile money + bank)
// ═══════════════════════════════════════════
// WITHDRAWAL ACCOUNTS: Wave only, up to five per member, the first saved is the active one.
const BANK_CARD_LIMIT = 5;
app.post('/bank/save', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  let holder = stripHtml(textOf(req.body.holder)).trim();
  const rawNetwork = String(req.body.network || '').trim();
  if (!holder || !rawNetwork) return res.status(400).json({ status: 'error', message: 'Fill in all fields' });
  // A holder name is a name: at most 60 characters and at least one letter (a 300-character or all-digit holder broke the Wallet card).
  if (holder.length > 60 || !/\p{L}/u.test(holder)) return res.status(400).json({ status: 'error', message: 'Enter the account holder\'s name (letters, 60 characters maximum).' });
  // The provider is Wave, nothing else: any other name is refused.
  if (!Object.prototype.hasOwnProperty.call(PAYOUT_ACCOUNT_TYPES, rawNetwork)) return res.status(400).json({ status: 'error', message: PAYOUT_CHOICE_MSG });
  let destValue;
  if (PAYOUT_ACCOUNT_TYPES[rawNetwork] === 'wallet') {
    destValue = cleanPhone(textOf(req.body.phone));
    if (!destValue) return res.status(400).json({ status: 'error', message: badPhoneMessage() });
  } else {
    // A bank account number is paid by hand by the admin (no gateway here), so it only has to be a plausible account number: letters and digits, 4 to 34.
    destValue = String(textOf(req.body.phone) || textOf(req.body.accountNumber) || '').replace(/\s+/g, '').trim();
    if (!/^[A-Za-z0-9]{4,34}$/.test(destValue)) return res.status(400).json({ status: 'error', message: 'Enter a valid account number.' });
  }
  try {
    const uSnap = await db.collection('users').doc(userId).get();
    if (uSnap.exists && uSnap.data().status === 'banned') return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    // A saved withdrawal number is final (Uganda): the member cannot add another or change it. Only the admin can remove it (then the member saves a new one). Checked before the paid number check.
    if (WALLET_LOCK) {
      const had = await db.collection('bankAccounts').where('userId', '==', userId).get();
      if ((had.docs || []).length) return res.status(403).json({ status: 'error', code: 'CARD_LOCKED', message: WALLET_LOCKED_MSG });
    }
    // No OTP step when saving a payout wallet (owner decision): the member is already signed in, and withdrawals still need the Trade Password.
    // Saving/removing a payout destination here doesn't move any money by
    // itself -- see /withdraw/request for the actual money-moving path.
    // A member may keep up to BANK_CARD_LIMIT cards; the first one saved is the active one (the one a withdrawal goes to), and /bank/select
    // changes it. Saving a number the member already holds is refused (it is already there).
    // ONE PAYOUT ACCOUNT, ONE MEMBER: a wallet number that another member already holds cannot be bound again; the member
    // is asked to use a different one. Checked under a lock keyed by the number itself, so two members saving the same number at the same
    // moment cannot both succeed.
    // NUMBER CHECK (Uganda): MarzPay's registered name becomes the holder; a number with no name is refused; if the check is unavailable the typed name stands.
    const vf = await verifyForSave(userId, rawNetwork, destValue);
    if (vf.refuse) return res.status(vf.refuse.status).json(vf.refuse.body);
    const verifiedName = vf.name || '';
    if (verifiedName) holder = verifiedName;
    const taken = await withLock('bank-dest:mm:' + destValue, async () => {
      const same = await db.collection('bankAccounts').where('phone', '==', destValue).get();
      const other = (same.docs || []).some(d => {
        const r = d.data();
        return r.userId !== userId && ALL_PAYOUT_NETWORKS.has(r.network);
      });
      if (other) return true;
      let verdict = false;
      await withLock('bank-save:' + userId, async () => {
        const mine = await db.collection('bankAccounts').where('userId', '==', userId).get();
        const rows = mine.docs || [];
        if (WALLET_LOCK && rows.length) { verdict = 'locked'; return; }   // two saves at the same moment: only the first one is kept
        if (rows.some(d => d.data().phone === destValue && ALL_PAYOUT_NETWORKS.has(d.data().network))) { verdict = 'exists'; return; }
        if (rows.length >= BANK_CARD_LIMIT) { verdict = 'limit'; return; }
        await db.collection('bankAccounts').add({ userId, holder, network: rawNetwork, phone: destValue, isDefault: rows.length === 0, verified: !!verifiedName, createdAt: FieldValue.serverTimestamp() });
      });
      return verdict;
    });
    if (taken === 'locked') return res.status(403).json({ status: 'error', code: 'CARD_LOCKED', message: WALLET_LOCKED_MSG });
    if (taken === 'exists') return res.status(409).json({ status: 'error', code: 'CARD_EXISTS', message: 'This account is already saved.' });
    if (taken === 'limit') return res.status(400).json({ status: 'error', code: 'CARD_LIMIT', message: `You can save up to ${BANK_CARD_LIMIT} withdrawal accounts.` });
    if (taken === true) await flagReferralBlock([userId], 'same_wallet_try', { network: rawNetwork });   // tried a number another member has saved: no referral rewards
    if (taken) return res.status(409).json({ status: 'error', code: 'WALLET_TAKEN', message: 'This wallet account is already used by another member. Please use a different account.' });
    res.json({ status: 'success' });
  } catch (e) {
    res.status(500).json({ status: 'error', message: 'Could not save the withdrawal account' });
  }
});
// Makes one of the member's own saved cards the active one (the card a withdrawal goes to).
app.post('/bank/select', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const id = textOf(req.body.id);
    if (!id) return res.status(400).json({ status: 'error', message: 'Choose an account.' });
    if (WALLET_LOCK) return res.status(403).json({ status: 'error', code: 'CARD_LOCKED', message: WALLET_LOCKED_MSG });   // the saved number is final: no switching either
    let found = false;
    await withLock('bank-save:' + userId, async () => {
      const mine = await db.collection('bankAccounts').where('userId', '==', userId).get();
      const rows = mine.docs || [];
      if (!rows.some(d => d.id === id)) return;
      found = true;
      for (const d of rows) { const want = d.id === id; if ((d.data().isDefault === true) !== want) await d.ref.update({ isDefault: want }); }
    });
    if (!found) return res.status(404).json({ status: 'error', message: 'This account does not belong to you.' });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not change the account' }); }
});
app.get('/bank/list', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    // subagent-audit-caught: was missing the banned check every sibling
    // data-reading route has.
    const uSnap = await db.collection('users').doc(userId).get();
    if (uSnap.exists && uSnap.data().status === 'banned')
      return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    const snap = await db.collection('bankAccounts').where('userId', '==', userId).get();
    res.json({ status: 'success', accounts: snap.docs.map(d => ({ id: d.id, ...d.data() })) });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load withdrawal accounts' }); }
});
app.post('/account/transaction-pin/change', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const newPin = String(req.body.newPin || '');
  if (!/^\d{6}$/.test(newPin)) return res.status(400).json({ status: 'error', message: 'New trade password must be 6 digits.' });
  if (isWeakPin(newPin)) return res.status(400).json({ status: 'error', message: 'That PIN is too easy to guess. Choose 6 digits that are not all the same.' });
  try {
    // subagent-audit-caught: was missing the banned check every sibling
    // account-mutating route has.
    const uSnap = await db.collection('users').doc(userId).get();
    if (uSnap.exists && uSnap.data().status === 'banned')
      return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    // A member who has no Trade Password yet (an account made before it existed) sets the first one
    // here without an old one; once one exists, changing it always needs the old one.
    if (uSnap.exists && uSnap.data().transactionPinHash) {
      const check = await pinCheck(userId, req.body.oldPin);
      if (!check.ok) return res.status(400).json({ status: 'error', code: check.code, message: check.message });
    }
    await db.collection('users').doc(userId).update({ transactionPinHash: await scryptHashAsync(newPin), pinFailCount: 0, pinLockedUntil: null });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not change your PIN' }); }
});

// ═══════════════════════════════════════════
// GIFT CODES
// ═══════════════════════════════════════════
// Guessing a key is slowed to a crawl: 8 wrong keys inside 10 minutes lock that member's treasure chest for the rest of the 10 minutes.
const _wrongKeys = new Map();
function noteWrongTreasureKey(userId) {
  const now = Date.now(), rec = (_wrongKeys.get(userId) || []).filter(t => now - t < 600000);
  rec.push(now); _wrongKeys.set(userId, rec);
  if (_wrongKeys.size > 20000) for (const [k, v] of _wrongKeys) { if (!v.length || now - v[v.length - 1] > 600000) _wrongKeys.delete(k); }
}
function treasureKeyLockedOut(userId) {
  const now = Date.now(), rec = (_wrongKeys.get(userId) || []).filter(t => now - t < 600000);
  return rec.length >= 8;
}
// The one-time "Claim" on the Download App page (Admin > Settings > App claim amount; 0 = off). Claimed once per member by an atomic token.
app.post('/app/claim', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const amount = Math.round(Number((await getSettings()).appClaimAmount) || 0);
    if (amount <= 0) return res.status(400).json({ status: 'error', message: 'There is nothing to claim right now.' });
    let result = null;
    await withLock('appclaim:' + uid, async () => {
      const uSnap = await db.collection('users').doc(uid).get();
      if (!uSnap.exists) { result = { code: 404, body: { status: 'error', message: 'User not found' } }; return; }
      if (uSnap.data().status === 'banned') { result = { code: 403, body: { status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' } }; return; }
      const applied = await withLock('bal:' + uid, () => db.collection('users').doc(uid).updateIf(
        { appClaimed: { $ne: true } },
        { walletBalance: FieldValue.increment(amount), totalEarned: FieldValue.increment(amount), appClaimed: true }
      ));
      if (!applied) { result = { code: 400, body: { status: 'error', code: 'ALREADY_CLAIMED', message: 'You have already claimed this.' } }; return; }
      const { date, time } = nowStr();
      await db.collection('transactions').add({ userId: uid, statementId: newStatementId(), type: 'app_claim', description: 'App download reward', amount, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
      const body = { status: 'success', amount };
      try { const fresh = await db.collection('users').doc(uid).get(); const bal = fresh.exists ? Number(fresh.data().walletBalance) : NaN; if (Number.isFinite(bal)) body.walletBalance = round2(bal); } catch (_) {}
      result = { code: 200, body };
    });
    res.status(result.code).json(result.body);
  } catch (e) { console.error('App claim error:', e.message); res.status(500).json({ status: 'error', message: 'Could not claim right now' }); }
});
// ── ORDER GIFTS ──
// Each product can carry a gift (Admin > Products > Order gift). A member who has BOUGHT that product (a product the admin gave does not count)
// may receive its gift once. The claim is made once for ever by an atomic token on the member's own record, so a double tap, a retry after a
// crash or two phones at once can never pay twice.
app.get('/gifts/list', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const [products, invSnap, uSnap] = await Promise.all([getProducts(), db.collection('investments').where('userId', '==', uid).get(), db.collection('users').doc(uid).get()]);
    if (!uSnap.exists) return res.status(404).json({ status: 'error', code: 'NOT_FOUND', message: 'User not found' });
    const bought = new Set(); invSnap.forEach(d => { const r = d.data(); if (r.granted !== true && r.tierKey) bought.add(r.tierKey); });
    const claimed = new Set(Array.isArray(uSnap.data().orderGiftsClaimed) ? uSnap.data().orderGiftsClaimed : []);
    const gifts = products.filter(p => p.active !== false && Number(p.orderGift) > 0).sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
      .map(p => ({ key: p.key, name: p.name, amount: Number(p.orderGift), owned: bought.has(p.key), claimed: claimed.has(p.key) }));
    res.json({ status: 'success', gifts });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load the order gifts' }); }
});
app.post('/gifts/claim', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const key = textOf(req.body.key).trim();
    if (!key) return res.status(400).json({ status: 'error', message: 'Choose a gift.' });
    let result = null;
    await withLock('gift:' + uid + ':' + key, async () => {
      const [products, invSnap, uSnap] = await Promise.all([getProducts(), db.collection('investments').where('userId', '==', uid).get(), db.collection('users').doc(uid).get()]);
      if (!uSnap.exists) { result = { code: 404, body: { status: 'error', message: 'User not found' } }; return; }
      if (uSnap.data().status === 'banned') { result = { code: 403, body: { status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' } }; return; }
      const product = products.find(p => p.key === key);
      const amount = product ? Math.round(Number(product.orderGift) || 0) : 0;
      if (!product || amount <= 0) { result = { code: 404, body: { status: 'error', message: 'This product has no gift.' } }; return; }
      let owned = false; invSnap.forEach(d => { const r = d.data(); if (r.tierKey === key && r.granted !== true) owned = true; });
      if (!owned) { result = { code: 400, body: { status: 'error', code: 'NOT_OWNED', message: 'Buy this product first to receive its gift.' } }; return; }
      const applied = await withLock('bal:' + uid, () => db.collection('users').doc(uid).updateIf(
        { orderGiftsClaimed: { $ne: key } },
        { walletBalance: FieldValue.increment(amount), totalEarned: FieldValue.increment(amount), orderGiftsClaimed: FieldValue.arrayUnion(key) }
      ));
      if (!applied) { result = { code: 400, body: { status: 'error', code: 'ALREADY_CLAIMED', message: 'You have already received this gift.' } }; return; }
      const { date, time } = nowStr();
      await db.collection('transactions').add({ userId: uid, statementId: newStatementId(), type: 'order_gift', description: `${product.name} order gift`, giftKey: key,
        amount, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
      const body = { status: 'success', amount };
      try { const fresh = await db.collection('users').doc(uid).get(); const bal = fresh.exists ? Number(fresh.data().walletBalance) : NaN; if (Number.isFinite(bal)) body.walletBalance = round2(bal); } catch (_) {}
      result = { code: 200, body };
    });
    res.status(result.code).json(result.body);
  } catch (e) { console.error('Gift claim error:', e.message); res.status(500).json({ status: 'error', message: 'Could not receive this gift' }); }
});
app.post('/redeem', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const raw = String(req.body.code || '').replace(/\s+/g, '').slice(0, 32);   // spaces are ignored (a pasted "ABCDE FGHIJ" is the same code)
  if (!raw) return res.status(400).json({ status: 'error', message: 'Please enter the treasure chest key' });
  if (!/^[A-Za-z0-9-]+$/.test(raw)) { noteWrongTreasureKey(userId); return res.status(400).json({ status: 'error', message: 'Wrong treasure chest password' }); }
  if (treasureKeyLockedOut(userId)) return res.status(429).json({ status: 'error', code: 'TOO_MANY_WRONG_KEYS', message: 'Too many wrong keys. Wait a few minutes and try again.' });
  try {
    let result = null;
    // Lock on the lowercased code, not the raw input: two members submitting
    // the same code in different casing must serialise against each other.
    await withLock('redeem:' + raw.toLowerCase().replace(/[^a-z0-9]/g, ''), async () => {   // same lock for every spelling of one code (with or without dashes)
      // The member and the code are looked up TOGETHER (every round trip to the database costs the member real time).
      const lower = raw.toLowerCase();
      // A current code: 10 letters/digits (dashes or spaces typed by mistake are ignored), found by its hash.
      const typed10 = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const [userSnap, firstCodeSnap] = await Promise.all([
        db.collection('users').doc(userId).get(),
        typed10.length === TREASURE_CODE_LENGTH ? db.collection('promoCodes').where('codeLower', '==', tcHash(typed10)).limit(1).get() : Promise.resolve({ empty: true, docs: [] }),
      ]);
      if (!userSnap.exists) { result = { code: 404, body: { status: 'error', message: 'User not found' } }; return; }
      if (userSnap.data().status === 'banned') { result = { code: 403, body: { status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' } }; return; }
      if (userSnap.data().registrationDone === false) { result = { code: 403, body: { status: 'error', code: 'REGISTRATION_REQUIRED', message: 'Finish your registration first.' } }; return; }
      let codeSnap = firstCodeSnap;
      // A code made before the 10-character rule (12 characters, usually with dashes).
      if (codeSnap.empty) codeSnap = await db.collection('promoCodes').where('codeLower', '==', lower).limit(1).get();
      // A member who reads a code off a screenshot and types it by hand may
      // reasonably leave the dashes out, or put them somewhere else -- the
      // code itself, read as characters, is still exactly right. If
      // stripping non-alphanumerics leaves precisely GIFTCODE_LENGTH
      // characters, re-segment them into the canonical shape and try that
      // too, rather than telling a member holding a genuine code that it
      // is invalid over punctuation alone.
      if (codeSnap.empty) {
        const stripped = lower.replace(/[^a-z0-9]/g, '');
        if (stripped.length === GIFTCODE_LENGTH) {
          const groups = [];
          for (let i = 0; i < GIFTCODE_LENGTH; i += GIFTCODE_GROUP_LEN) groups.push(stripped.slice(i, i + GIFTCODE_GROUP_LEN));
          const resegmented = groups.join('-');
          if (resegmented !== lower) {
            codeSnap = await db.collection('promoCodes').where('codeLower', '==', resegmented).limit(1).get();
          }
        }
      }
      if (codeSnap.empty) {
        // A code that doesn't exist at all is the actual "guessing" signal --
        // an already-used or usage-capped code below is a REAL code, not a
        // guess, so those aren't logged here.
        logSecurityEvent(userId, 'giftcode_invalid_attempt', { code: raw });
        noteWrongTreasureKey(userId);
        // Owner's own wording. This is the "the key you typed is not a key"
        // case; the branches below (inactive / expired / already used) are
        // real codes in a wrong STATE and keep saying so, because telling
        // someone their correct code is "wrong" would send them hunting for
        // a typo that isn't there.
        result = { code: 400, body: { status: 'error', message: 'Wrong treasure chest password' } };
        return;
      }
      const codeDoc = codeSnap.docs[0];
      const cd = codeDoc.data();
      const code = cd.code;
      if (cd.active === false) { result = { code: 400, body: { status: 'error', message: 'This code is no longer active' } }; return; }
      if (cd.expiresAt && tsMillis(cd.expiresAt) < Date.now()) { result = { code: 400, body: { status: 'error', message: 'This code has expired' } }; return; }
      // A buyers-only code is for members who have bought a product (a real purchase; a product the admin gave does not count). Refused BEFORE
      // anything is claimed, so a member who has not bought yet can still use the same code after their first purchase.
      if (cd.buyersOnly === true && !(await db.collection('investments').where('userId', '==', userId).get()).docs.some(d => d.data().granted !== true)) {
        result = { code: 403, body: { status: 'error', code: 'BUYERS_ONLY', message: 'This code is only for members who have bought a product.' } }; return;
      }
      const usedBy = cd.usedBy || [];
      const alreadyClaimed = usedBy.indexOf(userId) !== -1;
      if (alreadyClaimed) {
        // subagent-audit-caught HIGH bug (Codex Finding #5): a bare
        // usedBy-membership check treated "claimed" as permanently final --
        // but CLAIM-BEFORE-CREDIT means a genuinely-FINISHED redemption
        // always has a matching promoRedemptions row, written right after
        // the credit lands. If this user is in usedBy with no such row,
        // their own earlier attempt claimed the code but crashed/failed
        // before the credit ever landed -- resume and complete it instead
        // of permanently stranding them with the code burned and no
        // reward. A genuinely already-completed redemption still correctly
        // rejects below (real row found).
        const priorSnap = await db.collection('promoRedemptions').where('userId', '==', userId).where('code', '==', code).limit(1).get();
        if (!priorSnap.empty) { result = { code: 400, body: { status: 'error', message: 'You\'ve already used this code' } }; return; }
      } else if (cd.maxUses && usedBy.length >= cd.maxUses) {
        result = { code: 400, body: { status: 'error', message: 'All treasure chests have been claimed.' } }; return;
      }
      // Legacy fallback: a code generated before random rewards only has
      // the old single `reward` field -- treat it as a zero-width range so
      // it still pays exactly that fixed amount, unchanged.
      const minReward = round2(Number(cd.minReward ?? cd.reward) || 0);
      const maxReward = round2(Number(cd.maxReward ?? cd.reward) || 0);
      let reward;
      // CLAIM-BEFORE-CREDIT — a retried redeem after a mid-request failure
      // must never credit twice off the same code. A resumed (already-
      // claimed-by-this-user) call skips the redundant arrayUnion write --
      // it's already there — and goes straight to completing the credit,
      // reusing the amount already rolled and persisted on the FIRST
      // attempt (below), never re-rolling — a retry must always pay
      // exactly what was already promised, not a fresh random draw.
      if (!alreadyClaimed) {
        // Rolled ONCE per claim, in whole cents, so a payout can be e.g. 647.72.
        // crypto.randomInt's upper bound is exclusive, hence +1; min===max (a
        // code with no real range) always returns that one value.
        reward = crypto.randomInt(Math.round(minReward * 100), Math.round(maxReward * 100) + 1) / 100;
        // Claiming the code AND persisting the rolled amount happen in one
        // atomic write, so a crash right after this line can never lose
        // track of what was promised -- the resume path above reads it
        // straight back off `cd.claimedRewards[userId]` on retry.
        await codeDoc.ref.update({ usedBy: FieldValue.arrayUnion(userId), ['claimedRewards.' + userId]: reward });
        const claimSnap = await codeDoc.ref.get();
        const claimedBy = (claimSnap.exists && claimSnap.data().usedBy) || [];
        if (claimedBy.indexOf(userId) === -1) { result = { code: 500, body: { status: 'error', message: 'Could not redeem this code' } }; return; }
        if (cd.maxUses && claimedBy.length > cd.maxUses) {
          await codeDoc.ref.update({ usedBy: FieldValue.arrayRemove(userId), ['claimedRewards.' + userId]: FieldValue.delete() }).catch(() => {});
          result = { code: 400, body: { status: 'error', message: 'All treasure chests have been claimed.' } }; return;
        }
      } else {
        // A genuinely lost roll (deploy-time race, never observed in
        // testing) falls back to minReward rather than re-rolling -- never
        // credit MORE than what could have been promised. Reads with a
        // real Number.isFinite() presence check, not `||` -- a `||`
        // fallback would wrongly treat a legitimately-rolled reward of
        // exactly 0 as "missing" and substitute minReward instead (0 is
        // falsy in JS). Can't happen via normal generation (minReward must
        // be > 0), but this makes the fallback correct on its own terms
        // rather than relying on that invariant holding elsewhere.
        const persisted = cd.claimedRewards && cd.claimedRewards[userId];
        reward = round2(Number.isFinite(persisted) ? persisted : minReward);
      }
      // Codex-caught real bug (2nd money-flow audit): claiming the code in
      // usedBy above is NOT the same as the credit having actually landed --
      // a crash right after the (unconditional, before this fix) wallet
      // increment but before the promoRedemptions proof row was written left
      // a resumed retry with no way to tell "credited, proof row missing"
      // apart from "never credited at all", so it just credited again.
      // updateIf() closes this the same way creditDeposit()/
      // completeWithdrawalRefund() already do: the wallet increment and a
      // durable per-user "this exact code is credited" token land in ONE
      // atomic write, so ANY retry -- after a crash here, or after a later
      // ledger-write failure below -- is a safe no-op for the wallet itself,
      // regardless of which write actually failed last time.
      const applied = await withLock('bal:' + userId, () => db.collection('users').doc(userId).updateIf(
        { redeemedGiftCodeIds: { $ne: codeDoc.id } },
        {
          walletBalance: FieldValue.increment(reward), totalEarned: FieldValue.increment(reward),
          redeemedGiftCodeIds: FieldValue.arrayUnion(codeDoc.id),
        }
      ));
      if (!applied) console.warn(`Gift code ${code} for user ${userId} already credited (idempotent retry) -- skipped re-incrementing.`);
      // Find-or-create, same shape as creditDeposit()'s own ledger step --
      // a retry after a ledger-write failure must never duplicate these
      // rows (a duplicate 'promocode' row would inflate totalEarned the
      // next time "Recalculate totals" runs, since that sum includes this
      // type).
      // A code claimed for the first time cannot have rows from an earlier attempt, so only a RESUMED claim looks for them first. The two ledger
      // rows and the balance read are independent of each other and run together.
      const writeRedemption = async () => {
        if (alreadyClaimed && !(await db.collection('promoRedemptions').where('userId', '==', userId).where('code', '==', code).limit(1).get()).empty) return;
        await db.collection('promoRedemptions').add({ userId, code, reward, createdAt: FieldValue.serverTimestamp() });
      };
      const writeLedger = async () => {
        if (alreadyClaimed && !(await db.collection('transactions').where('userId', '==', userId).where('type', '==', 'promocode').where('giftCode', '==', code).limit(1).get()).empty) return;
        const { date, time } = nowStr();
        await db.collection('transactions').add({
          userId, statementId: newStatementId(), type: 'promocode', description: cd.codeEnc ? 'Treasure code redeemed' : `Gift code redeemed: ${code}`, giftCode: code,
          amount: reward, status: 'success', date, time, createdAt: FieldValue.serverTimestamp()
        });
      };
      // The win card prints "New Balance" the instant it opens, so the post-credit figure goes back with the reward. Read AFTER the increment (the real
      // stored balance, also right on the idempotent-retry path where no increment was applied). Omitted when unreadable; the client does the sum itself.
      const body = { status: 'success', reward };
      const readBalance = async () => {
        try {
          const fresh = await db.collection('users').doc(userId).get();
          const bal = fresh.exists ? Number(fresh.data().walletBalance) : NaN;
          if (Number.isFinite(bal)) body.walletBalance = round2(bal);
        } catch (_) { /* the reward is credited; the figure is a convenience */ }
      };
      await Promise.all([writeRedemption(), writeLedger(), readBalance()]);
      result = { code: 200, body };
    });
    res.status(result.code).json(result.body);
  } catch (e) {
    console.error('Redeem error:', e.message);
    res.status(500).json({ status: 'error', message: 'Could not redeem this code' });
  }
});

// ═══════════════════════════════════════════
// TRANSACTIONS / HISTORY
// ═══════════════════════════════════════════
app.get('/transactions', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    // Codex-caught real bug (2nd money-flow audit): a member past 300
    // lifetime transactions used to silently get only the newest 300 with
    // no signal anything was missing, while Records' own footer still said
    // "No more data" -- a false claim. Bumped the cap generously (a
    // practically-unreachable ceiling for one person's real ledger, not a
    // pagination rewrite) and added a `truncated` flag so the client can
    // stop claiming completeness it can't back up.
    const TX_LIST_LIMIT = 2000;
    const snap = await db.collection('transactions').where('userId', '==', uid).orderBy('createdAt', 'desc').limit(TX_LIST_LIMIT).get();
    const transactions = snap.docs.map(d => ({ id: d.id, ...d.data(), statementId: statementIdFor(d) }));
    res.json({ status: 'success', transactions, truncated: transactions.length >= TX_LIST_LIMIT });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load your records' }); }
});

// ═══════════════════════════════════════════
// MESSAGES (member inbox)
// ═══════════════════════════════════════════
// Snack has a real inbox -- Snow deliberately does not (see snack/CLAUDE.md's
// "Structural differences from Snow"). Messages are admin-authored
// BROADCASTS stored once in `messages`; per-member read state lives in
// `messageReads` keyed `<uid>_<messageId>` so a broadcast never has to be
// fanned out into one document per member.
// Only what the admin writes in the panel is ever shown: there is no built-in or "welcome" message,
// so a deployment with nothing written shows the empty "No messages" screen.
async function listBroadcastMessages() {
  const snap = await db.collection('messages').orderBy('createdAt', 'desc').limit(100).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => !m.deleted);
}
app.get('/messages', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const rows = await listBroadcastMessages();
    const reads = await db.collection('messageReads').where('userId', '==', uid).limit(200).get();
    // messageId -> when this member read it. A message the admin RENEWED after that is unread again (renewedAt), without touching anyone's read rows.
    const readAt = new Map(reads.docs.map(d => [d.data().messageId, Number(d.data().readAt) || 0]));
    const readIds = { has: id => readAt.has(id) };
    res.json({ status: 'success', messages: rows.map(m => ({
      id: m.id, title: m.title || '', body: m.body || '',
      date: m.date || '', time: m.time || '', createdAt: m.createdAt || 0,
      // The picture itself is fetched on its own (/public/message-image/<id>) so a poll never carries image bytes.
      hasImage: !!m.image,
      read: readIds.has(m.id) && readAt.get(m.id) >= (Number(m.renewedAt) || 0),
    })) });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load your messages' }); }
});
app.get('/public/message-image/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
    const snap = id ? await db.collection('messages').doc(id).get() : null;
    const d = snap && snap.exists ? snap.data() : null;
    const m = d && !d.deleted && /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/.exec(d.image || '');
    if (!m) return res.status(404).end();
    const buf = Buffer.from(m[2], 'base64');
    const etag = '"' + crypto.createHash('sha1').update(buf).digest('hex') + '"';
    res.set({ 'Content-Type': m[1], 'Cache-Control': 'public, max-age=3600', ETag: etag });
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.send(buf);
  } catch (e) { res.status(500).end(); }
});
app.post('/messages/read', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  // One id (`messageId`) or the whole screen at once (`messageIds`, up to 100:
  // the Messages page shows every message in full, so opening it reads them all).
  const ids = [...new Set((Array.isArray(req.body.messageIds) ? req.body.messageIds : [req.body.messageId])
    .map(v => String(v || '').slice(0, 120)).filter(Boolean))].slice(0, 100);
  if (!ids.length) return res.status(400).json({ status: 'error', message: 'Message id required' });
  try {
    // Deterministic doc id -> marking the same message read twice is a
    // harmless idempotent overwrite, never a duplicate row.
    await Promise.all(ids.map(messageId => db.collection('messageReads').doc(uid + '_' + messageId)
      .set({ userId: uid, messageId, readAt: Date.now() }, { merge: true })));
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not update this message' }); }
});

// ═══════════════════════════════════════════
// ADMIN
// ═══════════════════════════════════════════
app.post('/admin/check-key', async (req, res) => {
  const { key } = req.body;
  if (!ADMIN_KEY) return res.status(500).json({ status: 'error', message: 'Admin key not configured' });
  if (ownerKeyGuard.locked(req.ip) || ownerKeyGlobalGuard.locked('all')) return res.status(429).json({ status: 'error', message: 'Too many attempts. Try again in 15 minutes.' });
  if (!safeEqual(key, ADMIN_KEY)) { ownerKeyGuard.fail(req.ip); ownerKeyGlobalGuard.fail('all'); return res.status(401).json({ status: 'error', message: 'Invalid key' }); }
  // The key is right. With a second factor configured it is still not enough: the 6-digit code from the authenticator app is needed too.
  if (ADMIN_TOTP_SECRET) {
    const given = String(req.body.totp || '').replace(/\s/g, '');
    if (!given) return res.status(401).json({ status: 'error', code: 'TOTP_REQUIRED', message: 'Enter the 6-digit code from your authenticator app.' });
    const v = totp.verify(ADMIN_TOTP_SECRET, given, Date.now(), _lastTotpStep);
    if (!v.ok) { ownerKeyGuard.fail(req.ip); ownerKeyGlobalGuard.fail('all'); return res.status(401).json({ status: 'error', code: 'TOTP_REQUIRED', message: 'That code is wrong or already used. Wait for the next code and try again.' }); }
    _lastTotpStep = v.step;
  }
  ownerKeyGuard.clear(req.ip);
  // Codex-caught real bug: this used to send only {status, token} -- the
  // admin UI's storeSession(d.token, d.username, d.role) then stored
  // SESSION_ROLE as undefined for the OWNER's own master-key login, so
  // every SESSION_ROLE==='owner' check in the panel (Products/Settings/
  // Gift Codes/Admins/Activity Log/Integrity Audit, plus everything just
  // moved to verifyOwner()) silently treated the real owner as unprivileged
  // staff.
  try {
    const token = await createSession('owner', 'owner');
    res.json({ status: 'success', token, username: 'owner', role: 'owner' });
  } catch (_) { res.status(503).json({ status: 'error', message: 'Could not start session. Try again.' }); }
});
// Staff login — issues a session token instead of resending a password.
// Costs the SAME as a real wrong-password attempt for a nonexistent/
// inactive username too (DUMMY_PASSWORD_HASH), so a login attempt can't be
// used to enumerate valid usernames by response timing.
app.post('/admin/login', async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = passwordOf(req.body.password);
  if (!username || !password) return res.status(400).json({ status: 'error', message: 'Username and password required' });
  if (loginLocked('staff:' + username) || adminBadCredGuard.locked(req.ip)) return res.status(429).json({ status: 'error', message: 'Too many attempts. Try again in 15 minutes.' });
  try {
    const snap = await db.collection('adminUsers').doc(username).get();
    const validAccount = snap.exists && snap.data().active !== false;
    const hashToCheck = validAccount ? snap.data().passwordHash : DUMMY_PASSWORD_HASH;
    const passwordOk = await scryptVerifyAsync(password, hashToCheck);
    if (!validAccount || !passwordOk) {
      recordLoginFail('staff:' + username); adminBadCredGuard.fail(req.ip);
      return res.status(401).json({ status: 'error', message: 'Invalid username or password' });
    }
    clearLoginFails('staff:' + username);
    const role = snap.data().role === 'owner' ? 'owner' : 'staff';
    const token = await createSession(username, role);
    // Codex-caught real bug: the Admins tab's "Last login" column always
    // read "Never" -- nothing ever recorded it. Best-effort (never blocks
    // the actual login on a write failure).
    db.collection('adminUsers').doc(username).update({ lastLoginAt: FieldValue.serverTimestamp() }).catch(() => {});
    res.json({ status: 'success', token, username, role });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not log in right now' }); }
});
// ═══════════════════════════════════════════
// MEMBER LOGIN (MongoDB only -- no Firebase)
// ═══════════════════════════════════════════
// `authAccounts`: one document per member login. The document id is the phone
// ("p" + digits), so a phone can only ever have one account: createIfAbsent()
// is the whole uniqueness guarantee, with no index to forget. The password is
// scrypt-hashed (same helper as admin passwords); the plain password is never
// stored or logged. Sessions are in `memberSessions` (see session-policy.js).
const LOGIN_MAX_FAILS = 6;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const MEMBER_PASSWORD_MIN = 6, MEMBER_PASSWORD_MAX = 128;
function passwordLengthMessage(p) { return String(p).length > MEMBER_PASSWORD_MAX ? `The password must be at most ${MEMBER_PASSWORD_MAX} characters.` : `The password must be at least ${MEMBER_PASSWORD_MIN} characters.`; }
const DUMMY_MEMBER_HASH = scryptHash(crypto.randomBytes(24).toString('hex'));
const memberAccountId = phone => 'p' + String(phone).replace(/\D/g, '');
// The OWNER-ONLY "Show password" (password-vault.js): the password is also kept locked (AES-256-GCM, bound to the member) beside the login hash. Never part of any
// answer except /admin/user/password, which only the owner can call.
const PWVIEW = passwordVault.loadKeys(), pwSeal = passwordVault.createPasswordVault(PWVIEW.keys);
const sealedPasswordField = (uid, password) => { try { return { pwSealed: pwSeal.seal(String(uid), String(password)) }; } catch (_) { return {}; } };
const newMemberUid = () => crypto.randomBytes(12).toString('hex');
async function findAccountByUid(uid) {
  const snap = await db.collection('authAccounts').where('uid', '==', String(uid)).limit(1).get();
  return snap.empty ? null : { ref: snap.docs[0].ref, id: snap.docs[0].id, ...snap.docs[0].data() };
}
// Sets a new password, clears any lockout and ends the member's sessions
// (except the one that made the change). Used by self-service change, the
// SMS-code reset and the owner's reset.
async function setMemberPassword(uid, newPassword, exceptKey) {
  const acct = await findAccountByUid(uid);
  if (!acct) { const e = new Error('No login exists for this member'); e.code = 'NO_ACCOUNT'; throw e; }
  await acct.ref.update({ passwordHash: await scryptHashAsync(newPassword), ...sealedPasswordField(uid, newPassword), failCount: 0, lockedUntil: FieldValue.delete(), passwordChangedAt: FieldValue.serverTimestamp() });
  await sessionPolicy.revokeAllMemberSessions(db, uid, exceptKey);
}
async function deleteMemberLogin(uid) {
  const acct = await findAccountByUid(uid);
  if (acct) await acct.ref.delete();
  await sessionPolicy.revokeAllMemberSessions(db, uid);
}
async function recordLoginFailure(id) {
  await withLock('login:' + id, async () => {
    const ref = db.collection('authAccounts').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return;
    const fails = (Number(snap.data().failCount) || 0) + 1;
    if (fails >= LOGIN_MAX_FAILS) await ref.update({ failCount: 0, lockedUntil: new Date(Date.now() + LOGIN_LOCK_MS) });
    else await ref.update({ failCount: fails });
  });
}
// Brute-force limits: this per-IP ceiling on top of the per-phone lockout in
// the document (which survives a restart). Generous because many members share
// one mobile-carrier address.
// Only FAILED attempts count: many honest members share one carrier address, and a correct login must never use up the allowance.
const memberAuthLimiter = rateLimit({ windowMs: 5 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true,
  message: { status: 'error', code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Wait a few minutes and try again.' } });
const memberSignupLimiter = rateLimit({ windowMs: 5 * 60 * 1000, max: 150, standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Wait a few minutes and try again.' } });
const sessionReply = (res, uid, sess, extra) => res.json(Object.assign({ status: 'success', token: sess.token, uid, authTime: sess.authTime, expiresAt: sess.expiresAt }, extra || {}));
// The sign-up captcha picture (see captcha.js). Cheap to make, and a new one is asked for every time Sign Up is opened, so it has its own generous limit (many members share one carrier address); the answer never leaves the server.
const memberCaptchaLimiter = rateLimit({ windowMs: 5 * 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Wait a few minutes and try again.' } });
app.get('/auth/otp', memberCaptchaLimiter, (req, res) => {
  const c = captcha.issue(Date.now(), 5);
  res.set('Cache-Control', 'no-store');
  // The digits travel only as the picture. (The plain code is added in development, for the tests.)
  res.json(Object.assign({ status: 'success', id: c.id, image: c.image, message: 'OTP sent' }, process.env.NODE_ENV === 'development' ? { code: c.code } : {}));
});
app.get('/auth/captcha', memberCaptchaLimiter, (req, res) => {
  const c = captcha.issue();
  res.set('Cache-Control', 'no-store');
  res.json({ status: 'success', id: c.id, image: c.image });
});
// Log in, sign up and finishing a sign-up are the three requests a new member waits on: any that takes over 0.6 s is written to the log
// ("SLOW /auth/login 840 ms"), so a slow moment can be seen later with  pm2 logs snack-server | grep SLOW
app.use(['/auth/login', '/auth/signup', '/register'], (req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => { const ms = Date.now() - t0; if (ms > 600) console.warn(`SLOW ${req.path} ${ms} ms (status ${res.statusCode})`); });
  next();
});
app.post('/auth/signup', memberSignupLimiter, async (req, res) => {
  if (await telegramOnlyBlocked(req, res)) return;
  try {
    // Invitation code: required for everyone except the very first member (see completeRegistrationCore, the authoritative check). Asked here FIRST, before
    // the OTP is used up and before any account is made, so a missing code leaves nothing half-finished behind.
    if (!textOf(req.body.referralCode).trim() && (await getSettings()).requireInvitation !== false) {
      const done = await db.collection('users').where('registrationDone', '==', true).limit(1).get();
      if (!done.empty) return res.status(400).json({ status: 'error', code: 'REFERRAL_REQUIRED', message: 'Invitation code is required' });
    }
    // The Create Account screen's OTP box: the OTP button asks /auth/otp for a 5-digit code (a picture + the digits, filled into the box). The code is single use,
    // lives 5 minutes and is checked here, so a made-up code never passes. Switch off with the setting `signupOtp` = false.
    if ((await getSettings()).signupOtp !== false) {
      if (!textOf(req.body.otp).trim()) return res.status(400).json({ status: 'error', code: 'OTP_REQUIRED', message: 'Please enter the OTP' });
      if (!captcha.verify(textOf(req.body.otpId), textOf(req.body.otp)))
        return res.status(400).json({ status: 'error', code: 'BAD_OTP', message: 'Incorrect OTP, please retry' });
    }
    const phone = cleanPhone(textOf(req.body.phone));
    if (!phone) return res.status(400).json({ status: 'error', code: 'INVALID_PHONE', message: badPhoneMessage() });
    const password = tidyPassword(passwordOf(req.body.password));
    if (password.length < MEMBER_PASSWORD_MIN || password.length > MEMBER_PASSWORD_MAX)
      return res.status(400).json({ status: 'error', code: 'WEAK_PASSWORD', message: passwordLengthMessage(password) });
    const uid = newMemberUid();
    const created = await db.collection('authAccounts').doc(memberAccountId(phone)).createIfAbsent({
      uid, phone, passwordHash: await scryptHashAsync(password), ...sealedPasswordField(uid, password), failCount: 0, createdAt: FieldValue.serverTimestamp()
    });
    if (!created) return res.status(409).json({ status: 'error', code: 'PHONE_IN_USE', message: 'An account with this phone number already exists.' });
    noteMemberIp(uid, req.ip);
    sessionReply(res, uid, await sessionPolicy.createMemberSession(db, uid, phone));
  } catch (e) {
    console.error('Signup error:', e.message);
    res.status(500).json({ status: 'error', code: 'SERVER_ERROR', message: 'Could not create your account right now. Please try again.' });
  }
});
app.post('/auth/login', memberAuthLimiter, async (req, res) => {
  if (await telegramOnlyBlocked(req, res)) return;
  try {
    const phone = cleanPhone(textOf(req.body.phone));
    const password = passwordOf(req.body.password);
    const bad = () => res.status(401).json({ status: 'error', code: 'INVALID_CREDENTIAL', message: 'Incorrect phone number or password.' });
    if (!phone || !password || password.length > MEMBER_PASSWORD_MAX) { logLoginFailure(!phone ? 'not a valid number' : !password ? 'empty password' : 'password too long', phone || textOf(req.body.phone).slice(-3)); return bad(); }
    const ipLeft = memberLoginIpGuard.locked(req.ip);
    if (ipLeft) return res.status(429).json({ status: 'error', code: 'TOO_MANY_ATTEMPTS', retryAfterSec: Math.ceil(ipLeft / 1000),
      message: `Too many wrong attempts from this network. Try again in ${Math.ceil(ipLeft / 60000)} minutes.` });
    const id = memberAccountId(phone);
    // One guess at a time per login: the lock check, the password check and the failure count must not interleave, or a burst
    // of parallel guesses is all checked before the first failure is counted and the lockout never bites.
    const outcome = await withLock('loginflow:' + id, async () => {
      const snap = await db.collection('authAccounts').doc(id).get();
      const acct = snap.exists ? snap.data() : null;
      if (acct && acct.lockedUntil && tsMillis(acct.lockedUntil) > Date.now()) {
        const wait = Math.ceil((tsMillis(acct.lockedUntil) - Date.now()) / 1000);
        return { locked: wait };
      }
      // The dummy hash makes an unknown phone cost the same as a wrong password,
      // so the answer's timing cannot be used to find which numbers have accounts.
      let ok = await scryptVerifyAsync(password, acct ? acct.passwordHash : DUMMY_MEMBER_HASH);
      let retried = false, matched = password;
      if (acct && !ok) {
        for (const alt of passwordRetries(password)) { if (await scryptVerifyAsync(alt, acct.passwordHash)) { ok = true; retried = true; matched = alt; break; } }
      }
      if (retried) console.warn(`Login ok after tidying the password (stray space or invisible character at an end) number ***${phone.slice(-3)}`);
      if (!acct || !ok) {
        memberLoginIpGuard.fail(req.ip);
        if (acct) await recordLoginFailure(id);
        logLoginFailure(acct ? 'wrong password' : 'no account for this number', phone, acct ? `(attempt ${(Number(acct.failCount) || 0) + 1}, length ${password.length}${/^\s|\s$/.test(password) ? ', space at an end' : ''})` : '');
        return { bad: true };
      }
      if (Number(acct.failCount) > 0) await snap.ref.update({ failCount: 0 }).catch(() => {});
      // An account made before "Show password" existed gets its locked copy now, the first time the member signs in (the password is known only here).
      if (!acct.pwSealed || pwSeal.open(String(acct.uid), acct.pwSealed) !== matched) await snap.ref.update(sealedPasswordField(acct.uid, matched)).catch(() => {});
      return { acct };
    });
    if (outcome.locked) return res.status(429).json({ status: 'error', code: 'TOO_MANY_ATTEMPTS', retryAfterSec: outcome.locked,
      message: `Too many wrong attempts. Try again in ${Math.ceil(outcome.locked / 60)} minute${outcome.locked > 60 ? 's' : ''}.` });
    if (outcome.bad) return bad();
    const acct = outcome.acct;
    noteMemberIp(acct.uid, req.ip);
    noteMemberIp(acct.uid, req.ip);
    sessionReply(res, acct.uid, await sessionPolicy.createMemberSession(db, acct.uid, acct.phone));
  } catch (e) {
    console.error('Login error:', e.message);
    res.status(500).json({ status: 'error', code: 'SERVER_ERROR', message: 'Could not sign you in right now. Please try again.' });
  }
});
// ── TELEGRAM MINI APP (the Uganda copy opened from the bot's Mini App button) ──
// Telegram hands the page signed "initData" (who is opening it). We check the signature with the bot's token (HMAC-SHA256 as Telegram documents: the secret is HMAC("WebAppData", token), the
// data-check-string is the sorted key=value lines without "hash"), so nobody can pretend to be a Telegram user without the token. A Telegram id is linked to ONE member account the first
// time the member signs in inside Telegram (with their phone and password, which stay as the backup); from then on opening the Mini App signs that member in by itself. The link is
// removed from any other account when it is made again, so the latest sign-in wins. Switch the whole thing off with the setting `telegramAutoLogin` = false.
const TG_INITDATA_MAX_AGE_S = 24 * 3600;
// The bot's @username for the Uganda copy, where the bot module itself stays off: asked from Telegram (getMe) in the BACKGROUND at start and then every hour, never while a member waits.
let _tgMeName = '';
async function tgMeRefresh() {
  const tok = String(process.env.TELEGRAM_BOT_TOKEN || '').trim(); if (!tok) return;
  try { const r = await fetch('https://api.telegram.org/bot' + tok + '/getMe', { signal: AbortSignal.timeout(5000) }); const j = await r.json(); if (j && j.ok && j.result && /^[A-Za-z0-9_]{3,64}$/.test(String(j.result.username || ''))) _tgMeName = String(j.result.username); } catch (_) {}
}
if (String(process.env.TELEGRAM_BOT_TOKEN || '').trim()) { setTimeout(tgMeRefresh, 1500).unref(); setInterval(tgMeRefresh, 3600 * 1000).unref(); }
// TELEGRAM ONLY (the Uganda copy): a session can be made only by a request that carries Telegram's own signed data (the app sends it in the X-Telegram-Init header), so the website
// cannot be used from a normal browser: no sign-up, no sign-in, therefore no money route either. Off when the setting is off or the server has no bot token (it could never be satisfied).
async function telegramOnlyBlocked(req, res) {
  try {
    if (!String(process.env.TELEGRAM_BOT_TOKEN || '').trim()) return false;
    if (!(await getSettings()).telegramOnly) return false;
    const t = telegramInitData(String(req.get('x-telegram-init') || ''));
    if (!t.error) return false;
    res.status(403).json({ status: 'error', code: 'TELEGRAM_ONLY', message: t.error === 'old' ? 'This Telegram session is too old. Close the app and open it again.' : 'This app opens only inside Telegram.' });
    return true;
  } catch (e) { console.error('telegram-only check:', e.message); res.status(503).json({ status: 'error', message: 'Please try again.' }); return true; }
}
function telegramInitData(raw) {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) return { error: 'off' };
  const str = typeof raw === 'string' ? raw : '';
  if (!str || str.length > 4096) return { error: 'bad' };
  let params; try { params = new URLSearchParams(str); } catch (_) { return { error: 'bad' }; }
  const hash = params.get('hash'); if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return { error: 'bad' };
  params.delete('hash');
  const check = [...params.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const calc = crypto.createHmac('sha256', secret).update(check).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(calc, 'hex'), Buffer.from(hash, 'hex'))) return { error: 'bad' };
  const age = Math.floor(Date.now() / 1000) - Number(params.get('auth_date') || 0);
  if (!(age >= -300 && age <= TG_INITDATA_MAX_AGE_S)) return { error: 'old' };
  let user = null; try { user = JSON.parse(params.get('user') || 'null'); } catch (_) {}
  const id = user && Number.isSafeInteger(Number(user.id)) && Number(user.id) > 0 ? String(Number(user.id)) : '';
  if (!id) return { error: 'bad' };
  return { id, firstName: String(user.first_name || '').slice(0, 40), startParam: String(params.get('start_param') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) };
}
app.post('/auth/telegram', memberAuthLimiter, async (req, res) => {
  try {
    if ((await getSettings()).telegramAutoLogin === false) return res.json({ status: 'success', linked: false, off: true });
    const t = telegramInitData(req.body && req.body.initData);
    if (t.error === 'off') return res.json({ status: 'success', linked: false, off: true });
    if (t.error) return res.status(401).json({ status: 'error', code: 'BAD_TELEGRAM', message: t.error === 'old' ? 'This Telegram session is too old. Close the app and open it again.' : 'Telegram could not be verified.' });
    const q = await db.collection('authAccounts').where('telegramId', '==', t.id).limit(1).get();
    if (q.empty) return res.json({ status: 'success', linked: false, startParam: t.startParam });
    const acct = q.docs[0].data();
    if (acct.lockedUntil && tsMillis(acct.lockedUntil) > Date.now()) return res.status(429).json({ status: 'error', code: 'TOO_MANY_ATTEMPTS', message: 'This account is locked for a few minutes. Try again soon.' });
    noteMemberIp(acct.uid, req.ip);
    sessionReply(res, acct.uid, await sessionPolicy.createMemberSession(db, acct.uid, acct.phone), { linked: true, phone: acct.phone });
  } catch (e) { console.error('telegram sign-in:', e.message); res.status(500).json({ status: 'error', code: 'SERVER_ERROR', message: 'Could not sign you in right now.' }); }
});
// Called by the app, signed in, right after a normal sign-in or sign-up inside Telegram: ties this Telegram user to this member.
app.post('/auth/telegram/link', memberAuthLimiter, async (req, res) => {
  try {
    const decoded = await _decodeAuth(req);
    if (!decoded) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
    if ((await getSettings()).telegramAutoLogin === false) return res.json({ status: 'success', linked: false, off: true });
    const t = telegramInitData(req.body && req.body.initData);
    if (t.error === 'off') return res.json({ status: 'success', linked: false, off: true });
    if (t.error) return res.status(401).json({ status: 'error', code: 'BAD_TELEGRAM', message: 'Telegram could not be verified.' });
    const mine = await findAccountByUid(decoded.uid);
    if (!mine) return res.status(404).json({ status: 'error', message: 'Account not found' });
    await withLock('tglink:' + t.id, async () => {
      const others = await db.collection('authAccounts').where('telegramId', '==', t.id).get();
      for (const d of others.docs) if (d.id !== mine.id) await d.ref.update({ telegramId: '' });
      await mine.ref.update({ telegramId: t.id, telegramLinkedAt: FieldValue.serverTimestamp() });
    });
    res.json({ status: 'success', linked: true });
  } catch (e) { console.error('telegram link:', e.message); res.status(500).json({ status: 'error', message: 'Could not link Telegram' }); }
});
app.post('/auth/password/change', memberAuthLimiter, async (req, res) => {
  try {
    const decoded = await _decodeAuth(req);
    if (!decoded) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
    const oldPassword = passwordOf(req.body.oldPassword), newPassword = tidyPassword(passwordOf(req.body.newPassword));
    if (newPassword.length < MEMBER_PASSWORD_MIN || newPassword.length > MEMBER_PASSWORD_MAX)
      return res.status(400).json({ status: 'error', code: 'WEAK_PASSWORD', message: passwordLengthMessage(newPassword) });
    const acct = await findAccountByUid(decoded.uid);
    if (!acct) return res.status(404).json({ status: 'error', message: 'Account not found' });
    if (acct.lockedUntil && tsMillis(acct.lockedUntil) > Date.now())
      return res.status(429).json({ status: 'error', code: 'TOO_MANY_ATTEMPTS', message: 'Too many wrong attempts. Try again in a few minutes.' });
    let oldOk = await scryptVerifyAsync(oldPassword, acct.passwordHash);
    if (!oldOk) { for (const alt of passwordRetries(oldPassword)) { if (await scryptVerifyAsync(alt, acct.passwordHash)) { oldOk = true; break; } } }
    if (!oldOk) {
      await recordLoginFailure(acct.id);
      return res.status(401).json({ status: 'error', code: 'INVALID_CREDENTIAL', message: 'Your current password is incorrect.' });
    }
    // Every session ends, this one too: the member signs in again with the new password.
    await setMemberPassword(decoded.uid, newPassword);
    res.json({ status: 'success', message: 'Password changed.' });
  } catch (e) {
    console.error('Password change error:', e.message);
    res.status(500).json({ status: 'error', message: 'Could not change your password right now.' });
  }
});

// ---------- FORGOT PASSWORD: a 6-digit code by text message (MarzSMS) ----------
// The code is 6 digits from the system's secure random generator, kept only as a salted HMAC (never the digits), valid 10 minutes, burned after 5 wrong tries, one active
// code per member (a new one replaces the old), at most one a minute and five an hour per member. The text goes ONLY to the phone number that is the account's own login,
// never to a number typed in the request, and only for a number that has an account: the answer is the same for every number (so nobody can use it to find out who is a
// member) and the text is sent in the background so the answer time says nothing either. Every text costs money, so a day's total is capped (Admin > Settings; 0 = none).
const RESET_CODE_TTL = 10 * 60 * 1000, RESET_CODE_TRIES = 5, RESET_RESEND_MS = Number(process.env.SNACK_RESET_RESEND_MS) >= 0 ? Number(process.env.SNACK_RESET_RESEND_MS) : 60 * 1000, RESET_SENDS_PER_HOUR = 5;   // (the resend wait can be shortened by the environment only for the automated tests)
const resetPepper = () => String(process.env.ADMIN_KEY || process.env.FIREBASE_SERVICE_ACCOUNT || process.env.MONGODB_URI || 'snack-reset-code').slice(0, 96);
const resetCodeHash = (salt, code) => crypto.createHmac('sha256', resetPepper()).update(salt + ':' + code).digest('hex');
const MARZSMS_BASE = process.env.MARZSMS_BASE || 'https://sms.wearemarz.com/api/v1';   // (a different address only for the automated tests)
const marzSmsReady = () => !!String(process.env.MARZSMS_KEY || '').trim();
// MarzSMS is a SEPARATE MarzPay product (its own dashboard and key, MARZSMS_KEY = base64 of "api_key:api_secret"). One transient failure (a network error, a timeout or a 5xx) is retried
// once; a 4xx is a definite answer (bad key, bad number, out of credit) and is never retried. MarzSMS answers {success,message,error} with no `status` field, so resp.ok decides.
async function marzSmsSend(recipient, message) {
  const attempt = async () => {
    let resp;
    try {
      resp = await fetch(MARZSMS_BASE + '/sms/send', { method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { 'Authorization': 'Basic ' + String(process.env.MARZSMS_KEY || '').trim(), 'Content-Type': 'application/json' }, body: JSON.stringify({ recipient, message }) });
    } catch (e) { e.transient = true; throw e; }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.success === false) { const err = new Error(String(data.message || data.error || ('MarzSMS HTTP ' + resp.status)).slice(0, 160)); err.transient = resp.status >= 500; throw err; }
    return data;
  };
  try { return await attempt(); }
  catch (e) { if (!e.transient) throw e; await new Promise(r => setTimeout(r, 400)); return attempt(); }
}
// Counts today's texts (Uganda day) against the cap; false = the cap is reached and nothing is sent.
async function takeSmsBudget(sett) {
  const cap = Math.max(0, Math.floor(Number(sett && sett.smsDailyCap)));
  const day = new Date(Date.now() + DEFAULT_REGION.utcOffsetMin * 60000).toISOString().slice(0, 10);
  return withLock('smsbudget', async () => {
    const ref = db.collection('smsLog').doc(day), snap = await ref.get(), used = snap.exists ? (Number(snap.data().count) || 0) : 0;
    if (!(used < cap)) return false;
    await ref.set({ count: used + 1, day });
    return true;
  });
}
// A text MarzSMS refused or could not take is not counted: only texts that were really handed over use up the day's cap.
async function giveBackSmsBudget() {
  const day = new Date(Date.now() + DEFAULT_REGION.utcOffsetMin * 60000).toISOString().slice(0, 10);
  return withLock('smsbudget', async () => { const ref = db.collection('smsLog').doc(day), snap = await ref.get(), used = snap.exists ? (Number(snap.data().count) || 0) : 0; if (used > 0) await ref.set({ count: used - 1, day }); });
}
async function smsBudgetState() {
  const sett = await getSettings(), day = new Date(Date.now() + DEFAULT_REGION.utcOffsetMin * 60000).toISOString().slice(0, 10);
  const snap = await db.collection('smsLog').doc(day).get();
  return { used: snap.exists ? (Number(snap.data().count) || 0) : 0, cap: Math.max(0, Math.floor(Number(sett.smsDailyCap) || 0)) };
}
// Makes a new code for one member and stores its hash. Returns { code } or { why } (a code asked for too soon / too often is not made).
async function issueResetCode(slot) {
  return withLock('resetcode:' + slot, async () => {
    const ref = db.collection('resetCodes').doc(slot), snap = await ref.get(), old = snap.exists ? snap.data() : {}, now = Date.now();
    if (now - (Number(old.sentAt) || 0) < RESET_RESEND_MS) return { why: 'cooldown' };
    const recent = (Array.isArray(old.sends) ? old.sends : []).filter(t => now - t < 3600000);
    if (recent.length >= RESET_SENDS_PER_HOUR) return { why: 'limit' };
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0'), salt = crypto.randomBytes(8).toString('hex');
    await ref.set({ hash: resetCodeHash(salt, code), salt, expiresAt: now + RESET_CODE_TTL, tries: 0, sentAt: now, sends: recent.concat(now) });
    return { code };
  });
}
// Checks a code. A right code is used up at once; a wrong one counts a try, and the fifth wrong try burns the code.
async function takeResetCode(slot, code) {
  return withLock('resetcode:' + slot, async () => {
    const ref = db.collection('resetCodes').doc(slot), snap = await ref.get();
    if (!snap.exists) return { ok: false };
    const d = snap.data();
    if (!(Number(d.expiresAt) > Date.now()) || (Number(d.tries) || 0) >= RESET_CODE_TRIES || !d.hash) { await ref.update({ expiresAt: 0, hash: '' }).catch(() => {}); return { ok: false }; }
    const given = Buffer.from(resetCodeHash(String(d.salt || ''), String(code || '').replace(/\D/g, '').slice(0, 6)), 'hex'), real = Buffer.from(String(d.hash), 'hex');
    const same = given.length === real.length && crypto.timingSafeEqual(given, real);
    if (!same) { const tries = (Number(d.tries) || 0) + 1; await ref.update(tries >= RESET_CODE_TRIES ? { tries, expiresAt: 0, hash: '' } : { tries }); return { ok: false }; }
    await ref.update({ expiresAt: 0, hash: '', tries: RESET_CODE_TRIES });   // used: it can never be used again
    return { ok: true };
  });
}
// The text (plain ASCII, one SMS segment).
async function resetSmsText(code) {
  const brand = String(brandName(await getSettings()) || 'Snack').replace(/[^\x20-\x7e]/g, '').trim().slice(0, 20) || 'Snack';
  return code + ' is your ' + brand + ' password reset code. It works for ' + (RESET_CODE_TTL / 60000) + ' minutes. Never share it with anyone.';
}
// 40 asks per 15 minutes per address (mobile networks put many members behind one address, so this is a loose net; what really limits texts is one a minute and five an hour per member, no text for an unknown number, and the daily cap)
const resetCodeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Wait a few minutes and try again.' } });
const RESET_SENT_MSG = 'If this phone number has an account, a 6-digit code was sent to it by text message. It works for 10 minutes.';
app.use(['/auth/reset', '/admin/sms'], (req, res, next) => RESET_FEATURE ? next() : res.status(404).json({ status: 'error', message: 'Not found' }));
app.post('/auth/reset/request', resetCodeLimiter, async (req, res) => {
  if (await telegramOnlyBlocked(req, res)) return;
  try {
    const sett = await getSettings();
    if (sett.smsReset === false) return res.status(403).json({ status: 'error', code: 'RESET_OFF', message: 'Resetting the password by text message is switched off. Please contact customer service.' });
    if (!marzSmsReady()) return res.status(503).json({ status: 'error', code: 'SMS_NOT_SET_UP', message: 'Text messages are not available right now. Please contact customer service.' });
    const phone = cleanPhone(textOf(req.body.phone));
    if (!phone) return res.status(400).json({ status: 'error', code: 'INVALID_PHONE', message: badPhoneMessage() });
    const snap = await db.collection('authAccounts').doc(memberAccountId(phone)).get(), acct = snap.exists ? snap.data() : null;
    if (acct && acct.phone) {
      // in the background: the answer is the same, and as quick, for every number. The text goes to the account's OWN saved number.
      issueResetCode(snap.id).then(async r => {
        if (!r.code) return;
        if (!(await takeSmsBudget(sett))) { console.warn('Reset text not sent: the daily text limit is reached.'); return; }
        try { await marzSmsSend(cleanPhone(String(acct.phone)) || phone, await resetSmsText(r.code)); } catch (e) { await giveBackSmsBudget().catch(() => {}); throw e; }
      }).catch(e => console.warn('Reset text not sent: ' + String(e.message).slice(0, 160)));
    }
    res.json({ status: 'success', message: RESET_SENT_MSG });
  } catch (e) { console.error('reset request:', e.message); res.status(500).json({ status: 'error', message: 'Could not send the code right now. Please try again.' }); }
});
app.post('/auth/reset/confirm', memberAuthLimiter, async (req, res) => {
  if (await telegramOnlyBlocked(req, res)) return;
  try {
    if ((await getSettings()).smsReset === false) return res.status(403).json({ status: 'error', code: 'RESET_OFF', message: 'Resetting the password by text message is switched off. Please contact customer service.' });
    const phone = cleanPhone(textOf(req.body.phone)), code = textOf(req.body.code).replace(/\D/g, '');
    const password = tidyPassword(passwordOf(req.body.password));
    const bad = () => res.status(400).json({ status: 'error', code: 'BAD_CODE', message: 'That code is not correct or has expired. Ask for a new one.' });
    if (!phone || code.length !== 6) return bad();
    if (password.length < MEMBER_PASSWORD_MIN || password.length > MEMBER_PASSWORD_MAX) return res.status(400).json({ status: 'error', code: 'WEAK_PASSWORD', message: passwordLengthMessage(password) });
    const snap = await db.collection('authAccounts').doc(memberAccountId(phone)).get();
    if (!snap.exists) { await takeResetCode('none', code).catch(() => {}); return bad(); }   // the same answer for an unknown number
    const taken = await takeResetCode(snap.id, code);
    if (!taken.ok) return bad();
    await setMemberPassword(snap.data().uid, password);   // ends every session; the member signs in with the new password
    try { logSecurityEvent(String(snap.data().uid), 'password_reset_by_sms', { ip: req.ip }); } catch (_) {}
    res.json({ status: 'success', message: 'Your password was changed. Sign in with the new password.' });
  } catch (e) { console.error('reset confirm:', e.message); res.status(500).json({ status: 'error', message: 'Could not change the password right now. Please try again.' }); }
});
// Admin: is the MarzSMS key set on the server, how many texts went out today, and send one test text to a number.
app.get('/admin/sms/status', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { const b = await smsBudgetState(); res.json({ status: 'success', ready: marzSmsReady(), used: b.used, cap: b.cap }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not read the text-message status.' }); }
});
app.post('/admin/sms/test', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  if (!marzSmsReady()) return res.status(503).json({ status: 'error', message: 'The MarzSMS key is not set on the server yet. Run  bash /srv/snack-src/snack/deploy/set-sms.sh  on the VPS.' });
  if (Date.now() - _lastSmsTest < 8000) return res.status(429).json({ status: 'error', message: 'Wait a few seconds before sending another test.' });
  const to = cleanPhone(textOf(req.body.to)); if (!to) return res.status(400).json({ status: 'error', message: 'Type the phone number the test text should go to.' });
  _lastSmsTest = Date.now();
  try {
    if (!(await takeSmsBudget(await getSettings()))) return res.status(429).json({ status: 'error', message: 'The daily text limit is reached (Settings > text messages per day).' });
    try { await marzSmsSend(to, await resetSmsText('123456')); } catch (e) { await giveBackSmsBudget().catch(() => {}); throw e; }
    logAdminAction(req, 'sms_test_sent', {}); res.json({ status: 'success', message: 'Test text sent to ' + to + '. If it does not arrive in a minute, check the MarzSMS balance and key.' });
  } catch (e) { res.status(502).json({ status: 'error', message: 'MarzSMS refused it: ' + String(e.message).slice(0, 140) }); }
});
let _lastSmsTest = 0;
app.post('/auth/session/activity', async (req, res) => {
  if (!(await verifyAuth(req))) return res.status(401).json({ status: 'error', message: 'Session expired. Log in again.' });
  res.json({ status: 'success' });
});
app.post('/auth/session/logout', async (req, res) => {
  // update() throws NOT_FOUND for a missing record, and in an async Express 4
  // handler that left the request hanging with no answer. Signing out must
  // always answer, whether or not there was a session record to revoke.
  try {
    const decoded = await _decodeAuth(req);
    if (decoded) { sessionPolicy.forgetSession(db, decoded.key); await db.collection('memberSessions').doc(decoded.key).update({ revoked: true }); }
  } catch (e) { console.error('Session logout error:', e.message); }
  res.json({ status: 'success' });
});
app.post('/admin/session/activity', (req, res) => {
  if (!req.adminUser) return res.status(401).json({ status: 'error', message: 'Session expired. Log in again.' });
  res.json({ status: 'success' });
});
app.post('/admin/logout', async (req, res) => {
  const header = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (header) await db.collection('adminSessions').doc(header).delete().catch(() => {});
  res.json({ status: 'success' });
});
app.get('/admin/admins/list', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const snap = await db.collection('adminUsers').get();
    res.json({ status: 'success', admins: snap.docs.map(d => ({ username: d.id, role: d.data().role || 'staff', active: d.data().active !== false, createdAt: d.data().createdAt || null, lastLoginAt: d.data().lastLoginAt || null })) });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/admins/create', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = passwordOf(req.body.password);
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) return res.status(400).json({ status: 'error', message: 'Username must be 3-32 characters (letters, digits, . _ -).' });
  if (username === 'owner' || username === 'owner-key') return res.status(400).json({ status: 'error', message: 'That username is reserved.' });
  if (password.length < 8) return res.status(400).json({ status: 'error', message: 'Password must be at least 8 characters.' });
  try {
    const existing = await db.collection('adminUsers').doc(username).get();
    if (existing.exists) return res.status(400).json({ status: 'error', message: 'That username already exists.' });
    await db.collection('adminUsers').doc(username).set({
      role: 'staff', active: true, passwordHash: scryptHash(password), createdAt: FieldValue.serverTimestamp()
    });
    logAdminAction(req, 'admin_created', { username });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/admins/deactivate', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const username = String(req.body.username || '').trim().toLowerCase();
  try {
    await db.collection('adminUsers').doc(username).update({ active: false });
    await invalidateSessionsFor(username);
    logAdminAction(req, 'admin_deactivated', { username });
    res.json({ status: 'success' });
  } catch (e) { res.status(adminFailCode(e)).json({ status: 'error', message: e.message }); }
});
app.post('/admin/admins/reactivate', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const username = String(req.body.username || '').trim().toLowerCase();
  try {
    await db.collection('adminUsers').doc(username).update({ active: true });
    logAdminAction(req, 'admin_reactivated', { username });
    res.json({ status: 'success' });
  } catch (e) { res.status(adminFailCode(e)).json({ status: 'error', message: e.message }); }
});
app.post('/admin/admins/reset-password', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = passwordOf(req.body.password);
  if (password.length < 8) return res.status(400).json({ status: 'error', message: 'Password must be at least 8 characters.' });
  try {
    await db.collection('adminUsers').doc(username).update({ passwordHash: scryptHash(password) });
    await invalidateSessionsFor(username);
    logAdminAction(req, 'admin_password_reset', { username });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/admins/delete', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const username = String(req.body.username || '').trim().toLowerCase();
  try {
    await db.collection('adminUsers').doc(username).delete();
    await invalidateSessionsFor(username);
    logAdminAction(req, 'admin_deleted', { username });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.get('/admin/audit-log', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const snap = await db.collection('adminAuditLog').orderBy('createdAt', 'desc').limit(300).get();
    res.json({ status: 'success', log: snap.docs.map(d => ({ id: d.id, ...d.data() })) });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Can this server send alerts at all? Asked by the panel each time it opens on
// a device that has Notify on.
app.get('/admin/push/status', (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  res.json({ status: 'success', ready: pushAdminReady, why: pushAdminWhy });
});
// Sends one test alert to THIS device only, and says exactly why if it fails.
app.post('/admin/push/test', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  if (!pushAdminReady) return res.json({ status: 'error', message: pushAdminWhy });
  const token = String(req.body.token || '').trim();
  if (!token || token.length > 4096) return res.status(400).json({ status: 'error', message: 'Missing token' });
  try {
    const rec = await db.collection('adminPushTokens').doc(token).get();
    if (!rec.exists) return res.json({ status: 'error', message: 'This device is not registered. Switch Notify off, then on again.' });
    await admin.messaging().send({ token, data: { type: 'test', title: 'Test alert', body: 'Notifications are working on this device.' }, webpush: { headers: ADMIN_PUSH_HEADERS } });
    res.json({ status: 'success' });
  } catch (e) {
    console.warn('Admin test alert failed:', e.code || '', e.message);
    res.json({ status: 'error', message: pushErrorText(e) });
  }
});
app.post('/admin/push/register', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const token = String(req.body.token || '').trim();
  if (!token || token.length > 4096) return res.status(400).json({ status: 'error', message: 'Missing token' });
  try {
    const owner = verifyOwner(req);
    const ref = db.collection('adminPushTokens').doc(token);
    const prev = await ref.get();
    const was = prev.exists ? prev.data() : {};
    // A one-off secret for THIS device's "Approve" button on a withdrawal
    // alert. It is deliberately not the master ADMIN_KEY or a login session
    // (so it can only ever reach one route), it is never sent back to the
    // page, and it exists only for owner devices -- a staff registration
    // writes the record WITHOUT one (a full replace, so a device that changes
    // from owner to staff loses it). It survives re-registration of the same
    // token so it does not rotate on every refresh.
    const fields = {
      token, username: req.adminUser?.username || 'owner-key', role: owner ? 'owner' : 'staff',
      registeredAt: was.registeredAt || FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    };
    if (owner) fields.quickApproveSecret = was.quickApproveSecret || crypto.randomUUID();
    await ref.set(fields);
    // The device is saved either way (alerts start the moment the key is set),
    // but the panel is told plainly when the server cannot send anything yet.
    if (typeof pushAdminReady !== 'undefined' && !pushAdminReady) return res.json({ status: 'success', quickApprove: owner, pushReady: false, pushWhy: pushAdminWhy });
    res.json({ status: 'success', quickApprove: owner });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not register for notifications' }); }
});
app.post('/admin/push/unregister', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const token = String(req.body.token || '').trim();
  if (!token) return res.status(400).json({ status: 'error', message: 'Missing token' });
  try {
    const ref = db.collection('adminPushTokens').doc(token);
    // `rotated`: the browser replaced this token with a new one (service-worker
    // update, routine rotation). Keep the record, retired, so an alert that was
    // already delivered with its Approve button still works; switching Notify
    // off sends a plain unregister, which deletes it at once.
    if (req.body.rotated === true && (await ref.get()).exists) await ref.update({ retiredAt: new Date() });
    else await ref.delete();
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// `?region=ke` reads THAT region's settings. `overrides` names the fields
// the region has actually been given its own value for -- everything else
// on the screen is still inherited from Uganda, and the panel says so
// rather than letting the admin think they have already set it.
app.get('/admin/settings', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { res.json({ status: 'success', settings: Object.assign({}, await getSettings(), { region: publicRegionView(), regionName: currentRegion().name, regionOffsetMin: currentRegion().utcOffsetMin != null ? currentRegion().utcOffsetMin : 180 }) }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not load settings' }); }
});
const SETTINGS_CRITICAL_RANGES = {
  withdrawFeePct: [0, 100], minWithdraw: [0, MAX_MONEY_AMOUNT], minDeposit: [0, MAX_MONEY_AMOUNT],
  welcomeBonus: [0, MAX_MONEY_AMOUNT], commL1: [0, 100], commL2: [0, 100], commL3: [0, 100],
  maxWithdrawalsPerDay: [0, 1000], smsDailyCap: [0, 100000], verifyDailyCap: [0, 100000],
  autoApproveMinSec: [0, 86400], autoApproveMaxSec: [0, 86400], autoApproveMaxAmount: [0, MAX_MONEY_AMOUNT],
  // 0 = not scheduled; upper bound is a plain sanity cap (year 2100), not a
  // real business constraint -- an admin fat-fingering a date shouldn't be
  // able to silently store something outside "any date anyone would ever
  // actually pick here."
  // Login / Sign Up backdrops. Opacity is stored as a PERCENT (0-100)
  // rather than a 0-1 fraction: every other number an admin types in
  // this panel is a whole number, and Math.round() below would flatten
  // 0.45 to 0. Blur is in px, capped at 40 -- past that the image is
  // indistinguishable from a flat colour wash and only costs GPU time.
  // 0 disables the rule. The upper bound is a sanity cap, not a business
  // one -- a multiple larger than the maximum withdrawal would make every
  // amount invalid, which the admin panel warns about rather than forbids.
  withdrawMultiple: [0, MAX_MONEY_AMOUNT],
  myBannerOpacity: [0, 100], myBannerBlur: [0, 40], appClaimAmount: [0, MAX_MONEY_AMOUNT],
  // Signed-in member pages only. These do NOT affect Login/Sign Up/Forgot.
};
const SETTINGS_BOOLEAN_FIELDS = ['smsReset', 'walletVerify', 'referralAntiAbuse', 'tutorialOn', 'telegramAutoLogin', 'telegramOnly', 'autoApproveWithdrawalsEnabled', 'marzpayEnabled', 'marzpayPayoutEnabled', 'bankpayEnabled', 'bankpayPayoutEnabled', 'bankpayPayoutZero', 'maintenanceMode', 'requireInvitation', 'santaHat', 'christmasSale', 'commEveryPurchase', 'earningsHourly', 'requireInvestToWithdraw', 'withdrawWindowEnabled', 'blockRootDomain'];
// subagent-audit-caught XSS: these free-text fields are rendered straight
// into `href="${esc(...)}"` (Help Centre buttons, the announcement dialog's
// OK button) in user-src/original_module.js. esc() only HTML-escapes
// &<>"' -- it does nothing to the URI *scheme*, so a value like
// "javascript:fetch(...)" would render as a normal-looking button that
// executes arbitrary JS in the app's origin (STATE, api(), fbAuth all in
// scope) the instant any member taps it. Rejecting anything but a genuine
// http(s) link at save time closes this for every place these fields are
// ever rendered, in one spot, rather than patching each render site.
const SETTINGS_URL_FIELDS = ['telegramGroup', 'supportTelegram'];
function isSafeExternalUrl(v) {
  if (!v) return true; // blank clears the field -- always allowed
  try { const u = new URL(String(v)); return u.protocol === 'http:' || u.protocol === 'https:'; }
  catch (_) { return false; }
}
app.post('/admin/settings/update', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const updates = req.body.settings || {};
    delete updates.resetFeature;   // set by the copy itself (Uganda only), never by a save
    delete updates.verifyFeature;
    delete updates.walletLock;   // set by the copy itself (Uganda only), never by a save
    if (!VERIFY_FEATURE) { delete updates.walletVerify; delete updates.verifyDailyCap; }
    if (!RESET_FEATURE) { delete updates.smsReset; delete updates.smsDailyCap; }
    if ('strictRegionHosts' in updates || 'rotateEntry' in updates)
      return res.status(400).json({ status: 'error', message: 'Country address options have been retired.' });
    if (req.body.region && req.body.region !== DEFAULT_REGION_KEY)
      return res.status(400).json({ status: 'error', message: 'Only the ' + DEFAULT_REGION.name + ' settings are supported.' });
    for (const [key, [min, max]] of Object.entries(SETTINGS_CRITICAL_RANGES)) {
      if (!(key in updates)) continue;
      const n = Number(updates[key]);
      if (!Number.isFinite(n) || n < min || n > max)
        return res.status(400).json({ status: 'error', message: `${key} must be a number between ${min} and ${max}` });
      updates[key] = Math.round(n);
    }
    for (const key of SETTINGS_BOOLEAN_FIELDS) {
      if (key in updates) updates[key] = updates[key] === true || updates[key] === 'true';
    }
    for (const key of SETTINGS_URL_FIELDS) {
      if (key in updates && !isSafeExternalUrl(updates[key]))
        return res.status(400).json({ status: 'error', message: `${key} must be a valid http(s) link, or left blank.` });
    }
    if ('bankpayBankcode' in updates) {
      const v = String(updates.bankpayBankcode == null ? '' : updates.bankpayBankcode).trim();
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(v)) return res.status(400).json({ status: 'error', message: 'The BankPay payment type code must be 1 to 32 letters, digits, - or _.' });
      updates.bankpayBankcode = v;
    }
    if ('bankpayPayoutBankcode' in updates) {
      const v = String(updates.bankpayPayoutBankcode == null ? '' : updates.bankpayPayoutBankcode).trim();
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(v)) return res.status(400).json({ status: 'error', message: 'The BankPay payout type code must be 1 to 32 letters, digits, - or _.' });
      updates.bankpayPayoutBankcode = v;
    }
    if ('bankpayPayoutEmail' in updates) {
      const v = String(updates.bankpayPayoutEmail == null ? '' : updates.bankpayPayoutEmail).trim();
      if (!/^[^\s@<>]{1,64}@[^\s@<>]{1,200}$/.test(v) || v.length > 120) return res.status(400).json({ status: 'error', message: 'Enter a valid e-mail address (BankPay asks for one with every payout).' });
      updates.bankpayPayoutEmail = v;
    }
    if ('payMethodName' in updates) {
      const v = String(updates.payMethodName == null ? '' : updates.payMethodName).replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f<>"`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
      updates.payMethodName = v;
    }
    for (const gk of ['ugDepositGateway', 'ugPayoutGateway']) {
      if (!(gk in updates)) continue;
      const v = String(updates[gk] == null ? '' : updates[gk]).trim();
      if (v !== 'marzpay' && v !== 'pesajet') return res.status(400).json({ status: 'error', message: 'Choose MarzPay or PesaJet.' });
      updates[gk] = v;
    }
    if ('allowedOrigins' in updates) {
      const r = sanitizeAllowedOrigins(updates.allowedOrigins);
      if (r.error) return res.status(400).json({ status: 'error', message: r.error });
      updates.allowedOrigins = r.hosts;
    }
    // Hostnames the app must never be served from, same validator as the
    // allowlist -- one bad line is named rather than silently dropped.
    if ('parkedHosts' in updates) {
      const r = sanitizeAllowedOrigins(updates.parkedHosts);
      if (r.error) return res.status(400).json({ status: 'error', message: r.error });
      updates.parkedHosts = r.hosts;
    }
    // The domain every country's short address hangs off. Refused rather
    // than coerced: a mistyped base domain silently stops every country's
    // subdomain resolving at once, which is the whole platform, and the
    // symptom (HOST_PARKED everywhere) points nowhere near the cause.
    if ('baseDomain' in updates) {
      const r = normalizeAllowedHost(updates.baseDomain);
      if (r.error) return res.status(400).json({ status: 'error', message: r.error });
      if (r.skip) return res.status(400).json({ status: 'error', message: 'The base domain cannot be blank -- it is what every country\'s short address is built from.' });
      updates.baseDomain = r.host;
    }
    // The app name reaches every screen, so it is the one free-text setting
    // worth policing. Trim and cap it, refuse an empty one (an app with no
    // name is not a thing the owner can want, and the client would then fall
    // back to a default that contradicts what the panel shows as saved), and
    // refuse angle brackets outright. The client escapes it at every render
    // anyway -- this is the second lock, so a name that somehow reaches an
    // unescaped sink later cannot carry markup with it.
    // The welcome dialog's title and its lines of text: plain text, capped.
    // The two withdrawal times are refused rather than repaired: a silently changed time is a window the owner did not choose.
    for (const key of ['withdrawOpenFrom', 'withdrawOpenTo']) {
      if (!(key in updates)) continue;
      let raw = String(updates[key] == null ? '' : updates[key]).trim();
      if (/^\d:\d{2}$/.test(raw)) raw = '0' + raw;
      if (hhmmToMin(raw) == null)
        return res.status(400).json({ status: 'error', message: `${key} must be a 24-hour time like 18:00` });
      updates[key] = raw;
    }
    {
      const f = 'withdrawOpenFrom' in updates ? updates.withdrawOpenFrom : null;
      const t = 'withdrawOpenTo' in updates ? updates.withdrawOpenTo : null;
      if (f != null && t != null && f === t)
        return res.status(400).json({ status: 'error', message: 'Withdraw opening and closing times cannot be the same.' });
    }
    for (const [k, max, lines] of [['welcomeTitle', 80, false], ['welcomeLines', 600, true]]) {
      if (!(k in updates)) continue;
      let t = String(updates[k] == null ? '' : updates[k]).replace(/[<>]/g, '');
      t = lines ? t.split(/\r?\n/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 8).join('\n') : t.replace(/\s+/g, ' ').trim();
      updates[k] = t.slice(0, max) || (lines ? '' : DEFAULT_SETTINGS[k]);
    }
    // Automatic withdrawals: the wait is a range (checked against what is stored when only one end is sent), and the moment the switch goes from off to on is remembered
    // so waits counted before it was switched on do not all fire at once. The server alone stamps that moment.
    delete updates.autoApproveEnabledAt;
    if (['autoApproveMinSec', 'autoApproveMaxSec', 'autoApproveWithdrawalsEnabled'].some(k => k in updates)) {
      const prev = await getSettings();
      const lo = 'autoApproveMinSec' in updates ? updates.autoApproveMinSec : Number(prev.autoApproveMinSec);
      const hi = 'autoApproveMaxSec' in updates ? updates.autoApproveMaxSec : Number(prev.autoApproveMaxSec);
      if (hi < lo) return res.status(400).json({ status: 'error', message: 'The longest wait cannot be shorter than the shortest wait.' });
      if (updates.autoApproveWithdrawalsEnabled === true && !prev.autoApproveWithdrawalsEnabled) updates.autoApproveEnabledAt = Date.now();
    }
    if ('giftCodeHint' in updates) {
      const hint = String(updates.giftCodeHint == null ? '' : updates.giftCodeHint).replace(/[<>]/g, '').trim().slice(0, 40);
      updates.giftCodeHint = hint || DEFAULT_SETTINGS.giftCodeHint;
    }
    if ('brandName' in updates) {
      const name = String(updates.brandName == null ? '' : updates.brandName).trim();
      if (!name) return res.status(400).json({ status: 'error', message: 'App name cannot be blank.' });
      if (name.length > 24) return res.status(400).json({ status: 'error', message: 'App name must be 24 characters or fewer.' });
      if (/[<>]/.test(name)) return res.status(400).json({ status: 'error', message: 'App name cannot contain < or >.' });
      updates.brandName = name;
    }
    // Start of every new payment reference. Refused rather than repaired, so what the owner types is exactly what appears on the reference.
    if ('referencePrefix' in updates) {
      const px = sanitizeRefPrefix(updates.referencePrefix);
      if (!px) return res.status(400).json({ status: 'error', message: 'The reference start must be 1 to 12 letters or digits and begin with a letter, e.g. snack' });
      updates.referencePrefix = px;
    }
    // The link-preview words: plain text only, trimmed and capped (Telegram shows about this much).
    for (const [key, max] of [['linkPreviewTitle', 70], ['linkPreviewText', 260]]) {
      if (!(key in updates)) continue;
      const t = String(updates[key] == null ? '' : updates[key]).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
      if (t.length > max) return res.status(400).json({ status: 'error', message: `The link preview ${key === 'linkPreviewTitle' ? 'title' : 'text'} must be ${max} characters or fewer.` });
      updates[key] = t;
    }
    // The Telegram Direct Link name: letters, digits and underscores only (empty = the plain bot link t.me/<bot>?startapp=CODE).
    if ('tgAppName' in updates) {
      const n = String(updates.tgAppName == null ? '' : updates.tgAppName).trim().replace(/^\/+/, '');
      if (n && !/^[A-Za-z][A-Za-z0-9_]{2,31}$/.test(n)) return res.status(400).json({ status: 'error', message: 'The link name is 3-32 letters, digits or underscores, starting with a letter (like register).' });
      updates.tgAppName = n;
    }
    // Stamped whenever the admin saves either announcement field, so the
    // Home screen's inline "Latest Announcement" row can show a real date
    // instead of inventing one. Not conditioned on the text actually being
    // different from what's stored -- "the admin just touched this" is a
    // fine enough definition of "updated" here, and checking for a real
    // diff would cost an extra read for a purely cosmetic date.
    await db.collection('settings').doc('main').set(updates, { merge: true });
    _settingsCacheTs = 0;
    // Apply a domain change NOW rather than up to 60s later: the owner saves
    // this field precisely because a site is currently being refused, and
    // being told "wait a minute" while staring at a broken page is how a
    // working fix gets mistaken for a broken one.
    if ('allowedOrigins' in updates) { _mainAllowedHosts = updates.allowedOrigins; refreshCorsSnapshot(); }
    // Apply the host rules NOW rather than up to 60s later: the owner saves
    // these precisely because an address is behaving wrongly, and being
    // told to wait a minute while staring at it is how a working fix gets
    // mistaken for a broken one. Same reasoning as allowedOrigins above.
    if (['baseDomain', 'blockRootDomain', 'parkedHosts'].some(k => k in updates)) {
      try { refreshHostPolicy(await getSettings(DEFAULT_REGION_KEY)); } catch (_) {}
    }
    logAdminAction(req, 'settings_updated', { fields: Object.keys(updates) });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save settings' }); }
});
app.get('/admin/snack-images', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const [logo, authhero, authlogo, banner2, banner3, promobanner, profilelogo, loaderbg, linkpreview, teambanner, mybanner, aboutbanner, aboutlogo, downloadbg, loaderwall] = await Promise.all([
      getSnackImage('logo'),
      getSnackImage('authhero'), getSnackImage('authlogo'), getSnackImage('banner2'),
      getSnackImage('banner3'), getSnackImage('promobanner'),
      getSnackImage('profilelogo'), getSnackImage('loaderbg'), getSnackImage('linkpreview'),
      getSnackImage('teambanner'), getSnackImage('mybanner'), getSnackImage('aboutbanner'), getSnackImage('aboutlogo'), getSnackImage('downloadbg'), getSnackImage('loaderwall'),
    ]);
    const iconList = await Promise.all(SNACK_ICON_SLOTS.map(getSnackImage));
    const icons = {}; SNACK_ICON_SLOTS.forEach((k, n) => { icons[k] = iconList[n] || null; });
    const payList = await Promise.all(PAY_PIC_SLOTS.map(getSnackImage)), pay = {}; PAY_PIC_SLOTS.forEach((k, n) => { pay[k] = payList[n] || null; });
    res.json({ status: 'success', logo, authhero, authlogo, banner2, banner3, promobanner, profilelogo, loaderbg, linkpreview, teambanner, mybanner, aboutbanner, aboutlogo, downloadbg, loaderwall, icons, pay });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/snack-image/set', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const slot = String(req.body.slot || '');
  if (!SNACK_IMAGE_SLOTS.includes(slot)) return res.status(400).json({ status: 'error', message: 'Unknown image slot' });
  const image = String(req.body.image || '');
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length > 2_800_000)
    return res.status(400).json({ status: 'error', message: 'Invalid image' });
  // An icon is a transparent cut-out: anything but a PNG (a JPEG cannot hold transparency) means the background removal did not run.
  if (SNACK_ICON_SLOTS.includes(slot) && !image.startsWith('data:image/png;base64,'))
    return res.status(400).json({ status: 'error', message: 'Icons must be PNG pictures with a transparent background.' });
  try {
    await db.collection('banners').doc('snack-' + slot).set({ image });
    delete _snackImageCache[slot];
    logAdminAction(req, 'snack_image_set', { slot });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save this image' }); }
});
app.post('/admin/snack-image/clear', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const slot = String(req.body.slot || '');
  if (!SNACK_IMAGE_SLOTS.includes(slot)) return res.status(400).json({ status: 'error', message: 'Unknown image slot' });
  try {
    await db.collection('banners').doc('snack-' + slot).set({ image: null });
    delete _snackImageCache[slot];
    logAdminAction(req, 'snack_image_cleared', { slot });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not clear this image' }); }
});
// ── BRAND ASSETS (admin) ──
// The panel shows what is live, which for an un-uploaded icon is the stock
// one that ships in the build -- so `custom` is reported separately from the
// image itself, or the owner could not tell "my icon" from "the default".
app.get('/admin/brand-assets', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const icon = await getBrandAsset('app-icon-512');
    const url = a => (a && a.buf) ? `data:${a.mime};base64,${a.buf.toString('base64')}` : null;
    res.json({
      status: 'success',
      appIcon: url(icon), appIconCustom: !!(icon && icon.custom),
      sizes: { appIcon: '512 × 512' }
    });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/app-icon/set', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  // BOTH renditions come from one upload and are validated before EITHER is
  // written. Writing the 512 and then rejecting the 192 would leave two
  // different logos live at once -- on Android that shows as the icon
  // changing between the launcher and the task switcher.
  const big = readBrandUpload(req.body.png512, 'app-icon-512');
  if (big.error) return res.status(400).json({ status: 'error', message: big.error });
  const small = readBrandUpload(req.body.png192, 'app-icon-192');
  if (small.error) return res.status(400).json({ status: 'error', message: small.error });
  try {
    await writeBrandAsset('app-icon-512', big.buf, big.mime);
    await writeBrandAsset('app-icon-192', small.buf, small.mime);
    logAdminAction(req, 'app_icon_set', { bytes: big.buf.length + small.buf.length });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save the app icon' }); }
});
app.post('/admin/app-icon/clear', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    await db.collection('banners').doc('brand-app-icon-512').delete();
    await db.collection('banners').doc('brand-app-icon-192').delete();
    delete _brandAssetCache['app-icon-512']; delete _brandAssetCache['app-icon-192'];
    logAdminAction(req, 'app_icon_cleared', {});
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not clear the app icon' }); }
});
app.get('/admin/banner', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { res.json({ status: 'success', ...(await getHomeBanner()) }); }
  catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/banner/set', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const image = String(req.body.image || '');
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length > 2_800_000)
    return res.status(400).json({ status: 'error', message: 'Invalid image' });
  try {
    const ref = db.collection('banners').doc('home');
    const snap = await ref.get();
    await ref.set({ ...(snap.exists ? snap.data() : {}), image });
    _bannerCacheTs = 0;
    logAdminAction(req, 'banner_set', { fields: 'image' });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save the banner' }); }
});
app.post('/admin/banner/clear', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    await db.collection('banners').doc('home').delete();
    _bannerCacheTs = 0;
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not clear the banner' }); }
});
app.get('/admin/announcement-image', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { res.json({ status: 'success', image: await getAnnouncementImage() }); }
  catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/announcement-image/set', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const image = String(req.body.image || '');
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length > 2_800_000)
    return res.status(400).json({ status: 'error', message: 'Invalid image' });
  try {
    await db.collection('banners').doc('announcement').set({ image });
    _announceImageCacheTs = 0;
    logAdminAction(req, 'announcement_image_set', {});
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save the image' }); }
});
app.post('/admin/announcement-image/clear', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    await db.collection('banners').doc('announcement').delete();
    _announceImageCacheTs = 0;
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not remove the image' }); }
});
// A product's total payout, in priority order:
//   1. its own multiplier (price x multiplier) -- the owner's preferred
//      control, since repricing then updates the payout automatically;
//   2. an explicit expectedReturn typed in for that product;
//   3. otherwise price x 3.
// Everything that needs a payout figure must go through this, so the app,
// the admin panel and the actual credit can never disagree about it.
function productExpectedReturn(p, sett) {
  const price = Number(p && p.price) || 0;
  const mult = Number(p && p.multiplier);
  if (Number.isFinite(mult) && mult > 0) return Math.round(price * mult);
  const explicit = Number(p && p.expectedReturn);
  if (Number.isFinite(explicit) && explicit > 0) return Math.round(explicit);
  return Math.round(price * 3);
}
// `out`, when given, is written with WHICH field refused and why, so the save
// route can name the box the owner has to go and fix. There are fifteen
// separate ways to be refused in here and they all used to arrive as ONE
// sentence naming four fields ("key, name, price, or cycle/return"), which
// made a refused save pure guesswork -- the report that prompted this was
// "product 12 failed to save", and the product's real problem was not among the four things
// the message listed. The `null` return is unchanged: it is the contract
// test-product-config.js drives, and every caller still reads truthiness.
// Named `refuse`, not `bad`: several harnesses lift this function into their
// own scope with eval/new Function, and `bad` is already the failure counter
// in test-spin-and-withdraw.js.
function sanitizeProductInput(p, fallbackOrder, out) {
  const refuse = (field, why) => { if (out) { out.field = field; out.why = why; } return null; };
  const key = String(p?.key || '').trim();
  if (!key || key.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(key))
    return refuse('Key', 'must be 1-64 characters, letters/numbers/hyphen/underscore only');
  const plain = v => typeof v === 'string' || typeof v === 'number';
  if (p?.name != null && typeof p.name !== 'string') return refuse('Name', 'must be text');
  const name = String(p?.name || '').trim().slice(0, 100);
  if (!name) return refuse('Name', 'cannot be blank');
  if (!plain(p?.price)) return refuse('Price', 'must be a number');
  const priceRaw = Number(p?.price);
  const price = Math.round(priceRaw);
  if (!Number.isFinite(price) || price < 1 || price > MAX_MONEY_AMOUNT)
    return refuse('Price', `must be a number between 1 and ${MAX_MONEY_AMOUNT}`);
  if (priceRaw !== price) return refuse('Price', 'must be a whole number of shillings');
  let cycle = null;
  if (p?.cycle != null && p.cycle !== '') {
    cycle = plain(p.cycle) ? Number(p.cycle) : NaN;
    if (!Number.isFinite(cycle) || cycle <= 0 || cycle > 3650 || !Number.isInteger(cycle))
      return refuse('Cycle (days)', 'must be a whole number of days between 1 and 3650');
  }
  let expectedReturn = null;
  if (p?.expectedReturn != null && p.expectedReturn !== '') {
    expectedReturn = Math.round(Number(p.expectedReturn));
    if (!Number.isFinite(expectedReturn) || expectedReturn < 1 || expectedReturn > MAX_MONEY_AMOUNT)
      return refuse('Total payout', `must be a number between 1 and ${MAX_MONEY_AMOUNT}`);
  }
  // Owner: "products will have different rates of multipliers so don't fix
  // it in settings." So the multiple lives on the PRODUCT. When set it wins
  // over expectedReturn (see productExpectedReturn), which lets the admin
  // reprice a product and have its payout follow automatically instead of
  // having to recompute the total by hand every time.
  let multiplier = null;
  if (p?.multiplier != null && p.multiplier !== '') {
    multiplier = Number(p.multiplier);
    if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 1000)
      return refuse('Multiplier (×)', 'must be a number greater than 0 and no more than 1000');
  }
  // Opening schedule -- see productOpenState() for what each field means and
  // why the two shapes (a one-off moment, and a daily window) coexist.
  // Rejected rather than clamped: a malformed time silently becoming 00:00
  // would open a product the owner meant to keep shut.
  let openAt = null;
  if (p?.openAt != null && p.openAt !== '') {
    openAt = typeof p.openAt === 'number' ? p.openAt : Date.parse(p.openAt);
    if (!Number.isFinite(openAt) || openAt <= 0) return refuse('Opens at (one-off)', 'is not a date the server can read');
  }
  // Padded BEFORE parsing, exactly as the withdraw-hours settings route does:
  // hhmmToMin() demands a two-digit hour, so a stored or hand-sent "9:00"
  // would be refused on a technicality that has nothing to do with the owner.
  // An <input type="time"> always hands over "HH:MM", so this only ever
  // matters for a legacy document or a direct POST -- but the two routes
  // disagreeing about what a valid time looks like is the kind of difference
  // that surfaces as an unexplainable refusal.
  const padHHMM = v => { const s = String(v).trim(); return /^\d:\d\d$/.test(s) ? '0' + s : s; };
  let openFrom = null, openTo = null;
  if (p?.openFrom != null && p.openFrom !== '') {
    openFrom = padHHMM(p.openFrom);
    if (hhmmToMin(openFrom) == null) return refuse('Open daily from', 'must be a time of day like 15:00');
  }
  if (p?.openTo != null && p.openTo !== '') {
    openTo = padHHMM(p.openTo);
    if (hhmmToMin(openTo) == null) return refuse('until', 'must be a time of day like 16:45');
  }
  // Half a window is not a schedule -- it would read as "opens at 14:00" and
  // silently never close, or never open. Both ends, or neither.
  if ((openFrom == null) !== (openTo == null))
    return refuse('Open daily from / until', 'a daily window needs BOTH times, or neither');
  if (openFrom != null && openFrom === openTo)
    return refuse('Open daily from / until', 'a daily window cannot start and end at the same minute');
  // Without these the purchase would quietly fall back to the built-in
  // x30 over 150 days and promise the member a payout nobody chose.
  if (cycle == null) return refuse('Cycle (days)', 'is required');
  if (multiplier == null && expectedReturn == null) return refuse('Multiplier (×)', 'or the total payout is required');
  // The payout the member is promised must be a real amount: at least 1 shilling and inside the same ceiling as a typed total.
  const promised = multiplier != null ? Math.round(price * multiplier) : expectedReturn;
  if (!(promised >= 1) || promised > MAX_MONEY_AMOUNT)
    return refuse(multiplier != null ? 'Multiplier (×)' : 'Total payout', `must give a total payout between 1 and ${MAX_MONEY_AMOUNT} (price x multiplier is ${Number.isFinite(promised) ? promised : 'not a number'})`);
  const image = typeof p?.image === 'string' ? p.image.slice(0, 2_800_000) : '';
  const order = (p?.order != null && p.order !== '') ? Number(p.order) : fallbackOrder;
  // How many of this asset one member may own (the "0/3" badge on the card). 0 or blank = no limit.
  let buyLimit = 0;
  if (p?.buyLimit != null && p.buyLimit !== '') {
    buyLimit = Number(p.buyLimit);
    if (!Number.isInteger(buyLimit) || buyLimit < 0 || buyLimit > 1000) return refuse('Purchase limit', 'must be a whole number from 0 to 1000 (0 = no limit)');
  }
  // The VIP number this asset gives its owner (0 = none). A member's VIP is the
  // highest number among the assets they own, bought or given.
  let vip = 0;
  if (p?.vip != null && p.vip !== '') {
    vip = Number(p.vip);
    if (!Number.isInteger(vip) || vip < 0 || vip > 100) return refuse('VIP level', 'must be a whole number from 0 to 100');
  }
  // The gift a member may receive once on the Order Gifts page after buying this product (0 = no gift for it).
  let orderGift = 0;
  if (p?.orderGift != null && p.orderGift !== '') {
    orderGift = Math.round(Number(p.orderGift));
    if (!Number.isFinite(orderGift) || orderGift < 0 || orderGift > MAX_MONEY_AMOUNT) return refuse('Order gift', `must be a number between 0 and ${MAX_MONEY_AMOUNT} (0 = no gift)`);
  }
  return { key, name, price, cycle, expectedReturn, multiplier, buyLimit, vip, orderGift, image, active: p?.active !== false, comingSoon: p?.comingSoon === true, openAt, openFrom, openTo, order: Number.isFinite(order) ? order : fallbackOrder, deleted: false };
}
// `?region=ke` hands the editor that region's view of every product -- its
// own price where it has one, Uganda's where it has not -- plus `overrides`,
// the per-product list of fields that region has actually set, so the panel
// can show which figures are its own and which are still inherited.
// Without a region it returns the RAW documents exactly as before, which is
// the founding region's own editor.
// ── STARTER ASSETS: vip-1 to vip-10 ──
// Owner: "name them Snack A, B, C, D ... so they will be 10, I will come and edit the
// existing prices from the admin panel, and the names are editable too." They are
// ordinary saved assets (name, price, cycle, multiplier, VIP, picture all editable or
// deletable in Admin > Assets). The prices below are only placeholders for the owner to
// replace. Created once ever, on the first start with an empty asset list, and on demand
// by the admin button "Add Snack A to J" (which never touches an asset that already exists).
const STARTER_ASSETS = DEFAULT_PRODUCTS.map(p => Object.assign({}, p));   // vip-1 to vip-10 (see DEFAULT_PRODUCTS)
async function createStarterAssets() {
  let created = 0;
  for (let i = 0; i < STARTER_ASSETS.length; i++) {
    const clean = sanitizeProductInput(STARTER_ASSETS[i], i);
    if (!clean) continue;
    const ref = db.collection('products').doc(clean.key);
    const snap = await ref.get();
    if (snap.exists && !snap.data().deleted) continue;      // an existing asset is never touched
    await ref.set(clean);                                    // missing, or deleted earlier: bring it back
    created++;
  }
  _productsCacheTs = 0; _vipCache.clear();
  return created;
}
async function seedStarterAssetsOnce() {
  const marker = await db.collection('meta').doc('starterAssets').createIfAbsent({ at: new Date() });
  if (!marker) return 0;                                   // already decided on an earlier start
  const existing = await db.collection('products').limit(1).get();
  if (!existing.empty) return 0;                           // the owner already has assets: leave them alone
  return createStarterAssets();
}
app.post('/admin/products/add-starters', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const created = await createStarterAssets();
    logAdminAction(req, 'starter_assets_added', { created });
    res.json({ status: 'success', created });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not add the starter products' }); }
});
app.get('/admin/products', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { res.json({ status: 'success', products: await getProducts() }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not load products' }); }
});
app.post('/admin/products/save', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const list = Array.isArray(req.body.products) ? req.body.products : [];
    if (req.body.region && req.body.region !== DEFAULT_REGION_KEY)
      return res.status(400).json({ status: 'error', message: 'Only ' + DEFAULT_REGION.name + ' products are supported.' });
    const sanitized = [];
    // Owner: "make sure all 2 asset name fields are editable" -- Key is no
    // longer locked once an asset exists, so a save can now be a RENAME
    // (oldKey !== key), not just an update. Renaming is moving the document,
    // not writing a second one alongside the old key -- exactly the bug
    // sanitizeProductInput's own history already warns about, see
    // editProduct() in admin-src for the client-side half of this fix.
    const renames = [];
    for (let i = 0; i < list.length; i++) {
      const why = {};
      const clean = sanitizeProductInput(list[i], i, why);
      if (!clean) {
        const who = list[i]?.name || list[i]?.key || 'unnamed';
        const what = why.field ? `"${why.field}" ${why.why}` : 'has a field the server cannot read';
        return res.status(400).json({ status: 'error', message: `${who}: ${what}. Nothing was saved.`, field: why.field || '' });
      }
      const oldKey = String(list[i]?.oldKey || '').trim();
      if (list[i]?.isNew === true) {
        const exists = await db.collection('products').doc(clean.key).get();
        if (exists.exists && !exists.data().deleted) return res.status(400).json({ status: 'error', message: `"${clean.key}" is already another product's key. Choose a different name or key.`, field: 'Key' });
      }
      if (oldKey && oldKey !== clean.key) {
        if (!/^[a-zA-Z0-9_-]+$/.test(oldKey))
          return res.status(400).json({ status: 'error', message: `"${oldKey}" is not a real existing key.` });
        renames.push({ oldKey, newKey: clean.key });
      }
      sanitized.push(clean);
    }
    // Refuse a rename onto a key that already belongs to a DIFFERENT asset --
    // silently overwriting it is exactly the "two products, one name"
    // failure mode this whole mechanism exists to prevent, just backwards.
    for (const { oldKey, newKey } of renames) {
      const collision = await db.collection('products').doc(newKey).get();
      if (collision.exists && !(collision.data() || {}).deleted) return res.status(400).json({ status: 'error', message: `"${newKey}" is already another product's key. Choose a different one.` });
      const old = await db.collection('products').doc(oldKey).get();
      if (!old.exists) return res.status(400).json({ status: 'error', message: `"${oldKey}" is not a real existing key.` });
    }
    const batch = db.batch();
    sanitized.forEach(p => {
      const rename = renames.find(r => r.newKey === p.key);
      if (rename) {
        batch.delete(db.collection('products').doc(rename.oldKey));
        batch.set(db.collection('products').doc(p.key), p);
      } else {
        batch.set(db.collection('products').doc(p.key), p, { merge: true });
      }
    });
    await batch.commit();
    // Products already bought point at the product by its key: a renamed key must carry them along, or their owners lose the VIP
    // number, the purchase-limit count, the picture and the name.
    for (const { oldKey, newKey } of renames) {
      try {
        // The Order Gift a member already received is remembered by the product KEY: the new key is added FIRST (so there is never a moment when
        // the member owns the renamed product without the mark), then the investments move, then the old key is dropped.
        const claimed = await db.collection('users').where('orderGiftsClaimed', 'array-contains', oldKey).get();
        for (const d of claimed.docs) await d.ref.update({ orderGiftsClaimed: FieldValue.arrayUnion(newKey) });
        const owned = await db.collection('investments').where('tierKey', '==', oldKey).get();
        for (const d of owned.docs) await d.ref.update({ tierKey: newKey });
        for (const d of claimed.docs) await d.ref.update({ orderGiftsClaimed: FieldValue.arrayRemove(oldKey) });
      } catch (e) { console.error('Product rename: could not move investments from ' + oldKey + ' to ' + newKey + ':', e.message); }
    }
    _productsCacheTs = 0; _vipCache.clear();
    logAdminAction(req, 'products_saved', { count: sanitized.length });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save products' }); }
});
app.post('/admin/products/delete', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const key = String(req.body.key || '');
  if (!key) return res.status(400).json({ status: 'error', message: 'key required' });
  try {
    await db.collection('products').doc(key).set({ key, deleted: true }, { merge: false });
    _productsCacheTs = 0; _vipCache.clear();
    logAdminAction(req, 'product_deleted', { key });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not delete this product' }); }
});
app.post('/admin/products/clear', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    // No genuine pagination available in this Mongo/Firestore-compat layer
    // (no cursor support) -- bumped well past any realistic product-catalog
    // size instead of silently truncating at 1,000, per the button's own
    // "every product" promise.
    const snap = await db.collection('products').limit(100000).get();
    const batch = db.batch();
    let removed = 0;
    // Codex-caught real bug: tombstoning (deleted:true, like the single-
    // product delete route) left the doc's key in getProducts()'s
    // touchedKeys set, which EXCLUDES it from the DEFAULT_PRODUCTS
    // fallback -- "Clear all" made the catalogue permanently empty instead
    // of reverting to defaults, contradicting the button's own confirm
    // text. Hard-delete instead, so a cleared key falls straight through
    // to its DEFAULT_PRODUCTS entry again.
    snap.forEach(d => { batch.delete(d.ref); removed++; });
    await batch.commit();
    _productsCacheTs = 0; _vipCache.clear();
    logAdminAction(req, 'products_cleared', { removed });
    res.json({ status: 'success', removed });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not clear products' }); }
});

// ═══════════════════════════════════════════
// ADMIN — MESSAGES
// ═══════════════════════════════════════════
app.get('/admin/messages/list', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const messages = await listBroadcastMessages();
    res.json({ status: 'success', messages });
  }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not load messages' }); }
});
app.post('/admin/messages/save', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const title = stripHtml(req.body.title).slice(0, 200);
  const body = stripHtml(req.body.body).slice(0, 4000);
  if (!title) return res.status(400).json({ status: 'error', message: 'A title is required' });
  if (!body) return res.status(400).json({ status: 'error', message: 'A message body is required' });
  // An optional picture shown under the message: undefined = leave as it is, '' = remove it, a data URL = set it.
  let imageField;
  if ('image' in req.body) {
    const img = String(req.body.image || '');
    if (img === '') imageField = '';
    else if (/^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(img) && img.length <= 3 * 1024 * 1024) imageField = img;
    else return res.status(400).json({ status: 'error', message: 'The picture must be a PNG, JPG, WebP or GIF under 2 MB.' });
  }
  // An explicit id edits that message in place; no id writes a new one.
  const explicitId = String(req.body.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  const id = explicitId || 'msg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  try {
    const stamp = nowStr();
    await db.collection('messages').doc(id).set({
      title, body, date: stamp.date, time: stamp.time, createdAt: Date.now(), deleted: false,
      ...(imageField !== undefined ? { image: imageField } : {}),
    }, { merge: true });
    logAdminAction(req, 'message_saved', { id, title });
    res.json({ status: 'success', id });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save this message' }); }
});
// Renew: the message becomes the LATEST one -- it moves to the top of every member's inbox with today's date and time, and shows as unread (new) again for everyone
// who had read it. Nothing is rewritten or fanned out: the message's time is set to now and `renewedAt` records when, and a member counts as having read it only if
// they read it after that (see /messages). The text and picture are untouched.
app.post('/admin/messages/renew', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const id = String(req.body.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  if (!id) return res.status(400).json({ status: 'error', message: 'id required' });
  try {
    const ref = db.collection('messages').doc(id);
    const snap = await ref.get();
    if (!snap.exists || snap.data().deleted) return res.status(404).json({ status: 'error', message: 'Message not found' });
    const stamp = nowStr(), now = Date.now();
    await ref.set({ date: stamp.date, time: stamp.time, createdAt: now, renewedAt: now }, { merge: true });
    logAdminAction(req, 'message_renewed', { id, title: snap.data().title || '' });
    res.json({ status: 'success', message: 'Message renewed: it is now the latest and shows as new to everyone' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not renew this message' }); }
});
app.post('/admin/messages/delete', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const id = String(req.body.id || '');
  if (!id) return res.status(400).json({ status: 'error', message: 'id required' });
  try {
    // Marked deleted rather than removed, so the row stays out of every list but is not lost.
    await db.collection('messages').doc(id).set({ deleted: true }, { merge: true });
    logAdminAction(req, 'message_deleted', { id });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not delete this message' }); }
});

// ── ADMIN: Daily Salary tiers (what members earn on the Salary tab) ──
app.get('/admin/salary', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const sett = await getSettings();
    res.json({ status: 'success', tiers: taskRows(sett.salaryTiers, 'salary') });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load the reward tiers' }); }
});
app.post('/admin/salary/save', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const mainSnap = await db.collection('settings').doc('main').get();
    const stored = Object.assign({}, DEFAULT_SETTINGS, mainSnap.exists ? mainSnap.data() : {});
    // Every target's id is remembered for good, so deleting a tier and typing it again later is the same tier.
    const seed = Object.assign({}, stored.salaryIdByTarget);
    for (const r of taskRows(stored.salaryTiers, 'salary')) seed[String(r.target)] = r.id;
    const out = sanitizeTaskRows(req.body.tiers, 'salary', seed);
    if (out.error) return res.status(400).json({ status: 'error', message: out.error });
    const ids = Object.assign({}, seed);
    // A row moved to a new target keeps its id, so the old target must stop pointing at it.
    for (const r of out.rows) { for (const k of Object.keys(ids)) if (ids[k] === r.id && k !== String(r.target)) delete ids[k]; ids[String(r.target)] = r.id; }
    await db.collection('settings').doc('main').set({ salaryTiers: out.rows, salaryIdByTarget: ids }, { merge: true });
    _settingsCacheTs = 0;
    logAdminAction(req, 'salary_saved', { tiers: out.rows.length });
    res.json({ status: 'success', tiers: out.rows });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save the reward tiers' }); }
});

// ═══════════════════════════════════════════
// ADMIN — GIFT CODES
// ═══════════════════════════════════════════
// Owner: "make when gift codes are randomly claimed no fixed claiming so
// user randomly gets rewards, also this is governed by setting of minimum
// reward and maximum reward, so no more fixed rewards... also make when I
// can set treasure code to expire in given seconds." A code no longer
// carries one fixed `reward` -- it carries a `minReward`/`maxReward` range,
// and /redeem below rolls a real random amount (in cents, e.g. 647.72) for
// each claim, independently. Setting minReward===maxReward
// still works and behaves exactly like the old fixed-reward code, so
// nothing is lost for an admin who wants that. Expiry switched from
// whole minutes to whole seconds for finer-grained flash-code control.
// One place that creates a treasure chest code: the admin's Generate button and the Telegram bot's scheduled drops both use it, so a code is always the same
// kind of document (encrypted code, hash for the lookup, reward range, uses, expiry, buyers-only flag). The caller validates the numbers.
async function makeTreasureCode({ minReward, maxReward, maxUses, durationSeconds, buyersOnly }, createdBy) {
  const code = await generateUniqueGiftCode();
  const hash = tcHash(code);
  const doc = {
    code: 'tc_' + hash.slice(0, 20), codeLower: hash, codeEnc: tcEncrypt(code), minReward, maxReward, maxUses: maxUses || null, usedBy: [], active: true, buyersOnly: buyersOnly === true,
    createdBy: createdBy || 'owner', createdAt: FieldValue.serverTimestamp(),
  };
  if (durationSeconds) doc.expiresAt = new Date(Date.now() + durationSeconds * 1000);
  const ref = await db.collection('promoCodes').add(doc);
  return { code, id: ref.id };
}
app.post('/admin/promocodes/generate', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const minReward = round2(Number(req.body.minReward));
  const maxReward = round2(Number(req.body.maxReward));
  const maxUses = req.body.maxUses ? Math.round(Number(req.body.maxUses)) : null;
  const durationSeconds = req.body.durationSeconds ? Number(req.body.durationSeconds) : null;
  const buyersOnly = req.body.buyersOnly === true;   // owner: another kind of treasure code that only members who have bought a product can claim
  if (!Number.isFinite(minReward) || minReward <= 0 || minReward > MAX_MONEY_AMOUNT) return res.status(400).json({ status: 'error', message: 'Enter a valid minimum reward amount' });
  if (!Number.isFinite(maxReward) || maxReward < minReward || maxReward > MAX_MONEY_AMOUNT) return res.status(400).json({ status: 'error', message: 'Maximum reward must be a valid amount, at least the minimum' });
  if (maxUses !== null && (!Number.isFinite(maxUses) || maxUses <= 0)) return res.status(400).json({ status: 'error', message: 'Max uses must be a positive number' });
  if (durationSeconds !== null && (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 315360000)) return res.status(400).json({ status: 'error', message: 'Duration must be a positive number of seconds, at most 10 years' });
  try {
    const { code } = await makeTreasureCode({ minReward, maxReward, maxUses, durationSeconds, buyersOnly }, req.adminUser?.username || 'owner');
    logAdminAction(req, 'giftcode_generated', { code: code.slice(0, 3) + '*******', minReward, maxReward, maxUses, durationSeconds, buyersOnly });
    res.json({ status: 'success', code, minReward, maxReward, buyersOnly });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.get('/admin/promocodes/list', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const snap = await db.collection('promoCodes').orderBy('createdAt', 'desc').limit(300).get();
    res.json({ status: 'success', codes: snap.docs.map(d => {
      const c = d.data();
      // A code generated before this round only ever has the old, single
      // `reward` field -- read as a degenerate range (min===max) so the
      // admin UI needs no legacy-shape branch at all.
      const uses = (c.usedBy || []).length;
      // Owner: "showing total reward claimed on each treasure." Real
      // per-claim rolled amounts, summed -- `claimedRewards` is written
      // atomically alongside `usedBy` at claim time (see /redeem), so it
      // always has exactly one entry per real claim, in sync with `uses`.
      // A code from before random rewards has no `claimedRewards` map at
      // all -- every one of its claims paid the exact same fixed `reward`,
      // so `reward * uses` is exactly right, not an approximation.
      const totalClaimed = c.claimedRewards
        ? round2(Object.values(c.claimedRewards).reduce((s, r) => s + (Number(r) || 0), 0))
        : round2((Number(c.reward) || 0) * uses);
      return { id: d.id, code: tcDecrypt(c.codeEnc) || c.code, minReward: c.minReward ?? c.reward, maxReward: c.maxReward ?? c.reward,
        maxUses: c.maxUses || null, uses, totalClaimed, buyersOnly: c.buyersOnly === true,
        active: c.active !== false, expiresAt: c.expiresAt || null, createdAt: c.createdAt || null };
    }) });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/promocodes/deactivate', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const id = String(req.body.id || '');
  if (!id) return res.status(400).json({ status: 'error', message: 'id required' });
  try {
    await db.collection('promoCodes').doc(id).update({ active: false });
    logAdminAction(req, 'giftcode_deactivated', { id });
    res.json({ status: 'success' });
  } catch (e) { res.status(adminFailCode(e)).json({ status: 'error', message: e.message }); }
});

// Legacy rows may carry a currency tag, but all new Snack activity is UGX.
function adminRegionFilter() { return null; }
async function adminUserRegions() { return new Map(); }
function rowRegionKey() { return DEFAULT_REGION_KEY; }
function scopeRowsToRegion(rows) {
  return rows.map(row => { row.regionKey = DEFAULT_REGION_KEY; return row; });
}
app.get('/admin/users', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const want = adminRegionFilter(req);
    const snap = await db.collection('users').limit(10000).get();
    let users = snap.docs.map(d => { const { transactionPinHash, twofaSecretEnc, twofaPendingEnc, twofaBackup, ...safe } = d.data(); return { id: d.id, ...safe }; });
    users = users.map(u => {
      u.regionKey = String(u.regionKey || '').trim().toLowerCase() || DEFAULT_REGION_KEY;
      return u;
    }).filter(u => !want || u.regionKey === want);
    res.json({ status: 'success', users, count: users.length, regionKey: want || 'all' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/user/detail', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  if (!userId) return res.status(400).json({ status: 'error', message: 'userId required' });
  try {
    const [uSnap, invSnap, txSnap, witSnap, depSnap, bankSnap, teamDeposits, earnedTxSnap] = await Promise.all([
      db.collection('users').doc(userId).get(),
      db.collection('investments').where('userId', '==', userId).limit(200).get(),
      db.collection('transactions').where('userId', '==', userId).orderBy('createdAt', 'desc').limit(200).get(),
      db.collection('withdrawals').where('userId', '==', userId).orderBy('createdAt', 'desc').limit(100).get(),
      // Owner: "l can see people's deposits in details such that l see the
      // deposits they made and to which number and from which number at
      // what time" -- the generic `transactions` ledger row for a deposit
      // only ever carries amount/status/ref, never the actual
      // assignedNumber/senderPhone/network a real deposit order carries.
      // That detail only lives on the pendingDeposits doc itself, which
      // this endpoint never fetched per-user before.
      db.collection('pendingDeposits').where('userId', '==', userId).orderBy('createdAt', 'desc').limit(100).get(),
      db.collection('bankAccounts').where('userId', '==', userId).get(),
      wholeTeamDeposits(userId),
      // Owner: "money/unknown money is continuing to pile up... a very bad
      // bug bro" -- traced to the admin panel's "Cashback earned" field
      // (totalEarned) being a genuinely misleading label: it's cashback
      // PLUS referral commission PLUS gift-code/
      // Mission-Center bonuses, all folded into one number, shown right
      // above a SEPARATE "Team commission" figure that looks like an
      // independent pool but is actually already counted INSIDE it -- a
      // real explanation for why the total can look alarmingly large with
      // no obvious single source. Not a money bug (see the CLAUDE.md round
      // entry for this fix); a real visibility gap. Deliberately a
      // SEPARATE, uncapped-at-200 query (the `txSnap` above is capped for
      // the Recent Transactions list's own display purposes) -- a member
      // with a large team can have far more than 200 commission-crediting
      // rows, and a breakdown computed from a truncated list would
      // silently under-count and not add up to the real total shown above
      // it, which is exactly the kind of confusion this exists to remove.
      db.collection('transactions').where('userId', '==', userId).limit(50000).get(),
    ]);
    if (!uSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    // transactionPinHash never leaves this server, even to an admin --
    // hasPayoutPin is the boolean the admin UI actually needs.
    const { transactionPinHash, twofaSecretEnc, twofaPendingEnc, twofaBackup, ...userSafe } = uSnap.data();
    const earnedBreakdown = {};
    EARNING_TX_TYPES.forEach(t => { earnedBreakdown[t] = 0; });
    earnedTxSnap.forEach(d => {
      const t = d.data();
      if (EARNING_TX_TYPES.includes(t.type)) earnedBreakdown[t.type] += finiteMoney(t.amount);
    });
    res.json({
      status: 'success', user: { id: uSnap.id, ...userSafe, hasPayoutPin: !!transactionPinHash },
      investments: invSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      transactions: txSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      withdrawals: witSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      deposits: depSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      // Codex-caught real bug: these two were never sent, so the admin
      // modal always showed "UGX 0" / "None saved" regardless of reality.
      bankAccounts: bankSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      teamDeposits, earnedBreakdown,
    });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Sets a NEW PIN chosen by the admin -- never clears transactionPinHash to
// null. Codex-caught real bug: Snow has no auto-setup-on-first-use PIN path
// (see the comment above PIN_LOCK_MS) -- pinCheck() unconditionally rejects
// a null hash as NO_PIN, and /account/transaction-pin/change always
// requires the OLD pin to match first. Clearing the hash to null would have
// permanently locked the member out of ever setting a replacement PIN
// themselves (can't withdraw, can't add/remove a payout account). Same
// pattern as /admin/user/reset-password: the admin types the new value,
// which they then relay to the member.
app.post('/admin/user/reset-payout-pin', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  const newPin = String(req.body.newPin || '');
  if (!userId) return res.status(400).json({ status: 'error', message: 'userId required' });
  if (!/^\d{6}$/.test(newPin)) return res.status(400).json({ status: 'error', message: 'New trade password must be 6 digits.' });
  if (isWeakPin(newPin)) return res.status(400).json({ status: 'error', message: 'That PIN is too easy to guess. Choose 6 digits that are not all the same.' });
  try {
    const ref = db.collection('users').doc(userId);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    await ref.update({ transactionPinHash: scryptHash(newPin), pinFailCount: 0, pinLockedUntil: null });
    logAdminAction(req, 'user_pin_reset', { userId });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Owner: make one member "unrestricted by withdrawal time": they can request a withdrawal at any hour even when the withdrawal hours are
// switched on in Settings, and the daily number of withdrawals does not stop them. Everything else (minimum, multiple, fee, Trade Password, one at a time) still applies.
app.post('/admin/user/withdraw-anytime', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  if (!userId || typeof req.body.enabled !== 'boolean') return res.status(400).json({ status: 'error', message: 'userId and enabled (true or false) required' });
  try {
    const ref = db.collection('users').doc(userId);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    await ref.update({ withdrawAnytime: req.body.enabled });
    logAdminAction(req, 'user_withdraw_anytime', { userId, enabled: req.body.enabled });
    res.json({ status: 'success', enabled: req.body.enabled });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});

// ── ADMIN: remove a product from a member (owner only) ───────────────────────────────────────────────────────────
// The product is deleted, so it stops earning at once and leaves the member's Income and product count (the purchase
// limit frees up too). What stays: cashback already paid (it is in their wallet and their Balance Record) and the
// purchase / cashback history rows. Optionally the purchase price goes back to the wallet (never for a gifted product,
// which was never paid for). The member's `totalInvested` always drops by the product's amount, exactly as "Recalculate
// totals" would work it out from the investments that are left, so the integrity audit stays clean.
// One atomic user update carries the wallet refund, the totalInvested drop and a token (`remove:<investmentId>`), so a
// crash between that update and the delete can be retried without paying a refund twice. Lock order is the same as
// the cashback settlement (payout:<id> first, then bal:<userId>), so the two can never deadlock or both act.
app.post('/admin/user/remove-product', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || ''), invId = String(req.body.investmentId || '');
  const refund = req.body.refund === true;
  if (!userId || !invId || invId.length > 80) return res.status(400).json({ status: 'error', message: 'userId and investmentId are required' });
  try {
    let out;
    await withLock('payout:' + invId, async () => {
      const invRef = db.collection('investments').doc(invId);
      const snap = await invRef.get();
      if (!snap.exists || snap.data().userId !== userId) {
        const nf = new Error('That product was not found on this member. It may already have been removed.'); nf.http = 404; throw nf;
      }
      const inv = snap.data();
      const amount = finiteMoney(inv.amount);
      if (refund && inv.granted === true) throw new Error('A gifted product was never paid for, so there is nothing to refund.');
      const refunded = refund ? amount : 0;
      await withLock('bal:' + userId, async () => {
        const uRef = db.collection('users').doc(userId);
        const u = await uRef.get();
        if (!u.exists) { const nf = new Error('User not found'); nf.http = 404; throw nf; }
        const key = 'remove:' + invId;
        await uRef.updateIf({ creditedPayoutKeys: { $ne: key } }, {
          walletBalance: FieldValue.increment(refunded), totalInvested: FieldValue.increment(-amount),
          creditedPayoutKeys: FieldValue.arrayUnion(key)
        });
        if (refunded > 0) {
          const { date, time } = nowStr();
          await db.collection('transactions').doc('remove-refund:' + invId).createIfAbsent({
            userId, statementId: newStatementId(), type: 'investment_refund', description: `Refund: ${inv.tierLabel || 'product'}`,
            amount: refunded, status: 'success', date, time, investmentId: invId, createdAt: FieldValue.serverTimestamp()
          });
        }
        await invRef.delete();
      });
      out = { name: inv.tierLabel || 'Product', amount, paidOut: finiteMoney(inv.paidOut), payoutsMade: Number(inv.payoutsMade) || 0, refunded, granted: inv.granted === true, tierKey: inv.tierKey || '' };
    });
    logAdminAction(req, 'product_removed', { userId, investmentId: invId, tierKey: out.tierKey, name: out.name, amount: out.amount, paidOut: out.paidOut, payoutsMade: out.payoutsMade, refunded: out.refunded, granted: out.granted });
    _vipCache.delete(userId);
    res.json({ status: 'success', refunded: out.refunded, message: out.refunded > 0 ? `${out.name} removed and ${fmtMoney(out.refunded)} refunded to the wallet` : `${out.name} removed` });
  } catch (e) { res.status(e.http || 400).json({ status: 'error', message: e.message }); }
});
// ── ADMIN: remove a member's saved withdrawal account (owner only) ──────────────────────────────────────────
// The saved payout account (mobile-money number or bank account) is deleted, so the member has none until they bind a new one
// on their Wallet page, and the number is free for any member to bind again. Withdrawals already requested keep the account
// they were sent to (each withdrawal row carries its own copy), so nothing in flight changes. Takes the same lock as /bank/save,
// so a save and a removal at the same moment cannot interleave.
app.post('/admin/user/remove-bank-account', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || ''), accountId = String(req.body.accountId || '');
  if (!userId || !accountId || accountId.length > 80) return res.status(400).json({ status: 'error', message: 'userId and accountId are required' });
  try {
    let removed = null;
    await withLock('bank-save:' + userId, async () => {
      const ref = db.collection('bankAccounts').doc(accountId);
      const snap = await ref.get();
      if (!snap.exists || snap.data().userId !== userId) {
        const nf = new Error('That withdrawal account was not found on this member. It may already have been removed.'); nf.http = 404; throw nf;
      }
      removed = snap.data();
      await ref.delete();
    });
    logAdminAction(req, 'bank_account_removed', { userId, accountId, network: removed.network || '', phone: removed.phone || '' });
    res.json({ status: 'success', message: 'Withdrawal account removed' });
  } catch (e) { res.status(e.http || 400).json({ status: 'error', message: e.message }); }
});
app.post('/admin/user/reset-password', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  const newPassword = tidyPassword(passwordOf(req.body.newPassword));
  if (!userId || newPassword.length < 6) return res.status(400).json({ status: 'error', message: 'userId and a password of at least 6 characters required' });
  try {
    await setMemberPassword(userId, newPassword);
    logAdminAction(req, 'user_password_reset', { userId });
    res.json({ status: 'success', message: 'Password reset' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// OWNER ONLY (verifyOwner: a staff login is refused). Returns the member's password from its locked copy; every look is written to the activity log (never the password
// itself). An account that has not signed in, changed or reset its password since this was added has no copy yet: the answer says so and the owner can reset it.
app.post('/admin/user/password', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  if (!userId) return res.status(400).json({ status: 'error', message: 'userId required' });
  try {
    const acct = await findAccountByUid(userId);
    if (!acct) return res.status(404).json({ status: 'error', message: 'No login exists for this member' });
    const password = acct.pwSealed ? pwSeal.open(String(userId), acct.pwSealed) : null;
    logAdminAction(req, 'user_password_viewed', { userId, available: password !== null });
    if (password === null) return res.json({ status: 'success', available: false, message: 'This password is not stored yet. It is saved the next time this member signs in or changes it, or you can reset it.' });
    res.json({ status: 'success', available: true, password });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not read the password' }); }
});
app.post('/admin/user/set-phone', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  const phone = cleanPhone(textOf(req.body.phone));
  if (!userId || !phone) return res.status(400).json({ status: 'error', message: 'userId and a valid phone required' });
  try {
    // The login lives in authAccounts under an id built from the phone, so
    // moving the number means moving that document -- changing users.phone
    // alone would leave the member signing in with the old number and let
    // someone else register the new one.
    const acct = await findAccountByUid(userId);
    if (!acct) return res.status(404).json({ status: 'error', message: 'No login exists for this member' });
    if (acct.id !== memberAccountId(phone)) {
      const { ref: _ref, id: _id, ...fields } = acct;
      const created = await db.collection('authAccounts').doc(memberAccountId(phone)).createIfAbsent({ ...fields, phone });
      if (!created) return res.status(409).json({ status: 'error', message: 'Another account already uses that phone number.' });
      await acct.ref.delete();
    }
    await db.collection('users').doc(userId).update({ phone });
    await sessionPolicy.revokeAllMemberSessions(db, userId);
    logAdminAction(req, 'user_phone_set', { userId, phone });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Owner gives a member an asset ("select a product and activate it for this
// member"). No wallet debit: the member pays nothing, so there is no cash to
// move and nothing to refund. It is an ordinary active investment from then
// on (same cashback schedule, same maturity payout as a purchase), flagged
// `granted` so it is never mistaken for a bought one.
// - Idempotent: the investment document id is derived from a request id the
//   panel generates once per open modal, so a double tap, a retry or a replayed
//   request can only ever create one plan (createIfAbsent).
// - It counts toward totalInvested like any plan, so "Recalculate totals" and
//   the integrity audit (which add up investments.amount) keep agreeing with the
//   member's stored figure, and "Purchase a plan before withdrawing" is met.
// - No referral commission: commissions are paid on deposits only.
app.post('/admin/user/grant-asset', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  const requestId = String(req.body.requestId || '');
  if (!userId || !/^[A-Za-z0-9_-]{8,64}$/.test(requestId))
    return res.status(400).json({ status: 'error', message: 'userId and a valid requestId are required' });
  try {
    const tier = await getProductByKey(String(req.body.tierKey || ''));
    if (!tier || tier.deleted) return res.status(400).json({ status: 'error', message: 'Unknown product' });
    const sett = await getSettings();
    const invId = 'grant-' + requestId;
    const invRef = db.collection('investments').doc(invId);
    let alreadyGiven = false;
    await withLock('bal:' + userId, async () => {
      const uRef = db.collection('users').doc(userId);
      const u = await uRef.get();
      if (!u.exists) throw new Error('User not found');
      if (u.data().status === 'banned') throw new Error('This account is suspended. Unban it before giving a product.');
      const price = Number(tier.price) || 0;
      if (!(price > 0)) throw new Error('This product has no price set');
      const cycle = Number(tier.cycle) || 150;
      const expectedReturn = productExpectedReturn(tier, sett);
      const { date, time } = nowStr();
      const created = await invRef.createIfAbsent({
        userId, tierKey: tier.key, tierLabel: tier.name, amount: price, cycle, expectedReturn,
        status: 'active', nextPayoutAt: new Date((await getSettings()).earningsHourly !== false ? hourDueAtMs(Date.now(), 1) : payoutDueAtMs(Date.now(), 1)), dailyPayout: Math.round(expectedReturn / cycle), payoutsTotal: cycle, payoutsMade: 0, paidOut: 0,
        isFirstInvestment: false, commissionBasis: 'deposit', commissionPaidLevels: [], commissionPending: false,
        granted: true, grantedBy: (req.adminUser && req.adminUser.username) || 'owner', requestId,
        date, time, createdAt: FieldValue.serverTimestamp()
      });
      if (!created) { alreadyGiven = true; return; }
      // The plan exists first: if anything below fails, the worst case is a
      // total that is short by this plan, which "Recalculate totals" repairs.
      await uRef.update({ totalInvested: FieldValue.increment(price), firstInvestmentDone: true });
      await db.collection('transactions').doc('grant-asset:' + invId).createIfAbsent({
        userId, statementId: newStatementId(), type: 'investment', description: `${tier.name} activated`, amount: 0,
        status: 'success', date, time, investmentId: invId, createdAt: FieldValue.serverTimestamp()
      }).catch(e => console.warn('grant-asset ledger row failed (plan is active):', e.message));
    });
    if (!alreadyGiven) logAdminAction(req, 'asset_grant', { userId, tierKey: tier.key, investmentId: invId, price: Number(tier.price) || 0 });
    _vipCache.delete(userId);
    if (!alreadyGiven && typeof botReferralOfBuyer === 'function') botReferralOfBuyer(userId);
    res.json({ status: 'success', alreadyGiven, investmentId: invId, message: alreadyGiven ? 'That product was already given.' : `${tier.name} activated for this member` });
  } catch (e) { res.status(400).json({ status: 'error', message: e.message }); }
});
// Owner-only wallet-balance repair for exactly ONE direction: the real ledger
// total is HIGHER than what's stored (a genuine under-credit somewhere --
// money the platform's own transaction records say arrived, that never
// actually landed in the member's spendable balance). /admin/integrity has
// always DETECTED this (the walletBalance check) but deliberately never
// auto-fixed it -- Credit/Debit move both the wallet AND the ledger together
// by design, so neither tool can close a gap BETWEEN them, and blindly
// reducing a wallet toward a lower ledger figure risks taking away money a
// member already relied on/withdrew against. This tool closes exactly the
// safe half of that gap: topping a wallet UP to match a ledger that says it
// should already be higher. The other direction (stored > real) still
// refuses and asks for a human to diagnose by hand, unchanged.
// A pending deposit records an intent, not money credited to the wallet.
// Pending withdrawals, in contrast, have already debited their gross amount.
function walletLedgerAmount(t) {
  if (t.type === 'deposit' && t.status !== 'success') return 0;
  return finiteMoney(t.amount);
}
app.post('/admin/user/repair-wallet', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  if (!userId) return res.status(400).json({ status: 'error', message: 'userId required' });
  try {
    const result = await withLock('bal:' + userId, async () => {
      const uRef = db.collection('users').doc(userId);
      const uSnap = await uRef.get();
      if (!uSnap.exists) return { ok: false, message: 'User not found' };
      const stored = finiteMoney(uSnap.data().walletBalance);
      // Fresh, full-ledger sum for just this user -- the exact same formula
      // /admin/integrity itself uses for walletBalance (every transaction
      // type; deposits/earnings positive, investments/withdrawals/debits
      // negative, since that's how each is actually written) -- re-read
      // INSIDE this lock so it can never disagree with a credit/debit/
      // refund landing concurrently, same "fresh recheck inside the lock"
      // pattern every other money-repair tool in this file already uses.
      const txSnap = await db.collection('transactions').where('userId', '==', userId).limit(200000).get();
      let real = 0;
      txSnap.forEach(d => { real += walletLedgerAmount(d.data()); });
      const diff = Math.round(real) - Math.round(stored);
      if (diff === 0) return { ok: true, message: 'Already correct -- nothing to repair.', diff: 0 };
      if (diff < 0) {
        return { ok: false, message: `The real ledger total (${fmtMoney(Math.round(real))}) is LOWER than the stored wallet balance (${fmtMoney(stored)}). This direction is never auto-repaired -- diagnose by hand (a duplicate/erroneous credit somewhere is more likely than a missing debit).` };
      }
      // Deliberately does NOT write a new transactions row for this recharge --
      // the ledger ALREADY contains whatever real event(s) this diff
      // represents (that's the entire premise: real > stored means money the
      // ledger already documents never actually reached the wallet). Adding
      // a fresh row here would double-count that same money on the NEXT
      // audit, recreating a mismatch of the same size in the same direction.
      // Also deliberately does NOT touch totalDeposited/totalEarned/etc. --
      // the missing amount could be from ANY transaction type (a deposit, a
      // cashback payout, a commission), and guessing it was a deposit would
      // corrupt whichever stat it wasn't. "Recalculate totals" (existing,
      // already correct -- rebuilds each stat from the real ledger by type)
      // is the right tool for those; this one is walletBalance-only.
      await uRef.update({ walletBalance: FieldValue.increment(diff) });
      return { ok: true, message: `Wallet topped up by ${fmtMoney(diff)} to match the real ledger total. Run "Recalculate totals" too if totalDeposited/Earned/Invested were also flagged.`, diff };
    });
    if (!result.ok) return res.status(409).json({ status: 'error', message: result.message });
    if (result.diff) logAdminAction(req, 'wallet_repaired', { userId, diff: result.diff });
    res.json({ status: 'success', message: result.message });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Owner-only reconciliation for a registration that started (Firebase account
// exists) but never finished (no Snow profile doc, or one stuck with
// registrationDone:false). Reuses completeRegistrationCore so this can never
// drift from the member's own /register path.
app.post('/admin/user/complete-registration', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  const pin = textOf(req.body.pin);
  if (!userId) return res.status(400).json({ status: 'error', message: 'userId required' });
  try {
    // Codex-caught real bug: this used to check-then-create the profile doc
    // here, UNLOCKED, before ever calling completeRegistrationCore -- which
    // does that exact same check-then-create itself, but correctly, INSIDE
    // its own reg:+userId lock (see its own body). A concurrent /register
    // call finishing registration in the gap between this unlocked check and
    // this unlocked .set() could have its whole write (registrationDone,
    // walletBalance, the just-paid welcome bonus) silently wiped back to
    // defaultProfileDoc() by this .set() landing after -- completeRegistrationCore
    // would then see registrationDone:false again and pay the welcome bonus
    // a second time. Fixed by just not doing this here at all: only the
    // phone lookup is still needed (for a genuinely missing doc), passed
    // through so the lock-protected check-then-create inside
    // completeRegistrationCore does the actual creation safely.
    let phone = '';
    try { const acct = await findAccountByUid(userId); phone = acct ? (cleanPhone(acct.phone) || '') : ''; } catch (_) {}
    const result = await completeRegistrationCore(userId, req.body.referralCode, pin, phone, { allowNoCode: true });
    if (result.code === 200) logAdminAction(req, 'user_registration_completed', { userId });
    res.status(result.code).json(result.body);
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Attaches a referrer to an account that registered without one (or with the
// wrong one) — deliberately requires an existing doc (unlike the member's own
// /register self-heal) since a typo'd/bogus userId must never phantom-create
// an account with no real Firebase user behind it.
app.post('/admin/user/attach-referrer', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  const code = String(req.body.referralCode || '').trim();
  if (!userId || !code) return res.status(400).json({ status: 'error', message: 'userId and referralCode required' });
  try {
    // Look up the candidate referrer BEFORE locking anything -- we need to
    // know referrerId's identity to lock it, and referral codes don't
    // change, so an unlocked read here is safe (re-verified inside the
    // lock below before anything is written).
    const preDoc = await findUserByReferralCode(code);
    if (!preDoc) return res.status(400).json({ status: 'error', message: 'That referral code does not exist.' });
    const candidateReferrerId = preDoc.id;
    if (candidateReferrerId === userId) return res.status(400).json({ status: 'error', message: 'Cannot refer yourself.' });
    let referrerId;
    // Codex-caught real bug (round 2): this used to lock a bare, unrelated
    // 'attach-referrer' global key, which does NOT serialize against a
    // concurrent /register call for the SAME user.
    // Codex-caught real bug (round 3): locking only 'reg:'+userId still
    // left a cross-user race — e.g. attaching U to R concurrently with R
    // itself registering/being attached to a parent P could read R's
    // referredBy before P's write lands (missing R's own upline's L2/L3
    // count), or two concurrent admin calls attaching U->R and R->U could
    // both pass the cycle check before either writes, creating a genuine
    // referral cycle. Locking BOTH 'reg:'+userId AND 'reg:'+referrerId
    // (see withLock2, always sorted to avoid deadlock) closes both: any
    // other operation that touches either user's own 'reg:' key --
    // including a concurrent registration or attach-referrer call for
    // EITHER of them -- now genuinely serializes against this one.
    await withLock2('reg:' + userId, 'reg:' + candidateReferrerId, async () => {
      const uRef = db.collection('users').doc(userId);
      const uSnap = await uRef.get();
      if (!uSnap.exists) throw Object.assign(new Error('User not found'), { code: 404 });
      // Re-verify inside the lock -- the pre-lock read above could be
      // stale if the referrer account changed state while we were
      // acquiring the lock (banned in the meantime, etc).
      const refSnap = await db.collection('users').doc(candidateReferrerId).get();
      if (!refSnap.exists) throw Object.assign(new Error('That referral code does not exist.'), { code: 400 });
      referrerId = candidateReferrerId;
      if (refSnap.data().status === 'banned') throw Object.assign(new Error('That referral code is no longer active.'), { code: 400 });
      // Codex-caught real bug: this whole block writes userId's own
      // referredBy field and then reads/increments based on IT, but the only
      // lock covering it was withLock2('reg:'+userId,'reg:'+candidateReferrerId)
      // -- a DIFFERENT lock family than the one completeRegistrationCore()'s
      // own commit() uses to read a referrer's referredBy (referrer-guard:
      // +referrerId, see that function's own comment). Concretely: a member
      // U registers under referrer R at the same moment an admin attaches R
      // to a new parent P here -- registration's read of R.referredBy (to
      // credit P's L2/L3) could land in the gap before THIS route's write of
      // R.referredBy=P actually lands, since the two never shared a lock key.
      // Result: P's L2 count silently underused U's join, permanently (no
      // organic recount ever revisits it). Nesting the SAME referrer-guard:
      // +userId key registration already uses -- inside the existing
      // withLock2 scope, so this never tries to reacquire either 'reg:' key
      // it already holds -- gives the two operations genuine mutual
      // exclusion over userId's own referredBy field with zero deadlock risk
      // (a single shared lock key can't create an acquisition cycle).
      await withLock('referrer-guard:' + userId, async () => {
        const existing = uSnap.data().referredBy;
        // Codex-caught real bug (round 2): rejecting outright on any existing
        // referredBy made a retry after a partial failure (referredBy written,
        // then a crash/error before the L2/L3 increments or the commission
        // credit below ran) permanently unrecoverable — every retry hit this
        // same rejection. Re-attaching the SAME referrer is now treated as a
        // resumed call (skips straight to the commission step, which is
        // itself idempotent); only a DIFFERENT referrer is still rejected.
        if (existing && existing !== referrerId) throw Object.assign(new Error('This account already has a different referrer.'), { code: 400 });
        if (existing === referrerId) return; // already attached — resume below, don't re-increment counts
        // Cycle guard — walk up from the referrer; if we ever hit userId, this
        // would create a loop.
        let cursor = referrerId, hops = 0;
        while (cursor && hops < 1000) {
          if (cursor === userId) throw Object.assign(new Error('That would create a referral loop.'), { code: 400 });
          const cSnap = await db.collection('users').doc(cursor).get();
          cursor = cSnap.exists ? cSnap.data().referredBy : null;
          hops++;
        }
        await uRef.update({ referredBy: referrerId });
        // Codex-caught real bug: this used to only ever increment the direct
        // referrer's teamL1Count — never L2/L3 further up the chain, unlike
        // every other place a referral relationship is created
        // (completeRegistrationCore's own commit(), same L1->L2->L3 walk).
        // KNOWN, ACCEPTED LIMITATION (same class documented elsewhere in this
        // file, e.g. settleInvestmentIfDue/creditReferralCommission's own
        // crash-window notes): a crash between the referredBy write above and
        // these increments leaves them permanently unapplied — a resumed call
        // sees existing===referrerId and skips straight past this block. A
        // real fix needs a durable outbox/counts-recompute mechanism, a
        // bigger lift than this pass; not attempted, same tradeoff this
        // codebase already accepts for registration's own identical shape.
        // The attached member may already have a team of their own: it moves up the chain with
        // them, so each ancestor's counts grow by the size of that team at the level it lands on
        // (the referrer sees it one level down, the referrer's referrer two, ...), not by one.
        // Atomic increments, so a registration happening at the same time is never overwritten.
        const kids = await db.collection('users').where('referredBy', '==', userId).get();
        const grand = kids.empty ? { size: 0 } : await db.collection('users').where('referredBy', 'in', kids.docs.map(d => d.id)).get();
        const below = [kids.size, grand.size]; // their own L1 and L2 (their L3 falls outside every ancestor's 3 levels)
        const l1Snap = await db.collection('users').doc(referrerId).get();
        const l2Id = l1Snap.exists ? l1Snap.data().referredBy : null;
        const l2Snap = l2Id && l2Id !== referrerId ? await db.collection('users').doc(l2Id).get() : null;
        const l3Id = l2Snap && l2Snap.exists ? l2Snap.data().referredBy : null;
        // One update per ancestor (all of that ancestor's increments together).
        const inc = new Map();
        const add = (id, field, n) => { if (!id || !(n > 0)) return; inc.set(id, { ...(inc.get(id) || {}), [field]: FieldValue.increment(n) }); };
        add(referrerId, 'teamL1Count', 1); add(referrerId, 'teamL2Count', below[0]); add(referrerId, 'teamL3Count', below[1]);
        if (l2Snap && l2Snap.exists) { add(l2Id, 'teamL2Count', 1); add(l2Id, 'teamL3Count', below[0]); }
        if (l3Id && l3Id !== referrerId && l3Id !== l2Id) add(l3Id, 'teamL3Count', 1);
        await Promise.all([...inc].map(([id, fields]) => db.collection('users').doc(id).update(fields)));
      });
    });
    // Codex-caught real bug: the admin UI's own copy ("if this member
    // already made their first purchase, commission on it is paid now")
    // was never actually true -- nothing here ever called
    // creditReferralCommission. Pay it now if a qualifying first
    // investment exists, same idempotent function every other commission
    // path in this file already uses.
    // Codex-caught real bug (round 3): this used to set commissionTriggered
    // true just because a qualifying investment EXISTED, even when
    // creditReferralCommission() paid nothing new (already paid, buyer/
    // level ineligible, etc) -- a resumed call after the levels were
    // already credited would still tell the owner "commission credited."
    // Uses the function's own real return value now.
    let commissionTriggered = false;
    const commissionUser = await db.collection('users').doc(userId).get();
    const firstDepositId = commissionUser.exists && commissionUser.data().firstReferralDepositId;
    if (firstDepositId) {
      const depositRef = db.collection('pendingDeposits').doc(firstDepositId);
      await depositRef.update({ commissionPending: true });
      commissionTriggered = await creditDepositReferralCommission(firstDepositId, userId);
    } else {
      const invSnap = await db.collection('investments').where('userId', '==', userId).where('isFirstInvestment', '==', true).limit(1).get();
      if (!invSnap.empty && invSnap.docs[0].data().commissionBasis !== 'deposit') {
        const inv = invSnap.docs[0];
        commissionTriggered = await creditReferralCommission(inv.id, userId, inv.data().amount);
      }
    }
    logAdminAction(req, 'referrer_attached', { userId, referralCode: code, referrerId, commissionTriggered });
    res.json({ status: 'success', commissionTriggered });
  } catch (e) { res.status(e.code || 500).json({ status: 'error', message: e.message }); }
});
// Recomputes teamL1/L2/L3 counts for the WHOLE referral tree hanging off one
// account — used after a delete reparents a downline, since a multi-level
// chain's counts can't be fixed with simple increments/decrements.
// subagent-audit-caught HIGH bug (Codex Finding #6): the old walk() only
// ever wrote a count for a parentId that showed up as a KEY in byParent at
// its own level -- rootId's own L1/L2/L3 counts are structurally never
// reachable that way (byParent's keys at level N are rootId's OWN
// referrer-of-referrer chain members, not rootId itself), and a level with
// zero matching users produces zero loop iterations, so a stale nonzero
// count on rootId was never corrected back to 0 either. Concretely: delete
// D (whose child G gets reparented to P), and P's own teamL2/L3 counts
// could sit stale forever since nothing in the old walk ever targeted P's
// own doc. Only call site is /admin/user/delete, always with a single
// rootId -- rewritten to compute and write exactly rootId's own 3 counts
// explicitly (including a genuine 0), one atomic update to rootId's own
// document.
async function recomputeTeamCounts(rootId) {
  let ids = [rootId];
  const counts = [0, 0, 0]; // L1, L2, L3
  for (let level = 0; level < 3; level++) {
    if (!ids.length) break;
    const snap = await db.collection('users').where('referredBy', 'in', ids).get();
    counts[level] = snap.size;
    ids = snap.docs.map(d => d.id);
  }
  await db.collection('users').doc(rootId).update({
    teamL1Count: counts[0], teamL2Count: counts[1], teamL3Count: counts[2],
  }).catch(() => {});
}
app.post('/admin/user/delete', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  if (!userId) return res.status(400).json({ status: 'error', message: 'userId required' });
  if (_userBeingDeleted.has(userId)) return res.status(409).json({ status: 'error', message: 'Already deleting this account.' });
  _userBeingDeleted.add(userId);
  try {
    const uSnap = await db.collection('users').doc(userId).get();
    if (!uSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    // Codex-caught real bug: this used to delete every pendingDeposits row
    // with status != 'matched', which also swept up 'initiating'/'pending'
    // deposits that are genuinely still in flight -- not
    // resolved yet, not a dead end. If the recharge was approved
    // after this ran,
    // the lookup by deposit id would find nothing (row deleted), so
    // creditDeposit() could never run -- and even if it somehow could,
    // there'd be no user doc left to credit into. Real collected money,
    // gone with no trace. Refuse the deletion outright while any such
    // deposit exists, same "refuse rather than silently corrupt" posture
    // this codebase already uses for concurrent-action guards elsewhere --
    // it resolves to 'matched' or 'failed' on its own within moments via
    // the existing webhook/reconciler, so this is a short, safe wait, not a
    // permanent block.
    const inFlightDepSnap = await db.collection('pendingDeposits').where('userId', '==', userId).where('status', 'in', ['initiating', 'pending']).limit(1).get();
    if (!inFlightDepSnap.empty) return res.status(409).json({ status: 'error', message: 'This account has a recharge still being confirmed with the payment provider. Wait a moment for it to settle, then try deleting again.' });
    // Reparent this account's own direct referrals up to ITS referrer, so a
    // deleted account never leaves a permanently orphaned downline.
    //
    // Subagent-audit-caught real bug: reparenting and the actual user-doc
    // delete used to be two SEPARATE steps -- reparent inside this
    // 'referrer-guard:'+userId lock, then several more unlocked round trips
    // (the bank/promo/security/deposit cleanup below) before finally
    // deleting the doc. completeRegistrationCore()'s own commit() acquires
    // this EXACT SAME lock key ('referrer-guard:'+referrerId) when resolving
    // a NEW registration's referrer -- but only re-checks whether that
    // referrer still exists AT COMMIT TIME. With the lock released early
    // here, a registration using this account's still-live referral code
    // could look the code up (unlocked, before this route even starts),
    // acquire 'referrer-guard:'+userId in the gap between reparent and
    // delete, see the referrer doc still exists and isn't banned, and
    // permanently attach the new member to it -- moments before this route
    // deletes that same document. The new member's referredBy then points
    // at nothing forever (never swept by the reparent step above, which
    // already ran before this new member existed), and every future
    // purchase they make pays zero commission to anyone, including the
    // legitimate upline above the deleted account. Fixed by holding the
    // SAME lock across BOTH the reparent query and the actual doc delete,
    // so the two operations can never interleave: either a concurrent
    // registration's commit() runs entirely first (attaches the new member,
    // then THIS reparent query -- which runs fresh, after that commit --
    // correctly sweeps the new member up too), or entirely after (its own
    // refCheck sees the now-deleted doc and correctly declines to attach).
    const parentId = uSnap.data().referredBy || null;
    await withLock('referrer-guard:' + userId, async () => {
      const childSnap = await db.collection('users').where('referredBy', '==', userId).get();
      await Promise.all(childSnap.docs.map(d => d.ref.update({ referredBy: parentId })));
      await db.collection('users').doc(userId).delete();
    });
    // Deletes the login + this user's non-financial personal data. Deliberately
    // does NOT touch investments/transactions/withdrawals -- those are the
    // financial ledger (audit trail, referral-commission source data for
    // OTHER users' records, admin financial reporting) and stay intact,
    // orphaned from any login, exactly like any real fintech's "close
    // account, keep the books" behavior. The admin UI's confirm prompt says
    // this explicitly now -- it used to claim "ALL data: deposits,
    // withdrawals, plans, transactions" would go, which was never true.
    // Only 'failed' pendingDeposits are purged here -- a real terminal
    // state, safe to remove (see the in-flight guard above for why
    // 'initiating'/'pending' can never reach this point).
    const [bankSnap, promoSnap, secSnap, depSnap] = await Promise.all([
      db.collection('bankAccounts').where('userId', '==', userId).get(),
      db.collection('promoRedemptions').where('userId', '==', userId).get(),
      db.collection('securityEvents').where('userId', '==', userId).get(),
      db.collection('pendingDeposits').where('userId', '==', userId).where('status', '==', 'failed').get(),
    ]);
    await Promise.all([
      ...bankSnap.docs.map(d => d.ref.delete()),
      ...promoSnap.docs.map(d => d.ref.delete()),
      ...secSnap.docs.map(d => d.ref.delete()),
      ...depSnap.docs.map(d => d.ref.delete()),
    ]);
    await db.collection('users').doc(userId).delete();
    try { await deleteMemberLogin(userId); } catch (_) {}
    // Codex-caught real bug: recomputeTeamCounts(parentId) alone only fixes
    // parentId's OWN L1/L2/L3 -- but reparenting the deleted user's children
    // up to parentId also changes what sits at levels 2/3 BELOW parentId's
    // own ancestors. Concretely: chain A->P->D->G, delete D (G reparents to
    // P) -- P's own counts get correctly rebuilt, but A's teamL3Count was
    // counting D's children (G) and never gets touched, staying stale
    // forever (recomputeTeamCounts is the only place this ever gets fixed,
    // and it was never called for A). A change at parentId's own children/
    // grandchildren can affect any ancestor whose OWN L2/L3 window reaches
    // that far -- that's parentId itself, parentId's referrer, and that
    // referrer's referrer (3 total: 0/1/2 hops above parentId), never
    // further given the 3-level cap. Each recomputeTeamCounts() call is
    // already a fully correct, self-contained fresh BFS from its own root,
    // so recomputing multiple roots here is simply repeating a
    // known-correct operation, not new logic.
    if (parentId) {
      const ancestorTargets = [parentId];
      let cursor = parentId;
      for (let hop = 0; hop < 2 && cursor; hop++) {
        const cSnap = await db.collection('users').doc(cursor).get();
        cursor = cSnap.exists ? cSnap.data().referredBy : null;
        if (cursor) ancestorTargets.push(cursor);
      }
      for (const t of ancestorTargets) await recomputeTeamCounts(t).catch(e => console.warn('recomputeTeamCounts warning:', e.message));
    }
    logAdminAction(req, 'user_deleted', { userId, reparentedTo: parentId });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  finally { _userBeingDeleted.delete(userId); }
});
// ── RESET DATABASE (owner only) ──
// Owner: "put delete database". Wipes the MEMBERS and everything that belongs to them (wallets, recharges, withdrawals, plans, records,
// sessions, gift codes, public ids) plus their sign-in accounts (authAccounts, Snack's own login table), and keeps the CONFIGURATION
// (settings, assets, banners, About/Rules, payment numbers, admin accounts, messages, activity log, one-time migration markers).
// Guarded four ways: owner session, the exact phrase, the owner's master key typed again, and a second acknowledgement when money is still
// in flight. There is no undo -- take a MongoDB Atlas backup first if there is anything worth keeping.
const DB_RESET_WIPE = ['users', 'authAccounts', 'publicIds', 'transactions', 'pendingDeposits', 'withdrawals', 'investments', 'bankAccounts',
  'promoCodes', 'promoRedemptions', 'securityEvents', 'messageReads', 'memberSessions', 'botChats'];
const DB_RESET_KEEP = ['settings', 'products', 'banners', 'content', 'payChannels', 'messages', 'meta', 'adminUsers', 'adminSessions', 'adminPushTokens', 'adminAuditLog', 'botConfig', 'botMedia'];
const DB_RESET_PHRASE = 'RESET DATABASE';
let _dbResetting = false;
async function dbResetPreview() {
  const counts = {};
  for (const c of DB_RESET_WIPE) counts[c] = await db.collection(c).count().catch(() => 0);
  const open = await db.collection('pendingDeposits').where('status', 'in', ['initiating', 'pending', 'review']).count().catch(() => 0);
  const wd = await db.collection('withdrawals').where('status', 'in', ['pending', 'processing', 'sending']).count().catch(() => 0);
  let walletTotal = 0;
  try { (await db.collection('users').get()).forEach(u => { walletTotal += Number(u.data().walletBalance) || 0; }); } catch (_) {}
  return { counts, unfinishedDeposits: open, unfinishedWithdrawals: wd, walletTotal };
}
app.post('/admin/database/reset-preview', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { res.json({ status: 'success', phrase: DB_RESET_PHRASE, wipe: DB_RESET_WIPE, keep: DB_RESET_KEEP, ...(await dbResetPreview()) }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not count the data' }); }
});
async function wipeCollection(name) {
  const snap = await db.collection(name).get();
  const docs = snap.docs.slice();
  for (let i = 0; i < docs.length; i += 200) await Promise.all(docs.slice(i, i + 200).map(d => d.ref.delete()));
  return docs.length;
}
app.post('/admin/database/reset', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  if (!ADMIN_KEY) return res.status(500).json({ status: 'error', message: 'Admin key not configured' });
  const b = req.body || {};
  if (b.confirm !== DB_RESET_PHRASE) return res.status(400).json({ status: 'error', message: `Type ${DB_RESET_PHRASE} exactly to confirm.` });
  if (loginLocked('db-reset')) return res.status(429).json({ status: 'error', message: 'Too many attempts. Try again in 15 minutes.' });
  if (!safeEqual(b.key, ADMIN_KEY)) { recordLoginFail('db-reset'); return res.status(401).json({ status: 'error', message: 'That admin key is not correct.' }); }
  clearLoginFails('db-reset');
  if (_dbResetting) return res.status(409).json({ status: 'error', message: 'A reset is already running.' });
  _dbResetting = true;
  try {
    const pre = await dbResetPreview();
    if ((pre.unfinishedDeposits || pre.unfinishedWithdrawals) && b.ack !== true)
      return res.status(409).json({ status: 'error', code: 'UNFINISHED', message: 'Some recharges or withdrawals are still unfinished. Tick the box to erase anyway.', ...pre });
    const erased = {};
    for (const c of DB_RESET_WIPE) erased[c] = await wipeCollection(c);
    _vipCache.clear();
    logAdminAction(req, 'database_reset', { erased });
    console.warn('DATABASE RESET by owner:', JSON.stringify({ erased }));
    res.json({ status: 'success', erased, loginsRemoved: erased.authAccounts || 0 });
  } catch (e) {
    console.error('Database reset failed:', e.message);
    res.status(500).json({ status: 'error', message: 'The reset stopped part-way: ' + String(e.message || e).slice(0, 160) + '. Run it again to finish.' });
  } finally { _dbResetting = false; }
});
const _adminCreditDebounce = new Map();
const _adminDebitDebounce = new Map();
app.post('/admin/deposit', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const { userId, amount, note } = req.body;
  const amt = Math.round(parseFloat(amount || 0));
  if (!userId || !Number.isFinite(amt) || amt <= 0 || amt > MAX_MONEY_AMOUNT)
    return res.status(400).json({ status: 'error', message: `userId and a valid amount (1 - ${fmtMoney(MAX_MONEY_AMOUNT)}) required` });
  const lastCredit = _adminCreditDebounce.get(userId) || 0;
  if (Date.now() - lastCredit < 10000) return res.status(429).json({ status: 'error', message: 'This user was just credited seconds ago. Wait a moment before crediting again.' });
  _adminCreditDebounce.set(userId, Date.now());
  try {
    const { date, time } = nowStr();
    // The default description names the app, so it has to be read rather than
    // written in. Only the row created from HERE follows a later rename --
    // rows already in the ledger keep the wording they were written with,
    // which is the honest behaviour for a historical record.
    const creditDesc = note || (brandName(await getSettings()) + ' credit');
    // Locked on bal:<userId> -- this was the one money-crediting path in the
    // whole codebase with no lock at all, meaning a concurrent repair-ledger/
    // recountAllTotals absolute-value rewrite (both bal:-locked) could race
    // this increment and silently drop it. Matches /admin/debit's own locking.
    await withLock('bal:' + userId, () => db.runTransaction(async t => {
      const uRef = db.collection('users').doc(userId);
      const uSnap = await t.get(uRef);
      if (!uSnap.exists) throw new Error('User not found');
      // A credit from the admin is a gift, not a recharge: it lands in the wallet but is NOT added to totalDeposited,
      // so it never shows up in the upline's "team deposits".
      t.update(uRef, { walletBalance: FieldValue.increment(amt) });
      t.set(db.collection('transactions').doc(), { userId, statementId: newStatementId(), type: 'admin_credit', description: creditDesc, amount: amt, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
    }));
    logAdminAction(req, 'manual_credit', { userId, amount: amt, note });
    res.json({ status: 'success', message: `Credited ${fmtMoney(amt)}` });
  } catch (e) { _adminCreditDebounce.delete(userId); res.status(adminFailCode(e)).json({ status: 'error', message: e.message }); }   // nothing was credited: the corrected retry may go straight away
});
app.post('/admin/debit', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const { userId, amount, note } = req.body;
  const amt = Math.round(Math.abs(parseFloat(amount || 0)));
  if (!userId || !Number.isFinite(amt) || amt <= 0 || amt > MAX_MONEY_AMOUNT)
    return res.status(400).json({ status: 'error', message: `userId and a valid amount (1 - ${fmtMoney(MAX_MONEY_AMOUNT)}) required` });
  const lastDebit = _adminDebitDebounce.get(userId) || 0;
  if (Date.now() - lastDebit < 10000) return res.status(429).json({ status: 'error', message: 'This user was just debited seconds ago. Wait a moment before debiting again.' });
  _adminDebitDebounce.set(userId, Date.now());
  try {
    let newBal = 0;
    const { date, time } = nowStr();
    await withLock('bal:' + userId, () => db.runTransaction(async t => {
      const uRef = db.collection('users').doc(userId);
      const uSnap = await t.get(uRef);
      if (!uSnap.exists) throw new Error('User not found');
      const bal = uSnap.data().walletBalance || 0;
      if (amt > bal) throw new Error(`Cannot debit ${fmtMoney(amt)}, this wallet only holds ${fmtMoney(bal)}`);
      newBal = bal - amt;
      t.update(uRef, { walletBalance: FieldValue.increment(-amt) });
      t.set(db.collection('transactions').doc(), { userId, statementId: newStatementId(), type: 'admin_debit', description: note || 'Balance adjustment', amount: -amt, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
    }));
    logAdminAction(req, 'manual_debit', { userId, amount: amt, note });
    res.json({ status: 'success', message: `Removed ${fmtMoney(amt)}. New balance ${fmtMoney(newBal)}`, newBalance: newBal });
  } catch (e) { _adminDebitDebounce.delete(userId); res.status(/^Cannot debit/.test(e.message) ? 400 : adminFailCode(e)).json({ status: 'error', message: e.message }); }   // nothing was debited: a corrected retry may go straight away
});
// A downline member's number as the member app prints it ("706****1455"): the server does the hiding, so the full
// number of a level 2 or level 3 stranger is never sent to a phone at all.
function maskDownlinePhone(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  const dl = String(currentRegion().dialCode || '237');
  if (d.startsWith(dl)) d = d.slice(dl.length);
  d = d.replace(/^0+/, '');
  return d.length < 7 ? '' : d.slice(0, 3) + '****' + d.slice(7);   // as the owner's Team list: 769****67 (9 digits), 078****699 (10 digits): the 4 digits after the first three are hidden
}
// An admin action aimed at something that does not exist is a "not found", not a server error.
const adminFailCode = e => /matched no document|not found/i.test(String((e && e.message) || '')) ? 404 : 500;
app.post('/admin/ban', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const { userId, action, reason } = req.body;
  if (!userId || typeof userId !== 'string') return res.status(400).json({ status: 'error', message: 'userId required' });
  try {
    if (action !== 'ban' && action !== 'unban') return res.status(400).json({ status: 'error', message: 'action must be ban or unban' });
    const isBan = action === 'ban';
    await db.collection('users').doc(userId).update({
      status: isBan ? 'banned' : 'active', banReason: isBan ? (reason || 'Policy violation') : null, bannedAt: isBan ? FieldValue.serverTimestamp() : null
    });
    if (isBan) await sessionPolicy.revokeAllMemberSessions(db, userId).catch(e => console.error('Ban: could not end sessions:', e.message));
    if (!isBan) {
      // The sweep looks at a banned member's due products again only every 10 minutes; on unban bring that forward so the
      // days missed meanwhile are paid at once.
      try {
        const held = await db.collection('investments').where('userId', '==', userId).where('status', '==', 'active').get();
        for (const d of held.docs) await d.ref.update({ nextPayoutAt: new Date() });
      } catch (e) { console.error('Unban: could not bring payouts forward:', e.message); }
    }
    logAdminAction(req, isBan ? 'user_banned' : 'user_unbanned', { userId, reason });
    res.json({ status: 'success' });
  } catch (e) { res.status(adminFailCode(e)).json({ status: 'error', message: e.message }); }
});
// Groups already-processed rows by calendar day (Addis Ababa time, matching
// eatDayKey everywhere else) for the admin "Processed per day" charts.
// `rows` must already be filtered to only the processed ones.
function groupProcessedByDay(rows, timestampField, amountField = 'amount') {
  const byDay = {};
  let processedAmount = 0;
  for (const r of rows) {
    const amt = finiteMoney(r[amountField]);
    processedAmount += amt;
    const day = eatDayKey(r[timestampField] || r.createdAt);
    const row = byDay[day] || (byDay[day] = { day, count: 0, amount: 0 });
    row.count++; row.amount += amt;
  }
  const processedByDay = Object.values(byDay).sort((a, b) => a.day < b.day ? -1 : 1);
  return { processedByDay, processedAmount };
}
app.post('/admin/deposits/list', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const [snap, unresolvedSnap, usersSnap] = await Promise.all([
      db.collection('pendingDeposits').orderBy('createdAt', 'desc').limit(5000).get(),
      db.collection('pendingDeposits').where('status', 'in', ['pending', 'initiating', 'review']).limit(5000).get(),
      db.collection('users').get(),
    ]);
    const phones = {}; const refCodes = {};
    usersSnap.forEach(u => { phones[u.id] = u.data().phone || ''; refCodes[u.id] = u.data().referralCode || ''; });
    const counts = {};
    const byId = new Map();
    snap.docs.forEach(d => byId.set(d.id, { id: d.id, ...d.data() }));
    unresolvedSnap.docs.forEach(d => { if (!byId.has(d.id)) byId.set(d.id, { id: d.id, ...d.data() }); });
    const rows = Array.from(byId.values());
    // One country at a time. Filtered BEFORE the counts and the day
    // groupings are built, or the totals on screen would describe every
    // country while the rows beneath them describe one.
    const want = adminRegionFilter(req);
    const userRegions = new Map();
    usersSnap.forEach(u => userRegions.set(u.id, String(u.data().regionKey || '').trim().toLowerCase() || DEFAULT_REGION_KEY));
    const scoped = scopeRowsToRegion(rows, want, userRegions);
    rows.length = 0; rows.push(...scoped);
    rows.forEach(r => { r.accountPhone = phones[r.userId] || ''; r.referralCode = refCodes[r.userId] || ''; counts[r.status || 'unknown'] = (counts[r.status || 'unknown'] || 0) + 1; });
    const { processedByDay, processedAmount } = groupProcessedByDay(rows.filter(r => depositFullyCredited(r)), 'creditedAt');
    // Subagent-audit-caught: this had a real 5000-row cap on each underlying
    // query with no truncated flag, unlike /admin/referrals/list and
    // /admin/transactions/list, which this file already fixed the same way
    // (Rounds 80/81) -- silently showing a partial "All" view/counts as if
    // complete once history genuinely exceeds the cap. Checked against
    // EITHER source query hitting its own limit, not just the merged/deduped
    // row count, since de-duplication can make the merged total look under
    // the cap even when one of the two source queries was truncated.
    const truncated = snap.docs.length >= 5000 || unresolvedSnap.docs.length >= 5000;
    res.json({ status: 'success', deposits: rows, counts, total: rows.length, processedByDay, processedAmount, truncated, regionKey: want || 'all' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// ── MANUAL (Wave) RECHARGE -- the older hand-checked flow, kept only so old orders and the admin review tools still work; the app's Recharge now uses BankPay ──
// Owner: the only way to recharge is Wave. The admin adds a Wave payment (the payment link the "Open the app to pay"
// button opens and/or the QR picture) under Wave payments. A member opens the Wave pages, types their wallet number, is shown
// the link / QR for 30 minutes, pays from their own Wave app, then sends their wallet number and (QR page) the transaction number.
// The claim goes to the admin Recharges tab (status 'review') where it is approved with Force-credit (creditDeposit() is the only
// thing that ever moves money) or rejected. Nothing here credits a wallet.
const MANUAL_ORDER_MS = 30 * 60 * 1000;
const MAX_PAY_CHANNELS = 20;
const MAX_PAY_QR_CHARS = 600 * 1024;
let _payChannelsCache = null;
async function readPayChannels() {
  const now = Date.now();
  if (_payChannelsCache && now - _payChannelsCache.at < 10000) return _payChannelsCache.rows;
  const snap = await db.collection('payChannels').get();
  // Only Wave rows exist as far as the app is concerned; a row saved under the old bank / wallet design is ignored.
  const rows = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.kind === 'wave')
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || (tsMillis(a.createdAt) || 0) - (tsMillis(b.createdAt) || 0));
  _payChannelsCache = { at: now, rows };
  return rows;
}
function dropPayChannelsCache() { _payChannelsCache = null; }
async function activePayChannels() {
  try { return (await readPayChannels()).filter(c => c.active !== false && (safeWaveLink(c.payLink) || safeWaveQr(c.qrImage))); }
  catch (_) { return []; }
}
function payChannelPublic(c) {
  return { id: c.id, name: c.name || 'Wave', kind: 'wave', logo: '' };
}
// A member's wallet number for the Wave pages: digits only, exactly the region's local length (Cameroon: 9).
function waveWalletDigits(v) {
  const d = String(v == null ? '' : v).replace(/\D/g, '');
  return d.length === (Number(currentRegion().localLength) || 10) ? d : '';
}
// ── SECURITY: the only link and the only picture the Wave pages may ever show or open ──
// Owner: "make sure the page is secured to prevent hackers from injecting their payment QR codes and links".
// Checked when the owner saves them, AGAIN every time they are handed to a member (so a row changed behind the app's back in
// the database is still refused), and a third time in the browser. A link must be https on wave.com (or a wave.com sub-domain),
// with no user:pass@, no port and no odd characters; a picture must be a real PNG or JPEG (the first bytes are checked, not just
// the label in front of the data).
const WAVE_LINK_MAX = 480;
function safeWaveLink(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s || s.length > WAVE_LINK_MAX || /[\s<>"'`\\]/.test(s) || !/^https:\/\//i.test(s)) return '';
  let u; try { u = new URL(s); } catch (_) { return ''; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !/^[a-z0-9.-]+$/.test(h)) return '';
  return (h === 'wave.com' || h.endsWith('.wave.com')) ? s : '';
}
function safeWaveQr(v) {
  if (typeof v !== 'string' || v.length > MAX_PAY_QR_CHARS) return '';
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(v);
  if (!m) return '';
  const head = Buffer.from(m[2].slice(0, 16), 'base64');
  const png = head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpg = head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  return ((m[1] === 'png' && png) || (m[1] === 'jpeg' && jpg)) ? v : '';
}
function cleanPayText(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
app.get('/public/pay-channels', async (req, res) => {
  try {
    const rows = await activePayChannels();
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', channels: rows.map(payChannelPublic) });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load payment options' }); }
});
app.post('/admin/pay-channels/list', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { dropPayChannelsCache(); res.json({ status: 'success', channels: await readPayChannels() }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not load the Wave payments' }); }
});
app.post('/admin/pay-channels/save', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const b = req.body || {};
    const name = cleanPayText(b.name, 60) || 'Wave';
    const rows = await readPayChannels();
    const id = b.id ? String(b.id) : '';
    const existing = id ? rows.find(r => r.id === id) : null;
    if (id && !existing) return res.status(404).json({ status: 'error', message: 'That Wave payment no longer exists.' });
    if (!existing && rows.length >= MAX_PAY_CHANNELS) return res.status(400).json({ status: 'error', message: `You can keep up to ${MAX_PAY_CHANNELS} Wave payments. Remove one first.` });
    // The link the "Open the app to pay" button opens, and the QR picture. undefined = keep, '' = remove.
    let payLink = existing ? (existing.payLink || '') : '';
    if (typeof b.payLink === 'string') {
      const v = b.payLink.trim();
      if (v === '') payLink = '';
      else if (safeWaveLink(v)) payLink = v;
      else return res.status(400).json({ status: 'error', message: 'The payment link must be a secure https:// link on wave.com (for example https://pay.wave.com/m/...).' });
    }
    let qrImage = existing ? (existing.qrImage || '') : '';
    if (typeof b.qrImage === 'string') {
      if (b.qrImage === '') qrImage = '';
      else if (safeWaveQr(b.qrImage)) qrImage = b.qrImage;
      else return res.status(400).json({ status: 'error', message: 'That QR picture is not valid or is too large. Upload a smaller PNG or JPEG.' });
    }
    if (!payLink && !qrImage) return res.status(400).json({ status: 'error', message: 'Add the payment link or the QR picture (or both) for Wave.' });
    const doc = {
      name, kind: 'wave', payLink, qrImage, active: b.active !== false,
      order: Number.isFinite(Number(b.order)) ? Math.max(0, Math.min(999, Math.round(Number(b.order)))) : (existing ? Number(existing.order) || 0 : rows.length),
      updatedAt: FieldValue.serverTimestamp(),
    };
    const ref = existing ? db.collection('payChannels').doc(existing.id) : db.collection('payChannels').doc();
    if (existing) await ref.update(doc); else await ref.set({ ...doc, createdAt: FieldValue.serverTimestamp() });
    dropPayChannelsCache();
    logAdminAction(req, 'pay_channel_saved', { id: ref.id, name, kind: 'wave', active: doc.active,
      linkChanged: payLink !== (existing ? (existing.payLink || '') : ''), qrChanged: qrImage !== (existing ? (existing.qrImage || '') : ''),
      linkHost: payLink ? new URL(payLink).hostname : '', qrFingerprint: qrImage ? crypto.createHash('sha256').update(qrImage).digest('hex').slice(0, 16) : '' });
    res.json({ status: 'success', id: ref.id });
  } catch (e) { console.error('pay-channels save:', e.message); res.status(500).json({ status: 'error', message: 'Could not save this Wave payment' }); }
});
app.post('/admin/pay-channels/delete', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const id = String((req.body || {}).id || '');
    if (!id) return res.status(400).json({ status: 'error', message: 'id required' });
    const ref = db.collection('payChannels').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ status: 'error', message: 'That Wave payment no longer exists.' });
    await ref.delete();
    dropPayChannelsCache();
    logAdminAction(req, 'pay_channel_deleted', { id, name: snap.data().name });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not remove this Wave payment' }); }
});
// Creates (or re-points) the member's one open order. The link and QR are only handed out once the wallet number is known.
app.post('/deposit/manual/order', async (req, res) => {
  const userId = await verifyAuthFresh(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const amt = paymentAmount(req.body.amount);
  if (isNaN(amt) || amt <= 0) return res.status(400).json({ status: 'error', message: 'Invalid amount' });
  if (amt > MAX_MONEY_AMOUNT) return res.status(400).json({ status: 'error', message: `The amount is too high (max. ${fmtMoney(MAX_MONEY_AMOUNT)}).` });
  try {
    const [uSnap, sett, channels] = await Promise.all([db.collection('users').doc(userId).get(), getSettings(), activePayChannels()]);
    if (!uSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    if (uSnap.data().status === 'banned') return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    if (_userBeingDeleted.has(userId)) return res.status(400).json({ status: 'error', message: 'This account is currently being processed. Try again shortly.' });
    if (uSnap.data().registrationDone === false) return res.status(403).json({ status: 'error', code: 'REGISTRATION_REQUIRED', message: 'Finish signing up before topping up.' });
    if (!channels.length) return res.status(400).json({ status: 'error', message: 'Recharges are not available right now.' });
    if (amt < sett.minDeposit) return res.status(400).json({ status: 'error', message: `The minimum amount is ${fmtMoney(sett.minDeposit)}` });
    const ch = channels.find(c => c.id === String(req.body.channelId || ''));
    if (!ch) return res.status(400).json({ status: 'error', message: 'Please select a payment method' });
    let wallet = '';
    if (req.body.wallet != null && String(req.body.wallet) !== '') {
      wallet = waveWalletDigits(req.body.wallet);
      if (!wallet) return res.status(400).json({ status: 'error', message: 'Please enter your payment wallet number correctly, ' + (Number(currentRegion().localLength) || 10) + ' digits' });
    }
    const now = Date.now();
    const openSnap = await db.collection('pendingDeposits').where('userId', '==', userId).where('status', '==', 'pending').get();
    const open = openSnap.docs.filter(d => d.data().method === 'manual' && !d.data().pastedSms && (tsMillis(d.data().expiresAt) || 0) > now);
    let depRef, ref, expiresMs;
    // Owner: "it doesn't create a new payment order, it shares the same time". Opening the payment pages (no depositId) always starts a
    // NEW order with a fresh 30 minute clock; only the same page re-pointing its own order (wallet typed, tab changed) reuses it.
    // Older unsent orders of this member are closed so they do not pile up.
    const mine = req.body.depositId ? open.find(d => d.id === String(req.body.depositId)) : null;
    // Coming back to the payment pages after leaving: only the SAME still-open order may be picked up again, never a new one.
    if (req.body.resume && !mine) return res.status(409).json({ status: 'error', code: 'ORDER_GONE', message: 'This order is no longer open.' });
    for (const o of open) if (!mine || o.id !== mine.id) await o.ref.updateIf({ status: 'pending' }, { status: 'failed', failureReason: 'Replaced by a newer payment order' }).catch(() => {});
    const channelFields = { network: ch.name || 'Wave', channelId: ch.id, channelKind: 'wave', ...(wallet ? { walletNumber: wallet } : {}) };
    if (mine) {
      depRef = mine.ref; ref = mine.data().ref; expiresMs = tsMillis(mine.data().expiresAt);
      await depRef.update({ ...channelFields, amount: amt });
    } else {
      ref = await uniqueRef('M');
      const { date, time } = nowStr();
      depRef = db.collection('pendingDeposits').doc();
      expiresMs = now + MANUAL_ORDER_MS;
      await depRef.set({
        userId, method: 'manual', provider: 'manual', amount: amt, ref, status: 'pending', ...channelFields,
        commissionBasis: 'deposit', commissionPending: true, commissionPaidLevels: [],
        regionKey: currentRegionKey(), date, time,
        expiresAt: new Date(expiresMs), createdAt: FieldValue.serverTimestamp(),
      });
    }
    const known = wallet || (mine && mine.data().walletNumber) || '';
    res.json({ status: 'success', depositId: depRef.id, reference: ref, amount: amt, expiresAt: expiresMs, channel: payChannelPublic(ch),
      ...(known ? { payLink: safeWaveLink(ch.payLink), qrImage: safeWaveQr(ch.qrImage), wallet: known } : {}) });
  } catch (e) { console.error('wave order:', e.message); res.status(500).json({ status: 'error', message: 'Could not start recharge' }); }
});
const _manualSubmitDebounce = new Map();
// The claim: the member's wallet number and, when they used the QR page, the transaction number.
app.post('/deposit/manual/submit', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const b = req.body || {};
    const snap = await db.collection('pendingDeposits').doc(String(b.depositId || '_')).get();
    if (!snap.exists || snap.data().userId !== userId || snap.data().method !== 'manual' || snap.data().channelKind !== 'wave')
      return res.status(404).json({ status: 'error', message: 'Recharge not found' });
    return await submitWaveClaim(req, res, userId, snap);
  } catch (e) { console.error('wave submit:', e.message); res.status(500).json({ status: 'error', message: 'Could not submit your recharge. Please try again.' }); }
});
async function submitWaveClaim(req, res, userId, snap) {
  const b = req.body || {};
  const dep = snap.data();
  const last = _manualSubmitDebounce.get(userId) || 0;
  if (Date.now() - last < 3000) return res.status(429).json({ status: 'error', message: 'Please wait a moment.' });
  if (dep.method !== 'manual') return res.status(404).json({ status: 'error', message: 'Recharge not found' });
  if (dep.status === 'review') return res.json({ status: 'success', state: 'review', depositId: snap.id, alreadySubmitted: true, message: 'This transaction was already submitted and is being verified.' });
  if (dep.status !== 'pending') return res.status(400).json({ status: 'error', message: 'This recharge is no longer open. Start a new one.' });
  const wallet = waveWalletDigits(b.wallet) || dep.walletNumber || '';
  if (!wallet) return res.status(400).json({ status: 'error', message: 'Please enter your payment wallet number correctly, ' + (Number(currentRegion().localLength) || 10) + ' digits' });
  const rawTx = String(b.txId == null ? '' : b.txId).trim();
  if (rawTx && !/^[A-Za-z0-9_\-]{4,60}$/.test(rawTx)) return res.status(400).json({ status: 'error', code: 'BAD_TX', message: 'Please enter the correct transaction ID' });
  const txId = rawTx.toUpperCase();
  _manualSubmitDebounce.set(userId, Date.now());
  // A real transfer can back ONE open or credited claim, by anyone.
  if (txId) {
    const dupSnap = await db.collection('pendingDeposits').where('pastedSmsTxId', '==', txId).get();
    if (dupSnap.docs.some(d => d.id !== snap.id && d.data().status !== 'failed'))
      return res.status(409).json({ status: 'error', message: 'This transaction hash has already been submitted.' });
  }
  const note = 'Wave - portefeuille ' + wallet + (txId ? ' - ID de transaction ' + txId : ' - sans ID de transaction (page Ouvrir l\'application)');
  const updated = await snap.ref.updateIf({ status: 'pending' }, {
    status: 'review', reviewReason: 'Waiting for the admin to check the Wave payment',
    walletNumber: wallet, pastedSms: note, pastedAt: FieldValue.serverTimestamp(), pastedSmsParsed: true,
    ...(txId ? { pastedSmsTxId: txId, pastedSmsKind: 'wave' } : {}),
  });
  if (updated) noteDepositNumber(snap.data().userId, wallet);
  if (!updated) return res.json({ status: 'success', state: 'review', depositId: snap.id, alreadySubmitted: true, message: 'This transaction was already submitted and is being verified.' });
  const { date, time } = nowStr();
  await db.collection('transactions').add({
    userId, statementId: newStatementId(), type: 'deposit', description: `Deposit: Processing (${fmtMoney(dep.amount)})`,
    amount: dep.amount, displayAmount: dep.amount, status: 'pending', date, time, ref: dep.ref, depositId: snap.id, createdAt: FieldValue.serverTimestamp()
  }).catch(e => console.error(`Wave deposit ledger row create failed for dep=${snap.id}:`, e.message));
  res.json({ status: 'success', state: 'review', depositId: snap.id, reference: dep.ref, message: 'Submitted. Our team is checking your payment.' });
}
// An order nobody paid for is closed after the clock (30 min) plus a grace of 30.
async function sweepManualOrders() {
  try {
    const snap = await db.collection('pendingDeposits').where('status', '==', 'pending').limit(200).get();
    const cut = Date.now() - 30 * 60 * 1000;
    for (const d of snap.docs) {
      const x = d.data();
      if (x.method !== 'manual' || x.pastedSms) continue;
      if ((tsMillis(x.expiresAt) || 0) > cut) continue;
      await d.ref.updateIf({ status: 'pending' }, { status: 'failed', failureReason: 'The payment order has expired' }).catch(() => {});
    }
  } catch (e) { console.error('sweepManualOrders:', e.message); }
}
// END WAVE RECHARGE
app.post('/admin/deposit/force-credit', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const { depositId } = req.body;
  if (!depositId) return res.status(400).json({ status: 'error', message: 'depositId required' });
  try {
    const snap = await db.collection('pendingDeposits').doc(depositId).get();
    if (!snap.exists) return res.status(404).json({ status: 'error', message: 'Recharge not found' });
    if (depositFullyCredited(snap.data())) return res.json({ status: 'success', message: 'Already credited' });
    const ok = await creditDeposit(snap);
    if (!ok) return res.status(409).json({ status: 'error', message: 'Could not credit. Try again' });
    logAdminAction(req, 'deposit_force_credited', { depositId, amount: snap.data().amount });
    res.json({ status: 'success', message: `Force-credited ${fmtMoney(snap.data().amount)} to the user` });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// ═══════════════════════════════════════════
// BANKPAY DEPOSITS (see bankpay.js for the protocol)
// ═══════════════════════════════════════════
function bankpayCfg(sett) {
  const memberId = String(process.env.BANKPAY_MEMBER_ID || '').trim(), key = String(process.env.BANKPAY_KEY || '').trim();
  if (!memberId || !key) return null;
  return { memberId, key, base: String(process.env.BANKPAY_BASE || 'https://pay.bankpay.cfd'), bankcode: String((sett && sett.bankpayBankcode) || 'bank'), currency: currentRegion().currency || 'XAF', timeoutMs: 15000 };
}
function bankpayOn(sett) { return !!sett && sett.bankpayEnabled !== false && !!bankpayCfg(sett); }
// The address BankPay calls back: PUBLIC_API_URL when it is set, else this request's own address (behind nginx the API lives under /k7x2/, which nginx removes before the app sees the path).
function publicApiBase(req) {
  // A FIXED address wins (PUBLIC_API_URL, or PUBLIC_URL which deploy/set-domain.sh writes): the notice address must not change with whichever of the rotating domains the member or the admin used.
  if (process.env.PUBLIC_API_URL || process.env.PUBLIC_URL) return String(process.env.PUBLIC_API_URL || process.env.PUBLIC_URL).replace(/\/+$/, '');
  const prefix = process.env.PUBLIC_API_PREFIX !== undefined ? String(process.env.PUBLIC_API_PREFIX).replace(/^\/+|\/+$/g, '') : (req.get('x-forwarded-proto') ? 'k7x2' : '');
  return req.protocol + '://' + req.get('host') + (prefix ? '/' + prefix : '');
}
const BANKPAY_ORDER_MS = 60 * 60 * 1000;
app.get('/admin/bankpay', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const sett = await getSettings();
    res.json({ status: 'success', configured: !!bankpayCfg(sett), enabled: sett.bankpayEnabled !== false, bankcode: String(sett.bankpayBankcode || 'bank'), payoutEnabled: sett.bankpayPayoutEnabled === true, payoutBankcode: String(sett.bankpayPayoutBankcode || 'bank'), payoutEmail: String(sett.bankpayPayoutEmail || 'payout@example.com'), payoutNotifyUrl: publicApiBase(req) + '/bankpay/payout-notify', payoutZero: sett.bankpayPayoutZero !== false, notifyUrl: publicApiBase(req) + '/bankpay/notify' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not read BankPay' }); }
});
// The money BankPay holds for this merchant (what payouts are paid from). Cached for 20 seconds so a busy admin panel cannot hammer BankPay.
let _bpBalCache = { at: 0, v: null };
async function bankpayBalance(force) {
  const cfg = bankpayCfg(await getSettings());
  if (!cfg) return { ok: false, message: 'BankPay is not connected.' };
  if (!force && _bpBalCache.v && Date.now() - _bpBalCache.at < 20000) return _bpBalCache.v;
  const r = await bankpay.getBalance(cfg);
  const v = r.ok ? { ok: true, balance: r.balance, currency: cfg.currency, at: Date.now(), raw: r.raw || '' } : { ok: false, message: r.message || 'BankPay did not give the balance.' };
  if (v.ok) _bpBalCache = { at: Date.now(), v };
  return v;
}
app.post('/admin/bankpay/balance', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { const v = await bankpayBalance(req.body && req.body.force === true); res.json(v.ok ? { status: 'success', balance: v.balance, currency: v.currency, at: v.at, raw: v.raw } : { status: 'error', message: v.message }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not read the BankPay balance' }); }
});
// The member's own number as BankPay's page wants it ("0" + 9 digits, like their Cameroon examples), so the page shows it instead of 0000000000. '' when it is not a Cameroon number.
function bankpayPayerMobile(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('237') && d.length > 9) d = d.slice(3);
  d = d.replace(/^0+/, '');
  return /^6\d{8}$/.test(d) ? '0' + d : '';
}
app.post('/deposit/bankpay/order', async (req, res) => {
  const userId = await verifyAuthFresh(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const amt = paymentAmount(req.body.amount);
  if (isNaN(amt) || amt <= 0) return res.status(400).json({ status: 'error', message: 'Invalid amount' });
  if (!Number.isInteger(amt)) return res.status(400).json({ status: 'error', message: 'Enter a whole amount.' });
  if (amt > MAX_MONEY_AMOUNT) return res.status(400).json({ status: 'error', message: `Amount is too large (max ${fmtMoney(MAX_MONEY_AMOUNT)}).` });
  try {
    const [uSnap, sett] = await Promise.all([db.collection('users').doc(userId).get(), getSettings()]);
    const cfg = bankpayCfg(sett);
    if (!cfg || sett.bankpayEnabled === false) return res.status(400).json({ status: 'error', message: 'Recharges are not available right now.' });
    if (!uSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    if (uSnap.data().status === 'banned') return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    if (_userBeingDeleted.has(userId)) return res.status(400).json({ status: 'error', message: 'This account is currently being processed. Try again shortly.' });
    if (uSnap.data().registrationDone === false) return res.status(403).json({ status: 'error', code: 'REGISTRATION_REQUIRED', message: 'Finish signing up before topping up.' });
    if (amt < sett.minDeposit) return res.status(400).json({ status: 'error', message: `Minimum amount is ${fmtMoney(sett.minDeposit)}` });
    const last = _bankpayOrderDebounce.get(userId) || 0;
    if (Date.now() - last < 3000) return res.status(429).json({ status: 'error', message: 'Please wait a moment.' });
    _bankpayOrderDebounce.set(userId, Date.now());
    if (_bankpayOrderDebounce.size > 20000) for (const [k, t] of _bankpayOrderDebounce) if (Date.now() - t > 60000) _bankpayOrderDebounce.delete(k);
    const ref = await uniqueRef(await mobileMoneyRefPrefix());
    const { date, time } = nowStr(), now = Date.now();
    const depRef = db.collection('pendingDeposits').doc();
    await depRef.set({
      userId, method: 'bankpay', provider: 'bankpay', amount: amt, ref, status: 'pending',
      commissionBasis: 'deposit', commissionPending: true, commissionPaidLevels: [], regionKey: currentRegionKey(), date, time,
      expiresAt: new Date(now + BANKPAY_ORDER_MS), createdAt: FieldValue.serverTimestamp(),
      returnOrigin: /^https?:\/\/[A-Za-z0-9.-]+(:\d{2,5})?$/.test(String(req.get('origin') || '')) ? String(req.get('origin')) : '',   // where BankPay's page sends the member back to
    });
    const base = publicApiBase(req);
    // BankPay's FAQ: pay_callbackurl cannot be left blank and must be the same address as pay_notifyurl.
    const made = await bankpay.createOrder(cfg, { orderId: ref, amount: amt, notifyUrl: base + '/bankpay/notify', callbackUrl: base + '/bankpay/notify', atMs: now, mobile: bankpayPayerMobile(uSnap.data().phone) });
    if (!made.ok) {
      await depRef.update({ status: 'failed', failureReason: 'The payment service refused the order: ' + String(made.message).slice(0, 120) }).catch(() => {});
      console.error('BankPay order refused for', ref, made.message);
      return res.status(502).json({ status: 'error', message: 'The payment service is busy. Please try again in a moment.' });
    }
    await depRef.update({ payUrl: made.payUrl, bankpayCreateAnswer: made.raw || '', transId: made.transId || '' }).catch(() => {});   // BankPay's own id, if its answer carried one, and its raw answer (to see what it sends)
    await bankpayLedgerPending(depRef.id, userId, amt, ref);
    res.json({ status: 'success', depositId: depRef.id, reference: ref, amount: amt, payUrl: made.payUrl, expiresAt: now + BANKPAY_ORDER_MS, serverNow: now });
  } catch (e) { console.error('bankpay order:', e.message); res.status(500).json({ status: 'error', message: 'Could not start recharge' }); }
});
const _bankpayOrderDebounce = new Map();
// What BankPay says was PAID is what is booked (its own payAmount), once, under a lock: the callback, the member's Refresh and a repeat all land here.
// Every BankPay order is written into the member's Deposit Records the moment the payment page is made: "Pending Payment" first, then Success (creditDeposit
// updates the same row by depositId) or Failure here. Before this an unpaid or abandoned order left no record at all.
async function bankpayLedgerPending(depId, userId, amount, ref) {
  try {
    const { date, time } = nowStr();
    await db.collection('transactions').doc('deposit:' + depId).createIfAbsent({
      userId, statementId: newStatementId(), type: 'deposit', description: `Deposit: Pending Payment (${fmtMoney(amount)})`,
      amount, displayAmount: amount, status: 'pending', date, time, ref, depositId: depId, createdAt: FieldValue.serverTimestamp()
    });
  } catch (e) { console.error('BankPay ledger row not written for', depId, e.message); }
}
// Closes a still-pending order as failed (and its record). A later "paid" call can still credit it: bankpaySettle / creditDeposit restore the row.
async function bankpayFail(depRef, reason, extra) {
  const snap = await depRef.get(); if (!snap.exists) return false;
  const claimed = await depRef.updateIf({ status: 'pending' }, Object.assign({ status: 'failed', failureReason: reason }, extra || {})).catch(() => false);
  if (!claimed) return false;
  try {
    const amt = Number(snap.data().amount) || 0, rows = await db.collection('transactions').where('depositId', '==', depRef.id).limit(5).get();
    await Promise.all(rows.docs.filter(t => t.data().status !== 'success').map(t => t.ref.update({ status: 'failed', description: `Deposit: Failed (${fmtMoney(amt)})`, amount: 0, displayAmount: amt })));
  } catch (e) { console.warn('BankPay failed order: its record could not be updated:', e.message); }
  return true;
}
// What BankPay answered the last time it was asked about a recharge order: its own id for the order, its state, when, or why there was no usable answer. Shown in Admin > Recharges.
async function bankpayNoteOrder(ref, d, q) {
  try {
    const upd = { bankpayCheckedAt: Date.now(), bankpayStateText: q.ok ? String(q.stateText || q.state || '') : ('no answer from BankPay: ' + (q.raw || 'empty')) };
    if (q.ok && q.transId && !d.transId) upd.transId = q.transId;
    await ref.update(upd);
    if (!q.ok) console.warn('BankPay order query gave no usable answer for ' + String(d.ref) + ': ' + (q.raw || 'empty'));
  } catch (_) {}
}
async function bankpaySettle(depId, paidAmount, transId, source) {
  return withLock('bankpay:' + depId, async () => {
    const ref = db.collection('pendingDeposits').doc(depId), snap = await ref.get();
    if (!snap.exists || snap.data().method !== 'bankpay') return false;
    if (depositFullyCredited(snap.data())) return true;
    const paid = Math.round(Number(paidAmount) * 100) / 100;
    if (!(paid > 0) || paid > MAX_MONEY_AMOUNT) return false;
    const upd = { transId: String(transId || '').slice(0, 80), paidVia: source };
    if (paid !== Number(snap.data().amount)) { upd.requestedAmount = Number(snap.data().amount) || 0; upd.amount = paid; }
    await ref.update(upd);
    return creditDeposit(await ref.get(), 'bankpay-' + source);
  });
}
// BankPay calls this (form POST) when an order is paid or failed. Only an authentic call (signature over memId, orderNo, transId, payAmount, datetime, code) is acted on;
// the answer is the text OK, otherwise BankPay sends it again (3 times).
// What the member sees if BankPay sends the BROWSER here after paying (a normal notice from BankPay's server asks for no page): a short thank-you that returns to the app.
function bankpayReturnPage(ok, origin) {
  const dest = /^https?:\/\/[A-Za-z0-9.-]+(:\d{2,5})?$/.test(String(origin || '')) ? String(origin) : '';
  const msg = ok ? 'Thank you, your payment is confirmed. Returning to the app...' : 'The payment was not completed. Returning to the app...';
  return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment</title><body style="font-family:sans-serif;text-align:center;padding:48px 20px;color:#1a1a1a"><h2>' + (ok ? 'Payment received' : 'Payment') + '</h2><p>' + msg + '</p>'
    + (dest ? '<p><a href="' + dest + '" style="display:inline-block;background:#1259c8;color:#fff;border-radius:24px;padding:13px 28px;text-decoration:none;font-weight:700">Back to the app</a></p><script>setTimeout(function(){location.replace(' + JSON.stringify(dest) + ')},1800)</script>'
      : '<p>You can close this page and go back to the app. Your balance updates as soon as the payment is confirmed.</p><script>setTimeout(function(){try{window.close()}catch(e){}},1800)</script>') + '</body>';
}
app.post('/bankpay/notify', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const wantsPage = /text\/html/.test(String(req.get('accept') || ''));   // a browser sent back from BankPay's page, not BankPay's server
  try {
    const cfg = bankpayCfg(await getSettings());
    const b = req.body || {};
    if (!cfg) { bankpayLog('deposit-notify', req, 'refused: BankPay is not connected on this server'); return res.status(400).type('text/plain').send('FAIL'); }
    if (!bankpay.verifyNotify(b, cfg.key)) { bankpayLog('deposit-notify', req, 'refused: bad signature (the key, or the fields BankPay sent, do not match the document)'); return res.status(400).type('text/plain').send('FAIL'); }
    if (String(b.memId) !== cfg.memberId) { bankpayLog('deposit-notify', req, 'refused: wrong merchant id ' + String(b.memId).slice(0, 20)); return res.status(400).type('text/plain').send('FAIL'); }
    const snap = await db.collection('pendingDeposits').where('ref', '==', String(b.orderNo || '')).limit(1).get();
    const doc = snap.docs && snap.docs[0];
    if (!doc || doc.data().method !== 'bankpay') { bankpayLog('deposit-notify', req, 'ignored: no BankPay order here with that number'); return wantsPage ? res.type('html').send(bankpayReturnPage(true, '')) : res.type('text/plain').send('OK'); }   // not ours: nothing to do, nothing to repeat
    const origin = doc.data().returnOrigin || '';
    if (String(b.code) === '1') {
      const ok = await bankpaySettle(doc.id, b.payAmount, b.transId, 'notify');
      bankpayLog('deposit-notify', req, ok ? 'paid: credited ' + String(b.payAmount) : 'paid notice, but crediting FAILED (will be asked again)', { depositId: doc.id, transId: String(b.transId || '') });
      if (!ok) return res.status(500).type('text/plain').send('FAIL');   // a failed credit is asked for again
      return wantsPage ? res.type('html').send(bankpayReturnPage(true, origin)) : res.type('text/plain').send('OK');
    }
    bankpayLog('deposit-notify', req, 'failed notice: ' + String(b.msg || 'code ' + b.code).slice(0, 80), { depositId: doc.id });
    await bankpayFail(doc.ref, stripHtml(String(b.msg || 'The payment was not completed')).slice(0, 160));
    return wantsPage ? res.type('html').send(bankpayReturnPage(false, origin)) : res.type('text/plain').send('OK');
  } catch (e) { console.error('bankpay notify:', e.message); res.status(500).type('text/plain').send('FAIL'); }
});
// Where the member lands after paying (BankPay's page redirect): a plain page; the app itself learns the result from its own status check.

// ── BankPay callback LOG: every call that reaches /bankpay/notify, /bankpay/payout-notify or /bankpay/return is written down (when, which, which order, what we did with it, the raw
// body), so "BankPay never called us" and "BankPay called but we refused it" can be told apart in Admin > Payment. Kept to the latest 300.
async function bankpayLog(kind, req, result, extra) {
  try {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const keys = Object.keys(b).slice(0, 30);
    let body = ''; try { body = JSON.stringify(b).slice(0, 700); } catch (_) {}
    await db.collection('bankpayLog').add(Object.assign({
      at: Date.now(), kind, method: req.method, result: String(result || ''), ip: String(req.ip || '').slice(0, 64), contentType: String(req.get('content-type') || '').slice(0, 60),
      query: Object.keys(req.query || {}).length ? JSON.stringify(req.query).slice(0, 300) : '', keys: keys.join(','), body,
      order: String(b.orderNo || b.orderid || (req.query && (req.query.orderNo || req.query.orderid)) || '').slice(0, 60),
    }, extra || {}));
  } catch (_) {}
}
async function pruneBankpayLog() {
  try {
    const snap = await db.collection('bankpayLog').orderBy('at', 'desc').limit(400).get();
    const docs = snap.docs || []; for (const d of docs.slice(300)) await d.ref.delete();
  } catch (_) {}
}
app.post('/admin/bankpay/log', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const snap = await db.collection('bankpayLog').orderBy('at', 'desc').limit(80).get();
    const rows = (snap.docs || []).map(d => Object.assign({ id: d.id }, d.data()));
    const day = Date.now() - 24 * 3600 * 1000, last24 = rows.filter(r => r.at >= day);
    res.json({ status: 'success', rows, last24: { total: last24.length, deposit: last24.filter(r => r.kind === 'deposit-notify').length, payout: last24.filter(r => r.kind === 'payout-notify').length, refused: last24.filter(r => /bad signature|wrong merchant|no usable/.test(r.result)).length },
      notifyUrl: publicApiBase(req) + '/bankpay/notify', payoutNotifyUrl: publicApiBase(req) + '/bankpay/payout-notify' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not read the BankPay log' }); }
});
// "Can BankPay reach us?": this server calls its OWN public notice address the way BankPay would (a deliberately unsigned call, which we refuse), then shows whether it got through and
// whether the log saw it. A failure here means the address BankPay is given (domain, https, nginx) does not lead back to this server.
app.post('/admin/bankpay/selftest', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const out = [];
  for (const [label, url] of [['Recharge notice', publicApiBase(req) + '/bankpay/notify'], ['Withdrawal notice', publicApiBase(req) + '/bankpay/payout-notify']]) {
    const t0 = Date.now();
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'selftest=1', signal: ctl.signal }).finally(() => clearTimeout(t));
      const text = (await r.text()).slice(0, 40);
      out.push({ label, url, ok: r.status === 400 && /FAIL/.test(text), status: r.status, ms: Date.now() - t0, note: r.status === 400 && /FAIL/.test(text) ? 'Reached this server (it refused the unsigned test call, as it should).' : ('Unexpected answer: HTTP ' + r.status + ' ' + text) });
    } catch (e) { out.push({ label, url, ok: false, status: 0, ms: Date.now() - t0, note: 'Could not reach it: ' + String(e && e.message || e).slice(0, 80) + '. BankPay cannot reach this address either.' }); }
  }
  res.json({ status: 'success', results: out });
});
app.get(['/bankpay/return', '/bankpay/notify'], (req, res) => {
  bankpayLog('return', req, 'page shown (a browser or a GET)');
  res.set('Cache-Control', 'no-store').type('html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment</title><body style="font-family:sans-serif;text-align:center;padding:48px 20px;color:#1a1a1a"><h2>Thank you</h2><p>You can close this page and go back to the app. Your balance updates as soon as the payment is confirmed.</p></body>');
});
const _bankpayQueryAt = new Map();
app.post('/deposit/bankpay/status', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const ref = db.collection('pendingDeposits').doc(String((req.body || {}).depositId || '_'));
    let snap = await ref.get();
    if (!snap.exists || snap.data().userId !== userId || snap.data().method !== 'bankpay') return res.status(404).json({ status: 'error', message: 'Recharge not found' });
    let d = snap.data();
    // Asks BankPay about the order (at most once every 4 seconds per order): paid -> credited, closed/expired -> failed. So a notice that never came, or an order BankPay
    // itself closed ("Order Expired", "No payment channel is available"), shows in the app within seconds.
    const askBankpay = async () => {
      if (depositFullyCredited(d) || !(d.status === 'pending' || d.status === 'failed')) return;
      const cfg = bankpayCfg(await getSettings());
      const lastQ = _bankpayQueryAt.get(snap.id) || 0;
      if (!cfg || Date.now() - lastQ <= 4000) return;
      _bankpayQueryAt.set(snap.id, Date.now());
      if (_bankpayQueryAt.size > 20000) for (const [k, t] of _bankpayQueryAt) if (Date.now() - t > 60000) _bankpayQueryAt.delete(k);
      const q = await bankpay.queryOrder(cfg, d.ref);
      await bankpayNoteOrder(ref, d, q);
      if (q.ok && q.paid && q.amount > 0) await bankpaySettle(snap.id, q.amount, q.transId, 'query');
      else if (q.ok && q.closed && d.status === 'pending') await bankpayFail(ref, 'The payment page expired or no payment channel was available. Please try again.', { bankpayState: q.state });
      snap = await ref.get(); d = snap.data();
    };
    await askBankpay();
    const exp = tsMillis(d.expiresAt) || 0;
    let state = 'pending';
    if (depositFullyCredited(d)) state = 'matched';
    else if (d.status === 'failed') state = 'failed';
    else if (exp && Date.now() > exp + 60 * 60 * 1000) state = 'expired';
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', state, amount: Number(d.amount) || 0, amountPaid: state === 'matched' ? Number(d.amount) || 0 : 0, payUrl: state === 'pending' ? String(d.payUrl || '') : '', serverNow: Date.now(),
      message: state === 'failed' ? String(d.failureReason || 'This payment was not completed.') : '' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not check the payment right now' }); }
});
// Safety net: a member may leave the app right after paying and BankPay's notice may never arrive. Every few minutes the server asks BankPay about the recent unpaid
// orders itself (the pending ones of the last 6 hours, and the ones closed as expired in the last 24 hours) and credits any that were paid; an order BankPay closed is failed.
const BANKPAY_RECONCILE_MS = Math.max(1000, Number(process.env.BANKPAY_RECONCILE_MS) || 3 * 60 * 1000);
let _bankpayReconciling = false;
async function reconcileBankpayOrders() {
  if (_bankpayReconciling) return 0;
  _bankpayReconciling = true;
  let credited = 0;
  try {
    const cfg = bankpayCfg(await getSettings());
    if (!cfg) return 0;
    const snap = await db.collection('pendingDeposits').where('method', '==', 'bankpay').limit(2000).get();
    const now = Date.now(), rows = [];
    for (const d of snap.docs) {
      const x = d.data(), age = now - (tsMillis(x.createdAt) || now);
      if (depositFullyCredited(x)) continue;
      const open = x.status === 'pending' && age < 6 * 3600 * 1000;
      const lateExpired = x.status === 'failed' && /expired/i.test(String(x.failureReason || '')) && age < 24 * 3600 * 1000;
      if (open || lateExpired) rows.push(d);
    }
    for (const d of rows.slice(0, 100)) {
      const last = _bankpayQueryAt.get(d.id) || 0;
      if (now - last < 60 * 1000) continue;
      _bankpayQueryAt.set(d.id, Date.now());
      const q = await bankpay.queryOrder(cfg, d.data().ref);
      await bankpayNoteOrder(d.ref, d.data(), q);
      if (q.ok && q.paid && q.amount > 0) { if (await bankpaySettle(d.id, q.amount, q.transId, 'reconcile')) credited++; }
      else if (q.ok && q.closed && d.data().status === 'pending') { await bankpayFail(d.ref, 'The payment page expired or no payment channel was available. Please try again.', { bankpayState: q.state }); }
    }
  } catch (e) { console.error('reconcileBankpayOrders:', e.message); }
  finally { _bankpayReconciling = false; }
  return credited;
}
// Admin: ask BankPay about one recharge, right now (no throttle). Paid -> credited (through the same guarded path as the notice), closed -> failed, otherwise says what BankPay answered.
async function bankpayCheckDeposit(depId, source) {
  const ref = db.collection('pendingDeposits').doc(depId), snap = await ref.get();
  if (!snap.exists || snap.data().method !== 'bankpay') return { outcome: 'missing', text: 'This is not a BankPay recharge.' };
  const d = snap.data();
  if (depositFullyCredited(d)) return { outcome: 'credited-before', text: 'Already credited.' };
  const cfg = bankpayCfg(await getSettings()); if (!cfg) return { outcome: 'off', text: 'BankPay is not switched on.' };
  const q = await bankpay.queryOrder(cfg, d.ref);
  await bankpayNoteOrder(ref, d, q);
  if (!q.ok) return { outcome: 'noanswer', text: 'BankPay did not give a usable answer: ' + String(q.raw || 'empty').slice(0, 120) };
  const stateText = String(q.stateText || q.state || '');
  if (q.paid && q.amount > 0) { const ok = await bankpaySettle(depId, q.amount, q.transId, source || 'admin-check'); return { outcome: ok ? 'credited' : 'paid-not-credited', text: ok ? 'BankPay says it is paid (' + stateText + '). The member was credited.' : 'BankPay says it is paid but it could not be credited automatically (amount or state check). Look at it by hand.', stateText }; }
  if (q.closed && d.status === 'pending') { await bankpayFail(ref, 'The payment page expired or no payment channel was available. Please try again.', { bankpayState: q.state }); return { outcome: 'closed', text: 'BankPay closed this order (' + stateText + '). It is marked failed.', stateText }; }
  return { outcome: 'wait', text: 'BankPay says: ' + (stateText || 'not paid yet') + '.', stateText };
}
app.post('/admin/deposit/bankpay-check', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const id = String((req.body || {}).depositId || ''); if (!id) return res.status(400).json({ status: 'error', message: 'depositId required' });
  try { const r = await bankpayCheckDeposit(id, 'admin-check'); logAdminAction(req, 'deposit_bankpay_checked', { depositId: id, outcome: r.outcome }); res.json({ status: 'success', outcome: r.outcome, message: r.text }); }
  catch (e) { console.error('bankpay deposit check:', e.message); res.status(500).json({ status: 'error', message: 'Could not check it right now' }); }
});
// All the open BankPay recharges at once (the unpaid ones of the last 3 days, up to 150).
let _bankpayCheckAllBusy = false;
app.post('/admin/deposits/bankpay-check-all', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  if (_bankpayCheckAllBusy) return res.status(409).json({ status: 'error', message: 'A check is already running. Try again in a moment.' });
  _bankpayCheckAllBusy = true;
  try {
    const snap = await db.collection('pendingDeposits').where('method', '==', 'bankpay').limit(3000).get();
    const now = Date.now(), rows = snap.docs.filter(d => { const x = d.data(); return !depositFullyCredited(x) && (now - (tsMillis(x.createdAt) || now)) < 3 * 24 * 3600 * 1000; }).slice(0, 150);
    const t = { checked: 0, credited: 0, closed: 0, waiting: 0, noanswer: 0, review: 0 };
    for (const d of rows) { const r = await bankpayCheckDeposit(d.id, 'admin-check'); t.checked++; if (r.outcome === 'credited') t.credited++; else if (r.outcome === 'closed') t.closed++; else if (r.outcome === 'wait') t.waiting++; else if (r.outcome === 'noanswer') t.noanswer++; else if (r.outcome === 'paid-not-credited') t.review++; }
    logAdminAction(req, 'deposits_bankpay_checked_all', t);
    res.json({ status: 'success', ...t, message: `Checked ${t.checked} BankPay recharge(s): ${t.credited} credited, ${t.closed} closed by BankPay, ${t.waiting} still unpaid` + (t.noanswer ? `, ${t.noanswer} BankPay did not answer` : '') + (t.review ? `, ${t.review} paid but need a look` : '') + '.' });
  } catch (e) { console.error('bankpay check all:', e.message); res.status(500).json({ status: 'error', message: 'Could not check right now' }); }
  finally { _bankpayCheckAllBusy = false; }
});
// A BankPay order nobody paid is closed after its hour plus an hour of grace (a late "paid" call still credits it: see bankpaySettle).
async function sweepBankpayOrders() {
  try {
    const snap = await db.collection('pendingDeposits').where('status', '==', 'pending').where('method', '==', 'bankpay').limit(1000).get();
    const cut = Date.now() - 60 * 60 * 1000;
    for (const d of snap.docs) if ((tsMillis(d.data().expiresAt) || 0) < cut) await bankpayFail(d.ref, 'The payment order expired');
  } catch (e) { console.error('sweepBankpayOrders:', e.message); }
}

// ═══════════════════════════════════════════
// BANKPAY PAYOUTS (withdrawals sent through BankPay's "payment on behalf" API; see bankpay.js)
// Off until the owner ticks it in Admin > Payment. Nothing is ever sent by itself: an admin presses "Approve" on one pending withdrawal.
// The row moves pending -> sending (claimed atomically, so a double click cannot send twice) -> processed (BankPay says paid) or declined + refunded
// (BankPay refuses or fails it). An answer that never arrived leaves the row 'sending' until the notice or "Check status" settles it.
// ═══════════════════════════════════════════
function bankpayPayoutOn(sett) { return !!sett && sett.bankpayPayoutEnabled === true && !!bankpayCfg(sett); }
const _bankpayPayoutBusy = new Set();
// A query that got no usable answer (network trouble, a 5xx, a timeout) says nothing about whether BankPay holds the order; one that got an answer saying "no such order" does.
const bankpayNoAnswer = q => !q.ok && (!q.raw || /^BankPay did not answer|^HTTP \d|timeout|ECONN|ETIMEDOUT|ENOTFOUND/i.test(String(q.raw)));
async function bankpayPayoutSettle(witId, outcome, why, paidAmount, transId) {
  return withLock('bankpay-payout:' + witId, async () => {
    const ref = db.collection('withdrawals').doc(witId), snap = await ref.get();
    if (!snap.exists) return 'missing';
    const w = snap.data();
    if (w.status !== 'sending' || w.payoutMethod !== 'bankpay') return 'already';
    if (outcome === 'paid') {
      const expected = Number(w.payLocalNet != null ? w.payLocalNet : w.net) || 0;
      if (paidAmount !== undefined && Math.abs(Number(paidAmount) - expected) > 0.01) {
        console.error(`MONEY-SAFETY: BankPay says withdrawal ${witId} paid ${paidAmount} but ${expected} was asked -- left as 'sending' for a person to check.`);
        await ref.update({ bankpayNote: 'BankPay reports a different amount (' + paidAmount + ' instead of ' + expected + '). Check BankPay before doing anything.' });
        return 'mismatch';
      }
      const ok = await ref.updateIf({ status: 'sending' }, { status: 'processed', processedBy: w.bankpaySentBy || 'owner', processedAt: FieldValue.serverTimestamp(), bankpayState: 'SUCCESS', bankpayNote: '', bankpayTransId: String(transId || w.bankpayTransId || '').slice(0, 80) });
      if (!ok) return 'already';
      await withLock('bal:' + w.userId, async () => {
        try { await db.collection('users').doc(w.userId).update({ totalWithdrawn: FieldValue.increment(w.net) }); }
        catch (e) { console.error(`MONEY-SAFETY: totalWithdrawn increment failed AFTER withdrawal ${witId} was paid by BankPay -- user ${w.userId} is missing +${w.net}.`, e.message); }
      });
      await finalizeWithdrawalTransactionRecord(witId, 'processed');
      return 'paid';
    }
    const { declined, refunded } = await declineWithdrawalAndRefund(ref, w.userId, stripHtml(String(why || 'The payout was not completed')).slice(0, 200), ['sending']);   // a system decision (BankPay's answer), so no staff member is credited with declining it
    if (!declined) return 'already';
    await finalizeWithdrawalTransactionRecord(witId, 'declined', refunded);
    return 'refused';
  });
}
// Writes down what BankPay answered the last time it was asked about a payout, so the admin SEES why a row is still "Sending" (processing at BankPay, or no answer).
async function bankpayNoteCheck(ref, q) {
  try { await ref.update({ bankpayCheckedAt: Date.now(), bankpayStateText: q.ok ? (q.state === 'wait' ? 'WAIT PAY (BankPay is still processing it)' : String(q.state_text || q.state)) : ('no answer from BankPay: ' + (q.raw || 'empty')) }); } catch (_) {}
  if (!q.ok) console.warn('BankPay payout query gave no usable answer: ' + (q.raw || 'empty'));
}
// The BankPay payout itself, shared by the Approve button and by automatic withdrawals. `req` is the admin's request, or a small stand-in made by the automatic sender.
async function bankpaySendCore(witId, req) {
  if (!witId) return { code: 400, body: { status: 'error', message: 'withdrawalId required' } };
  if (_withdrawInFlight.has(witId) || _bankpayPayoutBusy.has(witId)) return { code: 409, body: { status: 'error', message: 'This withdrawal is being handled right now. Check the list in a moment.' } };
  _bankpayPayoutBusy.add(witId);
  _withdrawInFlight.add(witId);   // the same single-writer set Reject and Paid by hand use: a Reject cannot refund a payout that is being sent
  try {
    const sett = await getSettings(), cfg = bankpayCfg(sett);
    if (!cfg || !bankpayPayoutOn(sett)) return { code: 400, body: { status: 'error', message: 'Withdrawals through BankPay are switched off. Turn them on in Payment first.' } };
    const ref = db.collection('withdrawals').doc(witId), snap = await ref.get();
    if (!snap.exists) return { code: 404, body: { status: 'error', message: 'Withdrawal not found' } };
    const w = snap.data();
    if (w.status !== 'pending') return { code: 400, body: { status: 'error', message: `Cannot send, the status is '${w.status}'` } };
    const amount = Number(w.payLocalNet != null ? w.payLocalNet : w.net) || 0;
    const digits = String(w.phone || '').replace(/\D/g, '');
    if (!(amount > 0) || !digits) return { code: 400, body: { status: 'error', message: 'This withdrawal has no amount or account number.' } };
    if (!Number.isInteger(amount)) return { code: 400, body: { status: 'error', message: 'BankPay pays whole amounts only, and this one is ' + amount + '. Use Paid by hand.' } };
    // Cameroon: BankPay pays MTN and Orange wallets only (bankname MTN / ORANGE, bankno CM0001 / CM0002, cardnumber = 0 + the number).
    const rec = bankpay.cmRecipient(w.network, w.phone, sett.bankpayPayoutZero !== false);
    if (!rec) return { code: 400, body: { status: 'error', message: 'BankPay can only pay an MTN Money or Orange Money number (nine digits starting with 6). This withdrawal is to "' + String(w.network || '') + ' ' + String(w.phone || '') + '". Use Paid by hand.' } };
    // Not enough money at BankPay: say so now instead of letting BankPay refuse it (if the balance cannot be read, go ahead: BankPay will answer for itself).
    { const bal = await bankpayBalance(true); if (bal.ok && bal.balance < amount) return { code: 400, body: { status: 'error', message: `The BankPay balance is ${bal.currency} ${bal.balance}, less than the ${amount} to send. Top up BankPay first.` } }; }
    // An earlier press may have reached BankPay even though the row came back to Pending. Ask BankPay about the old order first: if it knows it, adopt it instead of paying twice.
    if (w.bankpayOrderId) {
      const prev = await bankpay.queryPayout(cfg, w.bankpayOrderId);
      if (bankpayNoAnswer(prev)) return { code: 409, body: { status: 'error', message: 'This withdrawal was sent to BankPay before, and BankPay did not answer about it. Press Check status in a minute. Not sending it again.' } };
      if (prev.ok && prev.state !== 'refused') {
        const adopted = await ref.updateIf({ status: 'pending' }, { status: 'sending', payoutMethod: 'bankpay', bankpayStateText: prev.state_text || '', bankpayCheckedAt: Date.now(), bankpayNote: 'Found the earlier BankPay order: not sent again.' });
        if (adopted) { logAdminAction(req, 'withdrawal_bankpay_readopted', { withdrawalId: witId, orderId: w.bankpayOrderId, state: prev.state_text }); }
        if (prev.state === 'paid') { await bankpayPayoutSettle(witId, 'paid', 'BankPay confirmed', Number(prev.amount) || 0, ''); return { code: 200, body: { status: 'success', message: 'BankPay had already paid this one. It is now Processed.' } }; }
        return { code: 200, body: { status: 'success', message: 'BankPay already has this payout (' + (prev.state_text || 'processing') + '). It was not sent again. It turns Processed when BankPay confirms.' } };
      }
      // BankPay refused the earlier order: a new order is safe.
    }
    const orderId = 'PW' + Date.now() + crypto.randomBytes(3).toString('hex');
    const claimed = await ref.updateIf({ status: 'pending' }, { status: 'sending', payoutMethod: 'bankpay', bankpayOrderId: orderId, bankpaySentBy: req.adminUser?.username || 'owner', bankpaySentAt: FieldValue.serverTimestamp(), bankpayNote: '' });
    if (!claimed) return { code: 409, body: { status: 'error', message: 'Another admin just acted on this withdrawal. Refresh the list.' } };
    const answer = await bankpay.createPayout(cfg, {
      orderId, bankcode: String(sett.bankpayPayoutBankcode || cfg.bankcode), notifyUrl: publicApiBase(req) + '/bankpay/payout-notify', amount,
      mobile: rec.mobile, email: String(sett.bankpayPayoutEmail || 'payout@example.com'), bankname: rec.bankname, bankno: rec.bankno, cardnumber: rec.cardnumber, accountname: String(w.holder || ''),
    });
    if (answer.ok && !answer.accepted) {
      // BankPay said no. Confirm with BankPay that it really has no such order (or refused it) before putting the row back, so a created order is never forgotten.
      const chk = await bankpay.queryPayout(cfg, orderId);
      if (chk.ok && chk.state !== 'refused') {
        await ref.update({ bankpayStateText: chk.state_text || '', bankpayCheckedAt: Date.now(), bankpayNote: 'BankPay answered "' + answer.message + '" but it has the order (' + (chk.state_text || 'processing') + ').' });
        logAdminAction(req, 'withdrawal_bankpay_sent', { withdrawalId: witId, amount, dest: w.phone, userId: w.userId });
        return { code: 200, body: { status: 'success', message: 'BankPay has the payout (' + (chk.state_text || 'processing') + '). It turns Processed when BankPay confirms.' } };
      }
      if (bankpayNoAnswer(chk)) {
        await ref.update({ bankpayNote: 'BankPay said "' + answer.message + '" but could not confirm. Press Check status before sending again.' });
        return { code: 409, body: { status: 'error', message: 'BankPay said "' + answer.message + '" but did not confirm it. Press Check status in a minute. Not sending it again.' } };
      }
      await ref.updateIf({ status: 'sending', bankpayOrderId: orderId }, { status: 'pending', payoutMethod: '', bankpayPrevOrderId: orderId, bankpayOrderId: '', bankpayNote: 'BankPay refused: ' + answer.message });
      logAdminAction(req, 'withdrawal_bankpay_refused', { withdrawalId: witId, why: answer.message });
      return { code: 400, body: { status: 'error', message: 'BankPay did not accept it: ' + answer.message } };
    }
    if (answer.ok && answer.accepted) {
      await ref.update({ bankpayTransId: answer.transId, bankpayState: answer.state, bankpayStateText: answer.state, bankpayCheckedAt: Date.now() });
      logAdminAction(req, 'withdrawal_bankpay_sent', { withdrawalId: witId, amount, dest: w.phone, userId: w.userId });
      return { code: 200, body: { status: 'success', message: 'Approved and sent to BankPay. It is now in Processing and turns Processed when BankPay confirms it.' } };
    }
    await ref.update({ bankpayNote: 'BankPay did not answer. Press Check status to see whether it was taken.' });
    logAdminAction(req, 'withdrawal_bankpay_unknown', { withdrawalId: witId });
    return { code: 200, body: { status: 'success', message: 'BankPay did not answer. Press Check status in a minute: do not send it again.' } };
  } catch (e) { console.error('bankpay payout:', e.message); return { code: 500, body: { status: 'error', message: 'Could not send the payout' } }; }
  finally { _bankpayPayoutBusy.delete(witId); _withdrawInFlight.delete(witId); }
}
app.post('/admin/withdraw/bankpay', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const r = await bankpaySendCore(String(req.body.withdrawalId || ''), req);
  res.status(r.code).json(r.body);
});
// ═══════════════════════════════════════════
// MARZPAY (the UGANDA copy of Snack; see marzpay.js and CLAUDE.md "Snack Uganda"). Only used when SNACK_REGION=ug (gateway 'marzpay'); a Cameroon server never calls it.
// RECHARGE: Pay sends an approval request to the member's phone (collect-money); they enter their PIN. The row is a pendingDeposits doc with method 'marzpay' and our own UUID
// (marzReference). It is credited ONLY after MarzPay's own API says that transaction completed: the member's status poll, the notice MarzPay sends us and the 30-second sweep all
// ask the API and never trust the notice body, and all credit through creditDeposit (single-writer lock, credit-once). WITHDRAWAL: Approve (or the automatic sender) claims the row
// pending -> sending, then send-money; it turns Processed when MarzPay's API says completed, or is declined + refunded when the API says failed. A payout MarzPay never answered
// stays 'sending' for a person (Check status / Release): it is never sent a second time by itself.
// ═══════════════════════════════════════════
const marzpayLib = require('./marzpay.js');
const marz = marzpayLib();
const pjLib = require('./pesajet.js');
const pj = pjLib();
const MARZ_REGION = DEFAULT_REGION.gateway === 'marzpay';
// The Uganda copy takes mobile money through MarzPay OR PesaJet; the owner picks (Admin > Payment) which one takes NEW recharges and which one sends NEW payouts. Both use the very same
// code below (pesajet.js has marzpay.js's shape). A row remembers the gateway that made it (recharge.gateway, withdrawal.payGateway; none = MarzPay, the first one), so a payment is always
// asked about at the gateway that holds it, whatever is chosen now, and a switch never strands money.
const depGw = sett => (sett && sett.ugDepositGateway === 'pesajet') ? 'pesajet' : 'marzpay';
const payGw = sett => (sett && sett.ugPayoutGateway === 'pesajet') ? 'pesajet' : 'marzpay';
const rowGw = r => (r && (r.gateway === 'pesajet' || r.payGateway === 'pesajet')) ? 'pesajet' : 'marzpay';
const gwApi = g => g === 'pesajet' ? pj : marz;
const gwLib = g => g === 'pesajet' ? pjLib : marzpayLib;
const gwName = g => g === 'pesajet' ? 'PesaJet' : 'MarzPay';
const marzOn = sett => MARZ_REGION && !!sett && sett.marzpayEnabled !== false && gwApi(depGw(sett)).configured();
const marzPayoutOn = sett => MARZ_REGION && !!sett && sett.marzpayPayoutEnabled === true && gwApi(payGw(sett)).configured();
const MARZ_ORDER_MS = 15 * 60 * 1000;
const _marzOrderDebounce = new Map(), _marzPayoutBusy = new Set(), _marzQueryAt = new Map();
const marzNow = () => Date.now();
async function marzLog(kind, req, result, extra) { return bankpayLog('marz-' + kind, req, result, extra); }
// The deposit doc for a notice: by our UUID (reference), or by MarzPay's provider_reference.
function marzCallbackFields(body) {
  const b = body && typeof body === 'object' ? body : {};
  const tx = (b.data && b.data.transaction) || b.transaction || b.data || {};
  const reference = String(b.reference || tx.reference || (b.data && b.data.reference) || '');
  const providerRef = String(tx.provider_reference || b.provider_reference || '');
  const uuid = String(tx.uuid || (b.data && b.data.uuid) || '');
  let st = String(tx.status || (b.data && b.data.status) || b.status || '').toLowerCase();
  if (!st) { const e = String(b.event_type || ''); if (/\.completed$|^success$/.test(e)) st = 'completed'; else if (/\.(failed|cancelled|canceled)$|^failure$/.test(e)) st = 'failed'; }
  return { reference, providerRef, uuid, status: st };
}
async function marzFindDeposit(fields) {
  for (const r of [fields.reference, fields.providerRef]) {
    if (!r) continue;
    const q = await db.collection('pendingDeposits').where('marzReference', '==', r).limit(1).get();
    if (!q.empty) return q.docs[0];
  }
  return null;
}
// Credit (once) when MarzPay's API itself says the collection completed; the amount asked is what is booked, and a different amount reported by MarzPay is held for a person.
async function marzSettleDeposit(depId, tx, source) {
  return withLock('marz:' + depId, async () => {
    const ref = db.collection('pendingDeposits').doc(depId), snap = await ref.get();
    if (!snap.exists || snap.data().method !== 'marzpay') return false;
    const d = snap.data(), NM = gwName(rowGw(d));
    if (depositFullyCredited(d)) return true;
    if (!marzpayLib.SUCCESS.has(String(tx && tx.status || ''))) return false;
    // The answer must be about THIS order: the gateway's reference (when it gives one) has to be the one we sent for it.
    if (tx.reference && d.marzReference && String(tx.reference) !== String(d.marzReference)) {
      console.error(`MONEY-SAFETY: ${NM} answered recharge ${depId} with another order's reference -- left for a person.`);
      await ref.update({ marzNote: '' + NM + ' answered with a different order reference. Check ' + NM + ' before crediting.' }).catch(() => {});
      return false;
    }
    // ...and it must SAY how much was paid, exactly what was asked: no figure from the gateway means nothing is credited here (a person checks it).
    if (!(Number(tx.amount) > 0)) {
      console.error(`MONEY-SAFETY: ${NM} said recharge ${depId} is paid but gave no amount -- left for a person.`);
      await ref.update({ marzNote: '' + NM + ' says paid but did not state the amount. Check ' + NM + ' before crediting.' }).catch(() => {});
      return false;
    }
    if (tx.amount > 0 && Math.abs(tx.amount - Number(d.amount)) > 0.01) {
      console.error(`MONEY-SAFETY: ${NM} says recharge ${depId} paid ${tx.amount} but ${d.amount} was asked -- left for a person.`);
      await ref.update({ marzNote: '' + NM + ' reports a different amount (' + tx.amount + ' instead of ' + d.amount + '). Check ' + NM + ' before crediting.' }).catch(() => {});
      return false;
    }
    await ref.update({ paidVia: source, marzNote: '', ...(tx.uuid && !d.marzTxUuid ? { marzTxUuid: tx.uuid } : {}) }).catch(() => {});
    return creditDeposit(await ref.get(), 'marzpay-' + source);
  });
}
// Ask MarzPay about one recharge and act on its answer. Returns the member-facing state: 'matched' | 'failed' | 'pending'.
async function marzCheckDeposit(depId, source, opts) {
  const ref = db.collection('pendingDeposits').doc(depId), snap = await ref.get();
  if (!snap.exists || snap.data().method !== 'marzpay') return { state: 'missing' };
  const d = snap.data();
  if (depositFullyCredited(d)) return { state: 'matched', amount: Number(d.amount) || 0 };
  // A row failed by the sweep (nobody answered in time) may still be paid late: ask once more. A row failed for a real refusal stays failed.
  const lateOk = d.status === 'failed' && d.failedBySweep === true;
  if (d.status !== 'pending' && !lateOk) return { state: d.status === 'failed' ? 'failed' : 'pending', message: d.failureReason || '' };
  if (!d.marzTxUuid) return { state: d.status === 'failed' ? 'failed' : 'pending', message: d.failureReason || '' };
  const gw = rowGw(d), lib = gwLib(gw), tx = await gwApi(gw).getCollect(d.marzTxUuid, opts);
  const upd = { marzCheckedAt: marzNow(), marzStateText: tx.status ? String(tx.status) : 'no answer from ' + gwName(gw) };
  await ref.update(upd).catch(() => {});
  if (marzpayLib.SUCCESS.has(tx.status)) { const ok = await marzSettleDeposit(depId, tx, source || 'check'); return ok ? { state: 'matched', amount: Number(d.amount) || 0 } : { state: 'pending' }; }
  if (marzpayLib.FAILED.has(tx.status) && d.status === 'pending') {
    await bankpayFail(ref, lib.userMsg(gw === 'pesajet' ? {} : { message: tx.message }, lib.FAILED_MSG), { marzState: tx.status });   // PesaJet's own failure words are never shown raw
    return { state: 'failed', message: lib.FAILED_MSG };
  }
  return { state: lateOk ? 'failed' : 'pending' };
}
// A member cannot make the gateway prompt phones over and over (each order sends a payment request to a phone): at most 6 new orders per member and 4 per phone number in 15 minutes.
const _marzOrderLog = new Map();
function marzOrderBurst(key, limit, windowMs) {
  const now = Date.now(), a = (_marzOrderLog.get(key) || []).filter(t => now - t < windowMs);
  if (a.length >= limit) { _marzOrderLog.set(key, a); return true; }
  a.push(now); _marzOrderLog.set(key, a);
  if (_marzOrderLog.size > 20000) for (const [k, v] of _marzOrderLog) if (!v.length || now - v[v.length - 1] > windowMs) _marzOrderLog.delete(k);
  return false;
}
app.post('/deposit/marzpay/order', async (req, res) => {
  const userId = await verifyAuthFresh(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  if (!MARZ_REGION) return res.status(400).json({ status: 'error', message: 'Recharges are not available right now.' });
  const amt = paymentAmount(req.body.amount);
  if (isNaN(amt) || amt <= 0) return res.status(400).json({ status: 'error', message: 'Invalid amount' });
  if (!Number.isInteger(amt)) return res.status(400).json({ status: 'error', message: 'Enter a whole amount.' });
  if (amt > MAX_MONEY_AMOUNT) return res.status(400).json({ status: 'error', message: `Amount is too large (max ${fmtMoney(MAX_MONEY_AMOUNT)}).` });
  try {
    const [uSnap, sett] = await Promise.all([db.collection('users').doc(userId).get(), getSettings()]);
    if (!marzOn(sett)) return res.status(400).json({ status: 'error', message: 'Recharges are not available right now.' });
    const gwn = depGw(sett), api = gwApi(gwn), lib = gwLib(gwn);
    if (!uSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    if (uSnap.data().status === 'banned') return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    if (_userBeingDeleted.has(userId)) return res.status(400).json({ status: 'error', message: 'This account is currently being processed. Try again shortly.' });
    if (uSnap.data().registrationDone === false) return res.status(403).json({ status: 'error', code: 'REGISTRATION_REQUIRED', message: 'Finish signing up before topping up.' });
    if (amt < sett.minDeposit) return res.status(400).json({ status: 'error', message: `Minimum amount is ${fmtMoney(sett.minDeposit)}` });
    // The number to pay from: the one typed on the Recharge page, else the member's own account number.
    const typed = String(req.body.phone == null ? '' : req.body.phone).trim();
    const phone = lib.e164(typed || uSnap.data().phone);
    if (!phone) return res.status(400).json({ status: 'error', message: 'Enter a valid MTN or Airtel number (9 digits starting with 7).' });
    const chosenNet = /^airtel/i.test(String(req.body.network || '')) ? 'Airtel' : /^mtn/i.test(String(req.body.network || '')) ? 'MTN' : '';
    const payNet = netOfPhone(phone, chosenNet);   // the number decides (the payment pages show the right instructions); the member's choice only settles a number on both networks
    // One request prompt at a time: a second tap on Pay while a fresh prompt is live shows the SAME prompt instead of sending another one to the phone.
    const open = await db.collection('pendingDeposits').where('userId', '==', userId).where('status', '==', 'pending').get();
    const live = (open.docs || []).map(x => ({ id: x.id, ...x.data() })).filter(x => x.method === 'marzpay' && marzNow() - (tsMillis(x.createdAt) || 0) < 90 * 1000 && Number(x.amount) === amt && x.marzPhone === phone)[0];
    if (live) return res.json({ status: 'success', depositId: live.id, reference: live.ref, amount: amt, phone: '0' + phone.slice(4), network: payNet, expiresAt: tsMillis(live.expiresAt) || marzNow() + MARZ_ORDER_MS, serverNow: marzNow(), reused: true });
    const last = _marzOrderDebounce.get(userId) || 0;
    if (marzNow() - last < 3000) return res.status(429).json({ status: 'error', message: 'Please wait a moment.' });
    if (marzOrderBurst('u:' + userId, 6, 15 * 60 * 1000) || marzOrderBurst('p:' + phone, 4, 15 * 60 * 1000)) return res.status(429).json({ status: 'error', message: 'Too many recharge attempts. Please wait a few minutes and try again.' });
    _marzOrderDebounce.set(userId, marzNow());
    if (_marzOrderDebounce.size > 20000) for (const [k, t] of _marzOrderDebounce) if (marzNow() - t > 60000) _marzOrderDebounce.delete(k);
    const ref = await uniqueRef(await mobileMoneyRefPrefix());
    const marzReference = crypto.randomUUID(), { date, time } = nowStr(), now = marzNow();
    const depRef = db.collection('pendingDeposits').doc();
    await depRef.set({
      userId, method: 'marzpay', provider: 'marzpay', gateway: gwn, amount: amt, ref, status: 'pending', marzReference, marzPhone: phone, phone: '0' + phone.slice(4), payNetwork: payNet,
      commissionBasis: 'deposit', commissionPending: true, commissionPaidLevels: [], regionKey: currentRegionKey(), date, time,
      expiresAt: new Date(now + MARZ_ORDER_MS), createdAt: FieldValue.serverTimestamp(),
    });
    noteDepositNumber(userId, phone);   // the number paid from: two accounts paying from one number are one person
    await bankpayLedgerPending(depRef.id, userId, amt, ref);
    // Answer the member first (their screen is waiting), then ask MarzPay; the first status poll is seconds away.
    res.json({ status: 'success', depositId: depRef.id, reference: ref, amount: amt, phone: '0' + phone.slice(4), network: payNet, expiresAt: now + MARZ_ORDER_MS, serverNow: now });
    let mp;
    try { mp = await api.collect({ amount: amt, phone, reference: marzReference, description: 'Wallet recharge', callbackUrl: publicApiBase(req) + '/marzpay/notify' }); }
    catch (netErr) { console.error(gwName(gwn) + ' collect network error (ref ' + ref + '):', netErr.message); return; }   // it may be live on the phone: the sweep settles it
    if (mp.status !== 'success' && mp.status !== 'sandbox') {
      console.error(gwName(gwn) + ' collect refused (ref ' + ref + '):', JSON.stringify(mp).slice(0, 300));
      if (!mp.providerDown) await bankpayFail(depRef, lib.userMsg(mp, 'Could not start the payment'), { marzState: 'refused' });
      return;
    }
    const tx = (mp.data && (mp.data.transaction || mp.data)) || {};
    await depRef.update({ marzTxUuid: String(tx.uuid || ''), marzStateText: 'prompt sent' }).catch(() => {});
  } catch (e) { console.error('marzpay order:', e.message); if (!res.headersSent) res.status(500).json({ status: 'error', message: 'Could not start recharge' }); }
});
app.post('/deposit/marzpay/status', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const id = String((req.body || {}).depositId || '');
    const snap = id ? await db.collection('pendingDeposits').doc(id).get() : null;
    if (!snap || !snap.exists || snap.data().userId !== userId) return res.status(404).json({ status: 'error', message: 'Not found' });
    const d = snap.data();
    if (d.method !== 'marzpay') return res.status(400).json({ status: 'error', message: 'Not a mobile-money recharge' });
    const r = await marzCheckDeposit(id, 'status', { fast: true });
    const expired = r.state === 'pending' && (tsMillis(d.expiresAt) || 0) && marzNow() > tsMillis(d.expiresAt) + 5 * 60 * 1000;
    res.json({ status: 'success', state: expired ? 'expired' : r.state, amountPaid: r.amount || 0, message: r.state === 'failed' ? (d.failureReason || marzpayLib.FAILED_MSG) : '' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not check the payment' }); }
});
// MarzPay calls this when a recharge completes or fails. The body is NOT trusted: the deposit is found by its UUID and MarzPay's API is asked what really happened.
const gatewayCallbackLimiter = rateLimit({ windowMs: 60 * 1000, max: 240, standardHeaders: false, legacyHeaders: false, message: { status: 'error', message: 'Too many requests.' } });
app.post('/marzpay/notify', gatewayCallbackLimiter, async (req, res) => {
  res.status(200).json({ status: 'ok' });
  const f = marzCallbackFields(req.body);
  let result = 'ignored';
  try {
    const doc = await marzFindDeposit(f);
    if (!doc) { result = 'no such recharge'; return; }
    const d = doc.data();
    if (!marzpayLib.SUCCESS.has(f.status) && !marzpayLib.FAILED.has(f.status)) { result = 'not final: ' + (f.status || 'no status'); return; }
    // A notice may carry the transaction's uuid before our own collect call has recorded it; it is adopted only if MarzPay's API says that uuid belongs to THIS reference.
    if (!d.marzTxUuid && f.uuid) {
      const cand = await marz.getCollect(f.uuid);
      if (cand.reference && cand.reference === d.marzReference) await doc.ref.update({ marzTxUuid: f.uuid }).catch(() => {});
    }
    const r = await marzCheckDeposit(doc.id, 'callback');
    result = r.state === 'matched' ? 'credited' : r.state === 'failed' ? 'closed as failed' : 'still waiting (the API did not confirm)';
  } catch (e) { result = 'error: ' + String(e.message).slice(0, 80); console.error('marzpay notify:', e.message); }
  finally { marzLog('deposit-notify', req, result, { order: f.reference.slice(0, 60) }); }
});
// Every open recharge is asked about every 25 seconds (a notice that never arrives costs nothing), and one nobody completed is closed after its 15 minutes (a later "completed" answer
// still credits it: marzCheckDeposit asks failed-by-sweep rows once more for a day).
let _marzReconciling = false;
async function reconcileMarzDeposits() {
  if (_marzReconciling || !MARZ_REGION || !(marz.configured() || pj.configured())) return 0;
  _marzReconciling = true;
  let credited = 0;
  try {
    const snap = await db.collection('pendingDeposits').where('method', '==', 'marzpay').limit(2000).get();
    const now = marzNow(), rows = [];
    for (const d of snap.docs) {
      const x = d.data(), age = now - (tsMillis(x.createdAt) || now);
      if (depositFullyCredited(x)) continue;
      if ((x.status === 'pending' && age < 6 * 3600 * 1000) || (x.status === 'failed' && x.failedBySweep === true && age < 24 * 3600 * 1000)) rows.push(d);
    }
    for (const d of rows.slice(0, 100)) {
      if (marzNow() - (_marzQueryAt.get(d.id) || 0) < 25 * 1000) continue;
      _marzQueryAt.set(d.id, marzNow());
      const x = d.data(), age = marzNow() - (tsMillis(x.createdAt) || marzNow());
      const r = await marzCheckDeposit(d.id, 'sweep');
      if (r.state === 'matched' && x.status !== 'matched') credited++;
      else if (r.state === 'pending' && x.status === 'pending' && age > MARZ_ORDER_MS) await bankpayFail(d.ref, 'The payment was not completed in time. Please try again.', { failedBySweep: true });
    }
    if (_marzQueryAt.size > 5000) for (const [k, t] of _marzQueryAt) if (marzNow() - t > 3600000) _marzQueryAt.delete(k);
  } catch (e) { console.error('reconcileMarzDeposits:', e.message); }
  finally { _marzReconciling = false; }
  return credited;
}
// ── MarzPay payouts ──
async function marzPayoutSettle(witId, outcome, why) {
  return withLock('marz-payout:' + witId, async () => {
    const ref = db.collection('withdrawals').doc(witId), snap = await ref.get();
    if (!snap.exists) return 'missing';
    const w = snap.data();
    if (w.status !== 'sending' || w.payoutMethod !== 'marzpay') return 'already';
    if (outcome === 'paid') {
      const ok = await ref.updateIf({ status: 'sending' }, { status: 'processed', processedBy: w.marzSentBy || 'owner', processedAt: FieldValue.serverTimestamp(), marzState: 'SUCCESS', marzNote: '' });
      if (!ok) return 'already';
      await withLock('bal:' + w.userId, async () => {
        try { await db.collection('users').doc(w.userId).update({ totalWithdrawn: FieldValue.increment(w.net) }); }
        catch (e) { console.error(`MONEY-SAFETY: totalWithdrawn increment failed AFTER withdrawal ${witId} was paid by MarzPay -- user ${w.userId} is missing +${w.net}.`, e.message); }
      });
      await finalizeWithdrawalTransactionRecord(witId, 'processed');
      return 'paid';
    }
    const { declined, refunded } = await declineWithdrawalAndRefund(ref, w.userId, stripHtml(String(why || 'The payout was not completed')).slice(0, 200), ['sending']);
    if (!declined) return 'already';
    await finalizeWithdrawalTransactionRecord(witId, 'declined', refunded);
    return 'refused';
  });
}
// Asks MarzPay about one payout we sent and settles it. Only an EXPLICIT answer settles: 'completed' pays out, 'failed' refunds; silence leaves the row 'sending'.
async function marzCheckPayout(witId, req) {
  const ref = db.collection('withdrawals').doc(witId), snap = await ref.get();
  if (!snap.exists) return { text: 'Withdrawal not found', outcome: 'missing' };
  const w = snap.data(), gw = rowGw(w), NM = gwName(gw);
  if (w.status !== 'sending' || w.payoutMethod !== 'marzpay') return { text: `Nothing to check: the status is '${w.status}'.`, outcome: 'none' };
  if (!w.marzTxUuid) { await ref.update({ marzCheckedAt: marzNow(), marzStateText: '' + NM + ' never gave us its id for this payout' }).catch(() => {}); return { text: '' + NM + ' did not give its id for this payout, so it cannot be asked. Look at ' + NM + '\'s own dashboard for it, then Release or Reject it.', outcome: 'noid' }; }
  const tx = await gwApi(gw).getSend(w.marzTxUuid);
  await ref.update({ marzCheckedAt: marzNow(), marzStateText: tx.status ? String(tx.status) : 'no answer from ' + NM + '' }).catch(() => {});
  if (marzpayLib.SUCCESS.has(tx.status)) {
    const expected = Number(w.payLocalNet != null ? w.payLocalNet : w.net) || 0;
    if (tx.amount > 0 && Math.abs(tx.amount - expected) > 0.01) { await ref.update({ marzNote: '' + NM + ' reports a different amount (' + tx.amount + ' instead of ' + expected + '). Check ' + NM + ' before doing anything.' }).catch(() => {}); return { text: '' + NM + ' reports a different amount. Left for you to check.', outcome: 'mismatch' }; }
    const r = await marzPayoutSettle(witId, 'paid'); return { text: r === 'paid' ? '' + NM + ' paid it. Marked as processed.' : 'Checked: ' + r, outcome: r };
  }
  if (marzpayLib.FAILED.has(tx.status)) { const r = await marzPayoutSettle(witId, 'refused', tx.message || '' + NM + ' did not complete the payout'); return { text: r === 'refused' ? '' + NM + ' failed it. The member was refunded.' : 'Checked: ' + r, outcome: r }; }
  return { text: tx.status ? '' + NM + ' says it is still ' + tx.status + '. It turns Processed by itself the moment ' + NM + ' finishes.' : '' + NM + ' gave no usable answer. Press Check status again in a minute.', outcome: 'wait' };
}
// The MarzPay payout itself, shared by the Approve button and by automatic withdrawals.
async function marzSendCore(witId, req) {
  if (!witId) return { code: 400, body: { status: 'error', message: 'withdrawalId required' } };
  if (_withdrawInFlight.has(witId) || _marzPayoutBusy.has(witId)) return { code: 409, body: { status: 'error', message: 'This withdrawal is being handled right now. Check the list in a moment.' } };
  _marzPayoutBusy.add(witId); _withdrawInFlight.add(witId);
  try {
    const sett = await getSettings(), gwn = payGw(sett), api = gwApi(gwn), lib = gwLib(gwn), NM = gwName(gwn);
    if (!marzPayoutOn(sett)) return { code: 400, body: { status: 'error', message: 'Withdrawals through ' + NM + ' are switched off. Turn them on in Payment first.' } };
    const ref = db.collection('withdrawals').doc(witId), snap = await ref.get();
    if (!snap.exists) return { code: 404, body: { status: 'error', message: 'Withdrawal not found' } };
    const w = snap.data();
    if (w.status !== 'pending') return { code: 400, body: { status: 'error', message: `Cannot send, the status is '${w.status}'` } };
    const amount = Number(w.payLocalNet != null ? w.payLocalNet : w.net) || 0, phone = lib.e164(w.phone);
    if (!(amount > 0) || !phone) return { code: 400, body: { status: 'error', message: '' + NM + ' can only pay an MTN or Airtel number (nine digits starting with 7). This withdrawal is to "' + String(w.network || '') + ' ' + String(w.phone || '') + '". Use Paid by hand.' } };
    if (!Number.isInteger(amount)) return { code: 400, body: { status: 'error', message: '' + NM + ' pays whole amounts only, and this one is ' + amount + '. Use Paid by hand.' } };
    { const bal = await api.balance(); if (bal.ok && bal.balance < amount) return { code: 400, body: { status: 'error', message: `The ${NM} balance is ${bal.currency} ${bal.balance}, less than the ${amount} to send. Top up ${NM} first.` } }; }
    // An earlier press may have reached MarzPay even though the row came back to Pending: its id is kept, and asked about first, so a payout is never made twice.
    if (w.marzTxUuid) {
      const pgw = rowGw(w), NMP = gwName(pgw), prev = await gwApi(pgw).getSend(w.marzTxUuid);
      if (!prev.status) return { code: 409, body: { status: 'error', message: 'This withdrawal was sent to ' + NMP + ' before, and ' + NMP + ' did not answer about it. Press Check status in a minute. Not sending it again.' } };
      if (!marzpayLib.FAILED.has(prev.status)) {
        const adopted = await ref.updateIf({ status: 'pending' }, { status: 'sending', payoutMethod: 'marzpay', payGateway: pgw, marzStateText: prev.status, marzCheckedAt: marzNow(), marzNote: 'Found the earlier ' + NMP + ' payout: not sent again.' });
        if (adopted) { logAdminAction(req, 'withdrawal_marzpay_readopted', { withdrawalId: witId, state: prev.status }); }
        if (marzpayLib.SUCCESS.has(prev.status)) { await marzPayoutSettle(witId, 'paid'); return { code: 200, body: { status: 'success', message: '' + NMP + ' had already paid this one. It is now Processed.' } }; }
        return { code: 200, body: { status: 'success', message: '' + NMP + ' already has this payout (' + prev.status + '). It was not sent again.' } };
      }
      // MarzPay says the earlier payout failed: a new one is safe.
    }
    const marzReference = crypto.randomUUID();
    const claimed = await ref.updateIf({ status: 'pending' }, { status: 'sending', payoutMethod: 'marzpay', payGateway: gwn, marzReference, marzTxUuid: '', marzSentBy: (req.adminUser && req.adminUser.username) || 'owner', marzSentAt: FieldValue.serverTimestamp(), marzNote: '' });
    if (!claimed) return { code: 409, body: { status: 'error', message: 'Another admin just acted on this withdrawal. Refresh the list.' } };
    let mp;
    try { mp = await api.send({ amount, phone, network: w.network, reference: marzReference, description: 'Withdrawal', callbackUrl: publicApiBase(req) + '/marzpay/payout-notify' }); }
    catch (netErr) { mp = { status: 'error', providerDown: true, message: netErr.message }; }
    if (mp.status === 'success' || mp.status === 'sandbox') {
      const tx = (mp.data && (mp.data.transaction || mp.data)) || {};
      await ref.update({ marzTxUuid: String(tx.uuid || ''), marzStateText: String(tx.status || 'sent'), marzCheckedAt: marzNow() });
      logAdminAction(req, 'withdrawal_marzpay_sent', { withdrawalId: witId, amount, dest: w.phone, userId: w.userId });
      return { code: 200, body: { status: 'success', message: 'Approved and sent to ' + NM + '. It is now in Processing and turns Processed when ' + NM + ' confirms it.' } };
    }
    if (!mp.providerDown) {
      // MarzPay gave a real "no": nothing was sent, the row goes back to Pending.
      await ref.updateIf({ status: 'sending', marzReference }, { status: 'pending', payoutMethod: '', marzReference: '', marzNote: '' + NM + ' refused: ' + String(mp.message || mp.error || 'no reason').slice(0, 160) });
      logAdminAction(req, 'withdrawal_marzpay_refused', { withdrawalId: witId, why: String(mp.message || '').slice(0, 120) });
      return { code: 400, body: { status: 'error', message: '' + NM + ' did not accept it: ' + lib.userMsg(mp, 'refused') } };
    }
    await ref.update({ marzNote: '' + NM + ' did not answer. Press Check status to see whether it was taken.' });
    logAdminAction(req, 'withdrawal_marzpay_unknown', { withdrawalId: witId });
    return { code: 200, body: { status: 'success', message: '' + NM + ' did not answer. Press Check status in a minute: do not send it again.' } };
  } catch (e) { console.error('marzpay payout:', e.message); return { code: 500, body: { status: 'error', message: 'Could not send the payout' } }; }
  finally { _marzPayoutBusy.delete(witId); _withdrawInFlight.delete(witId); }
}
app.post('/admin/withdraw/marzpay', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const r = await marzSendCore(String(req.body.withdrawalId || ''), req);
  res.status(r.code).json(r.body);
});
app.post('/admin/withdraw/marzpay-check', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { const r = await marzCheckPayout(String(req.body.withdrawalId || ''), req); res.json({ status: 'success', outcome: r.outcome, message: r.text }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not check the payout' }); }
});
// Owner only: a payout MarzPay never confirmed taking goes back to waiting so it can be sent again. Do it only after MarzPay's own dashboard shows no such payout.
app.post('/admin/withdraw/marzpay-release', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const witId = String(req.body.withdrawalId || ''), ref = db.collection('withdrawals').doc(witId), snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ status: 'error', message: 'Withdrawal not found' });
    const w = snap.data();
    if (w.status !== 'sending' || w.payoutMethod !== 'marzpay') return res.status(400).json({ status: 'error', message: `Nothing to release: the status is '${w.status}'.` });
    if (w.marzTxUuid) { const NM = gwName(rowGw(w)), tx = await gwApi(rowGw(w)).getSend(w.marzTxUuid); if (!tx.status) return res.status(409).json({ status: 'error', message: NM + ' has this payout but did not answer about it. Press Check status instead.' }); if (!marzpayLib.FAILED.has(tx.status)) return res.status(409).json({ status: 'error', message: 'MarzPay has this payout (' + tx.status + '). Do not release it: press Check status.' }); }
    const ok = await ref.updateIf({ status: 'sending' }, { status: 'pending', payoutMethod: '', marzNote: 'Released by the owner after checking MarzPay.' });
    if (!ok) return res.status(409).json({ status: 'error', message: 'Another admin just acted on it. Refresh the list.' });
    logAdminAction(req, 'withdrawal_marzpay_released', { withdrawalId: witId });
    res.json({ status: 'success', message: 'It is back to Pending. You can approve it again.' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not release it' }); }
});
app.post('/marzpay/payout-notify', async (req, res) => {
  res.status(200).json({ status: 'ok' });
  const f = marzCallbackFields(req.body);
  let result = 'ignored';
  try {
    let q = f.reference ? await db.collection('withdrawals').where('marzReference', '==', f.reference).limit(1).get() : { empty: true };
    if (q.empty && f.providerRef) q = await db.collection('withdrawals').where('marzReference', '==', f.providerRef).limit(1).get();
    if (q.empty) { result = 'no such payout'; return; }
    const doc = q.docs[0], w = doc.data();
    if (w.status !== 'sending' || w.payoutMethod !== 'marzpay') { result = 'already settled'; return; }
    if (!w.marzTxUuid && f.uuid) {
      const cand = await marz.getSend(f.uuid);
      if (cand.reference === w.marzReference || cand.providerReference === w.marzReference) await doc.ref.update({ marzTxUuid: f.uuid }).catch(() => {});
    }
    const r = await marzCheckPayout(doc.id, req);
    result = r.outcome === 'paid' ? 'processed' : r.outcome === 'refused' ? 'declined and refunded' : r.text.slice(0, 80);
  } catch (e) { result = 'error: ' + String(e.message).slice(0, 80); console.error('marzpay payout notify:', e.message); }
  finally { marzLog('payout-notify', req, result, { order: f.reference.slice(0, 60) }); }
});
// PesaJet calls ONE address (set once in its dashboard; deploy/ug-pesajet.sh makes the secret one) for recharges AND payouts. The body is NOT trusted: the signature is only a filter, and the
// transaction is always re-read from PesaJet's API before any money moves (marzCheckDeposit / marzCheckPayout). A notice is delivered more than once as a matter of routine; every step is
// idempotent. 200 is answered first (PesaJet wants it within 30 s). With no PESAJET_WEBHOOK_SECRET saved every notice is refused, and the 25-second sweep settles payments anyway.
function pesajetFields(body) {
  const b = body && typeof body === 'object' ? body : {};
  const tx = (b.data && typeof b.data === 'object' && (b.data.transactionId || b.data.reference || b.data.status)) ? b.data : b;
  let st = String(tx.status || '').toLowerCase();
  if (!st) { const e = String(b.event || ''); if (/completed$/.test(e)) st = 'completed'; else if (/failed$/.test(e)) st = 'failed'; else if (/expired$/.test(e)) st = 'expired'; }
  return { event: String(b.event || ''), reference: String(tx.reference || '').slice(0, 80), uuid: String(tx.transactionId || tx.id || '').slice(0, 80), status: st };
}
app.post('/pesajet/webhook', gatewayCallbackLimiter, async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (!pjLib.verifyWebhook(req.rawBody, body, req.get('x-webhook-signature'), process.env.PESAJET_WEBHOOK_SECRET || '')) {
    marzLog('pesajet-webhook', req, 'refused: bad or missing signature', { order: pesajetFields(body).reference.slice(0, 60) });
    return res.status(401).json({ status: 'error', message: 'Bad signature' });
  }
  res.status(200).json({ status: 'ok' });
  const f = pesajetFields(body);
  let result = 'ignored';
  try {
    if (f.event === 'ping') { result = 'ping'; return; }
    if (!pjLib.SUCCESS.has(f.status) && !pjLib.FAILED.has(f.status)) { result = 'not final: ' + (f.status || 'no status'); return; }
    if (!f.reference) { result = 'no reference'; return; }
    const doc = await marzFindDeposit({ reference: f.reference, providerRef: '' });
    if (doc && doc.data().gateway === 'pesajet') {
      const d = doc.data();
      // The notice may carry PesaJet's id before our own create call recorded it; it is adopted only if PesaJet's API says that id belongs to THIS reference.
      if (!d.marzTxUuid && f.uuid) {
        const cand = await pj.getCollect(f.uuid);
        if (cand.reference && cand.reference === d.marzReference) await doc.ref.update({ marzTxUuid: f.uuid }).catch(() => {});
      }
      const r = await marzCheckDeposit(doc.id, 'callback');
      result = 'recharge: ' + (r.state === 'matched' ? 'credited' : r.state === 'failed' ? 'closed as failed' : 'still waiting (the API did not confirm)');
      return;
    }
    const q = await db.collection('withdrawals').where('marzReference', '==', f.reference).limit(1).get();
    if (q.empty) { result = 'no such recharge or payout'; return; }
    const wdoc = q.docs[0], w = wdoc.data();
    if (rowGw(w) !== 'pesajet' || w.status !== 'sending' || w.payoutMethod !== 'marzpay') { result = 'payout already settled'; return; }
    if (!w.marzTxUuid && f.uuid) {
      const cand = await pj.getSend(f.uuid);
      if (cand.reference && cand.reference === w.marzReference) await wdoc.ref.update({ marzTxUuid: f.uuid }).catch(() => {});
    }
    const r = await marzCheckPayout(wdoc.id, req);
    result = 'payout: ' + (r.outcome === 'paid' ? 'processed' : r.outcome === 'refused' ? 'declined and refunded' : String(r.text || '').slice(0, 60));
  } catch (e) { result = 'error: ' + String(e.message).slice(0, 80); console.error('pesajet webhook:', e.message); }
  finally { marzLog('pesajet-webhook', req, result, { order: f.reference.slice(0, 60) }); }
});
// Payouts MarzPay has taken are asked about every 30 seconds (the notice is only a nudge).
let _marzPayoutReconciling = false;
async function reconcileMarzPayouts() {
  if (_marzPayoutReconciling || !MARZ_REGION || !(marz.configured() || pj.configured())) return;
  _marzPayoutReconciling = true;
  try {
    const snap = await db.collection('withdrawals').where('status', '==', 'sending').limit(300).get();
    for (const d of snap.docs) {
      const w = d.data();
      if (w.payoutMethod !== 'marzpay' || !w.marzTxUuid) continue;
      if (marzNow() - (_marzQueryAt.get('w' + d.id) || 0) < 25 * 1000) continue;
      _marzQueryAt.set('w' + d.id, marzNow());
      await marzCheckPayout(d.id, AUTO_REQ).catch(e => console.error('marz payout sweep:', e.message));
    }
  } catch (e) { console.error('reconcileMarzPayouts:', e.message); }
  finally { _marzPayoutReconciling = false; }
}
// ── Fast PesaJet settling ──
// PesaJet payments are settled by asking PesaJet itself (no webhook is needed). The old 30-second sweep is too slow to be the only thing doing that: a member who
// closes the page would wait up to 30 seconds. This loop looks at every PesaJet recharge and payout still waiting and asks PesaJet about each one every ~2 seconds.
// It uses the same single-writer-locked settle code as the member's own check and the slow sweep, so nothing can be credited or paid twice.
// Kept gentle on PesaJet: at most 16 asks per tick (about 8 a second at the 2-second pace), at most 6 at once, and it backs off when PesaJet is slow.
const PESAJET_FAST_MS = Math.max(1000, Number(process.env.PESAJET_FAST_MS) || 2000), PESAJET_FAST_MAX = 16, PESAJET_FAST_PAR = 6, PESAJET_FAST_AGE_MS = 30 * 60 * 1000;
const _pjFastAt = new Map(); let _pjFastBusy = false, _pjFastPauseUntil = 0;
async function reconcilePesajetFast() {
  if (_pjFastBusy || !MARZ_REGION || !pj.configured() || Date.now() < _pjFastPauseUntil) return 0;
  _pjFastBusy = true; const t0 = Date.now(); let done = 0;
  try {
    const now = marzNow(), jobs = [];
    const [deps, wits] = await Promise.all([
      db.collection('pendingDeposits').where('method', '==', 'marzpay').where('status', '==', 'pending').limit(300).get(),
      db.collection('withdrawals').where('status', '==', 'sending').limit(300).get(),
    ]);
    for (const d of deps.docs) {
      const x = d.data(); if (rowGw(x) !== 'pesajet' || !x.marzTxUuid || depositFullyCredited(x)) continue;
      if (now - (tsMillis(x.createdAt) || now) > PESAJET_FAST_AGE_MS) continue;       // older ones are left to the slow sweep (it also gives up on them after 15 minutes)
      const last = _pjFastAt.get('d' + d.id) || 0; if (now - last >= PESAJET_FAST_MS - 100) jobs.push({ last, run: () => marzCheckDeposit(d.id, 'fast', { fast: true }), key: 'd' + d.id });
    }
    for (const d of wits.docs) {
      const w = d.data(); if (w.payoutMethod !== 'marzpay' || rowGw(w) !== 'pesajet' || !w.marzTxUuid) continue;
      const last = _pjFastAt.get('w' + d.id) || 0; if (now - last >= PESAJET_FAST_MS - 100) jobs.push({ last, run: () => marzCheckPayout(d.id, AUTO_REQ), key: 'w' + d.id });
    }
    jobs.sort((a, b) => a.last - b.last);                                                // the one asked about longest ago goes first, so nobody starves
    const batch = jobs.slice(0, PESAJET_FAST_MAX);
    for (let i = 0; i < batch.length; i += PESAJET_FAST_PAR) {
      await Promise.all(batch.slice(i, i + PESAJET_FAST_PAR).map(j => { _pjFastAt.set(j.key, marzNow()); done++; return Promise.resolve().then(j.run).catch(e => console.error('pesajet fast check:', e.message)); }));
    }
    if (_pjFastAt.size > 5000) for (const [k, t] of _pjFastAt) if (marzNow() - t > 3600000) _pjFastAt.delete(k);
    if (Date.now() - t0 > 5000) _pjFastPauseUntil = Date.now() + 6000;                 // PesaJet is slow right now: ease off for a few seconds
  } catch (e) { console.error('reconcilePesajetFast:', e.message); }
  finally { _pjFastBusy = false; }
  return done;
}
// Admin: status, the MarzPay balance (cached 20 s), the notice addresses.
app.get('/admin/marzpay', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const sett = await getSettings();
    res.json({ status: 'success', region: MARZ_REGION, configured: marz.configured(), enabled: sett.marzpayEnabled !== false, payoutEnabled: sett.marzpayPayoutEnabled === true, payMethodName: String(sett.payMethodName || ''),
      pesajetConfigured: pj.configured(), pesajetWebhookSecret: !!process.env.PESAJET_WEBHOOK_SECRET, depositGateway: depGw(sett), payoutGateway: payGw(sett),
      notifyUrl: publicApiBase(req) + '/marzpay/notify', payoutNotifyUrl: publicApiBase(req) + '/marzpay/payout-notify' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not read MarzPay' }); }
});
let _mzBalCache = { at: 0, v: null };
// PesaJet publishes no balance endpoint (Tap Duel found the same), so the admin shows Snack's OWN record of the money that went through PesaJet, and says so in those words:
// collected (recharges really credited), paid out (withdrawals PesaJet confirmed), what is still waiting each way, and the net. It cannot see PesaJet's fees or anything settled to a bank.
const PESAJET_NOTE = "Snack's own record of money moved through PesaJet. PesaJet publishes no balance endpoint, so this is not the float in your PesaJet account.";
async function pesajetSummary() {
  const [depSnap, witSnap] = await Promise.all([db.collection('pendingDeposits').where('gateway', '==', 'pesajet').limit(200000).get(), db.collection('withdrawals').where('payGateway', '==', 'pesajet').limit(200000).get()]);
  const s = { collected: 0, collectedCount: 0, paidOut: 0, paidOutCount: 0, pendingIn: 0, pendingInCount: 0, pendingOut: 0, pendingOutCount: 0 };
  for (const d of depSnap.docs) { const r = d.data(), amt = Number(r.amount) || 0; if (r.status === 'matched' && !r.needsManualCredit) { s.collected += amt; s.collectedCount++; } else if (r.status === 'pending' || r.status === 'initiating') { s.pendingIn += amt; s.pendingInCount++; } }
  for (const d of witSnap.docs) { const r = d.data(), amt = Number(r.net != null ? r.net : r.amount) || 0; if (r.status === 'processed') { s.paidOut += amt; s.paidOutCount++; } else if (r.status === 'sending') { s.pendingOut += amt; s.pendingOutCount++; } }
  s.net = s.collected - s.paidOut; return s;
}
// The pages a link can open directly, for Admin > Banners > "Page links". The list is pagelinks.js (shared with nginx and the tests); the bot name and the Mini App
// link name let the panel also show the Telegram form of each link on the Uganda copy.
app.post('/admin/page-links', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const s = await getSettings();
    res.json({ status: 'success', pages: require('./pagelinks.js').PAGES, telegramOnly: !!s.telegramOnly && !!String(process.env.TELEGRAM_BOT_TOKEN || '').trim(),
      botUsername: ((await telegramBot.username().catch(() => '')) || _tgMeName || '').replace(/^@/, ''), tgAppName: String(s.tgAppName || '').replace(/[^A-Za-z0-9_]/g, '') });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not read the page list' }); }
});
app.post('/admin/pesajet/summary', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { const s = await pesajetSummary(); res.json({ status: 'success', summary: s, currency: currentRegion().currency, configured: pj.configured(), note: PESAJET_NOTE }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not read the PesaJet summary' }); }
});
app.post('/admin/marzpay/balance', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const pg = payGw(await getSettings());
    if (!gwApi(pg).configured()) return res.json({ status: 'error', message: gwName(pg) + ' is not connected.' });
    if (pg === 'pesajet') { const s = await pesajetSummary(); return res.json({ status: 'success', balance: s.net, currency: currentRegion().currency, own: true, note: PESAJET_NOTE, at: marzNow() }); }
    const force = req.body && req.body.force === true;
    if (!force && _mzBalCache.v && marzNow() - _mzBalCache.at < 20000) return res.json(_mzBalCache.v);
    const b = await marz.balance();
    const v = b.ok ? { status: 'success', balance: b.balance, currency: b.currency, at: marzNow() } : { status: 'error', message: b.message };
    if (b.ok) _mzBalCache = { at: marzNow(), v };
    res.json(v);
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not read the MarzPay balance' }); }
});
app.post('/admin/deposit/marzpay-check', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const id = String((req.body || {}).depositId || ''); if (!id) return res.status(400).json({ status: 'error', message: 'depositId required' });
  try {
    const r = await marzCheckDeposit(id, 'admin-check');
    const dsnap = await db.collection('pendingDeposits').doc(id).get(), NM = gwName(rowGw(dsnap.exists ? dsnap.data() : null));
    logAdminAction(req, 'deposit_marzpay_checked', { depositId: id, state: r.state });
    res.json({ status: 'success', outcome: r.state, message: r.state === 'matched' ? NM + ' says it is paid. The member\'s wallet is credited.' : r.state === 'failed' ? NM + ' says it was not completed.' : r.state === 'missing' ? 'This is not a mobile-money recharge.' : NM + ' does not say it is paid yet.' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not check it right now' }); }
});
// AUTOMATIC WITHDRAWALS (ported from Tap Duel). While the owner's switch is ON and withdrawals go through BankPay, every still-pending withdrawal is sent by the server after its OWN
// random wait. The wait is picked once per withdrawal and written on it (autoSendAt), so a restart does not change it and several requests do not leave together. It uses the very same
// bankpaySendCore as the Approve button, so it is exactly as safe: the row is claimed first (pending -> sending), BankPay is asked about an earlier order before a new one is made, and
// a payout that BankPay never answered stays 'sending' for the status sweep instead of being sent twice. In "Paid by hand" mode nothing is sent (nothing real would have moved).
// A wait chosen before the switch was last turned on (autoSendAt < autoApproveEnabledAt) is thrown away and picked again. Requests are never held back: they are pending at once.
let _autoTickRunning = false;
function autoApproveDelayMs(sett) {
  const lo = Math.max(0, Number(sett.autoApproveMinSec) || 0), hi = Math.max(lo, Number(sett.autoApproveMaxSec) || 0);
  return Math.round((lo + Math.random() * (hi - lo)) * 1000);
}
const AUTO_REQ = { adminUser: { username: 'auto-approve', role: 'owner' }, ip: 'auto', body: {}, protocol: 'http', get: () => '' };
async function autoApproveWithdrawalsTick() {
  if (_autoTickRunning) return;
  _autoTickRunning = true;
  try {
    const sett = await getSettings();
    if (!sett.autoApproveWithdrawalsEnabled || !(bankpayPayoutOn(sett) || marzPayoutOn(sett))) return;
    const cap = Number(sett.autoApproveMaxAmount) || 0, since = Number(sett.autoApproveEnabledAt) || 0;
    let eligible = db.collection('withdrawals').where('status', '==', 'pending').where('autoHold', '!=', true);   // held rows must not fill the window
    if (cap > 0) eligible = eligible.where('amount', '<=', cap);
    const snap = await eligible.orderBy('createdAt', 'asc').limit(200).get();
    const now = Date.now();
    for (const doc of snap.docs) {
      const wit = doc.data();
      if (cap > 0 && wit.amount > cap) continue;   // above the safety cap: left for a person
      if (wit.autoHold) continue;                  // five failed automatic attempts: left for a person (Approve / Reject)
      let due = Number(wit.autoSendAt) || 0;
      if (!due || due < since) {
        due = now + autoApproveDelayMs(sett);
        await db.collection('withdrawals').doc(doc.id).update({ autoSendAt: due }).catch(e => console.error('Auto-send time not saved:', e.message));
      }
      if (due > now) continue;
      const out = await (marzPayoutOn(sett) ? marzSendCore : bankpaySendCore)(doc.id, AUTO_REQ).catch(e => { console.error('Auto-send error:', e.message); return { code: 500 }; });
      if (out && out.code >= 400) {
        // BankPay refused it or could not be reached: do not ask again every second. Wait longer each time, and after 5 tries leave it for a person.
        const tries = (Number(wit.autoAttempts) || 0) + 1;
        console.error(`Auto-send of withdrawal ${doc.id} failed (try ${tries}): ${(out.body && out.body.message) || out.code}`);
        await db.collection('withdrawals').doc(doc.id).update(tries >= 5 ? { autoAttempts: tries, autoHold: true } : { autoAttempts: tries, autoSendAt: Date.now() + 60000 * tries }).catch(() => {});
      }
    }
  } catch (e) { console.error('Auto-send tick error:', e.message); }
  finally { _autoTickRunning = false; }
}
app.post('/admin/withdraw/bankpay-check', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const witId = String(req.body.withdrawalId || ''), cfg = bankpayCfg(await getSettings());
    if (!cfg) return res.status(400).json({ status: 'error', message: 'BankPay is not connected.' });
    const snap = await db.collection('withdrawals').doc(witId).get();
    if (!snap.exists) return res.status(404).json({ status: 'error', message: 'Withdrawal not found' });
    const w = snap.data();
    if (w.status !== 'sending' || w.payoutMethod !== 'bankpay') return res.json({ status: 'success', message: `Nothing to check: the status is '${w.status}'.` });
    const q = await bankpay.queryPayout(cfg, w.bankpayOrderId);
    await bankpayNoteCheck(db.collection('withdrawals').doc(witId), q);
    if (!q.ok) return res.json({ status: 'success', message: 'BankPay gave no usable answer for this order: ' + (q.raw || 'empty') });
    if (q.state === 'paid') { const r = await bankpayPayoutSettle(witId, 'paid', '', q.amount || undefined); return res.json({ status: 'success', message: r === 'paid' ? 'BankPay paid it. Marked as processed.' : 'Checked: ' + r }); }
    if (q.state === 'refused') { const r = await bankpayPayoutSettle(witId, 'refused', q.message || 'BankPay rejected the payout'); return res.json({ status: 'success', message: r === 'refused' ? 'BankPay rejected it. The member was refunded.' : 'Checked: ' + r }); }
    res.json({ status: 'success', message: 'BankPay says it is still processing (' + (q.state_text || 'WAIT PAY') + '). It turns Processed by itself the moment BankPay finishes.' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not check the payout' }); }
});
// Owner only: a payout BankPay never confirmed taking (no answer at all) goes back to waiting so it can be sent again. Do it only after BankPay's own merchant page shows no such order.
app.post('/admin/withdraw/bankpay-release', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const witId = String(req.body.withdrawalId || ''), ref = db.collection('withdrawals').doc(witId), snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ status: 'error', message: 'Withdrawal not found' });
    const w = snap.data();
    if (w.status !== 'sending' || w.payoutMethod !== 'bankpay') return res.status(400).json({ status: 'error', message: `Cannot release, the status is '${w.status}'` });
    if (w.bankpayTransId) return res.status(400).json({ status: 'error', message: 'BankPay already took this payout, so it cannot be released. Use Check status.' });
    const cfg = bankpayCfg(await getSettings());
    if (cfg) { const q = await bankpay.queryPayout(cfg, w.bankpayOrderId); if (q.ok) return res.status(400).json({ status: 'error', message: 'BankPay knows this order, so it cannot be released. Use Check status.' }); }
    const ok = await ref.updateIf({ status: 'sending', bankpayOrderId: w.bankpayOrderId }, { status: 'pending', payoutMethod: '', bankpayPrevOrderId: w.bankpayOrderId, bankpayOrderId: '', bankpayNote: 'Released back to waiting by the owner.' });
    if (!ok) return res.status(409).json({ status: 'error', message: 'The status changed. Refresh the list.' });
    logAdminAction(req, 'withdrawal_bankpay_released', { withdrawalId: witId });
    res.json({ status: 'success', message: 'Back to Pending.' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not release it' }); }
});
app.post('/bankpay/payout-notify', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const cfg = bankpayCfg(await getSettings()), b = req.body || {};
    if (!cfg) { bankpayLog('payout-notify', req, 'refused: BankPay is not connected on this server'); return res.status(400).type('text/plain').send('FAIL'); }
    if (!bankpay.verifyPayoutNotify(b, cfg.key)) { bankpayLog('payout-notify', req, 'refused: bad signature (the key, or the fields BankPay sent, do not match the document)'); return res.status(400).type('text/plain').send('FAIL'); }
    if (String(b.memberid) !== cfg.memberId) { bankpayLog('payout-notify', req, 'refused: wrong merchant id ' + String(b.memberid).slice(0, 20)); return res.status(400).type('text/plain').send('FAIL'); }
    const snap = await db.collection('withdrawals').where('bankpayOrderId', '==', String(b.orderid || '')).limit(1).get();
    const doc = snap.docs && snap.docs[0];
    if (!doc) { bankpayLog('payout-notify', req, 'ignored: no withdrawal here with that order number'); return res.type('text/plain').send('OK'); }
    let r;
    if (String(b.returncode) === '00') r = await bankpayPayoutSettle(doc.id, 'paid', '', Number(b.amount), String(b.transaction_id || ''));
    else r = await bankpayPayoutSettle(doc.id, 'refused', 'BankPay: ' + String(b.msg || 'the payout failed'));
    bankpayLog('payout-notify', req, (String(b.returncode) === '00' ? 'paid notice -> ' : 'failed notice (' + String(b.msg || b.returncode).slice(0, 60) + ') -> ') + r, { withdrawalId: doc.id, transId: String(b.transaction_id || '') });
    res.type('text/plain').send('OK');
  } catch (e) { console.error('bankpay payout notify:', e.message); res.status(500).type('text/plain').send('FAIL'); }
});
// The notice may never arrive: every few minutes the server asks BankPay about the payouts still 'sending'.
let _bankpayPayoutReconciling = false;
async function reconcileBankpayPayouts() {
  if (_bankpayPayoutReconciling) return 0;
  _bankpayPayoutReconciling = true; let n = 0;
  try {
    const cfg = bankpayCfg(await getSettings());
    if (!cfg) return 0;
    const snap = await db.collection('withdrawals').where('status', '==', 'sending').limit(500).get();
    for (const d of snap.docs.slice(0, 100)) {
      const w = d.data();
      if (w.payoutMethod !== 'bankpay' || !w.bankpayOrderId || _bankpayPayoutBusy.has(d.id)) continue;
      const q = await bankpay.queryPayout(cfg, w.bankpayOrderId);
      await bankpayNoteCheck(d.ref, q);
      if (!q.ok) continue;
      if (q.state === 'paid') { if (await bankpayPayoutSettle(d.id, 'paid', '', q.amount || undefined) === 'paid') n++; }
      else if (q.state === 'refused') { if (await bankpayPayoutSettle(d.id, 'refused', q.message || 'BankPay rejected the payout') === 'refused') n++; }
    }
  } catch (e) { console.error('reconcileBankpayPayouts:', e.message); }
  finally { _bankpayPayoutReconciling = false; }
  return n;
}


app.post('/admin/withdrawals/list', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const [snap, unresolvedSnap, usersSnap, sett] = await Promise.all([
      db.collection('withdrawals').orderBy('createdAt', 'desc').limit(5000).get(),
      db.collection('withdrawals').where('status', 'in', ['pending', 'sending', 'processing']).limit(5000).get(),
      db.collection('users').get(),
      getSettings(),
    ]);
    const phones = {}; const refCodes = {};
    usersSnap.forEach(u => { phones[u.id] = u.data().phone || ''; refCodes[u.id] = u.data().referralCode || ''; });
    const counts = {};
    const byId = new Map();
    snap.docs.forEach(d => byId.set(d.id, { id: d.id, ...d.data() }));
    unresolvedSnap.docs.forEach(d => { if (!byId.has(d.id)) byId.set(d.id, { id: d.id, ...d.data() }); });
    const rows = Array.from(byId.values());
    // Same reasoning as the deposits list: scope first, then count.
    const want = adminRegionFilter(req);
    const userRegions = new Map();
    usersSnap.forEach(u => userRegions.set(u.id, String(u.data().regionKey || '').trim().toLowerCase() || DEFAULT_REGION_KEY));
    const scoped = scopeRowsToRegion(rows, want, userRegions);
    rows.length = 0; rows.push(...scoped);
    rows.forEach(w => { w.accountPhone = phones[w.userId] || ''; w.referralCode = refCodes[w.userId] || ''; counts[w.status] = (counts[w.status] || 0) + 1; });
    const { processedByDay, processedAmount } = groupProcessedByDay(rows.filter(w => w.status === 'processed'), 'processedAt', 'net');
    // Subagent-audit-caught: same missing-truncated-flag gap as the deposits
    // list above, fixed the same way.
    const truncated = snap.docs.length >= 5000 || unresolvedSnap.docs.length >= 5000;
    res.json({ status: 'success', withdrawals: rows, counts, total: rows.length, processedByDay, processedAmount, truncated, regionKey: want || 'all', bankpayPayout: bankpayPayoutOn(sett), marzpayPayout: marzPayoutOn(sett), gateway: DEFAULT_REGION.gateway, autoWithdrawals: !!sett.autoApproveWithdrawalsEnabled && bankpayPayoutOn(sett), autoLimit: Number(sett.autoApproveMaxAmount) || 0 });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/withdraw/reject', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const witId = String(req.body.withdrawalId || '');
  if (_withdrawInFlight.has(witId)) return res.status(409).json({ status: 'error', message: 'This withdrawal is being sent right now. Check the list in a moment.' });
  _withdrawInFlight.add(witId);
  try {
    const ref = db.collection('withdrawals').doc(witId);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ status: 'error', message: 'Withdrawal not found' });
    const w = snap.data();
    if (w.status !== 'pending' && w.status !== 'processing' && w.status !== 'sending') return res.status(400).json({ status: 'error', message: `Cannot reject, the status is '${w.status}'` });
    if (w.status === 'sending' && w.payoutMethod === 'bankpay') return res.status(409).json({ status: 'error', message: 'This payout is with BankPay. Press Check status: it is paid or refunded by itself. Release is only for an order BankPay never received.' });
    const { declined, refunded } = await declineWithdrawalAndRefund(ref, w.userId, stripHtml(textOf(req.body.reason)).slice(0, 200) || 'Rejected by admin', ['pending', 'processing', 'sending'], req.adminUser?.username || 'owner');
    if (!declined) return res.status(409).json({ status: 'error', message: 'Withdrawal status changed before this could be applied. Refresh and try again.' });
    await finalizeWithdrawalTransactionRecord(witId, 'declined', refunded);
    logAdminAction(req, 'withdrawal_rejected', { withdrawalId: witId, refunded });
    res.json({ status: 'success', message: refunded ? 'Withdrawal rejected and refunded' : 'Withdrawal rejected, refund is pending and will complete shortly' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  finally { _withdrawInFlight.delete(witId); }
});
app.get('/admin/stats', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    // These feed exact financial TOTALS, not a rendered page, so a silent cap
    // turns a total into "first N rows" once the platform grows -- the audit
    // finding that removed the caps entirely was right about that.
    //
    // But unbounded is the wrong other end. Atlas M0 is a shared tier with
    // little RAM, this endpoint pulls FOUR whole collections into Node
    // memory, and the dashboard re-polls it every 30 seconds
    // (LIVE_TABS/liveTick in the panel) -- so "no limit" trades a wrong
    // number for the owner's only admin view timing out, on the one screen
    // he looks at to find out whether anything is wrong.
    //
    // So: a ceiling high enough not to be reached in normal operation, and
    // an explicit `truncated` flag when it IS reached. The number on screen
    // is then either complete or visibly flagged, never quietly wrong --
    // which is the same bargain /admin/transactions/list and
    // /admin/referrals/list already strike in this file.
    const STATS_SCAN_LIMIT = 200000;
    const [usersSnap, depSnap, witSnap, invSnap] = await Promise.all([
      db.collection('users').limit(STATS_SCAN_LIMIT).get(),
      db.collection('pendingDeposits').where('status', '==', 'matched').limit(STATS_SCAN_LIMIT).get(),
      db.collection('withdrawals').where('status', '==', 'processed').limit(STATS_SCAN_LIMIT).get(),
      db.collection('investments').limit(STATS_SCAN_LIMIT).get(),
    ]);
    let totalUsers = 0, activeUsers = 0, bannedUsers = 0, walletTotal = 0, newUsersToday = 0;
    const todayKey = eatParts(Date.now()).day;   // "today" is the region's own day (Cameroon midnight), not the server's
    usersSnap.forEach(d => {
      const u = d.data();
      totalUsers++;
      if (u.createdAt && eatParts(u.createdAt).day === todayKey) newUsersToday++;
      if (u.status === 'banned') bannedUsers++; else activeUsers++;
      walletTotal += finiteMoney(u.walletBalance);
    });
    let depositAmount = 0;
    depSnap.forEach(d => { if (depositFullyCredited(d.data())) depositAmount += finiteMoney(d.data().amount); });   // a matched row whose wallet credit is still stuck is not topped up yet
    let withdrawAmount = 0;
    witSnap.forEach(d => { withdrawAmount += finiteMoney(d.data().net); });
    let investedAmount = 0, activeInvestments = 0;
    invSnap.forEach(d => {
      investedAmount += finiteMoney(d.data().amount);
      if (d.data().status === 'active') activeInvestments++;
    });
    const [pendDepSnap, pendWitSnap] = await Promise.all([
      db.collection('pendingDeposits').where('status', 'in', ['pending', 'initiating', 'review']).limit(STATS_SCAN_LIMIT).get(),
      db.collection('withdrawals').where('status', '==', 'pending').limit(STATS_SCAN_LIMIT).get(),
    ]);
    const pendingDepCount = pendDepSnap.docs.length;
    const pendingWitCount = pendWitSnap.docs.length;
    // In a one-country view the scalar fields stay backward-compatible. In
    // All countries they are null on purpose: UGX + KES is not money. The
    // grouped rows are the only meaningful financial totals in that mode.
    // Judged on the RAW reads, before the country filter: the ceiling was hit
    // or it was not, and calling one country's share of a capped scan
    // "complete" would be the very lie the cap is being flagged for.
    const truncated = [usersSnap, depSnap, witSnap, invSnap, pendDepSnap, pendWitSnap]
      .some(snap => snap.docs.length >= STATS_SCAN_LIMIT);
    res.json({
      status: 'success', truncated,
      stats: {
        totalUsers, activeUsers, bannedUsers, newUsersToday,
        walletTotal, depositAmount, withdrawAmount, investedAmount,
        activeInvestments, pendingDepCount, pendingWitCount
      }
    });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/transactions/list', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    // Codex-caught real bug (2nd money-flow audit): this always hardcoded
    // 300 regardless of what the caller asked for -- the admin UI itself
    // requests {limit:400} and silently got capped down to 300 every time.
    // This list is PLATFORM-WIDE (every transaction, not one user's), so
    // 300 total rows is a genuinely small, fast-to-exhaust window on a live
    // investment platform, unlike the per-user /transactions endpoint.
    // Honor the caller's own limit (clamped to a sane range) and surface a
    // `truncated` flag so the panel can say so if the real limit is hit.
    const requested = parseInt(req.body.limit, 10);
    const TX_ADMIN_LIST_LIMIT = Number.isFinite(requested) ? Math.min(5000, Math.max(50, requested)) : 300;
    const snap = await db.collection('transactions').orderBy('createdAt', 'desc').limit(TX_ADMIN_LIST_LIMIT).get();
    const raw = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    // `truncated` is judged on the RAW page, before the country filter: the
    // cap was hit or it was not, and saying "complete" because one country's
    // share of a truncated page happens to be small would be a lie.
    const truncated = raw.length >= TX_ADMIN_LIST_LIMIT;
    const want = adminRegionFilter(req);
    const transactions = scopeRowsToRegion(raw, want, want ? await adminUserRegions() : null);
    res.json({ status: 'success', transactions, truncated, regionKey: want || 'all' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
const REFERRAL_FLAG_REASONS = { same_ip: 'Same IP address as another account', same_wallet: 'Same withdrawal number as another account', same_wallet_try: 'Tried a withdrawal number saved by another account', same_deposit_number: 'Same deposit number as another account', admin: 'Blocked by the owner' };
app.get('/admin/referral-flags', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const sett = await getSettings();
    const snap = await db.collection('users').where('referralBlocked', '==', true).limit(3000).get();
    const flags = snap.docs.map(d => { const u = d.data(); return { id: d.id, phone: u.phone || '', reason: u.referralBlockReason || '', reasonText: REFERRAL_FLAG_REASONS[u.referralBlockReason] || 'Flagged', at: tsMillis(u.referralBlockedAt) || 0, allowed: u.referralBlockOverride === true, status: u.status || 'active' }; })
      .sort((a, b) => (a.allowed - b.allowed) || (b.at - a.at));
    res.json({ status: 'success', enabled: sett.referralAntiAbuse !== false, flags, truncated: flags.length >= 3000 });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/referral-flags/override', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  if (!userId || typeof req.body.allow !== 'boolean') return res.status(400).json({ status: 'error', message: 'userId and allow (true or false) are required' });
  try {
    const ref = db.collection('users').doc(userId), snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    if (req.body.allow) await ref.update({ referralBlockOverride: true });
    else await ref.update({ referralBlocked: true, referralBlockOverride: false, referralBlockReason: snap.data().referralBlocked === true && snap.data().referralBlockReason ? snap.data().referralBlockReason : 'admin', referralBlockedAt: FieldValue.serverTimestamp() });
    logAdminAction(req, req.body.allow ? 'referral_allow' : 'referral_block', { userId });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/referral-flags/scan', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { const out = await scanReferralAbuse(); logAdminAction(req, 'referral_scan', out); res.json(Object.assign({ status: 'success' }, out)); }
  catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.get('/admin/referrals/list', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    // Codex-caught real bug: a hard 2,000-row cap with no truncation signal
    // -- once the platform passed 2,000 linked accounts, this tab would
    // silently show an incomplete list with zero indication anything was
    // missing, exactly the kind of silent-corruption-of-an-admin-view this
    // codebase is otherwise careful to avoid (see /admin/integrity's own
    // "surface, never silently launder" design intent). Bumped the cap
    // generously (same "practically-unreachable ceiling, not real
    // pagination" tradeoff already used for /admin/products/clear's own
    // cap) and added an explicit `truncated` flag so the admin UI can at
    // least say so if this ceiling is ever actually reached.
    const REFERRALS_LIST_LIMIT = 20000;
    const snap = await db.collection('users').where('referredBy', '!=', null).limit(REFERRALS_LIST_LIMIT).get();
    // Codex-caught real bug: `referredBy` on a user doc is the referrer's
    // raw Firebase uid, not their referral CODE -- the admin UI's "Referred
    // user" table rendered the uid straight into the "Referrer's code"
    // column. Resolve each unique referrer id to their real referralCode.
    const referrerIds = [...new Set(snap.docs.map(d => d.data().referredBy).filter(Boolean))];
    const referrerSnaps = await Promise.all(referrerIds.map(id => db.collection('users').doc(id).get()));
    const codeById = {};
    referrerSnaps.forEach((s, i) => { codeById[referrerIds[i]] = s.exists ? (s.data().referralCode || '') : ''; });
    const want = adminRegionFilter(req);
    const all = snap.docs.map(d => {
      const u = d.data();
      return {
        id: d.id, phone: u.phone || '', referrerId: u.referredBy,
        referrerCode: codeById[u.referredBy] || '', invested: finiteMoney(u.totalInvested), status: u.status || 'active',
        regionKey: String(u.regionKey || '').trim().toLowerCase() || DEFAULT_REGION_KEY,
      };
    });
    // Judged on the raw page, same reasoning as the transactions list.
    const truncated = all.length >= REFERRALS_LIST_LIMIT;
    const rows = want ? all.filter(r => r.regionKey === want) : all;
    res.json({ status: 'success', referrals: rows, truncated, regionKey: want || 'all' });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Full-depth referral chain trace -- deliberately separate from
// wholeTeamDeposits()/recomputeTeamCounts() above, which are capped at 3
// levels (Snow's commission structure only pays L1/L2/L3). Owner: "track
// all roots or chains of referral codes and referrals and all that
// chain." Walks the ENTIRE upline to the root (whoever has no referrer)
// and the ENTIRE downline tree (everyone directly or indirectly referred
// by this user, at any depth) -- an audit/support tool, not a money
// calculation, so it isn't scoped to the 3 commission levels.
app.post('/admin/user/referral-chain', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  if (!userId) return res.status(400).json({ status: 'error', message: 'userId required' });
  try {
    const startSnap = await db.collection('users').doc(userId).get();
    if (!startSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    // Everything the chain view and its PDF print about one member. (createdAt is an epoch in milliseconds, 0 when unknown.)
    const brief = (id, d) => ({
      id, phone: d.phone || '', referralCode: d.referralCode || '',
      status: d.status || 'active', totalInvested: finiteMoney(d.totalInvested),
      totalDeposited: finiteMoney(d.totalDeposited), totalWithdrawn: finiteMoney(d.totalWithdrawn),
      totalEarned: finiteMoney(d.totalEarned), walletBalance: finiteMoney(d.walletBalance),
      createdAt: tsMillis(d.createdAt) || 0,
    });
    const phoneById = new Map([[userId, startSnap.data().phone || '']]);

    // Upline: walk referredBy repeatedly up to the root. Cycle-guarded --
    // attach-referrer's own cycle-check (Round 17) already prevents a real
    // cycle from being WRITTEN, but this is a read path against any
    // historical data, so it must never hang if one somehow exists rather
    // than trust that invariant blindly.
    const upline = [];
    let cursor = startSnap.data().referredBy || null;
    const seenUp = new Set([userId]);
    let cycleDetected = false;
    while (cursor && upline.length < 200) {
      if (seenUp.has(cursor)) { cycleDetected = true; break; }
      seenUp.add(cursor);
      const s = await db.collection('users').doc(cursor).get();
      if (!s.exists) break;
      upline.push(brief(s.id, s.data()));
      phoneById.set(s.id, s.data().phone || '');
      cursor = s.data().referredBy || null;
    }
    const root = upline.length ? upline[upline.length - 1] : brief(startSnap.id, startSnap.data());

    // Downline: full-depth BFS (same where('referredBy','in',parentIds)
    // pattern wholeTeamDeposits()/recomputeTeamCounts() already use, just
    // without their 3-level cap) -- capped only on total nodes returned and
    // a defensive max-depth so a pathological chain can't run away.
    // Codex-caught real bug: unlike the upline walk right above (which has
    // its own seenUp cycle-guard for exactly this reason), this had none --
    // a real referral cycle in the data (attach-referrer's own cycle-check,
    // Round 17, prevents one from ever being WRITTEN, but this reads
    // whatever the data actually is, corrupted or not, same reasoning the
    // upline walk's own comment already gives) would have this BFS
    // alternately rediscover the same accounts at successive levels,
    // inserting duplicates and reporting bogus per-level counts until
    // hitting the depth/node caps -- exactly mirroring the upline guard.
    const downline = [];
    let parentIds = [userId];
    let level = 0;
    const DOWNLINE_CAP = 5000;
    const seenDown = new Set([userId]);
    let downlineCycleDetected = false;
    while (parentIds.length && downline.length < DOWNLINE_CAP && level < 50) {
      level++;
      const snap = await db.collection('users').where('referredBy', 'in', parentIds).limit(DOWNLINE_CAP).get();
      const nextIds = [];
      snap.forEach(d => {
        if (seenDown.has(d.id)) { downlineCycleDetected = true; return; }
        seenDown.add(d.id);
        nextIds.push(d.id);
        phoneById.set(d.id, d.data().phone || '');
        if (downline.length < DOWNLINE_CAP) downline.push({ ...brief(d.id, d.data()), level, referredBy: d.data().referredBy, referredByPhone: phoneById.get(d.data().referredBy) || '' });
      });
      parentIds = nextIds;
    }
    const downlineCountByLevel = {};
    downline.forEach(d => { downlineCountByLevel[d.level] = (downlineCountByLevel[d.level] || 0) + 1; });

    // Owner: "l want to see numbers of his team and total deposits" -- the
    // admin panel's Referrals search (Round 146) already found the right
    // member, but tapping through only ever reached the plain user-detail
    // modal's own aggregate counts, not this chain view's own real member
    // list. Same figure /admin/user/detail already labels "Team's total
    // deposits" (wholeTeamDeposits(), L1-L3 only -- deliberately the same
    // commission-scoped definition used everywhere else in this file, not
    // a new, wider "every downline level" total that would disagree with
    // it and confuse anyone comparing the two screens).
    const teamDeposits = await wholeTeamDeposits(userId);
    // What this member has earned FROM the team, by level (the ledger's commission rows), for the PDF report.
    const commission = { l1: 0, l2: 0, l3: 0, total: 0, count: 0 };
    try {
      const cs = await db.collection('transactions').where('userId', '==', userId).where('type', '==', 'commission').limit(50000).get();
      cs.forEach(d => {
        const t = d.data(), amt = finiteMoney(t.amount), lv = Number(t.commissionLevel);
        commission.total += amt; commission.count++;
        if (lv === 0) commission.l1 += amt; else if (lv === 1) commission.l2 += amt; else if (lv === 2) commission.l3 += amt;   // commissionLevel is stored 0-based (0 = Level 1)
      });
    } catch (_) { /* the report still prints without it */ }
    const upPhone = upline.length ? upline[0].phone : '';

    res.json({
      status: 'success',
      user: { ...brief(startSnap.id, startSnap.data()), referredByPhone: upPhone },
      commission,
      root, upline, cycleDetected, teamDeposits,
      downline, downlineCountByLevel, downlineTruncated: downline.length >= DOWNLINE_CAP, downlineCycleDetected,
    });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// ── LIVE UPDATES (push) ──
// A held-open stream: the server says "something changed" the moment the database changes and the app fetches the fresh data. See realtime.js.
// A member signs in with the normal token; a visitor who is not signed in (the login page) only hears about public changes (pictures, texts).
app.get('/events', async (req, res) => {
  let uid = '';
  if (req.headers.authorization) { uid = (await verifyAuth(req).catch(() => null)) || ''; if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' }); }
  realtime.open(req, res, { uid });
});
app.get('/admin/events', (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  realtime.open(req, res, { admin: true });
});
// ── LIVE CHANGE CHECK ──
// Owner: "improve live check speed in admin panel just like how fast the user app updates". The panel calls this every second. It
// reads NO database: it returns the in-memory write counters of the collections the panel shows (db.js writeVersions), and the panel
// reloads the open tab only when one of them moved. Session collections are left out on purpose (every request touches them).
const SERVER_BOOT_ID = require('crypto').randomBytes(6).toString('hex');   // a restart resets the counters: the panel treats a new id as "changed"
const ADMIN_LIVE_COLLECTIONS = ['users', 'pendingDeposits', 'withdrawals', 'transactions', 'investments', 'products', 'promoCodes',
  'promoRedemptions', 'bankAccounts', 'adminAuditLog', 'messages', 'settings', 'banners', 'adminUsers'];
app.get('/admin/live', (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  res.set('Cache-Control', 'no-store');
  res.json({ status: 'success', boot: SERVER_BOOT_ID, v: writeVersions(ADMIN_LIVE_COLLECTIONS) });
});
app.get('/admin/badges', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const [pendingDep, pendingWit] = await Promise.all([
      db.collection('pendingDeposits').where('status', 'in', ['pending', 'initiating', 'review']).limit(5000).get(),
      db.collection('withdrawals').where('status', '==', 'pending').limit(5000).get(),
    ]);
    res.json({ status: 'success', pendingDeposits: pendingDep.size, pendingWithdrawals: pendingWit.size });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Owner: "also all analytics were removed, see space8 analytics are not
// here." Traced to Round 12/14's own documented, deliberate deferral (this
// exact port, from the sibling Space8 project's richer analytics, flagged
// as a "known gap" back then rather than attempted as a scope surprise in a
// UI-reskin round) -- this round is that deferred backend feature-build.
// Ported field-for-field from Space8's own /admin/analytics, mapped onto
// Snow's real schema (verified against every field name used below: users.
// {walletBalance,totalDeposited,totalInvested,teamCommission,teamL1Count,
// referredBy,createdAt}, pendingDeposits.{status:'matched',amount,
// senderPhone,createdAt}, withdrawals.{status:'processed',amount,net,phone,
// holder,processedBy,processedAt,declinedBy,declinedAt}, investments.
// {status:'active',paidOut,dailyPayout,expectedReturn} -- all real, all
// already written by this file's own code). staffApprovals (who actually
// approved/declined each payout) only became meaningful once
// processedBy/declinedBy started being written to real staff usernames
// instead of a hardcoded 'owner' string (see the withdrawal-attribution fix
// immediately before this round).
function bandOf(h) {
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}
// Read-only schedule math. Hourly mode (the default, Admin > Settings): a product pays total*24 steps, one at each full clock hour after the hour it was bought in (see hourDueAtMs),
// each step being the cumulative share due by then minus what was already paid, so the cash a day needs is the steps falling in it. Maturity mode: the days are only recorded
// (at local midnight) and the LAST one moves money, so the cash a day needs is what matures in it.
function analyticsContractDay(inv, start, end, now, hourly) {
  const created0 = tsMillis(inv.createdAt);
  const total = Number(inv.payoutsTotal);
  const expected = Number(inv.expectedReturn);
  const made = Number(inv.payoutsMade);
  const paid = Number(inv.paidOut);
  if (!created0 || !Number.isInteger(total) || total <= 0 ||
      !Number.isFinite(expected) || expected < 0 || !Number.isInteger(made) ||
      made < 0 || made > total || !Number.isFinite(paid) || paid < 0) return null;
  const active = inv.status === 'active';
  if (hourly) {
    const H = total * 24, anchor = hourAnchorMs(created0);
    const matures = anchor + H * HOUR_MS >= start && anchor + H * HOUR_MS < end;
    const cum = j => j <= 0 ? 0 : j >= H ? expected : Math.round(expected * j / H);
    const from = active ? hoursMadeOf(inv, H) + 1 : 1;            // a finished product: every step, as it was due (how the credits were split is not kept)
    const base = active ? paid : 0;                                // what is already in the wallet counts against the first step still to come
    const sum = (a, b) => (b < a ? 0 : cum(b) - (a === from ? base : cum(a - 1)));   // the steps a..b (cumulative, so rounding never drifts)
    const stepOf = t => Math.floor((t - anchor) / HOUR_MS);
    const a = Math.max(from, Math.ceil((start - anchor) / HOUR_MS)), b = Math.min(H, Math.ceil((end - anchor) / HOUR_MS) - 1);
    const scheduled = Math.max(0, sum(a, b));
    const nowStep = Math.min(H, stepOf(now));
    return { scheduled, unpaid: active ? scheduled : 0, overdue: active ? Math.max(0, sum(from, nowStep)) : 0, matures };
  }
  const maturity = payoutDueAtMs(created0, total);               // the last earning: the moment the money is credited
  const matures = maturity >= start && maturity < end;
  const credit = active ? Math.max(0, expected - paid) : expected;  // a finished product: its full return (the split between older daily credits and the final one is not kept)
  return {
    scheduled: matures ? credit : 0,
    unpaid: active && matures ? credit : 0,
    overdue: active && maturity <= now ? credit : 0,
    matures,
  };
}
app.post('/admin/analytics', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const days = Math.min(Math.max(parseInt(req.body.days) || 30, 1), 180);
  const nowMs = Date.now();
  const sinceMs = eatNextMidnight(nowMs) - days * 86400000;
  const today = eatDayKey(new Date(nowMs));
  const requestedDay = String(req.body.day || '');
  const requestedDayMs = /^\d{4}-\d{2}-\d{2}$/.test(requestedDay) ? Date.parse(`${requestedDay}T00:00:00Z`) : NaN;
  const selectedDay = Number.isFinite(requestedDayMs) && new Date(requestedDayMs).toISOString().slice(0, 10) === requestedDay ? requestedDay : today;
  const selectedDayStart = Date.parse(`${selectedDay}T00:00:00Z`) - tzOffMs();
  const selectedDayEnd = selectedDayStart + 86400000;
  try {
    const [depSnap, witSnap, usersSnap, activeInvSnap, contractSnap] = await Promise.all([
      db.collection('pendingDeposits').orderBy('createdAt', 'desc').limit(10000).get(),
      db.collection('withdrawals').orderBy('createdAt', 'desc').limit(10000).get(),
      db.collection('users').limit(10000).get(),
      db.collection('investments').where('status', '==', 'active').limit(10000).get(),
      db.collection('investments').where('status', 'in', ['active', 'matured']).orderBy('createdAt', 'desc').limit(10000).get(),
    ]);
    // One country at a time -- every amount below is money in a currency,
    // so a mixed total is meaningless. Built once here and applied at each
    // forEach rather than pre-filtering four snapshots.
    const want = adminRegionFilter(req);
    const userRegions = new Map();
    usersSnap.forEach(d => userRegions.set(d.id, String(d.data().regionKey || '').trim().toLowerCase() || DEFAULT_REGION_KEY));
    const mine = row => !want || rowRegionKey(row, userRegions) === want;
    const byHour = Array.from({ length: 24 }, (_, h) => ({ h, depAmt: 0, depCnt: 0, witAmt: 0, witCnt: 0 }));
    const bands = { morning: { dep: 0, wit: 0 }, afternoon: { dep: 0, wit: 0 }, evening: { dep: 0, wit: 0 }, night: { dep: 0, wit: 0 } };
    const dayMap = {};
    const ensureDay = k => (dayMap[k] = dayMap[k] || { day: k, dep: 0, wit: 0, users: 0 });

    let depAmount = 0, depCount = 0;
    const dayTotals = { day: selectedDay, depositsCompletedAmount: 0, depositsCompletedCount: 0,
      withdrawalsCompletedAmount: 0, withdrawalsCompletedCount: 0,
      depositsOpenAmount: 0, depositsOpenCount: 0, withdrawalsOpenAmount: 0, withdrawalsOpenCount: 0 };
    const openRequests = { depositsAmount: 0, depositsCount: 0, withdrawalsAmount: 0, withdrawalsCount: 0 };
    depSnap.forEach(d => {
      const dep = d.data();
      if (!mine(dep)) return;
      const createdMs = tsMillis(dep.createdAt);
      const completedMs = tsMillis(dep.creditedAt) || createdMs;
      const credited = dep.status === 'matched' && (dep.walletCredited === true || !dep.needsManualCredit);
      const open = ['pending', 'initiating', 'review'].includes(dep.status) || (dep.status === 'matched' && !credited);
      if (open) { openRequests.depositsAmount += finiteMoney(dep.amount); openRequests.depositsCount++; }
      if (open && createdMs >= selectedDayStart && createdMs < selectedDayEnd) {
        dayTotals.depositsOpenAmount += finiteMoney(dep.amount); dayTotals.depositsOpenCount++;
      }
      if (!credited || !completedMs || completedMs > nowMs) return;
      const a = finiteMoney(dep.amount);
      if (completedMs >= selectedDayStart && completedMs < selectedDayEnd) {
        dayTotals.depositsCompletedAmount += a; dayTotals.depositsCompletedCount++;
      }
      if (completedMs < sinceMs) return;
      depAmount += a; depCount++;
      const { hour, day } = eatParts(new Date(completedMs));
      byHour[hour].depAmt += a; byHour[hour].depCnt++;
      bands[bandOf(hour)].dep += a;
      ensureDay(day).dep += a;
    });

    let witAmount = 0, witCount = 0;
    const bigWits = [];
    witSnap.forEach(d => {
      const w = d.data();
      if (!mine(w)) return;
      const createdMs = tsMillis(w.createdAt);
      const completedMs = tsMillis(w.processedAt) || createdMs;
      const a = w.net == null ? finiteMoney(w.amount) : finiteMoney(w.net);
      const open = ['pending', 'sending', 'processing'].includes(w.status);
      if (open) { openRequests.withdrawalsAmount += a; openRequests.withdrawalsCount++; }
      if (open && createdMs >= selectedDayStart && createdMs < selectedDayEnd) {
        dayTotals.withdrawalsOpenAmount += a; dayTotals.withdrawalsOpenCount++;
      }
      if (w.status !== 'processed' || !completedMs || completedMs > nowMs) return;
      if (completedMs >= selectedDayStart && completedMs < selectedDayEnd) {
        dayTotals.withdrawalsCompletedAmount += a; dayTotals.withdrawalsCompletedCount++;
      }
      if (completedMs < sinceMs) return;
      bigWits.push({ phone: w.phone || w.holder || '', amount: a, when: completedMs });
      witAmount += a; witCount++;
      const { hour, day } = eatParts(new Date(completedMs));
      byHour[hour].witAmt += a; byHour[hour].witCnt++;
      bands[bandOf(hour)].wit += a;
      ensureDay(day).wit += a;
    });
    bigWits.sort((a, b) => b.amount - a.amount);

    // Who's actually approving/declining payouts, and how fast -- separate
    // from the deposits/withdrawals volume above because it's about STAFF
    // activity, not member activity.
    const staffMap = {};
    const staffTimeline = [];
    const touchStaff = actor => (staffMap[actor] = staffMap[actor] || { actor, approvals: 0, declines: 0, amountApproved: 0, amountDeclined: 0, firstAt: null, lastAt: null });
    witSnap.forEach(d => {
      const w = d.data();
      // processedBy/declinedBy mark an ADMIN ACTION happened, independent of
      // the withdrawal's current status -- a fresh approval lands at
      // 'processing' (still awaiting confirmation) and only becomes
      // 'processed' later, so gating on status==='processed' here would
      // undercount every recent approval. Deliberately not mutually
      // exclusive: a withdrawal can be approved by one admin, fail, and get
      // declined/refunded by another -- both actions credit whoever
      // actually did them.
      if (w.processedBy) {
        const ms = tsMillis(w.processedAt || w.createdAt);
        if (ms >= sinceMs) {
          const s = touchStaff(w.processedBy);
          s.approvals++; s.amountApproved += finiteMoney(w.amount);
          s.firstAt = s.firstAt === null ? ms : Math.min(s.firstAt, ms);
          s.lastAt = s.lastAt === null ? ms : Math.max(s.lastAt, ms);
          staffTimeline.push({ actor: w.processedBy, action: 'approved', phone: w.phone || w.holder || '', amount: finiteMoney(w.amount), at: ms });
        }
      }
      if (w.declinedBy) {
        const ms = tsMillis(w.declinedAt || w.createdAt);
        if (ms >= sinceMs) {
          const s = touchStaff(w.declinedBy);
          s.declines++; s.amountDeclined += finiteMoney(w.amount);
          s.firstAt = s.firstAt === null ? ms : Math.min(s.firstAt, ms);
          s.lastAt = s.lastAt === null ? ms : Math.max(s.lastAt, ms);
          staffTimeline.push({ actor: w.declinedBy, action: 'declined', phone: w.phone || w.holder || '', amount: finiteMoney(w.amount), at: ms });
        }
      }
    });
    const staffActionsTotal = Object.values(staffMap).reduce((s, x) => s + x.approvals + x.declines, 0);
    const staffApprovals = {
      byStaff: Object.values(staffMap)
        .map(s => ({ ...s, totalHandled: s.approvals + s.declines, sharePct: staffActionsTotal ? Math.round((s.approvals + s.declines) / staffActionsTotal * 1000) / 10 : 0 }))
        .sort((a, b) => b.totalHandled - a.totalHandled),
      timeline: staffTimeline.sort((a, b) => b.at - a.at).slice(0, 40),
    };

    let totalUsers = 0, newUsers = 0, activeInvestors = 0, investedAmount = 0, commissionsPaid = 0;
    const referrers = [], depositors = [];
    usersSnap.forEach(d => {
      const u = d.data();
      if (want && (String(u.regionKey || '').trim().toLowerCase() || DEFAULT_REGION_KEY) !== want) return;
      totalUsers++;
      const ms = tsMillis(u.createdAt);
      if (ms >= sinceMs && ms <= nowMs) { newUsers++; const { day } = eatParts(u.createdAt); ensureDay(day).users++; }
      investedAmount += finiteMoney(u.totalInvested);
      commissionsPaid += finiteMoney(u.teamCommission);
      if ((u.teamL1Count || 0) > 0 || (u.teamCommission || 0) > 0)
        referrers.push({ phone: u.phone || '', team: u.teamL1Count || 0, earned: finiteMoney(u.teamCommission) });
      if ((u.totalDeposited || 0) > 0) depositors.push({ phone: u.phone || '', amount: finiteMoney(u.totalDeposited) });
    });
    // Task Center rewards paid so far -- /team/milestone/claim already writes
    // an immutable `team_reward` transaction with the exact amount paid at
    // claim time, so summing those directly is correct even after the
    // owner edits the reward ladder's rates later (unlike re-deriving it
    // from the CURRENT ladder, which would silently misstate history).
    let teamRewardsPaid = 0, rewardsTruncated = false, rewardsUnavailable = false;
    try {
      const rewardTxSnap = await db.collection('transactions').where('type', '==', 'team_reward').limit(200000).get();
      rewardsTruncated = rewardTxSnap.docs.length >= 200000;
      rewardTxSnap.forEach(d => { const t = d.data(); if (mine(t)) teamRewardsPaid += finiteMoney(t.amount); });
    } catch (e) { teamRewardsPaid = null; rewardsUnavailable = true; console.error('teamRewardsPaid query error:', e.message); }
    referrers.sort((a, b) => (b.team - a.team) || (b.earned - a.earned));
    depositors.sort((a, b) => b.amount - a.amount);

    const byDay = [];
    for (let i = days - 1; i >= 0; i--) {
      const k = new Date(nowMs + tzOffMs() - i * 86400000).toISOString().slice(0, 10);
      byDay.push(dayMap[k] || { day: k, dep: 0, wit: 0, users: 0 });
    }
    const peakDepositHour = byHour.reduce((p, c) => c.depCnt > p.depCnt ? c : p, byHour[0]).h;
    const peakWithdrawHour = byHour.reduce((p, c) => c.witCnt > p.witCnt ? c : p, byHour[0]).h;
    const busiestBand = Object.entries(bands).reduce((p, c) => (c[1].dep + c[1].wit) > (p[1].dep + p[1].wit) ? c : p)[0];

    // Current live contracts use the terms stored when each member bought
    // the product. They remain accurate if an admin later changes the catalog.
    const runningProducts = Object.create(null);
    const activeMemberIds = new Set();
    activeInvSnap.forEach(d => {
      const inv = d.data();
      if (!mine(inv)) return;
      if (inv.userId) activeMemberIds.add(inv.userId);
      const key = String(inv.tierKey || inv.tierLabel || 'Unknown product');
      const row = runningProducts[key] || (runningProducts[key] = { key, name: inv.tierLabel || key, count: 0, invested: 0, paidOut: 0, remainingPayout: 0 });
      row.count++;
      row.invested += finiteMoney(inv.amount);
      row.paidOut += finiteMoney(inv.paidOut);
      row.remainingPayout += Math.max(0, finiteMoney(inv.expectedReturn) - finiteMoney(inv.paidOut));
    });

    const analyticsHourly = (await getSettings()).earningsHourly !== false;
    const accounts = new Map();
    usersSnap.forEach(d => accounts.set(d.id, d.data()));
    const schedule = { scheduledAmount: 0, unpaidAmount: 0, overdueNowAmount: 0,
      pausedUnpaidAmount: 0, pausedOverdueAmount: 0, maturingCount: 0, invalidContracts: 0 };
    // Include matured contracts so selecting a past day does not lose its
    // schedule merely because the contract has since finished.
    contractSnap.forEach(d => {
      const inv = d.data();
      if (!mine(inv)) return;
      const day = analyticsContractDay(inv, selectedDayStart, selectedDayEnd, nowMs, analyticsHourly);
      if (!day) { schedule.invalidContracts++; return; }
      schedule.scheduledAmount += day.scheduled;
      if (day.matures) schedule.maturingCount++;
      const account = accounts.get(inv.userId);
      const paused = !account || account.status === 'banned';
      if (paused) schedule.pausedUnpaidAmount += day.unpaid;
      else schedule.unpaidAmount += day.unpaid;
    });
    // Current arrears use the separate active scan, not the historical cap.
    activeInvSnap.forEach(d => {
      const inv = d.data();
      if (!mine(inv)) return;
      const day = analyticsContractDay(inv, selectedDayStart, selectedDayEnd, nowMs, analyticsHourly);
      if (!day) return;
      const account = accounts.get(inv.userId);
      if (!account || account.status === 'banned') schedule.pausedOverdueAmount += day.overdue;
      else schedule.overdueNowAmount += day.overdue;
    });
    activeInvestors = activeMemberIds.size;
    // PLANS: active plans, when they close, and which products are bought most. Active plans come from the active scan, "most purchased" from every
    // active or finished purchase held (the newest 10,000). A plan's last payment falls `payoutsTotal` x 24 hours after it was bought.
    const plans = { active: { count: 0, invested: 0, expected: 0, remaining: 0, dueNow: 0 }, mostPurchased: [], maturities: [], nextMaturing: [] };
    {
      const byProduct = Object.create(null), byDay = new Map(), upcoming = [];
      contractSnap.forEach(d => {
        const inv = d.data(); if (!mine(inv)) return;
        const key = String(inv.tierKey || inv.tierLabel || 'Unknown product');
        const row = byProduct[key] || (byProduct[key] = { key, name: inv.tierLabel || key, purchases: 0, active: 0, invested: 0 });
        row.purchases++; row.invested += finiteMoney(inv.amount); if (inv.status === 'active') row.active++;
      });
      activeInvSnap.forEach(d => {
        const inv = d.data(); if (!mine(inv)) return;
        const created = tsMillis(inv.createdAt), total = Number(inv.payoutsTotal);
        const amount = finiteMoney(inv.amount), expected = finiteMoney(inv.expectedReturn), remaining = Math.max(0, expected - finiteMoney(inv.paidOut));
        plans.active.count++; plans.active.invested += amount; plans.active.expected += expected; plans.active.remaining += remaining;
        if (!created || !Number.isInteger(total) || total <= 0) return;
        const at = analyticsHourly ? hourDueAtMs(created, total * 24) : payoutDueAtMs(created, total);   // the last payment: `total` x 24 hours after the hour of purchase (hourly) or at the last midnight
        if (at <= nowMs) plans.active.dueNow++;
        const day = eatDayKey(new Date(Math.max(at, nowMs)));
        const g = byDay.get(day) || { day, count: 0, invested: 0, cashback: 0 };
        g.count++; g.invested += amount; g.cashback += remaining; byDay.set(day, g);
        upcoming.push({ userId: inv.userId, product: inv.tierLabel || inv.tierKey || '', amount, cashback: remaining, at });
      });
      plans.mostPurchased = Object.values(byProduct).sort((a, b) => b.purchases - a.purchases || b.invested - a.invested).slice(0, 20);
      plans.maturities = [...byDay.values()].sort((a, b) => a.day < b.day ? -1 : 1).slice(0, 90);
      plans._upcoming = upcoming.sort((a, b) => a.at - b.at).slice(0, 25);
    }
    // Withdrawals that can be processed today, worked out with the live withdrawal rules (Admin > Settings): the requests already waiting,
    // and the most members could still request today. A member counts only if they pass the same checks /withdraw/request makes:
    // not banned, a product bought when that is required, no unpaid request already open, today's number of withdrawals not used up
    // and a balance that reaches the minimum once cut down to the allowed multiple and the maximum.
    const wSett = await getSettings();
    const wMin = Number(wSett.minWithdraw) || 0, wMax = Number(wSett.maxWithdraw) || 0, wMult = Math.max(0, Math.floor(Number(wSett.withdrawMultiple) || 0));
    const wFee = Number(wSett.withdrawFeePct) || 0, wPerDay = Number(wSett.maxWithdrawalsPerDay) || 0, wNeedProduct = wSett.requireInvestToWithdraw !== false;
    const todayStartMs = eatNextMidnight(nowMs) - 86400000;
    const runningUsers = new Set(); activeInvSnap.forEach(d => runningUsers.add(d.data().userId));
    const openUsers = new Set(), usedToday = new Map();
    const bannedIds = new Set(); usersSnap.forEach(d => { if (d.data().status === 'banned') bannedIds.add(d.id); });
    const waiting = { count: 0, net: 0, heldCount: 0, heldNet: 0 };
    witSnap.forEach(d => {
      const w = d.data(); if (!mine(w)) return;
      if (['creating', 'pending', 'sending', 'processing'].includes(w.status)) openUsers.add(w.userId);
      const ms = tsMillis(w.createdAt);
      if (ms >= todayStartMs && w.status !== 'declined') usedToday.set(w.userId, (usedToday.get(w.userId) || 0) + 1);
      if (w.status === 'pending') {
        const a = w.net == null ? finiteMoney(w.amount) : finiteMoney(w.net);
        if (bannedIds.has(w.userId)) { waiting.heldCount++; waiting.heldNet += a; } else { waiting.count++; waiting.net += a; }
      }
    });
    const canDo = { count: 0, gross: 0, net: 0, runningCount: 0, runningNet: 0 };
    const blocked = { banned: 0, noProduct: 0, hasRequest: 0, dailyUsed: 0, belowMin: 0 };
    usersSnap.forEach(d => {
      const u = d.data();
      if (!mine({ userId: d.id, regionKey: u.regionKey })) return;
      const bal = round2(finiteMoney(u.walletBalance));
      if (bal <= 0 || bal < wMin) return;                                  // could not withdraw anything anyway
      if (u.registrationDone === false) return;
      if (u.status === 'banned') { blocked.banned++; return; }
      if (wNeedProduct && !(finiteMoney(u.totalInvested) > 0)) { blocked.noProduct++; return; }
      if (openUsers.has(d.id)) { blocked.hasRequest++; return; }
      if (wPerDay > 0 && u.withdrawAnytime !== true && (usedToday.get(d.id) || 0) >= wPerDay) { blocked.dailyUsed++; return; }
      let amt = Math.min(bal, wMax > 0 ? wMax : bal);
      amt = wMult > 0 ? Math.floor(amt / wMult) * wMult : Math.floor(amt);
      if (amt < wMin || amt <= 0) { blocked.belowMin++; return; }
      const net = amt - Math.round(amt * wFee / 100);
      canDo.count++; canDo.gross += amt; canDo.net += net;
      if (runningUsers.has(d.id)) { canDo.runningCount++; canDo.runningNet += net; }
    });
    const withdrawToday = {
      waiting, canDo, blocked,
      rules: { min: wMin, max: wMax, multiple: wMult, feePct: wFee, perDay: wPerDay, needProduct: wNeedProduct,
        hours: wSett.withdrawWindowEnabled ? `${wSett.withdrawOpenFrom || ''} to ${wSett.withdrawOpenTo || ''}` : '' },
    };
    plans.nextMaturing = plans._upcoming.map(u => ({ phone: (accounts.get(u.userId) || {}).phone || '', product: u.product, amount: u.amount, cashback: u.cashback, at: u.at })); delete plans._upcoming;
    const truncated = depSnap.docs.length >= 10000 || witSnap.docs.length >= 10000 || usersSnap.docs.length >= 10000 || activeInvSnap.docs.length >= 10000 || contractSnap.docs.length >= 10000 || rewardsTruncated;

    res.json({
      status: 'success', period: days, regionKey: want || 'all',
      kpis: {
        depositsAmount: depAmount, depositsCount: depCount,
        withdrawalsAmount: witAmount, withdrawalsCount: witCount,
        netFlow: depAmount - witAmount, totalUsers, newUsers, activeInvestors,
        investedAmount, commissionsPaid, teamRewardsPaid
      },
      byHour, bands, byDay, peakDepositHour, peakWithdrawHour, busiestBand,
      today, selectedDay: dayTotals, schedule, openRequests, withdrawToday, plans, runningProducts: Object.values(runningProducts).sort((a, b) => b.invested - a.invested), truncated, rewardsUnavailable, staffApprovals,
      topReferrers: referrers.slice(0, 10), topDepositors: depositors.slice(0, 10), biggestWithdrawals: bigWits.slice(0, 10)
    });
  } catch (e) { console.error('Analytics error:', e.message); res.status(500).json({ status: 'error', message: e.message }); }
});

// Owner-only visibility into suspicious/abusive usage patterns -- deliberately
// a SEPARATE endpoint from /admin/analytics (which staff can also read) and
// gated with verifyOwner, not verifyAdmin, so staff never receives this data
// at all, same "never disclose it" treatment as the Integrity audit and other
// owner-only tools. Surfaces repeat offenders across four signals: accounts
// with many FAILED deposits (reads the same pendingDeposits records
// /admin/integrity already trusts, no new logging needed), accounts
// repeatedly trying to withdraw more than their balance, accounts repeatedly
// and accounts trying gift/
// promo codes that don't exist (guessing) -- the last three are logged to
// securityEvents at the exact point each one is rejected (see
// logSecurityEvent call sites above). Only ever a READ over events that
// already happened; never blocks or bans anyone by itself.
app.post('/admin/analytics/abuse', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const days = Math.min(Math.max(parseInt(req.body.days) || 30, 1), 180);
  const minCount = Math.min(Math.max(parseInt(req.body.minCount) || 3, 1), 1000);
  const sinceMs = Date.now() - days * 86400000;
  try {
    const [depSnap, evSnap, usersSnap] = await Promise.all([
      db.collection('pendingDeposits').where('status', '==', 'failed').limit(10000).get(),
      db.collection('securityEvents').limit(10000).get(),
      db.collection('users').limit(10000).get(),
    ]);
    const phoneOf = {};
    usersSnap.forEach(d => { phoneOf[d.id] = d.data().phone || d.id; });

    // Groups docs matching filterFn into a per-user count, windowed to the
    // period, keeping up to 5 sample details per user for the admin to
    // actually see WHAT was attempted (amounts, codes tried), not just a
    // bare number. Only users at/above minCount show up at all -- a single
    // a failed deposit is normal life, not abuse.
    function topOffenders(snap, filterFn, sampleFn) {
      const byUser = {};
      snap.forEach(d => {
        const x = d.data();
        if (!x.userId || !filterFn(x)) return;
        const ms = tsMillis(x.createdAt);
        if (ms < sinceMs) return;
        const row = byUser[x.userId] || (byUser[x.userId] = { userId: x.userId, phone: phoneOf[x.userId] || x.userId, count: 0, lastAt: 0, samples: [] });
        row.count++;
        row.lastAt = Math.max(row.lastAt, ms);
        if (sampleFn && row.samples.length < 5) row.samples.push(sampleFn(x));
      });
      return Object.values(byUser).filter(r => r.count >= minCount).sort((a, b) => b.count - a.count).slice(0, 50);
    }

    const repeatedFailedDeposits = topOffenders(depSnap, () => true, x => ({ amount: x.amount || 0, reason: x.failureReason || null }));
    const repeatedInsufficientWithdrawals = topOffenders(evSnap, x => x.type === 'withdraw_insufficient_funds',
      x => ({ attempted: (x.meta && x.meta.attempted) || 0, balance: (x.meta && x.meta.balance) || 0 }));
    const giftcodeGuessing = topOffenders(evSnap, x => x.type === 'giftcode_invalid_attempt', x => (x.meta && x.meta.code) || '');

    res.json({
      status: 'success', period: days, minCount,
      repeatedFailedDeposits, repeatedInsufficientWithdrawals, giftcodeGuessing
    });
  } catch (e) { console.error('Abuse analytics error:', e.message); res.status(500).json({ status: 'error', message: e.message }); }
});
// ── EVENT-LOOP LAG (feeds /admin/system-health below) ──
// A cheap, continuous responsiveness probe: a 1s timer that measures how
// much LATE it actually fired. Near-zero on a healthy process; climbs when
// the event loop is busy or blocked (GC pause, a slow sync call, a runaway
// handler) -- exactly the "does this feel slow" signal raw CPU/RAM numbers
// alone can't show, and the thing that actually predicts whether a member's
// tap will get a fast callback (owner: "callback speed should be very very
// fast", "everything can get processed in milliseconds"). .unref() so this
// timer never keeps the process alive by itself.
let _eventLoopLagMs = 0;
(function trackEventLoopLag() {
  let last = Date.now();
  setInterval(() => {
    const now = Date.now();
    _eventLoopLagMs = Math.max(0, now - last - 1000);
    last = now;
  }, 1000).unref();
})();
// Live VPS health for the admin panel's Analytics tab (owner: "Make
// investment admin panel when l can see vps healthy or speed, in analytics
// so it will be live"). Deliberately admin-gated, not public like /health
// above -- process memory/load numbers are operational detail, not
// something to expose unauthenticated. Polled by the SAME 30s live-refresh
// tick renderAnalytics() already runs on, so "live" here means the same
// cadence as the rest of that tab, not a separate faster timer.
app.get('/admin/system-health', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const dbStart = Date.now();
    const dbUp = await pingDb();
    const dbPingMs = Date.now() - dbStart;
    const memTotal = os.totalmem(), memFree = os.freemem();
    const mem = process.memoryUsage();
    res.json({
      status: 'success',
      uptimeSec: Math.floor(process.uptime()),
      cpuCount: os.cpus().length,
      loadAvg: os.loadavg(), // [1m, 5m, 15m]
      memTotalBytes: memTotal,
      memFreeBytes: memFree,
      memUsedPct: Math.round(((memTotal - memFree) / memTotal) * 100),
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
      eventLoopLagMs: _eventLoopLagMs,
      db: { up: dbUp, pingMs: dbPingMs },
    });
  } catch (e) { console.error('System health error:', e.message); res.status(500).json({ status: 'error', message: e.message }); }
});
// Cross-checks every one of a user's own stored running totals --
// walletBalance, totalDeposited, totalEarned, totalInvested -- against what
// the real transaction/investment records actually add up to, and flags any
// mismatch (owner: "abnormal counts... should be bugged out... everything
// should be connected perfectly" — previously this only checked
// walletBalance, so a drifted totalDeposited/totalEarned/totalInvested
// (however it happened -- a missed increment, a stale write, a manual DB
// edit) could sit there indefinitely with nothing ever surfacing it). This
// tool's whole job is to SURFACE corruption, not hide or guess-fix it --
// each mismatch names the field, what's stored, and what the ledger says it
// should be, so a huge, out-of-place number like "1,000,000,500" shows up
// as an exact, explained diff instead of just looking odd on a stat card.
// Also flags 3 qualitative problems that a pure number-mismatch check can't
// catch by itself, ported from the sibling Space8 project's own integrity
// audit (already battle-tested there against this exact class of bug):
// duplicate_credit (the same deposit `ref` credited more than once -- the
// literal double-credit race CLAUDE.md's money-safety invariants exist to
// prevent, so a regression here is exactly what this tool should catch),
// negative_balance (should be structurally impossible if every debit path
// checks funds first -- a real one means a debit path skipped that check),
// and registration_incomplete (a profile that exists but never finished
// /register, invisible to any referrer's team, given an hour's grace so
// someone mid-signup right now isn't flagged).
app.get('/admin/integrity', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const [usersSnap, txSnap, { totals: realTotals, invested: realInvested, withdrawn: realWithdrawn }] = await Promise.all([
      db.collection('users').limit(10000).get(),
      db.collection('transactions').limit(200000).get(),
      computeRealTotals(),
    ]);
    // walletBalance is checked against the FULL ledger (every transaction
    // type, deposits/earnings positive, investments/withdrawals/debits
    // negative -- see how each is written) since it's the live net balance,
    // not a lifetime-income-only figure.
    const ledgerByUser = {};
    const refSeen = {}; // `${userId}::${ref}` -> count, deposits only (the only type with a real, reusable ref field)
    txSnap.forEach(d => {
      const t = d.data();
      if (!t.userId) return;
      ledgerByUser[t.userId] = (ledgerByUser[t.userId] || 0) + walletLedgerAmount(t);
      if (t.ref && t.type === 'deposit') {
        const key = t.userId + '::' + t.ref;
        refSeen[key] = (refSeen[key] || 0) + 1;
      }
    });
    const mismatches = [];
    const alerts = [];
    Object.entries(refSeen).forEach(([key, times]) => {
      if (times > 1) {
        const [userId, ref] = key.split('::');
        alerts.push({ kind: 'duplicate_credit', userId, ref, times });
      }
    });
    const now = Date.now();
    usersSnap.forEach(d => {
      const u = d.data();
      const phone = u.phone || '';
      const row = realTotals[d.id] || { deposited: 0, earned: 0 };
      const bal = finiteMoney(u.walletBalance);
      const checks = [
        { field: 'walletBalance', stored: bal, real: ledgerByUser[d.id] || 0 },
        { field: 'totalDeposited', stored: finiteMoney(u.totalDeposited), real: row.deposited },
        { field: 'totalEarned', stored: finiteMoney(u.totalEarned), real: row.earned },
        { field: 'totalInvested', stored: finiteMoney(u.totalInvested), real: realInvested[d.id] || 0 },
        // subagent-audit-caught: totalWithdrawn had zero coverage here before
        // -- a drift in it (e.g. the exact processWithdrawalCore locking gap
        // Round 59 fixed) would sit silently forever, since the ONLY tool
        // that ever recomputed it was the single-user repair-ledger, which
        // nobody has a reason to run unless the audit itself flags a problem.
        { field: 'totalWithdrawn', stored: finiteMoney(u.totalWithdrawn), real: realWithdrawn[d.id] || 0 },
      ];
      for (const c of checks) {
        if (Math.abs(c.stored - c.real) > 1) mismatches.push({ userId: d.id, phone, field: c.field, stored: c.stored, real: c.real, diff: c.stored - c.real });
      }
      if (bal < 0) alerts.push({ kind: 'negative_balance', userId: d.id, phone, balance: bal });
      if (!u.registrationDone && (now - tsMillis(u.createdAt)) / 3600000 > 1)
        alerts.push({ kind: 'registration_incomplete', userId: d.id, phone, hours: Math.round((now - tsMillis(u.createdAt)) / 3600000) });
    });
    res.json({ status: 'success', checked: usersSnap.size, mismatches, alerts });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Single source of truth for what totalDeposited/totalEarned/totalInvested
// SHOULD be, derived from the real transaction/investment records rather
// than the incremental counters on the user doc. Shared by recountAllTotals
// (which writes the fix) and /admin/integrity (which only reports the gap)
// so the two can never quietly disagree about what "correct" means.
// Single-user version of computeRealTotals() below -- a per-user filtered
// query rather than a platform-wide scan, so it stays fresh even when
// called deep inside a loop over many users (see recountAllTotals()'s own
// use of this). MUST stay in lockstep with computeRealTotals()'s formulas
// (same earning-type list, same admin_credit inclusion, same
// totalWithdrawn-from-net-not-gross logic) or the two tools would
// contradict each other about what "correct" means.
// Every transaction type that counts toward totalEarned -- MUST stay in
// lockstep across every place that decides what "earned" means
// (computeUserRealTotals, computeRealTotals, and /admin/user/detail's own
// earnedBreakdown below), or the admin panel could show a per-source
// breakdown that doesn't actually add up to the "Cashback earned" total
// sitting right above it. Named for what it actually is (every earning
// source, not just investment cashback) since the admin UI's "Cashback
// earned" label is a real misnomer -- this field is cashback PLUS
// referral commission PLUS gift-code/team-reward
// bonuses, all folded into one number.
const EARNING_TX_TYPES = ['cashback', 'commission', 'team_reward', 'promocode', 'mission_salary', 'mission_deposit_reward', 'order_gift', 'app_claim', 'checkin', 'referral_target'];
async function computeUserRealTotals(userId) {
  const [txSnap, invSnap, witSnap] = await Promise.all([
    db.collection('transactions').where('userId', '==', userId).limit(50000).get(),
    db.collection('investments').where('userId', '==', userId).get(),
    db.collection('withdrawals').where('userId', '==', userId).where('status', 'in', ['processing', 'processed']).limit(5000).get(),
  ]);
  let deposited = 0, earned = 0;
  txSnap.forEach(d => {
    const t = d.data();
    // deposit_reversal carries a negative amount (a manual correction row)
    // and must be included here or a later "Recalculate totals" run would
    // silently wipe the correction back out.
    if (t.type === 'deposit' || t.type === 'deposit_reversal') deposited += walletLedgerAmount(t);   // admin_credit is a gift: not a deposit
    else if (EARNING_TX_TYPES.includes(t.type)) earned += finiteMoney(t.amount);
  });
  let invested = 0;
  invSnap.forEach(d => { invested += finiteMoney(d.data().amount); });
  let withdrawn = 0;
  witSnap.forEach(d => { withdrawn += finiteMoney(d.data().net); });
  return { deposited, earned: round2(earned), invested, withdrawn };
}
async function computeRealTotals() {
  const [txSnap, invSnap, witSnap] = await Promise.all([
    db.collection('transactions').limit(200000).get(),
    db.collection('investments').limit(50000).get(),
    // subagent-audit-caught: totalWithdrawn was the one lifetime stat this
    // shared "what's actually correct" function never computed at all --
    // /admin/integrity never checked it and "Recalculate totals" never
    // repaired it, so a drift here (exactly the kind Round 59's
    // processWithdrawalCore locking fix was closing off a NEW source of)
    // had zero audit coverage; only the single-user /admin/user/repair-ledger
    // tool had its own, separately-written copy of this same formula.
    // Scoped to processing/processed exactly like that tool, for the same
    // reason its own comment gives: live crediting increments
    // totalWithdrawn the moment a payout is marked 'processing', not only
    // once it reaches 'processed'.
    db.collection('withdrawals').where('status', 'in', ['processing', 'processed']).limit(200000).get(),
  ]);
  const totals = {};
  txSnap.forEach(d => {
    const t = d.data();
    if (!t.userId) return;
    const row = totals[t.userId] || (totals[t.userId] = { deposited: 0, earned: 0 });
    // deposit_reversal carries a negative amount (a manual correction row)
    // and must be included here for the same reason as computeUserRealTotals().
    if (t.type === 'deposit' || t.type === 'deposit_reversal') row.deposited += walletLedgerAmount(t);   // admin_credit is a gift: not a deposit
    // Every income source that credits totalEarned live must be summed
    // here too, or a "Recalculate totals" run silently wipes it back to
    // zero — cashback/commission/team_reward (Task Center)/promocode
    // (gift codes).
    if (EARNING_TX_TYPES.includes(t.type)) row.earned += finiteMoney(t.amount);
  });
  const invested = {};
  invSnap.forEach(d => {
    const inv = d.data();
    if (!inv.userId) return;
    invested[inv.userId] = (invested[inv.userId] || 0) + finiteMoney(inv.amount);
  });
  const withdrawn = {};
  witSnap.forEach(d => {
    const w = d.data();
    if (!w.userId) return;
    withdrawn[w.userId] = (withdrawn[w.userId] || 0) + finiteMoney(w.net);
  });
  return { totals, invested, withdrawn };
}
// Rebuilds totalDeposited/totalEarned/totalInvested/totalWithdrawn from the real ledger/investments --
// the source of truth -- rather than trusting drifted incremental counters.
// The admin UI's "Recalculate totals" button has always claimed all four;
// this used to only actually rebuild the first two (Codex-caught, round 19).
async function recountAllTotals() {
  return withLock('totals-recount', async () => {
    const { totals, invested, withdrawn } = await computeRealTotals();
    let updated = 0, investedFixed = 0, teamCountsFixed = 0;
    const usersSnap = await db.collection('users').limit(10000).get();

    // Cheap in-memory pre-filter for teamL1/L2/L3Count, reusing usersSnap's
    // own docs instead of paying for a second users query. childrenOf maps
    // referrerId -> [childId,...] straight from every doc's own referredBy
    // field, so L1/L2/L3 for any user in THIS snapshot can be derived by
    // walking the map instead of re-querying -- same snapshot-then-
    // live-reverify pattern as moneyLooksStale below: this
    // is only ever used to decide WHETHER a user might be stale, never
    // trusted as the value to write. A genuinely stale user gets its counts
    // rebuilt fresh from the live referredBy chain via the already-existing
    // recomputeTeamCounts() (subagent-audit-caught Finding #6, see its own
    // comment above) -- reused rather than duplicated, so this and
    // /admin/user/delete can never disagree about how a team count is
    // derived.
    const childrenOf = new Map();
    for (const d of usersSnap.docs) {
      const parent = d.data().referredBy;
      if (!parent) continue;
      if (!childrenOf.has(parent)) childrenOf.set(parent, []);
      childrenOf.get(parent).push(d.id);
    }
    function snapshotTeamCounts(rootId) {
      let ids = [rootId];
      const counts = [0, 0, 0];
      for (let level = 0; level < 3; level++) {
        if (!ids.length) break;
        const next = [];
        for (const id of ids) next.push(...(childrenOf.get(id) || []));
        counts[level] = next.length;
        ids = next;
      }
      return counts;
    }

    for (const doc of usersSnap.docs) {
      const row = totals[doc.id] || { deposited: 0, earned: 0 };
      const realInvestedSnapshot = invested[doc.id] || 0;
      const realWithdrawnSnapshot = withdrawn[doc.id] || 0;
      const u = doc.data();

      // subagent-audit-caught HIGH bug (Finding #4): this used to write the
      // platform-wide computeRealTotals() SNAPSHOT's deposited/earned/
      // invested/withdrawn figures straight into the user doc, guarded only
      // by the bal:<userId> lock around the write itself -- never
      // re-verified against what actually landed between that upfront
      // snapshot and this specific user's turn in a loop spanning up to
      // 10,000 users. A live cashback/commission/deposit/withdrawal/
      // mission/gift-code credit in that window got silently baked over by
      // the stale value. So: use the snapshot only
      // as a cheap pre-filter for whether this user might need touching,
      // then re-derive the real figures fresh via computeUserRealTotals()
      // and re-read the doc fresh, both INSIDE the bal:<userId> lock,
      // immediately before writing.
      const moneyLooksStale = finiteMoney(u.totalDeposited) !== row.deposited ||
        round2(u.totalEarned) !== round2(row.earned) ||
        finiteMoney(u.totalInvested) !== realInvestedSnapshot ||
        finiteMoney(u.totalWithdrawn) !== realWithdrawnSnapshot;
      let moneyWrote = false, investedChanged = false;
      if (moneyLooksStale) {
        // Per-user bal:<userId>, not the outer 'totals-recount' lock this
        // whole function holds -- that lock only serializes recount runs
        // against each other, not against a live credit landing on this one
        // user, which is exactly the race this fresh re-check closes.
        // Scoped per-user, not held for the whole loop, so one recount run
        // doesn't serialize every user's money ops platform-wide for its
        // full duration.
        await withLock('bal:' + doc.id, async () => {
          const fresh = await computeUserRealTotals(doc.id);
          const freshDoc = await doc.ref.get();
          const fd = freshDoc.exists ? freshDoc.data() : {};
          const moneyUpdate = {};
          if (finiteMoney(fd.totalDeposited) !== fresh.deposited) moneyUpdate.totalDeposited = fresh.deposited;
          if (round2(fd.totalEarned) !== round2(fresh.earned)) moneyUpdate.totalEarned = round2(fresh.earned);
          if (finiteMoney(fd.totalInvested) !== fresh.invested) { moneyUpdate.totalInvested = fresh.invested; investedChanged = true; }
          if (finiteMoney(fd.totalWithdrawn) !== fresh.withdrawn) moneyUpdate.totalWithdrawn = fresh.withdrawn;
          if (Object.keys(moneyUpdate).length) {
            await doc.ref.update(moneyUpdate);
            moneyWrote = true;
          }
        });
      }

      // Team counts -- see snapshotTeamCounts()'s own comment above for why
      // this is a pre-filter, not the write itself. u (this user's doc data,
      // read at the top of this loop iteration) is stale by the time we get
      // here in exactly the same sense moneyLooksStale
      // already tolerates -- recomputeTeamCounts() re-derives from the live
      // referredBy chain, not from usersSnap, so a live signup/deletion
      // landing mid-run can only ever be caught fresh, never baked over.
      const [snapL1, snapL2, snapL3] = snapshotTeamCounts(doc.id);
      const teamCountsLookStale = (u.teamL1Count || 0) !== snapL1 ||
        (u.teamL2Count || 0) !== snapL2 || (u.teamL3Count || 0) !== snapL3;
      let wroteTeamCounts = false;
      if (teamCountsLookStale) {
        await recomputeTeamCounts(doc.id);
        wroteTeamCounts = true;
      }

      if (moneyWrote || wroteTeamCounts) {
        updated++;
        if (investedChanged) investedFixed++;
        if (wroteTeamCounts) teamCountsFixed++;
      }
    }
    return { ok: true, updated, investedFixed, teamCountsFixed };
  });
}
app.get('/admin/users/recount', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const result = await recountAllTotals();
    logAdminAction(req, 'totals_recounted', result);
    res.json({ status: 'success', ...result });
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});

app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.too.large') return res.status(413).json({ status: 'error', message: 'Request is too large' });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ status: 'error', message: 'Malformed request body' });
  console.error('Unhandled request error:', err && err.message);
  res.status(500).json({ status: 'error', message: 'Something went wrong' });
});

// ── RECONCILERS ──
// Recharges are credited by hand-checked bank / mobile-money orders (see the manual block), so the only thing left to heal here is a credit
// that was claimed but whose wallet write failed (needsManualCredit): retried every tick so it never waits for the member to come back.
async function reconcilePendingDeposits() {
  let settled = 0;
  try {
    const stuckSnap = await db.collection('pendingDeposits').where('needsManualCredit', '==', true).limit(50).get();
    for (const doc of stuckSnap.docs) { if (await creditDeposit(doc).catch(() => false)) settled++; }
  } catch (e) { console.error('Reconcile deposits error:', e.message); }
  return settled;
}
async function reconcilePendingWithdrawals() {
  // Payouts are made by hand, so nothing is waiting on a provider; only a request that was cut off while being created is healed here.
  try { await reconcileWithdrawalCreations(); } catch (e) { console.error('Reconcile withdrawals error:', e.message); }
  return 0;
}
// Withdrawals left 'declined' with refundPending:true -- the wallet-side
// refund itself failed after the decline was already committed (see
// declineWithdrawalAndRefund's own comment). Retried every reconciler tick
// regardless of which caller originally declined it.
async function reconcileStuckWithdrawalRefunds() {
  let settled = 0;
  try {
    const snap = await db.collection('withdrawals').where('refundPending', '==', true).limit(50).get();
    for (const doc of snap.docs) {
      const w = doc.data();
      const refunded = await withLock('bal:' + w.userId, () => completeWithdrawalRefund(doc.ref, w.userId));
      // Closes the loop for a refund that failed at decline time and only
      // just now caught up here: the transaction-ledger row was correctly
      // left un-zeroed by finalizeWithdrawalTransactionRecord back then
      // (see its own comment) specifically so this moment — refund
      // actually confirmed — is what finally zeroes it, not the decline
      // itself.
      if (refunded) await finalizeWithdrawalTransactionRecord(doc.id, 'declined', true);
      settled++;
    }
  } catch (e) { console.error('Reconcile stuck withdrawal refunds error:', e.message); }
  return settled;
}
// Codex-caught real bug: this always requested the oldest 500
// commissionPending==true rows, ordered ascending -- fine as long as
// everything it finds actually resolves within a tick or two. But
// creditReferralCommission() now deliberately leaves commissionPending
// true for as long as a buyer/referrer stays banned (see its own
// comments -- Round 79 and this round's own fix), which real bans can be
// permanent. If 500+ old investments ever end up stuck that way at once,
// this query would return the SAME stuck 500 every single tick forever,
// permanently starving any genuinely newer pending commission (a real
// first-ever attempt, or one that failed transiently) that sits beyond
// that fixed window -- it would simply never be reached. Excluding rows
// already flagged commissionBanBlocked (set by creditReferralCommission
// itself whenever it leaves early because of an active ban) keeps this
// fast, frequent (30s) sweep free to reach genuinely new/transiently-
// failed rows. Blocked rows aren't abandoned -- see
// reconcileBlockedCommissions() below, a separate, much less frequent
// sweep that gives them a real chance to resolve once unbanned without
// spamming this query every tick in the meantime.
async function reconcileCommissions() {
  try {
    const snap = await db.collection('investments').where('commissionPending', '==', true).where('commissionBanBlocked', '!=', true).orderBy('createdAt', 'asc').limit(500).get();
    for (const doc of snap.docs) {
      const inv = doc.data();
      await creditReferralCommission(doc.id, inv.userId, inv.amount).catch(e => console.error('Reconcile commission error:', e.message));
    }
    const deposits = await db.collection('pendingDeposits').where('commissionPending', '==', true).where('walletCredited', '==', true).where('commissionBanBlocked', '!=', true).orderBy('createdAt', 'asc').limit(500).get();
    for (const doc of deposits.docs) {
      await creditDepositReferralCommission(doc.id, doc.data().userId).catch(e => console.error('Reconcile deposit commission error:', e.message));
    }
  } catch (e) { console.error('Reconcile commissions error:', e.message); }
}
// Slow-lane counterpart to reconcileCommissions() above -- specifically
// re-checks rows THAT query deliberately skips (commissionBanBlocked:true).
// A ban/unban cycle is a human-timescale event, not something needing
// sub-minute responsiveness, so this runs far less often (see its own
// setInterval below) -- cheap insurance against the starvation risk above
// while still actually paying a referrer the moment they're unbanned,
// rather than never looking at their investment again.
async function reconcileBlockedCommissions() {
  try {
    const snap = await db.collection('investments').where('commissionPending', '==', true).where('commissionBanBlocked', '==', true).limit(2000).get();
    for (const doc of snap.docs) {
      const inv = doc.data();
      await creditReferralCommission(doc.id, inv.userId, inv.amount).catch(e => console.error('Reconcile blocked commission error:', e.message));
    }
    const deposits = await db.collection('pendingDeposits').where('commissionPending', '==', true).where('walletCredited', '==', true).where('commissionBanBlocked', '==', true).limit(2000).get();
    for (const doc of deposits.docs) {
      await creditDepositReferralCommission(doc.id, doc.data().userId).catch(e => console.error('Reconcile blocked deposit commission error:', e.message));
    }
  } catch (e) { console.error('Reconcile blocked commissions error:', e.message); }
}
let _sweepingCashback = false, _lastFullCashbackSweep = 0;
// Every 0.5 s only the investments whose next payout time has come are looked at (a handful), instead of
// reading every running investment twice a second. A full pass still runs every 5 minutes as a safety net
// for any investment without a `nextPayoutAt`; settleInvestmentIfDue() does the real due-date arithmetic
// either way, so a wrong or missing `nextPayoutAt` can only delay a payout, never cause a wrong one.
async function reconcileCashback() {
  if (_sweepingCashback) return;
  _sweepingCashback = true;
  try {
    const full = Date.now() - _lastFullCashbackSweep > 5 * 60 * 1000;
    const snap = full
      ? await db.collection('investments').where('status', '==', 'active').orderBy('createdAt', 'asc').limit(5000).get()
      : await db.collection('investments').where('status', '==', 'active').where('nextPayoutAt', '<=', new Date()).orderBy('nextPayoutAt', 'asc').limit(1000).get();
    if (full) _lastFullCashbackSweep = Date.now();
    const sweepStart = Date.now();
    // The oldest product that was already due when this sweep began (for the timing line below).
    let oldestDue = Infinity;
    for (const d of snap.docs) { const t = tsMillis(d.data().nextPayoutAt); if (t && t <= sweepStart && t < oldestDue) oldestDue = t; }
    const paid = await settleMany(snap.docs);
    // One line per sweep that really paid something, so the pm2 log shows how punctual the payouts are.
    try {
      if (paid > 0 && oldestDue !== Infinity) {
        console.log(`Cashback sweep: paid ${paid} payment(s) in ${((Date.now() - sweepStart) / 1000).toFixed(1)}s; the oldest was due ${((sweepStart - oldestDue) / 1000).toFixed(1)}s before the sweep began, the last was paid ${((Date.now() - oldestDue) / 1000).toFixed(1)}s after its due time`);
      }
    } catch (_) {}
    // Many products can fall due in the same second. A full page means more are waiting: carry on at
    // once instead of waiting for the next 0.5 s tick, so the last member is paid seconds after the first, not minutes.
    if (!full && snap.docs.length >= 1000) setImmediate(reconcileCashback);
  } catch (e) { console.error('Reconcile cashback error:', e.message); }
  finally { _sweepingCashback = false; }
}
// Pays due investments a few at a time (each one still settles under its own payout lock, and the wallet credit under
// the member's balance lock, so two products of one member simply queue; nothing here can pay twice).
// 12 at a time: with a database round trip of ~23 ms a payment (about 5 sequential database operations) takes ~115 ms, so 12 workers give ~100 payments a
// second, which is about where Atlas Flex's 500 operations a second begins to throttle (8 workers could not reach it). Each payment still runs under its own lock.
const CASHBACK_PARALLEL = 12;
async function settleMany(docs) {
  let next = 0, paid = 0;
  const worker = async () => {
    while (next < docs.length) {
      const doc = docs[next++];
      const r = await settleInvestmentIfDue(doc).catch(e => { console.error('Reconcile cashback error:', e.message); return false; });
      if (r === true) paid++;
    }
  };
  await Promise.all(Array.from({ length: Math.min(CASHBACK_PARALLEL, docs.length) }, worker));
  return paid;
}
// One-time catch-up at start: running investments created before `nextPayoutAt` existed get it.
async function backfillNextPayoutAt() {
  const snap = await db.collection('investments').where('status', '==', 'active').where('nextPayoutAt', '==', null).limit(5000).get();
  let n = 0;
  for (const d of snap.docs) {
    const x = d.data(), createdMs = tsMillis(x.createdAt);
    if (!createdMs) continue;
    await d.ref.update({ nextPayoutAt: new Date(payoutDueAtMs(createdMs, (Number(x.payoutsMade) || 0) + 1)) }); n++;
  }
  return n;
}
// One-time move to the rolling 24-hour schedule: running investments carry a `nextPayoutAt` aimed at their next midnight (the older rule); it is recomputed
// so the 0.5 s sweep picks each one up 24 hours after its last due time. Settlement itself never depended on it (it re-derives what is
// due from the purchase time and the number of payments already made), so this only keeps payments on time.
// ONE PAYOUT NUMBER, ONE MEMBER, for numbers saved BEFORE that rule existed (owner: "let the server delete the number which was created later"):
// where two or more members hold the same wallet number, the member who saved it FIRST keeps it and the others' copies are deleted. A row with no
// time counts as the oldest. Nothing in flight changes (every withdrawal row carries its own copy of where it was sent). A member who lost their
// active card to this gets their oldest remaining card as the active one. Idempotent: runs at start-up and from the owner-only route below; what it
// removed is written to adminAuditLog ('shared_payout_numbers_removed') so it can be put back by hand.
async function dedupeSharedPayoutNumbers(trigger) {
  const snap = await db.collection('bankAccounts').get();
  const byPhone = new Map();
  for (const d of (snap.docs || [])) {
    const r = d.data();
    if (!r || !r.phone || !ALL_PAYOUT_NETWORKS.has(r.network)) continue;
    if (!byPhone.has(r.phone)) byPhone.set(r.phone, []);
    byPhone.get(r.phone).push({ ref: d.ref, id: d.id, r });
  }
  const removed = [], touched = new Set();
  for (const [phone, rows] of byPhone) {
    if (new Set(rows.map(x => x.r.userId)).size < 2) continue;
    await withLock('bank-dest:mm:' + phone, async () => {
      rows.sort((a, b) => (tsMillis(a.r.createdAt) - tsMillis(b.r.createdAt)) || (a.id < b.id ? -1 : 1));
      const keep = rows[0].r.userId;
      for (const x of rows) {
        if (x.r.userId === keep) continue;
        await x.ref.delete();
        removed.push({ userId: x.r.userId, accountId: x.id, network: x.r.network, holder: x.r.holder || '', phone, keptBy: keep, savedAtMs: tsMillis(x.r.createdAt) });
        touched.add(x.r.userId);
      }
    });
  }
  for (const uid of touched) {
    await withLock('bank-save:' + uid, async () => {
      const mine = await db.collection('bankAccounts').where('userId', '==', uid).get();
      const rows = (mine.docs || []).slice().sort((a, b) => (tsMillis(a.data().createdAt) - tsMillis(b.data().createdAt)) || (a.id < b.id ? -1 : 1));
      if (rows.length && !rows.some(d => d.data().isDefault === true)) await rows[0].ref.update({ isDefault: true });
    });
  }
  if (removed.length) {
    console.log(`Removed ${removed.length} payout number(s) saved later by a second member (${trigger})`);
    await db.collection('adminAuditLog').add({ actor: 'server', role: 'system', action: 'shared_payout_numbers_removed', meta: { trigger, removed }, createdAt: FieldValue.serverTimestamp() })
      .catch(e => console.warn('audit log write failed:', e.message));
  }
  return removed;
}
app.post('/admin/payout-numbers/dedupe', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { const removed = await dedupeSharedPayoutNumbers('owner'); logAdminAction(req, 'payout_numbers_dedupe', { removed: removed.length }); res.json({ status: 'success', removed: removed.length, details: removed }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not check the payout numbers' }); }
});
// One-time move to the MIDNIGHT schedule (earnings recorded at local midnight, paid to the balance at maturity): running investments carry a `nextPayoutAt`
// aimed 24 hours after their last due time (the previous rule); it is recomputed to the next midnight so the 0.5 s sweep picks each one up on time.
// Settlement itself never depended on it (it re-derives what is due from the purchase time and the number of earnings already recorded), and what an
// older version already paid day by day stays in `paidOut`, so the maturity credit only adds the rest: nobody is paid twice and nothing is lost.
async function migratePayoutsToMidnightOnce() {
  const marker = db.collection('meta').doc('payoutMidnightLocked');
  if ((await marker.get()).exists) return 0;
  const snap = await db.collection('investments').where('status', '==', 'active').limit(20000).get();
  let n = 0;
  for (const d of snap.docs) {
    const x = d.data(), createdMs = tsMillis(x.createdAt), made = Number(x.payoutsMade) || 0, total = Number(x.payoutsTotal) || 0;
    if (!createdMs || !total || made >= total) continue;
    await d.ref.update({ nextPayoutAt: new Date(payoutDueAtMs(createdMs, made + 1)) }); n++;
  }
  await marker.set({ at: new Date(), moved: n });
  return n;
}
async function migratePayoutsTo24hOnce() {
  const marker = db.collection('meta').doc('payoutRolling24h');
  if ((await marker.get()).exists) return 0;
  const snap = await db.collection('investments').where('status', '==', 'active').limit(20000).get();
  let n = 0;
  for (const d of snap.docs) {
    const x = d.data(), createdMs = tsMillis(x.createdAt), made = Number(x.payoutsMade) || 0, total = Number(x.payoutsTotal) || 0;
    if (!createdMs || !total || made >= total) continue;
    await d.ref.update({ nextPayoutAt: new Date(payoutDueAtMs(createdMs, made + 1)) }); n++;
  }
  await marker.set({ at: new Date(), moved: n });
  return n;
}
let _reconcilerRunning = false;
function runReconciler() {
  if (_reconcilerRunning) return;   // a slow pass must not let passes pile up on top of each other
  _reconcilerRunning = true;
  Promise.allSettled([
    reconcilePendingDeposits(),
    reconcilePendingWithdrawals().then(reconcileStuckWithdrawalRefunds),
  ]).then(() => reconcileCommissions()).catch(() => {}).finally(() => { _reconcilerRunning = false; });
}
// ── IN-MEMORY STATE SWEEPER ──
function sweepEphemeralState() {
  const now = Date.now();
  const dropStale = (map, maxAgeMs) => { for (const [k, ts] of map) if (now - ts > maxAgeMs) map.delete(k); };
  try {
    dropStale(_adminCreditDebounce, 5 * 60 * 1000);
    dropStale(_adminDebitDebounce, 5 * 60 * 1000);
    dropStale(_depAttemptsSucceededAt, 60 * 1000);
    for (const [uid, times] of _depAttempts) {
      const live = times.filter(t => now - t < 60000);
      if (live.length) _depAttempts.set(uid, live);
      else _depAttempts.delete(uid);
    }
    for (const [k, f] of _loginFails) {
      const locked = f.lockedUntil && f.lockedUntil > now;
      if (!locked && now - (f.ts || 0) > 15 * 60 * 1000) _loginFails.delete(k);
    }
  } catch (e) { console.error('State sweep error:', e.message); }
}

// The Telegram bot (telegram.js): looks after the group, welcomes newcomers, and gives members check-in and referral-target rewards in a private chat.
// It reads Telegram only when TELEGRAM_BOT_TOKEN is set AND the owner switched it on in Admin > Telegram.
const telegramBot = require('./telegram.js')({ lean: REGION_IS_UG, app, db, FieldValue, withLock, getSettings, referralBlockedOf, verifyOwner, makeTreasureCode, memberAccountId, cleanPhone, eatNow, newStatementId, nowStr,
  money: n => String(currentRegion().currencySymbol || 'FCFA') + ' ' + Math.round(Number(n) || 0).toLocaleString('en-US'),
  phoneHint: lang => { const r = currentRegion(), pre = (Array.isArray(r.prefixes) ? r.prefixes.filter(Boolean) : []).join(lang === 'fr' ? ' ou ' : ' or '), n = r.localLength || 9;
    return lang === 'fr' ? `${n} chiffres${pre ? ' commençant par ' + pre : ''}` : `${n} digits${pre ? ' starting with ' + pre : ''}`; } });
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || '';
if (!MONGODB_URI && !usesLocalDb()) { console.error('MONGODB_URI env var is required (this server is still on MongoDB: run deploy/migrate-to-vps-db.sh to move it to the VPS)'); process.exit(1); }
connectMongo(MONGODB_URI)
  .then(() => {
    // Listens on the loopback address ONLY: the whole world reaches this server through nginx (rate limits, headers, the separate admin host), never
    // directly on this port. BIND_HOST can override it for a test box; do not set it on the VPS.
    const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';
    const httpServer = app.listen(PORT, BIND_HOST, () => console.log(`Snack backend listening on ${BIND_HOST}:${PORT}`));
    // nginx keeps connections to Node open (upstream keepalive); Node's own 5-second default would close them
    // under nginx's feet and now and then turn a request into a 502.
    httpServer.keepAliveTimeout = 65 * 1000;
    httpServer.headersTimeout = 66 * 1000;
    // A redeploy (pm2 restart on every push) stops taking new requests, lets the ones in flight finish (up to 10 s), then exits: members no
    // longer get a cut-off request in the middle of a purchase or withdrawal.
    let _stopping = false;
    const gracefulStop = sig => {
      if (_stopping) return; _stopping = true;
      console.log(sig + ': finishing the requests in flight, then stopping');
      try { telegramBot.stop(); } catch (_) {}
      try { realtime.stop(); } catch (_) {}
      httpServer.close(() => closeDb().catch(() => {}).then(() => process.exit(0)));   // the database is closed cleanly so the last writes are on the disk
      if (httpServer.closeIdleConnections) httpServer.closeIdleConnections();
      setTimeout(() => process.exit(0), 10000).unref();
    };
    process.on('SIGTERM', () => gracefulStop('SIGTERM'));
    process.on('SIGINT', () => gracefulStop('SIGINT'));
    // pm2 sendSignal SIGUSR2 <name> = take a dated backup of the VPS database now (deploy/backup-now.sh). Does nothing while on MongoDB.
    process.on('SIGUSR2', () => { try { backupNow().then(r => console.log('Backup written: ' + r.file + ' (' + r.docs + ' documents)'), e => console.error('Backup failed:', e.message)); } catch (e) { console.error('Backup failed:', e.message); } });
    try { realtime.start(storeHandle(), (c) => { if (c === 'settings' || c === 'payChannels' || c === 'messages') _settingsCacheTs = 0; if (c === 'products') _productsCacheTs = 0; if (c === 'banners') _bannerCacheTs = 0; }); } catch (e) { console.warn('live stream not started:', e && e.message); }
    telegramBot.start();   // reads Telegram only when TELEGRAM_BOT_TOKEN is set and the owner switched the bot on
    seedStarterAssetsOnce().then(n => { if (n) console.log(`Created ${n} starter assets (vip-1 to vip-10)`); }).catch(e => console.error('Starter assets:', e.message));
    setInterval(runReconciler, 30 * 1000);
    setInterval(autoApproveWithdrawalsTick, 1000);
    // Multi-account guard: members who already existed are covered too (their addresses and numbers on file are scanned a moment after start-up, then every 6 hours).
    setTimeout(() => scanReferralAbuse().catch(e => console.error('referral scan error:', e.message)), Number(process.env.SNACK_REFERRAL_SCAN_DELAY_MS) || 30000).unref();
    setInterval(() => scanReferralAbuse().catch(e => console.error('referral scan error:', e.message)), 6 * 3600 * 1000).unref();
    setTimeout(runReconciler, 15 * 1000);
    // Owner: "make sure there is perfect timing on maturity check, so cron
    // is 1/2 second." Safe to tighten from 1s to 500ms because
    // reconcileCashback() already guards itself against overlapping runs
    // (_sweepingCashback) -- a tick that's still mid-sweep when the next one
    // fires just no-ops instead of running concurrently, so halving the
    // interval can never cause two sweeps to race each other. Note for the
    // owner: this doubles how often the reconciler queries MongoDB Atlas
    // (still a single lightweight query -- .where('status','==','active'),
    // not a full-ledger scan) -- worth knowing on the M0 free tier, not
    // expected to be a real problem at Snow's current scale.
    startRewardRepair();
    migratePayoutsTo24hOnce().then(n => { if (n) console.log(`Moved ${n} running investments to the 24-hour payout schedule`); }).catch(e => console.error('24-hour schedule migration:', e.message)).then(() => migratePayoutsToMidnightOnce()).then(n => { if (n) console.log(`Moved ${n} running investments to the midnight schedule (paid at maturity)`); }).catch(e => console.error('Midnight schedule migration:', e.message)).then(() => backfillNextPayoutAt()).then(n => { if (n) console.log(`Set the next payout time on ${n} running investments`); }).catch(e => console.error('Backfill nextPayoutAt:', e.message)).then(() => { setInterval(reconcileCashback, 500); setTimeout(reconcileCashback, 500); });
    dedupeSharedPayoutNumbers('start-up').catch(e => console.error('Shared payout number clean-up:', e.message));
    setInterval(sweepEphemeralState, 5 * 60 * 1000);
    setInterval(sweepManualOrders, 5 * 60 * 1000);
    setInterval(sweepBankpayOrders, 5 * 60 * 1000);
    setInterval(() => { reconcileBankpayOrders().catch(() => {}); reconcileBankpayPayouts().catch(() => {}); }, BANKPAY_RECONCILE_MS);
    if (MARZ_REGION) { setInterval(() => { reconcileMarzDeposits().catch(() => {}); reconcileMarzPayouts().catch(() => {}); }, 30 * 1000); setTimeout(() => { reconcileMarzDeposits().catch(() => {}); reconcileMarzPayouts().catch(() => {}); }, 8000).unref(); }
    if (MARZ_REGION) setInterval(() => { reconcilePesajetFast().catch(() => {}); }, PESAJET_FAST_MS);
    setInterval(reconcileBlockedCommissions, 5 * 60 * 1000);
  })
  .catch(e => { console.error('Mongo connection failed:', e.message); process.exit(1); });
