// Password hashing (scrypt) and other helper work runs on Node's helper threads (4 by default). Set before anything uses them, so the auto-deploy's
// plain `pm2 reload` picks it up too: twice the CPU count, between 4 and 16 (an environment value, if one is set, wins).
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = String(Math.min(16, Math.max(4, require('os').cpus().length * 2)));
const sessionPolicy = require('./session-policy');
const { createFailGuard } = require('./security-guard');
const totp = require('./totp');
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
// A route that is `async` and throws before it has answered would leave the caller waiting for ever (Express 4 does not look at the promise a route
// returns). Every route and middleware registered below is wrapped once, here: an error that escapes is logged with its route and the caller gets a
// plain 500; if the answer was already sent (a webhook acknowledged first) it is only logged.
function guardRoute(h) {
  if (typeof h !== 'function' || h.length > 3 || h.__guarded) return h;
  const g = function (req, res, next) {
    let r;
    try { r = h.call(this, req, res, next); } catch (e) { return next(e); }
    if (r && typeof r.catch === 'function') r.catch(e => {
      console.error('Route error:', req.method, req.path, e && e.message);
      if (!res.headersSent) { try { res.status(500).json({ status: 'error', message: 'Something went wrong. Please try again.' }); } catch (_) {} }
    });
  };
  g.__guarded = true;
  return g;
}
for (const m of ['get', 'post', 'put', 'delete', 'use', 'all']) {
  const orig = app[m].bind(app);
  app[m] = (...args) => orig(...args.map(x => Array.isArray(x) ? x.map(guardRoute) : guardRoute(x)));
}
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

// This process is reached ONLY via api.SMARTAI_DOMAIN now (see
// deploy/nginx-smartai.conf.template -- app./qumx. each get their own nginx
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
// token), not shared IP -- Ugandan carrier-NAT puts many real users behind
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
// Ugandan mobile carriers NAT many real members behind one IP (see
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
const LIVE_POLL_ROUTES = new Set(['/account', '/public/settings', '/investments', '/public/products', '/team/stats', '/transactions']);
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
app.use('/admin/', (req, res, next) => (req.path === '/live' ? adminLiveLimiter(req, res, next) : adminLimiter(req, res, next)));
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
['/withdraw/request', '/invest/create', '/lucky/flip', '/deposit/manual/order', '/deposit/manual/submit', '/bank/save', '/register', '/redeem', '/agent/claim']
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
const IMAGE_BODY_ROUTES = new Set(['/admin/products/save', '/admin/banner/set', '/admin/help-banner/set', '/admin/announcement-image/set', '/admin/smartai-image/set', '/admin/app-icon/set']);
const HUGE_JSON_ROUTES = new Set(['/admin/about-html/set', '/admin/guide/set', '/admin/guide/pdf/set']);
// The GitHub deploy hook is signed over the raw request bytes, so the raw buffer is kept for that one path only.
const RAW_BODY_ROUTES = new Set(['/deploy/webhook']);
const keepRawBody = (req, res, buf) => { if (RAW_BODY_ROUTES.has(req.path)) req.rawBody = buf; };
const rawJsonParser = express.json({ limit: '1mb', verify: keepRawBody });   // GitHub's push payload (up to 20 commits with file lists) is larger than 64 kB
app.use((req, res, next) => (RAW_BODY_ROUTES.has(req.path) ? rawJsonParser : HUGE_JSON_ROUTES.has(req.path) ? hugeJsonParser : IMAGE_BODY_ROUTES.has(req.path) ? bigJsonParser : smallJsonParser)(req, res, next));
app.use(express.urlencoded({ extended: true, limit: '64kb' }));

// Smart AI runs entirely on one Hostinger VPS -- backend (pm2, :3000) and both
// static frontends (nginx, app./admin. subdomains) on the same box. The
// browser still treats app./admin. as cross-origin from api. (different
// subdomains are different origins), so their exact origins must be listed
// here. Get this wrong and the failure is deeply misleading: the `cors`
// middleware answers an unlisted origin with NO CORS headers at all, the
// browser blocks the response, and the app reports its own generic "Network
// error. Check your connection." -- identical to a real connectivity
// problem, on a backend that is actually up and healthy. If a Smart AI screen
// ever reports a network error while the server is fine, check this list
// FIRST.
//
// Snow's own live domain (chn-snow2beer.com) was deliberately dropped from
// this copy -- it has no business reaching Smart AI's database.
const CORS_ALLOWED_ORIGINS = new Set([
  'https://smartai-platform.com', 'https://www.smartai-platform.com',
  // Owner, 2026-11-16: the domain he bought for Smart AI, used STRAIGHT (the bare domain, no app. in front); www. is allowed too in case he points it here.
  'https://smartai-hub.site', 'https://www.smartai-hub.site',
  // The real domain the owner actually bought (2026-09-29). app./qumx.
  // are the two frontend subdomains nginx-smartai.conf.template serves;
  // api. itself never needs to be in this list (a same-origin API call
  // carries no Origin header requiring a CORS allowance). qumx. is the
  // admin panel's own subdomain -- deliberately a random 4-letter string,
  // not "admin", per the owner's own request once the domain went public
  // (see nginx-smartai.conf.template's matching comment); if it's ever
  // regenerated, this entry, the template, and the live certbot cert all
  // have to agree.
  // The live address (owner, 2026-10-07): app.smartai.example.com. mysmartai. was the planned name and stays allowed.
  'https://app.smartai.example.com', 'https://mysmartai.smartai.example.com',
  // Owner, 2026-10-11: the member app moved to app.smartai.example.com (app. stays as an extra address of the same app).
  'https://app.smartai.example.com',
  // Direct VPS frontend used while Smart AI is served/tested on port 8080.
  // Different ports are different browser origins, so without this exact
  // entry the member page loads but every API call to :3000 is blocked by CORS.
  'http://179.198.197.114:8100',
]);
// Suffix-matched hosts, for a platform that hands out subdomains under one
// shared suffix (Vercel's *.vercel.app, Cloudflare Pages' *.pages.dev,
// etc.) rather than a fixed origin -- not needed for Smart AI's own fixed VPS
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
// path/port stripped, so the owner can paste "https://smartai-platform.com/" or
// type "smartai-platform.com" and get the same result.
// Matching is EXACT hostname only -- no wildcards, no suffix matching. A
// suffix entry typed as ".com" would hand every site on the internet access
// to this backend, and there is no phrasing of that field that makes the
// mistake obvious enough to risk.
function normalizeAllowedHost(raw) {
  let s = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!s) return { skip: true };
  s = s.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
  if (!s) return { error: 'Enter a domain such as smartai-platform.com' };
  if (s.length > 253) return { error: `"${raw}" is too long to be a domain.` };
  if (s.includes('*')) return { error: `Wildcards are not allowed ("${raw}"). Add each domain on its own line.` };
  const labels = s.split('.');
  if (labels.length < 2) return { error: `"${raw}" is not a full domain. Use something like smartai-platform.com.` };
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
// "smartai-platform.com.evil.com" ends with ".evil.com", not
// ".smartai-platform.com".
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
// The server's clock on every reply (milliseconds since 1970): the app's clock-based checks follow the SERVER's time, not the phone's.
// While the owner's Delete database runs (a few seconds) nothing else may write: members get "try again", the admin panel and /health still answer.
let _dbWipeRunning = false;
app.use((req, res, next) => (_dbWipeRunning && req.path !== '/health' && !req.path.startsWith('/admin/')) ? res.status(503).json({ status: 'error', message: 'The system is being reset. Try again in a minute.' }) : next());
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
  exposedHeaders: ['X-Server-Time'],   // the app reads the server's clock from it, so the cash-out hours are right even on a phone whose own clock is wrong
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
    'Permissions-Policy': 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(self), payment=(), usb=()',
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
let pushAdminWhy = 'The server has no push key: FIREBASE_SERVICE_ACCOUNT is not set in the secrets file. On the VPS run: bash /srv/smartai-src/smartai/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT then pm2 restart smartai-server';
// The Firebase project the admin panel gets its device tokens from. The push
// key must belong to the SAME project, or every alert is refused.
const PUSH_PROJECT = 'chnpetrol';
// No push key in Smart AI's own secrets file: bring over the one a sibling app on this VPS already has for the same Firebase project (once; see push-key.js).
if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  try {
    const got = require('./push-key').borrowPushKey({ ownFile: process.env.SMARTAI_SECRETS_FILE || '/srv/smartai-secrets/secrets.local.js', project: PUSH_PROJECT });
    if (got) { process.env.FIREBASE_SERVICE_ACCOUNT = got.value; console.log('Admin push key: taken from ' + got.from + (got.saved ? ' and saved in the Smart AI secrets file' : ' (could not be saved; it will be taken again next start)')); }
  } catch (e) { console.warn('Admin push key: could not look for one (' + e.message + ')'); }
}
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
const { connectMongo, db, FieldValue, pingDb, writeVersions, changes: dbChanges, dbHandle } = require('./db');
const dbWipe = require('./db-wipe');

// ── CONFIG ──
const ADMIN_KEY   = process.env.ADMIN_KEY   || '';
// The domain whose random subdomains carry invite links (deploy/set-wildcard.sh saves it as SHARE_DOMAIN): https://tg9s.<domain>/#/inviteRegister?invitecode=CODE.
// Empty = invite links keep the address the app is open on.
const SHARE_DOMAIN = (() => {
  const d = String(process.env.SHARE_DOMAIN || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^\*\./, '').replace(/\/.*$/, '');
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d) ? d : '';
})();

// Smart AI runs for ONE country: Uganda (+256; its money is shown in US dollars, $, since 2026-11-30; owner's decision after the first screenshots, which carried a +234 look). SMARTAI_REGION=ng
// switches the same code to Nigeria (+234, naira, 9 or 10 digits); kept only because it is built and tested. Historical accounts with
// another currency remain in storage for review, but cannot transact.
const SMARTAI_REGIONS = {
  ng: { key: 'ng', name: 'Nigeria', currency: 'NGN', currencySymbol: '\u20a6', dialCode: '234', localLength: 10, localLengths: [9, 10], prefixes: [], utcOffsetMin: 60,
        active: true, isDefault: true },
  ug: { key: 'ug', name: 'Uganda', currency: 'USD', currencySymbol: '$', dialCode: '256', localLength: 9, localLengths: [9], prefixes: ['7'], utcOffsetMin: 180,
        active: true, isDefault: true },
};
const DEFAULT_REGION_KEY = SMARTAI_REGIONS[String(process.env.SMARTAI_REGION || '').toLowerCase()] ? String(process.env.SMARTAI_REGION).toLowerCase() : 'ug';
const DEFAULT_REGION = Object.freeze(SMARTAI_REGIONS[DEFAULT_REGION_KEY]);
let _mainAllowedHosts = [];
let _baseDomain = 'smartai-platform.com';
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
// it: those are gateway webhooks, the SMS forwarder and the health check,
// reporting money that has already moved. None of them arrives with a
// browser Origin anyway, but a domain rule must never be the thing that
// loses a payment.
app.use((req, res, next) => {
  if (GUARD_EXEMPT.has(req.path)) return next();
  if (!hostIsParked(requestHost(req))) return next();
  return res.status(403).json({
    status: 'error', code: 'HOST_PARKED',
    message: 'This address does not serve the app. Please open the correct Smart AI link.',
  });
});

// ── MAINTENANCE GATE ──
const MAINTENANCE_BLOCK = ['/account', '/invest', '/deposit', '/withdraw', '/register', '/bank', '/team', '/redeem', '/salary', '/checkin', '/agent'];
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
        message: s.maintenanceMsg || (brandName(s) + ' is under maintenance. Please check back shortly.') });
    }
  } catch (_) {}
  next();
});

// ── PLATFORM DEFAULTS ──
// Owner-supplied 2026-08-26 (see snow/CLAUDE.md "Platform rates" / "Product
// ladder"). Admin panel overrides live in the settings/products collections;
// these are only the boot fallback.
const DEFAULT_SETTINGS = {
  // ChocoMCC's own starting numbers (owner, 2026-11-09: "all should be for chocomcc"): top-up and cash-out minimum UGX 5,000, welcome gift UGX 7,000,
  // commissions 27 % / 2 % / 1 %, cash-out fee 15 %, 2 cash-outs a day (maxWithdrawalsPerDay below), daily check-in 250. Everything stays editable in the admin.
  withdrawFeePct: 15, minWithdraw: 5000, minDeposit: 5000,
  welcomeBonus: 7000, commL1: 27, commL2: 2, commL3: 1,
  // Task Center tiers (Rewards tab > Task Center): the team's total purchases decide which tiers are reached; each reached tier is claimed ONCE, for good.
  // Edited in the admin panel under Settings > Task Center tiers. `id` stays with a row when its numbers are edited, so an edit can never
  // let a member claim the same tier twice.
  salaryTiers: [
    { id: 's1', target: 500000, reward: 2000 }, { id: 's2', target: 1000000, reward: 4000 }, { id: 's3', target: 3000000, reward: 6000 },
    { id: 's4', target: 5000000, reward: 8000 }, { id: 's5', target: 10000000, reward: 10000 }, { id: 's6', target: 30000000, reward: 12000 },
    { id: 's7', target: 50000000, reward: 14000 },
  ],
  giftCodeHint: 'Enter gift code',   // codes are 10 capital letters and digits, e.g. 25LVI2IRLX (the old default said "T-XXXX", a format that does not exist)
  // Words laid over the Home banner picture (ChocoMCC's Home banner title and text); empty = nothing is drawn over the picture.
  homeBannerTitle: '', homeBannerText: '',
  // The Me page picture: how solid it is (0-100 percent) and how soft (0-40 px of blur). 100 / 0 shows the uploaded picture as it is.
  myBannerOpacity: 100, myBannerBlur: 0,
  // Icon sizes in pixels: bottom navigation, the four Home actions, the Me page tiles (the box around each icon follows the icon).
  navIconSize: 26, homeIconSize: 34, meIconSize: 36,
  withdrawWindowEnabled: false, withdrawOpenFrom: '09:00', withdrawOpenTo: '17:00',
  // Lucky Cards (Rewards tab): every credited recharge of at least luckyMinDeposit (0 = any amount) gives the member one flip of a 3 x 3 card board. A flip pays either
  // earnings (a whole amount between luckyMinAmount and luckyMaxAmount) or, luckyProductPct percent of the time, one of the products in luckyProducts (keys; none = earnings only).
  // luckyMinVip: the lowest VIP level allowed to flip (0 = everybody); a member below it keeps the chances they earned.
  luckyOn: true, luckyMinDeposit: 0, luckyMinAmount: 500, luckyMaxAmount: 5000, luckyMinVip: 0, luckyProductPct: 10, luckyProducts: [],
  shareMessage: 'Join me on {app}',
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
  baseDomain: 'smartai-platform.com',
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
  maxWithdrawalsPerDay: 2, requireInvestToWithdraw: true, usdtAutoCredit: true,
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
  supportTelegram: '', telegramGroup: '',
  // The welcome announcement dialog (ChocoMCC's): a switch, a title and a body of text; its picture is the 'announcement' banner, its two buttons are the WhatsApp and Telegram group links below.
  pageParticles: false,   // true = the dark particle background fills every page of the app (Admin > Banners > Animations)
  guidePdfVer: 0, guidePdfName: '',   // an uploaded PDF (content/guidePdf) that members download as it is, instead of the one built from the blocks; 0 = none
  guideOn: false, guideVer: 0,   // the "Download guide PDF" button on the welcome dialog; guideVer = when the guide was last saved (0 = none yet)
  annEnabled: false, annTitle: '', annBody: '',   // the text may hold :fire: style tokens, which the app draws as the owner's animated emojis (see ANN_EMOJI in the app)
  // Daily check-in (Rewards tab): the CALENDAR pays a rising ladder over a 30-day cycle (day 1 = first amount, day 9 = the first again, ...; a missed day starts over at day 1).
  // `checkinLadder` empty = every day pays the flat `dailyCheckin`; both empty / 0 = the card is off. The streak and the day are the member's own.
  checkinLadder: [100, 200, 300, 500, 600, 700, 800, 1000],
  dailyCheckin: 250,
  // More support links (Telegram channel, WhatsApp group and contact), the support hours, and the Terms & Rules text shown in the app. All plain text; a link must be http(s).
  telegramChannel: '', whatsappGroup: '', whatsappContact: '', supportHours: '', rulesText: '',
  signupJoin: 'auto',   // where a NEW member is sent once, right after signing up: auto (the first link set: WhatsApp group, Telegram group, Telegram channel), whatsappGroup, telegramGroup, telegramChannel or off
  // Owner: "l would like to also to edit the app name smartai, so make it when
  // it can be editable everywhere." The platform's own name, previously
  // written into about a dozen strings across the client by hand. It has a
  // real DEFAULT (unlike brandTagline, which is stored only if set) because
  // every screen that shows the name needs SOMETHING: a blank here would
  // paint an app with no name on it during the first boot after a bad save.
  // Length is capped in the update route -- the name goes into the Home
  // wordmark and the Account profile mark, where a long one wraps the layout.
  brandName: 'Smart AI',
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
// Placeholder catalog — Smart AI has no confirmed product names/images yet (see
// CLAUDE.md "Product config"). Formula reused from Snow: expectedReturn = price * 30
// over a 150-day cycle. Rename/replace images once the owner supplies real ones.
// Smart AI starts with NO built-in assets. The twelve placeholder "Product-N" rows this list used to
// carry came from another app (x30 over 150 days) and showed up in front of members until each one
// was deleted by hand. Every asset a member sees is now one the admin created in Products.
const DEFAULT_PRODUCTS = [];

// The active settings document is settings/main.
let _settingsCache = null, _settingsCacheTs = 0;
async function getSettings() {
  if (_settingsCache && Date.now() - _settingsCacheTs < 60 * 1000) return _settingsCache;
  try {
    const snap = await db.collection('settings').doc('main').get();
    const stored = snap.exists ? snap.data() : {};
    _settingsCache = Object.assign({}, DEFAULT_SETTINGS, stored);
    if (String(_settingsCache.giftCodeHint).trim() === 'Enter gift code (T-XXXX)') _settingsCache.giftCodeHint = DEFAULT_SETTINGS.giftCodeHint;   // an install that still holds the old wrong default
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
// The admin-uploaded pictures (Admin > Banners), the ones the member app really shows: one slot for every banner the app draws (as in ChocoMCC, where the
// owner can replace every banner): Login banner (authhero) and circle logo (authlogo), AI Robots (shopbanner), Team (teambanner),
// Me page (mybanner), the logo beside the phone number (profilelogo), Add Funds (depositbanner), Cash Out (withdrawbanner), Support (supportbanner), About
// (aboutbanner), Ledger (recordsbanner) and Payout Account (bindbankbanner).
// The Home banner and the welcome picture have their own routes. Stored in the 'banners' collection as `smartai-<slot>`, cached for 60 s.
// Transparent cut-out ICONS the owner uploads in the admin panel (Banners > Icons); the panel removes each picture's background and crops it
// tight before saving, so these are always PNGs. To add an icon, add its name here AND its label in admin-src (SMARTAI_ICON_LABELS).
// The last eight are the owner's ANIMATIONS (the three Team-page level medals, the dots loader, the gift box, the opened gift, the payment tick and cross): a picture uploaded for one stands still in its place, Remove ("Back to default") brings the animation back.
const SMARTAI_ICON_SLOTS = ['home', 'robots', 'income', 'share', 'teamnav', 'my', 'deposit', 'withdraw', 'gift', 'support', 'ledger', 'team', 'payout', 'security', 'about', 'rules', 'download', 'signout', 'level1', 'level2', 'level3', 'loader', 'tick', 'cross', 'paylogo'];
// The pictures members get (all of these go to /public/smartai-images).
const SMARTAI_BANNER_SLOTS = ['authhero', 'authlogo', 'profilelogo', 'teambanner', 'mybanner', 'aboutbanner',
  'shopbanner', 'depositbanner', 'withdrawbanner', 'supportbanner', 'recordsbanner', 'bindbankbanner'];
const SMARTAI_IMAGE_SLOTS = [...SMARTAI_BANNER_SLOTS, ...SMARTAI_ICON_SLOTS];
const _smartaiImageCache = {};
async function getSmartAIImage(slot) {
  if (!SMARTAI_IMAGE_SLOTS.includes(slot)) return null;
  const cached = _smartaiImageCache[slot];
  if (cached && Date.now() - cached.ts < 60 * 1000) return cached.image;
  let image = null;
  try {
    const ref = db.collection('banners').doc('smartai-' + slot);
    const snap = await ref.get();
    image = (snap.exists && snap.data().image) || null;
  } catch (_) { image = cached ? cached.image : null; }
  _smartaiImageCache[slot] = { image, ts: Date.now() };
  return image;
}
// { slot: picture-or-null } for a list of slots, read together.
async function getSmartAIImages(slots) {
  const list = await Promise.all(slots.map(getSmartAIImage));
  const out = {}; slots.forEach((k, n) => { out[k] = list[n] || null; });
  return out;
}
// ── BRAND ASSETS: the installed-app icon ──
//
// Unlike every other admin image in this file, this is NOT read by the
// app's own JavaScript -- it's read by Android/Chrome out of manifest.json
// when a member installs the app. That consumer can't use a data: URI and
// runs no line of our code, so it has to be a real image FILE at a fixed,
// permanent URL. That is what this serves, and it is why it can't just be
// one more slot on /public/smartai-images.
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
// ── The launcher's ROUND icon ──
// An installed app's icon is cut to the phone's own shape (a circle on many phones) ONLY when the manifest says it is `maskable`. An icon listed as `any` is shown
// whole, as a square sitting inside a white shape: "the app icon is not round". The maskable one is made here from the app icon itself (the owner's upload or the
// stock one), so a new upload follows automatically: the picture is scaled to 74% and the border is filled by stretching its own edge pixels outwards (the icon is a
// full-bleed picture, so there is no seam), which keeps the robot inside the safe circle the launcher keeps. Plain Node (zlib): 8-bit, not interlaced, RGB or RGBA.
function pngDecodeRGBA(buf) {
  if (!buf || buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  let off = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0; const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8), data = buf.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; interlace = data[12]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!w || !h || w > 4096 || h > 4096 || depth !== 8 || interlace !== 0 || (ctype !== 2 && ctype !== 6)) return null;
  const bpp = ctype === 6 ? 4 : 3, stride = w * bpp;
  let raw; try { raw = require('zlib').inflateSync(Buffer.concat(idat)); } catch (_) { return null; }
  if (raw.length < (stride + 1) * h) return null;
  const px = Buffer.alloc(w * h * 4), prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = row[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; px[o] = cur[x * bpp]; px[o + 1] = cur[x * bpp + 1]; px[o + 2] = cur[x * bpp + 2]; px[o + 3] = bpp === 4 ? cur[x * bpp + 3] : 255; }
    cur.copy(prev);
  }
  return { w, h, px };
}
function pngEncodeRGBA(w, h, px) {
  const zlib = require('zlib'), raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function makeMaskablePng(buf, scale) {
  const img = pngDecodeRGBA(buf); if (!img) return null;
  const k = scale || 0.74, W = img.w, H = img.h, iw = Math.round(W * k), ih = Math.round(H * k), out = Buffer.alloc(W * H * 4);
  // the picture shrunk to iw x ih by averaging (area sampling), read with the coordinates clamped to its edges: outside it the edge pixels simply continue
  const sample = (x, y) => {
    const cx = Math.min(iw - 1, Math.max(0, x)), cy = Math.min(ih - 1, Math.max(0, y));
    const x0 = Math.floor(cx * W / iw), x1 = Math.max(x0 + 1, Math.floor((cx + 1) * W / iw)), y0 = Math.floor(cy * H / ih), y1 = Math.max(y0 + 1, Math.floor((cy + 1) * H / ih));
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let yy = y0; yy < y1 && yy < H; yy++) for (let xx = x0; xx < x1 && xx < W; xx++) { const o = (yy * W + xx) * 4; r += img.px[o]; g += img.px[o + 1]; b += img.px[o + 2]; a += img.px[o + 3]; n++; }
    return [r / n, g / n, b / n, a / n];
  };
  const ox = Math.round((W - iw) / 2), oy = Math.round((H - ih) / 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = sample(x - ox, y - oy), o = (y * W + x) * 4; out[o] = v[0]; out[o + 1] = v[1]; out[o + 2] = v[2]; out[o + 3] = 255; }
  return pngEncodeRGBA(W, H, out);
}
let _maskableCache = null;
async function getMaskableIcon() {
  const base = await getBrandAsset('app-icon-512');
  if (!base || !base.buf) return null;
  if (_maskableCache && _maskableCache.version === base.version) return _maskableCache.a;
  const png = makeMaskablePng(base.buf);
  // an icon this reader cannot decode (an unusual PNG) is handed out as it is: still a valid icon, only not padded
  const a = { buf: png || base.buf, mime: 'image/png', version: base.version + (png ? '-m' : '') };
  _maskableCache = { version: base.version, a };
  return a;
}
// The icon that ships inside the static build, read off disk. smartai-server's
// rootDir is `smartai/`, so `user/icon-512.png` is right there beside this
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
// Admin-authored "About" article: an ordered list of {type:'text',text} /
// {type:'image',image} blocks -- the admin decides the order and whether/
// where images go (owner: "I will write and put images... every after any
// group of words I put image or before, or even not to put"). Kept in its
// own collection/doc, not the settings doc, because it can carry several
// embedded images -- folding that into /public/settings would bloat EVERY
// settings fetch on EVERY page load, not just the rare visit to this page.
let _aboutCache = null, _aboutCacheTs = 0;
// The About page under its banners is ONE piece of HTML the owner pastes in Admin > Banners > About page. It is cleaned here when it is
// saved (no scripts, frames, event handlers or javascript: links) and cleaned again by the app before it is shown.
function cleanAboutHtml(raw) {
  let h = String(raw == null ? '' : raw).slice(0, 13000000);   // as large as the upload allows (embedded pictures); never cut mid-tag
  h = h.replace(/<\s*(script|iframe|object|embed|link|meta|base|form|noscript)\b[\s\S]*?(<\s*\/\s*\1\s*>|$)/gi, '');
  h = h.replace(/<\s*(script|iframe|object|embed|link|meta|base|form|noscript)\b[^>]*>/gi, '');
  // Attributes are judged TAG BY TAG (never by a pattern over the whole text, which also hit picture data and words in the article):
  // every on... handler is dropped, and a link / picture whose address is a script scheme (after the browser's own decoding: numeric entities,
  // tabs, spaces) becomes "#". Everything else is kept exactly as written.
  const SCHEME_ATTR = /^(href|src|xlink:href|action|formaction|background|poster|data)$/i;
  h = h.replace(/<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g, (whole, tag, attrs) => {
    const self = /\/\s*$/.test(attrs);
    const kept = [];
    attrs.replace(/([^\s"'<>\/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g, (m, name, val) => {
      if (/^on/i.test(name)) return m;
      if (val && SCHEME_ATTR.test(name)) {
        const plain = val.replace(/^["']|["']$/g, '').replace(/&#x([0-9a-f]+);?/gi, (_, x) => String.fromCharCode(parseInt(x, 16))).replace(/&#(\d+);?/g, (_, n) => String.fromCharCode(Number(n))).replace(/[\s\u0000-\u001f]+/g, '');
        if (/^(javascript|vbscript|data:text)/i.test(plain)) { kept.push(name + '="#"'); return m; }
      }
      kept.push(m);
      return m;
    });
    return '<' + tag + (kept.length ? ' ' + kept.join(' ') : '') + (self ? ' /' : '') + '>';
  });
  return h;
}
async function getAboutHtml() {
  if (Date.now() - _aboutCacheTs < 60 * 1000 && _aboutCache !== null) return _aboutCache;
  try {
    const snap = await db.collection('content').doc('about').get();
    _aboutCache = snap.exists && typeof snap.data().html === 'string' ? cleanAboutHtml(snap.data().html) : '';
  } catch (_) { _aboutCache = _aboutCache || ''; }
  _aboutCacheTs = Date.now();
  return _aboutCache;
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
function fmtMoney(n, currency) {
  const v = Number(n) || 0;
  const hasCents = Math.round(v * 100) % 100 !== 0;
  const cur = currency || currentRegion().currency || 'USD';
  // Grouping only -- 'en-UG' is a digit-grouping locale here, not a
  // currency, so the same "1,234,567" shape is right for every region and
  // the label in front of it is what changes. Dollars read "$1,234", every other currency "CODE 1,234".
  return (cur === 'USD' ? '$' : cur + ' ') + v.toLocaleString('en-UG', hasCents ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
}
// Rounds to the nearest UGX cent (2 decimal places). Used by gift codes and reporting math.
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
// Cut the text first: the tag-stripping pattern is quadratic on a long run of '<' with no '>', so an unbounded string could freeze the one-process server.
function stripHtml(s) { return String(s || '').slice(0, 5000).replace(/<[^>]*>/g, '').trim(); }
// The region's own wall clock. Kampala (UTC+3) for Uganda, and whatever
// utcOffsetMin the admin set for any other country -- a withdraw window of
// "09:00 to 17:00" has to mean nine in the morning where the member lives,
// not nine in Kampala. Named eatNow() still because every caller and every
// stored date/time field was written against EAT and Uganda is still the
// only region with data in it.
function tzOffMs() { return (currentRegion().utcOffsetMin != null ? currentRegion().utcOffsetMin : 180) * 60000; }
function eatNow()  { return new Date(Date.now() + tzOffMs()); }
function nowStr() {
  const d = eatNow();
  const pad = n => String(n).padStart(2, '0');
  return {
    date: pad(d.getUTCMonth() + 1) + '/' + pad(d.getUTCDate()) + '/' + d.getUTCFullYear(),
    time: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds())
  };
}
// Public member-facing transaction id: 24 characters, digits and lowercase letters alternating (e.g. 4a5f6e7d8c9b0a1f2e3d4c5b), drawn from the operating
// system's cryptographic random generator, so it can neither be guessed nor worked out from the time or from any other id.
// Older ledger rows have no such id, so /transactions derives the SAME stable one from the row's immutable document id (a hash of it), instead
// of inventing a different id on every read. An id an older version stored in another shape is shown in this shape too.
const TXN_ID_RE = /^(?:\d[a-f]){12}$/;
// Digits and letters ALTERNATE evenly (digit, letter, digit, letter ... twelve of each, like 4a5f6e7d8c9b0a1f2e3d4c5b): every digit is 0-9 and every letter a-f, each
// drawn with crypto.randomInt (no bias), so the id never clumps into a run of digits or of letters. 60 choices per pair, 12 pairs: about 71 bits.
function newTxnId() { let t = ''; for (let i = 0; i < 12; i++) t += crypto.randomInt(10) + 'abcdef'[crypto.randomInt(6)]; return t; }
function newStatementId() { return newTxnId(); }
function statementIdFor(doc) {
  const row = doc.data() || {};
  if (TXN_ID_RE.test(String(row.statementId || ''))) return row.statementId;
  const h = crypto.createHash('sha256').update('txn:' + String(doc.id)).digest();
  let t = ''; for (let i = 0; i < 12; i++) t += (h[i] % 10) + 'abcdef'[h[12 + i] % 6];
  return t;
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
// ── Cashback timing: every 24 HOURS from the moment of purchase (not at midnight) ──
// The k-th payment (k = 1..total) is due exactly k x 24 hours after the purchase. A product bought at 15:02:07 pays at 15:02:07
// the next day, then every 24 hours, `total` payments in all; the last one is the maturity payment. A day is a constant
// 86,400,000 ms (no daylight saving). Every day pays: there is no weekend rest.
function payoutDueAtMs(createdMs, k) {
  return createdMs + Math.max(1, k) * 86400000;
}
function payoutsDueCount(createdMs, now, total) {
  if (now < createdMs + 86400000) return 0;
  return Math.min(total, Math.floor((now - createdMs) / 86400000));
}
// The instants of the first `total` payments, in one pass (analytics asks for every contract).
function payoutInstants(createdMs, total) {
  const out = [];
  for (let i = 1; i <= total; i++) out.push(createdMs + i * 86400000);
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
  const dial = String(r.dialCode || '256');
  // A region may allow more than one length (Nigeria: 9 or 10 digits); `localLength` alone is the one-length case.
  const lens = (Array.isArray(r.localLengths) && r.localLengths.length ? r.localLengths : [r.localLength || 9]).map(Number).filter(n => n > 0);
  const s = String(raw || '').replace(/\D/g, '');
  if (s.startsWith(dial) && lens.some(l => s.length === dial.length + l)) return s.slice(dial.length);
  if (s.startsWith('0') && lens.some(l => s.length === l + 1)) return s.slice(1);
  if (lens.includes(s.length)) return s;
  return null;
}
// Synthetic login email — same convention as space8's phoneToEmail, using
// the domain already established in Snow's own design (referral links use
// snow-platform.com).
//
// MULTI-REGION: the same local number exists in more than one country
// (0712345678 is a real number in both Uganda and Kenya), so once there is a
// second region the local digits alone are no longer a unique account name --
// a Kenyan signing up would land straight inside a Ugandan member's Firebase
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
  const local = localDigits(phone, r) || String(phone).replace(/\D/g, '').replace(/^0+/, '');
  return (regionUsesBareLocal(r) ? local : String(r.dialCode || '') + local) + '@smartai-platform.com';
}
// STRICT on purpose — for Uganda every real mobile number is 256 + exactly 9
// digits starting with 7, and each other region declares its own length and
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
// mistyped password from an unknown number from a blocked request: pm2 logs smartai-server | grep "Login failed".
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
// ── Countries a member's ACCOUNT number may belong to ─────────────────────────
// Only the number a member signs up and logs in with. Everything else is unchanged: money, deposits and withdrawals still use the
// region's own phone rules (cleanPhone above); money moves only in USDT. Dialling codes are PREFIX-FREE on purpose (no code starts another), so "+" + code + local digits splits
// back into exactly one country and two different numbers can never share an account id. Uganda is handled by cleanPhone() so the
// 0.../256.../+256... shapes every existing member uses keep working untouched; every other country must be typed internationally.
// The member app carries the same list (ACCOUNT_COUNTRIES in user-src/original_module.js); test-account-countries.js keeps them equal.
const ACCOUNT_COUNTRIES = [
  ['UG', 'Uganda', '256', 9, 9], ['KE', 'Kenya', '254', 9, 9], ['TZ', 'Tanzania', '255', 9, 9], ['RW', 'Rwanda', '250', 9, 9],
  ['BI', 'Burundi', '257', 8, 8], ['SS', 'South Sudan', '211', 9, 9], ['CD', 'DR Congo', '243', 9, 9], ['ET', 'Ethiopia', '251', 9, 9],
  ['SO', 'Somalia', '252', 7, 9], ['SD', 'Sudan', '249', 9, 9], ['NG', 'Nigeria', '234', 10, 10], ['GH', 'Ghana', '233', 9, 9],
  ['CI', "Cote d'Ivoire", '225', 10, 10], ['SN', 'Senegal', '221', 9, 9], ['CM', 'Cameroon', '237', 9, 9], ['AO', 'Angola', '244', 9, 9],
  ['ZM', 'Zambia', '260', 9, 9], ['ZW', 'Zimbabwe', '263', 9, 9], ['MW', 'Malawi', '265', 7, 9], ['MZ', 'Mozambique', '258', 9, 9],
  ['BW', 'Botswana', '267', 7, 8], ['NA', 'Namibia', '264', 7, 9], ['ZA', 'South Africa', '27', 9, 9], ['EG', 'Egypt', '20', 10, 10],
  ['MA', 'Morocco', '212', 9, 9], ['DZ', 'Algeria', '213', 9, 9], ['TN', 'Tunisia', '216', 8, 8],
  ['GB', 'United Kingdom', '44', 10, 10], ['IE', 'Ireland', '353', 9, 9],
  ['FR', 'France', '33', 9, 9], ['DE', 'Germany', '49', 10, 11], ['ES', 'Spain', '34', 9, 9], ['IT', 'Italy', '39', 9, 10],
  ['NL', 'Netherlands', '31', 9, 9], ['BE', 'Belgium', '32', 9, 9], ['SE', 'Sweden', '46', 7, 9], ['NO', 'Norway', '47', 8, 8],
  ['DK', 'Denmark', '45', 8, 8], ['CH', 'Switzerland', '41', 9, 9], ['TR', 'Turkey', '90', 10, 10],
  ['AE', 'United Arab Emirates', '971', 9, 9], ['SA', 'Saudi Arabia', '966', 9, 9], ['QA', 'Qatar', '974', 8, 8], ['KW', 'Kuwait', '965', 8, 8],
  ['IN', 'India', '91', 10, 10], ['PK', 'Pakistan', '92', 10, 10], ['BD', 'Bangladesh', '880', 10, 10], ['CN', 'China', '86', 11, 11],
  ['JP', 'Japan', '81', 10, 10], ['KR', 'South Korea', '82', 9, 10], ['SG', 'Singapore', '65', 8, 8], ['MY', 'Malaysia', '60', 9, 10],
  ['ID', 'Indonesia', '62', 9, 11], ['PH', 'Philippines', '63', 10, 10], ['TH', 'Thailand', '66', 9, 9], ['VN', 'Vietnam', '84', 9, 9],
  ['AU', 'Australia', '61', 9, 9], ['NZ', 'New Zealand', '64', 8, 10],
].map(([iso, name, dial, min, max]) => ({ iso, name, dial, min, max }));
// The canonical form of a member's account number: "+" + dialling code + national digits, or null. Uganda's own shapes first.
// The Americas (United States / Canada, Brazil, Mexico, Argentina, Colombia) were taken off the list (owner: "remove USA countries", then "remove" the four
// Latin American ones too): nobody new can open an account with those numbers, but a member who already has one keeps signing in (their number still splits and reads the same everywhere except sign-up).
const RETIRED_COUNTRIES = [
  { iso: 'US', name: 'United States / Canada', dial: '1', min: 10, max: 10 }, { iso: 'BR', name: 'Brazil', dial: '55', min: 10, max: 11 },
  { iso: 'MX', name: 'Mexico', dial: '52', min: 10, max: 10 }, { iso: 'AR', name: 'Argentina', dial: '54', min: 10, max: 10 }, { iso: 'CO', name: 'Colombia', dial: '57', min: 10, max: 10 },
];
function accountPhone(raw, opts) {
  const t = String(raw == null ? '' : raw);
  if (/[^0-9+\-\s().]/.test(t)) return null;
  const ug = cleanPhone(raw);
  if (ug) return ug;
  if (!/^\s*\+/.test(t)) return null;
  const d = t.replace(/\D/g, '');
  const c = (opts && opts.signup ? ACCOUNT_COUNTRIES : ACCOUNT_COUNTRIES.concat(RETIRED_COUNTRIES)).find(x => x.iso !== 'UG' && d.startsWith(x.dial));
  if (!c) return null;
  let local = d.slice(c.dial.length);
  if (local.startsWith('0')) local = local.replace(/^0+/, '');
  if (local.length < c.min || local.length > c.max) return null;
  return '+' + c.dial + local;
}
// A stored number split into its dialling code and national digits (for masking and display).
function splitAccountPhone(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  const c = ACCOUNT_COUNTRIES.concat(RETIRED_COUNTRIES).find(x => d.startsWith(x.dial));
  return c ? { dial: c.dial, local: d.slice(c.dial.length), iso: c.iso } : { dial: '', local: d.replace(/^0+/, ''), iso: '' };
}
// The two shapes a number may be typed in, spelled out for THIS region, so
// "use the format 07XXXXXXXX or +2567XXXXXXXX" is right in Uganda and right
// everywhere else without a second sentence to maintain.
function phoneFormatHint(region) {
  const r = region || currentRegion();
  const len = Number(r.localLength) || 9;
  const lead = (Array.isArray(r.prefixes) && r.prefixes[0]) || '';
  const body = lead + 'X'.repeat(Math.max(0, len - lead.length));
  return { local: '0' + body, intl: '+' + String(r.dialCode || '') + body, name: r.name || '' };
}
function badPhoneMessage(region) {
  const h = phoneFormatHint(region);
  return `That is not a valid ${h.name} phone number. Use the format ${h.local} or ${h.intl}.`;
}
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
const TC_KEY = crypto.createHash('sha256').update('smartai-treasure-codes-v1|' + (process.env.TREASURE_CODE_KEY || process.env.ADMIN_KEY || 'smartai-dev')).digest();
function tcHash(codeUpper) { return crypto.createHash('sha256').update('smartai-tc|' + String(codeUpper)).digest('hex'); }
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
// dash in a code someone is reading out over a phone call is one more thing to mishear ("dash" vs "hyphen" vs a pause). Owner: referral codes are 6 characters,
// capital letters and digits, letter-digit-letter-digit-letter-digit, e.g. K9P4M2, X7W8R3, V4N6T9, H8Q2Z5, B3J7Y4. Letters are consonants only (no vowels, so no
// word can form, and no L or S that look like 1 and 5), digits are 2-9 (no 0 or 1): 19 x 8 per position pair, (19 x 8)^3 = 3.5 million codes. A code typed in any
// case still finds its owner (referralCodeLower). Members who had an older code are moved to the new format by migrateReferralCodesOnce(); their OLD code is kept in
// legacyReferralCodeLower and still finds them, so every link already shared keeps working.
const REFERRAL_LETTERS = 'BCDFGHJKMNPQRTVWXYZ', REFERRAL_DIGITS = '23456789';
const REFERRAL_CHARS = REFERRAL_LETTERS + REFERRAL_DIGITS;
const REFERRAL_LENGTH = 6;
const REFERRAL_FORMAT = /^(?:[BCDFGHJKMNPQRTVWXYZ][2-9]){3}$/;
function randFromAlphabet(alphabet, n) {
  let s = '';
  for (let i = 0; i < n; i++) s += alphabet[crypto.randomInt(alphabet.length)];
  return s;
}
function randCode(n = REFERRAL_LENGTH) {
  let s = '';
  for (let i = 0; i < n; i++) s += randFromAlphabet(i % 2 === 0 ? REFERRAL_LETTERS : REFERRAL_DIGITS, 1);
  return s;
}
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
  if (!byLower.empty) return byLower.docs[0];
  // A code the member had BEFORE the 6-character format: still theirs, so a link or a code written down earlier keeps working.
  const old = await db.collection('users').where('legacyReferralCodeLower', '==', lower).limit(1).get();
  return old.empty ? null : old.docs[0];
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
      const [exact, byLower, byOld] = await Promise.all([
        db.collection('users').where('referralCode', '==', code).limit(1).get(),
        db.collection('users').where('referralCodeLower', '==', codeLower).limit(1).get(),
        db.collection('users').where('legacyReferralCodeLower', '==', codeLower).limit(1).get(),
      ]);
      if (!exact.empty || !byLower.empty || !byOld.empty) return null;
      await db.collection('users').doc(userId).update({ referralCode: code, referralCodeLower: codeLower });
      return code;
    };
    // No length-escalation fallback: every new referral code is 6 characters, always. The space (about 3.5 million) is crowded only
    // after hundreds of thousands of members, so a few collisions are simply drawn again; 50 in a row would mean something is actually broken, and that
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
// A payment reference (a recharge or a withdrawal) is the same kind of id as above, nothing else.
async function uniqueRef() {
  for (let i = 0; i < 10; i++) {
    const ref = newTxnId();
    const [inDep, inWit] = await Promise.all([
      db.collection('pendingDeposits').where('ref', '==', ref).limit(1).get(),
      db.collection('withdrawals').where('ref', '==', ref).limit(1).get(),
    ]);
    if (inDep.empty && inWit.empty) return ref;
  }
  return newTxnId();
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
async function verifyAuthWithEmail(req) {
  const decoded = await _decodeAuth(req);
  return decoded ? { uid: decoded.uid, phone: accountPhone(decoded.phone || '') || null, key: decoded.key } : null;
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
// so one dead device cannot hold back the others.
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
const _depAttemptsSucceededAt = new Map();
function markDepositAttemptSucceeded(userId) { _depAttemptsSucceededAt.set(userId, Date.now()); }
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
async function markDepositFailed(depRef, userId, reason, via) {
  try { return await _markDepositFailedNow(depRef, userId, reason, via); }
  finally {
    // The member may try again at once: a failed payment is not an "already being processed" one and must not count as an abusive attempt.
    if (userId) { _depCreateDebounce.delete(userId); const a = _depAttempts.get(userId); if (a && a.length) a.pop(); }
  }   // wake a held status request (see waitDepositSettled)
}
async function _markDepositFailedNow(depRef, userId, reason, via) {
  // subagent-audit-caught HIGH bug: this used to overwrite status:'failed'
  // unconditionally, with no check that the deposit hadn't already been
  // credited by a DIFFERENT in-flight check (the client poll, the webhook,
  // and the reconciler each independently ask for a live status,
  // and a late approval can follow an earlier failure). If one path already credited the deposit
  // (status:'matched') right before a second, stale FAILED verdict from
  // another path landed here, this would silently flip it back to
  // 'failed' -- the status then reports "Failed" forever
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
    // reporting the SAME deposit as genuinely succeeded) could acquire the lock in that gap,
    // flip status back to 'matched', credit the wallet, and write the
    // ledger row to Success -- only for THIS call's now-stale "Failed"
    // ledger update to land on top of it moments later, permanently
    // mislabeling a successfully-credited deposit as failed/zeroed even
    // though the wallet was correctly paid. Moved inside the SAME dep:
    // lock as the status flip so the two can never straddle a concurrent
    // credit landing in between.
    //
    // Flip the ledger row created up front from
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
// Owner: earnings come every 24 hours from the purchase, not at midnight. Each product pays expectedReturn / cycle days, one payment
// every 24 hours (the first one 24 hours after the purchase), using cumulative-target allocation
// (round(expectedReturn * paymentsDue / total)) so the payments always add up to EXACTLY expectedReturn on the last one, for any ratio.
// A product that is behind (a restart, a deploy) is caught up one payment at a time, each under its own token `<investmentId>:<k>`.
// The sweep is aimed at the next due instant (`nextPayoutAt`).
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
  for (let i = 0; i < 400; i++) {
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
  const total = Number(inv.payoutsTotal) || 0;
  const made  = Number(inv.payoutsMade) || 0;
  if (!total || made >= total) return false;
  const createdMs = tsMillis(inv.createdAt) || Date.now();
  const dueCount = payoutsDueCount(createdMs, Date.now(), total) - made;
  if (dueCount <= 0) {
    // Nothing is due, yet the sweep's hint says it is (a purchase a few milliseconds before its due instant, or a row
    // with no hint): put the hint at the real due time, or this product is re-read every 0.5 s until then.
    if (tsMillis(inv.createdAt) && !(tsMillis(inv.nextPayoutAt) > Date.now())) {
      doc.ref.update({ nextPayoutAt: new Date(payoutDueAtMs(createdMs, made + 1)) }).catch(() => {});
    }
    // Seen but not due yet (the full pass, which is also the first pass after a restart): aim the exact timer at its due instant, so a restart
    // does not leave payments to the half-second sweep.
    if (tsMillis(inv.createdAt)) armPayoutAt(payoutDueAtMs(createdMs, made + 1));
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
      // second platform-wide and kept crediting daily cashback into a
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
      const target = Math.round(fExpected * newMade / fTotal);
      const amount = Math.max(0, target - fPaidOut);
      // (amount can be 0 for a tiny payout: the day still counts, so the cursor moves on below without a credit.)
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
            userId: f.userId, statementId: newStatementId(), type: 'cashback', description: `${f.tierLabel} daily cashback`,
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
        if (!willComplete && createdMs) armPayoutAt(payoutDueAtMs(createdMs, newMade + 1));
      });
      if (payoutBlocked) return;
      paid = true;
    });
    return paid;
  } finally { _creditingPayouts.delete(doc.id); }
}

// ── REFERRAL COMMISSION (L1/L2/L3, first product purchase) ──
// A member's referrers are paid once, when that member buys their FIRST product (a deposit pays nothing any more, and a product the admin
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
    } else if (source.commissionBasis === 'deposit' || source.isFirstInvestment !== true) {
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
  try { await _decodeAuth(req); next(); }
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
        rows.push({ id: d.id, phoneMasked: maskDownlinePhone(v.phone), createdAt: v.createdAt || null, invested: finiteMoney(v.totalInvested) });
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
      const view = await salaryView(userId);
      const claimed = salaryClaimedSet(u);
      // The button names its tier; an older app that names none claims the lowest reward that is open.
      const tier = wantId ? view.tiers.find(t => t.id === wantId) : view.tiers.find(t => view.total >= t.target && !claimed.has(t.id));
      if (wantId && !tier) return { code: 400, body: { status: 'error', code: 'UNKNOWN_TIER', message: 'This reward is no longer available.' } };
      if (!tier) {
        if (!view.tier) {
          const lowest = view.tiers[0];
          return { code: 400, body: { status: 'error', code: 'NOT_REACHED', message: lowest ? `Need ${fmtMoney(Math.max(0, lowest.target - view.total))} more to claim` : 'Rewards are not available yet.' } };
        }
        return { code: 400, body: { status: 'error', code: 'NOTHING_TO_CLAIM', message: 'You have already claimed every reward you have reached.' } };
      }
      if (view.total < tier.target) return { code: 400, body: { status: 'error', code: 'NOT_REACHED', message: `Need ${fmtMoney(Math.max(0, tier.target - view.total))} more to claim` } };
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
// ═══════════════════════════════════════════
// AGENT REWARDS (VIP Tasks > Agent rewards): a monthly salary for holding a number of ACTIVE subordinates
// ═══════════════════════════════════════════
// Owner: "agent rewards ... monthly salary when one fulfils a number of active subordinates ... plus agent name per level I create". The admin
// types the levels (a name, how many active subordinates it needs, the monthly salary). An ACTIVE SUBORDINATE is a member this member invited
// directly (Level 1) who is not suspended and has at least one AI robot RUNNING right now (counted live, never stored, so it cannot drift).
// The member's agent level is the HIGHEST level they reach; its salary can be claimed once every 30 days (the next claim opens 30 days after
// the last one, so two claims can never sit either side of a month's end). Money-safe like a Team reward: one claim at a time per member, the
// count is re-read here, and the credit, the claim's token and the next date land in ONE atomic user update (a double tap, two phones or a
// retry cannot pay twice); the ledger row is keyed by the same token.
const AGENT_MAX_LEVELS = 30, AGENT_MAX_SUBS = 100000, AGENT_PERIOD_MS = 30 * 86400000;
function cleanAgentName(v) { return stripHtml(textOf(v)).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40); }
function sanitizeAgentLevels(rows, history) {
  if (!Array.isArray(rows)) return { error: 'Agent levels: send a list of levels.' };
  if (rows.length > AGENT_MAX_LEVELS) return { error: `Agent levels: at most ${AGENT_MAX_LEVELS} levels.` };
  const out = [], targets = new Set();
  for (const r of rows) {
    const name = cleanAgentName(r && r.name), target = Number(r && r.target), salary = Number(r && r.salary);
    if (!name) return { error: 'Agent levels: every level needs a name.' };
    if (!Number.isInteger(target) || target < 1 || target > AGENT_MAX_SUBS) return { error: `Agent levels: the number of active subordinates must be a whole number from 1 to ${AGENT_MAX_SUBS}.` };
    if (!Number.isInteger(salary) || salary < 1 || salary > MAX_MONEY_AMOUNT) return { error: `Agent levels: every monthly salary must be a whole number from 1 to ${MAX_MONEY_AMOUNT}.` };
    if (targets.has(target)) return { error: `Agent levels: two levels need the same number of active subordinates (${target}).` };
    targets.add(target);
    out.push({ id: String((r && r.id) || ''), name, target, salary });
  }
  // A level keeps its id when its numbers or its name are edited; a level typed again for a target that existed before gets that target's old id.
  const used = new Set();
  for (const r of out) { if (/^[a-z0-9]{1,16}$/.test(r.id) && !used.has(r.id)) used.add(r.id); else r.id = ''; }
  for (const r of out) {
    if (r.id) continue;
    const old = history && history[String(r.target)];
    if (typeof old === 'string' && /^[a-z0-9]{1,16}$/.test(old) && !used.has(old)) r.id = old;
    else { do { r.id = 'a' + crypto.randomBytes(4).toString('hex'); } while (used.has(r.id)); }
    used.add(r.id);
  }
  out.sort((x, y) => x.target - y.target);
  return { rows: out };
}
// What the app and the claim route read: the stored list, with anything malformed left out.
function agentLevels(sett) {
  const ok = (Array.isArray(sett && sett.agentLevels) ? sett.agentLevels : []).filter(r => r && typeof r.id === 'string' && cleanAgentName(r.name) && Number(r.target) > 0 && Number(r.salary) > 0);
  return sanitizeAgentLevels(ok).rows || [];
}
function agentLevelFor(levels, n) { let t = null; for (const x of levels) if (n >= x.target) t = x; return t; }
// How many of this member's direct (Level 1) subordinates are active: not suspended, sign-up finished, and at least one robot running now.
async function activeSubordinates(userId) {
  const subs = await db.collection('users').where('referredBy', '==', userId).get();
  const ids = [];
  subs.forEach(d => { const v = d.data(); if (d.id !== userId && v.status !== 'banned' && v.registrationDone !== false) ids.push(d.id); });
  const active = new Set();
  for (let i = 0; i < ids.length; i += 100) {
    const snap = await db.collection('investments').where('userId', 'in', ids.slice(i, i + 100)).where('status', '==', 'active').get();
    snap.forEach(d => active.add(d.data().userId));
  }
  return { direct: ids.length, active: active.size };
}
async function agentView(userId, u) {
  const [sett, subs] = await Promise.all([getSettings(), activeSubordinates(userId)]);
  const levels = agentLevels(sett), level = agentLevelFor(levels, subs.active);
  const nextAt = tsMillis(u && u.agentSalaryNextAt) || 0, now = Date.now();
  return { levels, level, active: subs.active, direct: subs.direct, nextAt, canClaim: !!level && now >= nextAt };
}
app.get('/agent/status', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const uSnap = await db.collection('users').doc(userId).get();
    if (!uSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    const u = uSnap.data();
    if (u.status === 'banned') return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    const v = await agentView(userId, u);
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', active: v.active, direct: v.direct, levelId: v.level ? v.level.id : null, levelName: v.level ? v.level.name : '', salary: v.level ? v.level.salary : 0,
      canClaim: v.canClaim, nextAt: v.nextAt, serverNow: Date.now(), periodDays: AGENT_PERIOD_MS / 86400000,
      levels: v.levels.map(l => ({ id: l.id, name: l.name, target: l.target, salary: l.salary, reached: v.active >= l.target })) });
  } catch (e) { console.error('Agent status error:', e.message); res.status(500).json({ status: 'error', message: 'Could not load the agent rewards' }); }
});
app.post('/agent/claim', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const out = await withLock('agent:' + userId, async () => {
      const uRef = db.collection('users').doc(userId);
      const first = await uRef.get();
      if (!first.exists) return { code: 404, body: { status: 'error', message: 'User not found' } };
      const u = first.data();
      if (u.status === 'banned') return { code: 403, body: { status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' } };
      if (u.registrationDone === false) return { code: 409, body: { status: 'error', code: 'REGISTRATION_REQUIRED', message: 'Finish signing up first.' } };
      const v = await agentView(userId, u);
      if (!v.level) {
        const lowest = v.levels[0];
        return { code: 400, body: { status: 'error', code: 'NOT_REACHED', message: lowest ? `You need ${lowest.target} active subordinates to become ${lowest.name}. You have ${v.active}.` : 'Agent rewards are not set up yet.' } };
      }
      const now = Date.now();
      if (now < v.nextAt) return { code: 400, body: { status: 'error', code: 'TOO_SOON', nextAt: v.nextAt, message: 'You have already taken this month\'s salary. The next one opens 30 days after it.' } };
      // The claim's token: the date this claim became due ("first" for the very first one). Two requests reading the same account build the same token,
      // and only one of them can write it.
      const key = v.nextAt ? String(v.nextAt) : 'first', level = v.level, nextAt = now + AGENT_PERIOD_MS;
      let balance = 0, applied = false;
      await withLock('bal:' + userId, async () => {
        applied = await uRef.updateIf({ agentSalaryKeys: { $ne: key }, status: { $ne: 'banned' } }, {
          walletBalance: FieldValue.increment(level.salary), totalEarned: FieldValue.increment(level.salary),
          agentSalaryKeys: FieldValue.arrayUnion(key), agentSalaryNextAt: new Date(nextAt), agentLevelPaid: level.id,
        });
        const after = await uRef.get();
        balance = round2(Number(after.exists && after.data().walletBalance) || 0);
      });
      if (!applied) return { code: 409, body: { status: 'error', code: 'ALREADY_CLAIMED', message: 'This salary was already paid.' } };
      const { date, time } = nowStr();
      const ledger = () => db.collection('transactions').doc(`agent:${userId}:${key}`).createIfAbsent({
        userId, statementId: newStatementId(), type: 'agent_salary', description: `${level.name} monthly salary`,
        amount: level.salary, agentLevel: level.id, activeSubordinates: v.active, status: 'success', date, time, createdAt: FieldValue.serverTimestamp()
      });
      try { await ledger(); }
      catch (e1) { try { await ledger(); } catch (e2) { console.error('Agent salary ledger row failed (credit is applied):', e2.message); } }
      return { code: 200, body: { status: 'success', amount: level.salary, levelId: level.id, levelName: level.name, nextAt, walletBalance: balance, message: `${fmtMoney(level.salary)} ${level.name} salary added to your wallet` } };
    });
    res.status(out.code).json(out.body);
  } catch (e) { console.error('Agent claim error:', e.message); res.status(500).json({ status: 'error', message: 'Could not pay the salary right now' }); }
});
app.get('/admin/agent-levels', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { res.json({ status: 'success', levels: agentLevels(await getSettings()) }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not load the agent levels' }); }
});
app.post('/admin/agent-levels/save', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const mainSnap = await db.collection('settings').doc('main').get();
    const stored = Object.assign({}, DEFAULT_SETTINGS, mainSnap.exists ? mainSnap.data() : {});
    const seed = Object.assign({}, stored.agentIdByTarget);
    for (const r of agentLevels(stored)) seed[String(r.target)] = r.id;
    const out = sanitizeAgentLevels(req.body && req.body.levels, seed);
    if (out.error) return res.status(400).json({ status: 'error', message: out.error });
    const ids = Object.assign({}, seed);
    for (const r of out.rows) { for (const k of Object.keys(ids)) if (ids[k] === r.id && k !== String(r.target)) delete ids[k]; ids[String(r.target)] = r.id; }
    await db.collection('settings').doc('main').set({ agentLevels: out.rows, agentIdByTarget: ids }, { merge: true });
    _settingsCacheTs = 0;
    logAdminAction(req, 'agent_levels_saved', { levels: out.rows.length });
    res.json({ status: 'success', levels: out.rows });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save the agent levels' }); }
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
// The old Task Center and Mission Center claim routes are gone from Smart AI (they are not on its screens). Rows they already paid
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
// SSH out (see smartai/CLAUDE.md's "Hosting" section), so the only direction
// that ever worked here is the VPS pulling; this just makes the VPS do that
// pull BY ITSELF the moment something lands on the deploy branch, instead of
// a human running the same three commands over SSH every time.
//
// Authenticated the same way GitHub's own docs recommend, and HMAC-SHA256
// over the RAW request body (see RAW_BODY_ROUTES / keepRawBody), checked
// with a constant-time compare. Nothing from the request is ever
// interpolated into a shell command either -- every command below is a
// fixed, literal argv array run via execFile (never exec / a shell string),
// so there is no injection surface even though this route's entire job is
// running commands. A leaked DEPLOY_WEBHOOK_SECRET lets an attacker trigger
// a pull+reload on demand, but only of whatever is actually sitting on
// DEPLOY_BRANCH in this repo -- it cannot run an arbitrary command.
const DEPLOY_WEBHOOK_SECRET = process.env.DEPLOY_WEBHOOK_SECRET || '';
const DEPLOY_BRANCH = process.env.DEPLOY_BRANCH || 'claude/smartai-build';
// The sparse checkout root (git lives here) vs. the actual smartai/ app
// directory inside it (npm/pm2 commands run from here) -- see
// smartai/CLAUDE.md's "Hosting" section for why these are two different
// directories on this VPS.
const DEPLOY_GIT_DIR = process.env.DEPLOY_GIT_DIR || '/srv/smartai-src';
const DEPLOY_APP_DIR = process.env.DEPLOY_APP_DIR || (DEPLOY_GIT_DIR + '/smartai');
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
    await runDeployCmd('pm2', ['reload', 'smartai-server'], DEPLOY_APP_DIR);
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
    utcOffsetMin: reg.utcOffsetMin, isDefault: !!reg.isDefault,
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
    const manualPayOn = (await activePayChannels()).length > 0;   // money in = the admin's own USDT wallet addresses (see USDT RECHARGE)
    // Operator settings the app never reads stay on the server: the automatic-withdrawal limits (a member could keep a request just under the
    // automatic cap), the payment-rail choice, the reference prefix and the host policy.
    const rest = {};
    for (const k of Object.keys(rest0)) {
      if (['referencePrefix', 'parkedHosts', 'baseDomain', 'agentLevels', 'agentIdByTarget'].includes(k)) continue;
      rest[k] = rest0[k];
    }
    // Revalidated every time (no max-age): maintenance mode, the opening
    // countdown and every rate have to take effect on the next launch, not a
    // minute later. The ETag still removes the bytes when nothing changed.
    publicJson(req, res, { status: 'success', settings: {
      ...rest,
      maintenanceMsg: s.maintenanceMode ? maintenanceMsg : '',
      shareDomain: SHARE_DOMAIN,
      // RESOLVED, not a raw setting: deposits are only real if a gateway can
      // actually reach this country's phone numbers. Sending an unresolved
      // flag would show a Kenyan member a recharge option that fails at the
      // provider every time -- the app reads this field directly
      // (`s.depositAvailable !== false`), so resolving it here is what hides
      // deposits rather than asking the app to know about gateways. (Named
      // depositPayAEnabled before manual deposit collection -- PAY B -- was
      // removed outright; renamed since "PAY A" no longer means anything
      // once there is no PAY B to contrast it with.)
      manualPay: manualPayOn,
      depositAvailable: manualPayOn,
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
  // soldOut was a short-lived switch (removed: the member only ever sees COMING SOON); an old product that still carries it stays closed, as coming soon.
  if (p && (p.comingSoon === true || p.soldOut === true)) return { open: false, mode: 'soon', opensAt: null };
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
// /public/smartai-images alone -- every admin-uploaded image travels as a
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
app.get('/public/app-icon-maskable-512.png', async (req, res) => {
  try {
    const a = await getMaskableIcon();
    if (!a) return res.status(404).end();
    const etag = '"ba-maskable-' + a.version + '"';
    res.set('Cross-Origin-Resource-Policy', 'cross-origin'); res.set('Cache-Control', 'public, max-age=300, must-revalidate'); res.set('ETag', etag); res.set('Content-Type', 'image/png');
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.set('Content-Length', String(a.buf.length));
    if (req.method === 'HEAD') return res.end();
    res.end(a.buf);
  } catch (e) { res.status(500).end(); }
});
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
// Smart AI artwork needed by the current member surfaces, fetched together.
app.get('/public/smartai-images', async (req, res) => {
  try {
    const [banners, icons] = await Promise.all([getSmartAIImages(SMARTAI_BANNER_SLOTS), getSmartAIImages(SMARTAI_ICON_SLOTS)]);
    publicJson(req, res, Object.assign({ status: 'success' }, banners, { icons }), IMAGE_CACHE);
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// Lazy-loaded only when a member actually opens the About page -- not part
// of /public/settings, see getAboutContent()'s own comment for why.
app.get('/public/about-content', async (_req, res) => {
  try { res.json({ status: 'success', html: await getAboutHtml() }); }
  catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
// ═══════════════════════════════════════════
// REGISTRATION / ACCOUNT
// ═══════════════════════════════════════════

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
async function completeRegistrationCore(userId, referralCode, pin, phone) {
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

    const code = String(referralCode || '').trim();
    let referrerId = null;
    // Speed: the slow pieces start TOGETHER instead of one after another -- this member's own referral code and account number (database), and the look-up
    // of the referrer's code (database). Only what the answer needs is awaited, where it is needed.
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
    // The referral code is optional: an empty one just means no upline.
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
        return refuse({ code: 400, body: { status: 'error', code: 'BAD_REFERRAL_REGION', message: 'This referral code is unavailable. Ask for a Uganda referral code.' } });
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
    const result = await completeRegistrationCore(userId, textOf(req.body.referralCode), textOf(req.body.pin), phone);
    const { referrerId, ...memberBody } = result.body;
    // The e-mail given at sign-up (if any) is kept on the profile so the owner can see it in the admin panel.
    try { const acct = await findAccountByUid(userId); if (acct && acct.email) await db.collection('users').doc(userId).update({ email: acct.email }); } catch (_) {}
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
      vipLevel, withdrawAnytime: u.withdrawAnytime === true,
      checkinStreak: u.checkinStreak || 0, lastCheckin: u.lastCheckin || null,
      lucky: await luckyView(u, vipLevel),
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
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const tier = await getProductByKey(req.body.tierKey);
  if (!tier) return res.status(400).json({ status: 'error', message: 'Unknown product' });
  if (tier.active === false || !productOpenState(tier, Date.now()).open)
    return res.status(400).json({ status: 'error', message: 'This product is not open right now.' });
  try {
    const sett = await getSettings();
    let invId, liveTier, cycle, expectedReturn, dailyPayout, isFirstInvestment = false;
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
      if (fresh.data().registrationDone === false) { const regErr = new Error('Finish signing up before buying.'); regErr.code = 'REGISTRATION_REQUIRED'; throw regErr; }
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
        const retErr = new Error('The payout of this product has changed. Nothing was charged; please check and try again.');
        retErr.code = 'PRICE_CHANGED';
        throw retErr;
      }
      // Carries a code so the app can react to this specific failure (send
      // the member to Deposit) instead of string-matching the message.
      if (round2(bal) < liveTier.price) {   // cents from gift codes can leave a wallet a hair under a whole amount
        const shortErr = new Error(`Need ${fmtMoney(liveTier.price)}, have ${fmtMoney(bal)}`);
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
      const invRef = db.collection('investments').doc();
      invId = invRef.id;
      // Debited via increment(), not an absolute newBalance write, so a
      // concurrent credit from a different lock key (deposit, commission)
      // landing mid-transaction can never be silently overwritten.
      await uRef.update({ walletBalance: FieldValue.increment(-liveTier.price), totalInvested: FieldValue.increment(liveTier.price), firstInvestmentDone: true, ...(isFirstInvestment ? { firstPurchaseDone: true } : {}) });
      const { date, time } = nowStr();
      const boughtAt = new Date();   // ONE instant for the purchase: createdAt and the first payout time are both read from it, to the millisecond
      armPayoutAt(boughtAt.getTime() + 86400000);
      try {
        await invRef.set({
          userId, tierKey: liveTier.key, tierLabel: liveTier.name, amount: liveTier.price, cycle, expectedReturn,
          status: 'active', nextPayoutAt: new Date(payoutDueAtMs(boughtAt.getTime(), 1)), dailyPayout, payoutsTotal: cycle, payoutsMade: 0, paidOut: 0,
          isFirstInvestment, commissionBasis: 'investment', commissionPaidLevels: [], commissionPending: isFirstInvestment,
          date, time, createdAt: boughtAt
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
    if (isFirstInvestment) await creditReferralCommission(invId, userId, liveTier.price).catch(e => console.error('First purchase commission error:', e.message));
    _vipCache.delete(userId);
    res.json({ status: 'success', investmentId: invId, message: `Bought ${liveTier.name} for ${fmtMoney(liveTier.price)}` });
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
      const { commissionPlan, commissionPaidLevels, commissionPending, commissionBanBlocked, isFirstInvestment, grantedBy, requestId, ...shown } = data;
      return { id: d.id, ...shown, tierLabel: (live && live.name) || data.tierLabel };
    });
    res.json({ status: 'success', investments });
  } catch (e) {
    res.status(500).json({ status: 'error', message: 'Could not load your products' });
  }
});
const _depCreateDebounce = new Map();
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
// Credited from a gateway webhook, a status poll, a forwarded SMS or an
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
            // One Lucky Cards chance per credited recharge, written in the SAME atomic update as the wallet credit (so a retry can never give a second one).
            const lk = luckyCfg(await getSettings());
            const chance = lk.on && depAmount >= lk.minDeposit ? { luckyChances: FieldValue.increment(1) } : {};
            return userRef.updateIf({ creditedDepositIds: { $ne: depDoc.id } }, {
              walletBalance: FieldValue.increment(depAmount), totalDeposited: FieldValue.increment(depAmount),
              creditedDepositIds: FieldValue.arrayUnion(depDoc.id), ...referral, ...chance,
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
// WITHDRAWAL (USDT, always paid by hand)
// ═══════════════════════════════════════════
const _withdrawInFlight = new Set();
const _witRequestInFlight = new Set();
// Caller holds bal:<userId>. A restart can finish a charged request, but
// must never charge an unconfirmed request on the member's behalf.
async function finishWithdrawalCreation(witRef, userId) {
  const snap = await witRef.get();
  if (!snap.exists || snap.data().status !== 'creating') return;
  const w = snap.data();
  const user = await db.collection('users').doc(userId).get();
  if (!user.exists) throw new Error('Withdrawal owner is unavailable');
  if (!(user.data().debitedWithdrawalIds || []).includes(witRef.id)) {
    await witRef.updateIf({ status: 'creating' }, { status: 'declined', failureReason: 'Request was not charged. No payout was sent.' });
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
  const userId = await verifyAuth(req);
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
    if (amt > MAX_MONEY_AMOUNT) return res.status(400).json({ status: 'error', message: `Amount is too large (max ${fmtMoney(MAX_MONEY_AMOUNT)}).` });
    const rawNetwork = String(req.body.network || '').trim();
    if (!rawNetwork) return res.status(400).json({ status: 'error', message: 'Bind a withdrawal account first.' });
    // Only USDT wallet addresses exist; the bound-account lookup below is the real gate (it must be one of the member's saved wallets).
    const cryptoNet = cryptoNetworkOf(rawNetwork);
    const destValue = cryptoNet ? cleanCryptoAddress(cryptoNet, textOf(req.body.phone)) : '';
    if (!destValue) return res.status(400).json({ status: 'error', message: 'Bind a withdrawal account first.' });
    const sett = await getSettings();
    // The withdrawal hours, enforced here and not only shown in the app. A member the owner marked "withdraw any time" (Admin > Users) is not held
    // to the hours or to the daily number of withdrawals; every other rule still applies to them.
    const win = withdrawWindowState(sett, Date.now());
    const anyFlagSnap = await db.collection('users').doc(userId).get();
    const unrestricted = anyFlagSnap.exists && anyFlagSnap.data().withdrawAnytime === true;
    if (win.enabled && !win.open && !unrestricted)
      return res.status(400).json({ status: 'error', code: 'WINDOW_CLOSED',
        message: `Withdraw is open from ${win.from} to ${win.to}. Please come back then.` });
    if (amt < sett.minWithdraw) return res.status(400).json({ status: 'error', message: `Minimum withdraw is ${fmtMoney(sett.minWithdraw)}` });
    const boundSnap = await db.collection('bankAccounts')
      .where('userId', '==', userId).where('network', '==', cryptoNet || rawNetwork).where('phone', '==', destValue).limit(1).get();
    if (boundSnap.empty)
      return res.status(400).json({ status: 'error', code: 'UNBOUND_ACCOUNT', message: "That withdrawal account isn't saved to your profile. Bind it first, then try again." });
    const holder = boundSnap.docs[0].data().holder;

    const feePct = Number(sett.withdrawFeePct);
    if (!Number.isFinite(feePct) || feePct < 0 || feePct >= 100) throw new Error('Withdraw fees are unavailable. Contact support.');
    if (Number(sett.maxWithdraw) > 0 && amt > Number(sett.maxWithdraw)) throw new Error(`Maximum withdraw is ${fmtMoney(sett.maxWithdraw)}`);
    const fee = Math.round(amt * feePct / 100);
    const net = amt - fee;
    if (net <= 0) throw new Error('Withdraw amount is too small after fees.');
    const ref = await uniqueRef();
    // This adapter has no real multi-document rollback. Persist the request
    // first, then charge once with a durable token that recovery can inspect.
    await withLock('bal:' + userId, async () => {
      const uRef = db.collection('users').doc(userId);
      const fresh = await uRef.get();
      if (!fresh.exists) throw new Error('User not found');
      if (fresh.data().status === 'banned') { const banErr = new Error('Account suspended. Contact customer service.'); banErr.code = 'BANNED'; throw banErr; }
      if (fresh.data().registrationDone === false) throw new Error('Finish signing up before withdrawing.');
      if (sett.requireInvestToWithdraw !== false && (fresh.data().totalInvested || 0) <= 0)
        throw new Error('Purchase at least one product before you can withdraw.');
      const bal = fresh.data().walletBalance || 0;
      if (round2(bal) < amt) {
        logSecurityEvent(userId, 'withdraw_insufficient_funds', { attempted: amt, balance: bal });
        throw new Error(`Not enough balance, you have ${fmtMoney(bal)}`);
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
        const e = new Error(`You already have a withdrawal of ${fmtMoney(w.amount || 0)} waiting. Once it is paid you can request another.`);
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
          throw new Error(`You've reached today's limit of ${maxPerDay} withdrawal${maxPerDay === 1 ? '' : 's'}. Try again tomorrow.`);
      }
      const witRef = db.collection('withdrawals').doc();
      witId = witRef.id;
      const { date, time } = nowStr();
      // Persist a non-payable recovery record before the debit. The debit and
      // its token are one atomic user update; ledger failures never refund a
      // request that an administrator could still send.
      await witRef.set({ userId, amount: amt, fee, net, holder, network: cryptoNet, phone: destValue, kind: 'crypto', ref,
        status: 'creating', regionKey: currentRegionKey(), date, time, createdAt: FieldValue.serverTimestamp() });
      const debited = await uRef.updateIf({ walletBalance: { $gte: amt - 0.005 }, status: { $ne: 'banned' }, debitedWithdrawalIds: { $ne: witId } }, {
        walletBalance: FieldValue.increment(-amt), debitedWithdrawalIds: FieldValue.arrayUnion(witId)
      });
      if (!debited) {
        // Nothing was charged: close the row at once (it would block the next request until the reconciler declines it) and give the real reason.
        await witRef.updateIf({ status: 'creating' }, { status: 'declined', failureReason: 'Not charged: balance or account changed' }).catch(() => {});
        witId = undefined;
        throw new Error('Your balance or account status changed. Please refresh and try again.');
      }
      await finishWithdrawalCreation(witRef, userId);
    });
    sendAdminPush('New withdrawal request', `${fmtMoney(amt)} requested via ${rawNetwork}`, { type: 'withdrawal', withdrawalId: witId }).catch(() => {});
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
    // EVERY withdrawal is paid BY HAND: the admin sends the USDT from his own wallet to the address on the row and then records it here. This call never
    // contacts anything -- it only writes down a payment that has ALREADY happened outside the system.
    // Atomic conditional flip, not read-then-write: this is the one place a repeat call could double-count totalWithdrawn, and the status check above ran
    // outside any lock. updateIf only matches while the withdrawal is still 'pending', so a second call writes nothing and is told the status changed.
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
        console.error(`MONEY-SAFETY: totalWithdrawn increment failed AFTER withdrawal ${withdrawalId} was marked paid — user ${wit.userId} is missing +${wit.net} in their totalWithdrawn stat. Backfill by hand.`, twErr.message);
      }
    });
    await finalizeWithdrawalTransactionRecord(withdrawalId, 'processed');
    return {
      code: 200,
      body: { status: 'success', manual: true, message: `Recorded as paid by hand: ${fmtMoney(wit.net)} to ${wit.phone}` },
      meta: { amount: wit.net, dest: wit.phone, userId: wit.userId, payoutMethod: 'manual' },
    };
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
// ═══════════════════════════════════════════
// WITHDRAWAL ACCOUNTS (USDT wallets)
// ═══════════════════════════════════════════
// WITHDRAWAL ACCOUNTS: USDT wallet addresses only, up to five per member, the first saved is the active one.
const BANK_CARD_LIMIT = 5;
app.post('/bank/save', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  // A payout account is a USDT wallet address (TRC20 / BEP20). A wallet needs no holder name.
  const cryptoNet = cryptoNetworkOf(req.body.network);
  const holder = stripHtml(textOf(req.body.holder)).trim() || 'USDT wallet';
  const rawNetwork = cryptoNet;
  if (!rawNetwork) return res.status(400).json({ status: 'error', message: 'Choose USDT TRC20 or USDT BEP20.' });
  // A holder name is a name: at most 60 characters and at least one letter (a 300-character or all-digit holder broke the Wallet card).
  if (holder.length > 60 || !/\p{L}/u.test(holder)) return res.status(400).json({ status: 'error', message: 'Enter the account holder name (letters, up to 60 characters).' });
  // The network is USDT TRC20 or USDT BEP20, nothing else: any other name is refused.
  const destValue = cleanCryptoAddress(cryptoNet, textOf(req.body.phone || req.body.address));
  if (!destValue) return res.status(400).json({ status: 'error', message: cryptoNet === 'USDT TRC20' ? 'Enter a valid Tron wallet address (starts with T, 34 characters).' : 'Enter a valid BNB Smart Chain wallet address (0x followed by 40 letters and digits).' });
  try {
    const uSnap = await db.collection('users').doc(userId).get();
    if (uSnap.exists && uSnap.data().status === 'banned') return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    // No OTP step when saving a payout wallet (owner decision): the member is already signed in, and withdrawals still need the Trade Password.
    // Saving/removing a payout destination here doesn't move any money by
    // itself -- see /withdraw/request for the actual money-moving path.
    // A member may keep up to BANK_CARD_LIMIT cards; the first one saved is the active one (the one a withdrawal goes to), and /bank/select
    // changes it. Saving a number the member already holds is refused (it is already there).
    // ONE PAYOUT ACCOUNT, ONE MEMBER: a wallet number that another member already holds cannot be bound again; the member
    // is asked to use a different one. Checked under a lock keyed by the number itself, so two members saving the same number at the same
    // moment cannot both succeed.
    const taken = await withLock('bank-dest:usdt:' + destValue, async () => {
      const same = await db.collection('bankAccounts').where('phone', '==', destValue).get();
      const other = (same.docs || []).some(d => {
        const r = d.data();
        return r.userId !== userId && !!cryptoNetworkOf(r.network);
      });
      if (other) return true;
      let verdict = false;
      await withLock('bank-save:' + userId, async () => {
        const mine = await db.collection('bankAccounts').where('userId', '==', userId).get();
        const rows = mine.docs || [];
        if (rows.some(d => d.data().phone === destValue && !!cryptoNetworkOf(d.data().network))) { verdict = 'exists'; return; }
        if (rows.length >= BANK_CARD_LIMIT) { verdict = 'limit'; return; }
        await db.collection('bankAccounts').add({ userId, holder, network: rawNetwork, phone: destValue, kind: 'crypto', isDefault: rows.length === 0, createdAt: FieldValue.serverTimestamp() });
      });
      return verdict;
    });
    if (taken === 'exists') return res.status(409).json({ status: 'error', code: 'CARD_EXISTS', message: 'This card is already saved.' });
    if (taken === 'limit') return res.status(400).json({ status: 'error', code: 'CARD_LIMIT', message: `You can save up to ${BANK_CARD_LIMIT} wallet addresses.` });
    if (taken) return res.status(409).json({ status: 'error', code: 'WALLET_TAKEN', message: 'This wallet address is already used by another member. Please use a different one.' });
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
    if (!id) return res.status(400).json({ status: 'error', message: 'Choose a card.' });
    let found = false;
    await withLock('bank-save:' + userId, async () => {
      const mine = await db.collection('bankAccounts').where('userId', '==', userId).get();
      const rows = mine.docs || [];
      if (!rows.some(d => d.id === id)) return;
      found = true;
      for (const d of rows) { const want = d.id === id; if ((d.data().isDefault === true) !== want) await d.ref.update({ isDefault: want }); }
    });
    if (!found) return res.status(404).json({ status: 'error', message: 'That card is not yours.' });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not change the card' }); }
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

// ═══════════════════════════════════════════
// DAILY CHECK-IN, ACTIVITY FEED, TOP-UP AND CASH-OUT LISTS (the Rewards tab, Home and Ledger of the member app)
// ═══════════════════════════════════════════
// "MM/DD/YYYY" of the day key "YYYY-MM-DD" (the same shape nowStr().date and the user's `lastCheckin` use).
function dayKeyToLastCheckinFormat(key) {
  const [y, m, d] = key.split('-');
  return `${m}/${d}/${y}`;
}
// What the streak SHOULD be, purely from the real history of 'checkin' ledger rows: the run of consecutive calendar days ending at the latest check-in.
// Read again on every check-in, so a stale or damaged stored value can never keep a real streak broken; it never touches the wallet.
function computeCheckinStreak(dayKeysSet) {
  if (!dayKeysSet.size) return { streak: 0, lastCheckin: null };
  const sorted = [...dayKeysSet].sort();
  let streak = 1;
  for (let i = sorted.length - 1; i > 0; i--) {
    const cur = Date.parse(sorted[i] + 'T00:00:00Z'), prev = Date.parse(sorted[i - 1] + 'T00:00:00Z');
    if (cur - prev === 86400000) streak++; else break;
  }
  return { streak, lastCheckin: dayKeyToLastCheckinFormat(sorted[sorted.length - 1]) };
}
// One tap a day. Locked per member (a double tap or two phones cannot pay twice), the credit and the day mark land in ONE update that only applies
// while the member has not checked in today, and the ledger row is keyed on the day so it can never be written twice.
// The ladder as a clean list of whole amounts (what is saved, what is shown, what is paid).
function cleanCheckinLadder(v) {
  const raw = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[\s,;]+/);
  return raw.map(x => Math.round(typeof x === 'number' ? x : Number(String(x).replace(/[^0-9.\-]/g, '')))).filter(n => Number.isFinite(n) && n >= 1 && n <= MAX_MONEY_AMOUNT).slice(0, 30);
}
// Pays for the day number `streak` of the member's run: the 30-day calendar cycle (day 31 starts again at day 1) read along the ladder.
function checkinAmountFor(sett, streak) {
  const ladder = cleanCheckinLadder(sett.checkinLadder);
  if (!ladder.length) return Math.round(Number(sett.dailyCheckin) || 0);
  const pos = (Math.max(1, Math.floor(Number(streak) || 1)) - 1) % 30;
  return ladder[pos % ladder.length];
}
/* ====================== LIVE CHANNEL (real time) ======================
   One long-lived GET /live per open app (sent with the same Bearer token as every other call). Whenever the database changes something that belongs to that member -- their wallet or
   profile, a recharge of theirs (approved, rejected, matched), a cash-out of theirs -- the server writes one short event down that connection and the app refreshes AT ONCE instead of on
   its next 8-second poll. The events carry no data (the app asks /account as usual, so nothing new can leak): they only say "look again". Each member gets at most one event per 0.7 s,
   at most 3 connections are kept per member (the oldest is closed), a heartbeat every 20 s keeps phones' proxies from closing an idle line, and the app's own polling stays as the safety net. */
const _liveConns = new Map();                         // uid -> Set(res)
const _liveLast = new Map(), _liveTimers = new Map(); // uid -> last send ms / a pending trailing send
const LIVE_MAX_TOTAL = 6000, LIVE_PER_USER = 3, LIVE_MIN_GAP_MS = 700;
function liveSend(uid, kind) {
  const set = _liveConns.get(uid); if (!set || !set.size) return;
  const now = Date.now(), gap = now - (_liveLast.get(uid) || 0);
  if (gap < LIVE_MIN_GAP_MS) {
    if (!_liveTimers.has(uid)) _liveTimers.set(uid, setTimeout(() => { _liveTimers.delete(uid); liveSend(uid, kind); }, LIVE_MIN_GAP_MS - gap));
    return;
  }
  _liveLast.set(uid, now);
  const line = 'data: {"k":"' + String(kind || 'user').replace(/[^a-z]/gi, '').slice(0, 20) + '"}\n\n';
  for (const r of set) { try { r.write(line); } catch (_) {} }
}
if (dbChanges && typeof dbChanges.on === 'function') {
  dbChanges.on('write', (col, id) => {
    if (!_liveConns.size || !id) return;
    if (col === 'users') return liveSend(String(id), 'user');
    if (col === 'pendingDeposits' || col === 'withdrawals') {
      db.collection(col).doc(String(id)).get().then(snap => { const uid = snap.exists && snap.data().userId; if (uid) liveSend(String(uid), col === 'withdrawals' ? 'cashout' : 'recharge'); }).catch(() => {});
    }
  });
}
app.get('/live', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  let total = 0; for (const s of _liveConns.values()) total += s.size;
  if (total >= LIVE_MAX_TOTAL) return res.status(503).json({ status: 'error', message: 'Busy, the app keeps checking by itself' });
  res.status(200);
  res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
  if (res.flushHeaders) res.flushHeaders();
  let set = _liveConns.get(uid); if (!set) { set = new Set(); _liveConns.set(uid, set); }
  while (set.size >= LIVE_PER_USER) { const oldest = set.values().next().value; set.delete(oldest); try { oldest.end(); } catch (_) {} }
  set.add(res);
  res.write('retry: 3000\ndata: {"k":"hello"}\n\n');
  const beat = setInterval(() => { try { res.write(': \n\n'); } catch (_) {} }, 20000);
  const done = () => { clearInterval(beat); const s = _liveConns.get(uid); if (s) { s.delete(res); if (!s.size) _liveConns.delete(uid); } };
  req.on('close', done); res.on('error', done);
});
app.post('/checkin', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const out = await withLock('checkin:' + uid, async () => {
      const sett = await getSettings();
      if (checkinAmountFor(sett, 1) <= 0) return { code: 400, body: { status: 'error', message: 'Daily check-in is not available right now.' } };
      const ref = db.collection('users').doc(uid);
      const snap = await ref.get();
      if (!snap.exists) return { code: 404, body: { status: 'error', code: 'NOT_FOUND', message: 'User not found' } };
      const u = snap.data();
      if (u.status === 'banned') return { code: 403, body: { status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' } };
      if (u.registrationDone === false) return { code: 409, body: { status: 'error', code: 'REGISTRATION_REQUIRED', message: 'Finish signing up first.' } };
      const { date, time } = nowStr();
      if (u.lastCheckin === date) {
        logSecurityEvent(uid, 'checkin_already_claimed', null);
        return { code: 400, body: { status: 'error', code: 'ALREADY_CHECKED_IN', message: 'Already checked in today' } };
      }
      // The streak comes from the real history of check-ins (one small query on this member's own rows), not from the stored number alone.
      const ledgerSnap = await db.collection('transactions').where('userId', '==', uid).where('type', '==', 'checkin').orderBy('createdAt', 'desc').limit(3000).get();   // the NEWEST 3000 (more than eight years of days): without the order a member past the limit would be read from their oldest days and the streak would restart at 1
      const dayKeys = new Set();
      ledgerSnap.forEach(d => dayKeys.add(eatDayKey(d.data().createdAt)));
      const real = computeCheckinStreak(dayKeys);
      const y = new Date(eatNow().getTime() - 86400000), p2 = n => String(n).padStart(2, '0');
      const yesterday = p2(y.getUTCMonth() + 1) + '/' + p2(y.getUTCDate()) + '/' + y.getUTCFullYear();
      const streak = real.lastCheckin === yesterday ? real.streak + 1 : 1;
      const bonus = checkinAmountFor(sett, streak);
      if (bonus <= 0) return { code: 400, body: { status: 'error', message: 'Daily check-in is not available right now.' } };
      const applied = await withLock('bal:' + uid, () => ref.updateIf({ lastCheckin: { $ne: date }, status: { $ne: 'banned' } },
        { walletBalance: FieldValue.increment(bonus), totalEarned: FieldValue.increment(bonus), lastCheckin: date, checkinStreak: streak }));
      if (!applied) return { code: 400, body: { status: 'error', code: 'ALREADY_CHECKED_IN', message: 'Already checked in today' } };
      // The money is already in the wallet: if only the history row fails, say success (the row key is the member and the day, so it is never doubled).
      const row = () => db.collection('transactions').doc(`checkin:${uid}:${date.replace(/\//g, '-')}`).createIfAbsent({
        userId: uid, statementId: newStatementId(), type: 'checkin', description: `Daily reward, day ${streak}`,
        amount: bonus, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
      try { await row(); } catch (e1) { try { await row(); } catch (e2) { console.error('Check-in ledger row failed (credit is applied):', e2.message); } }
      return { code: 200, body: { status: 'success', bonus, streak } };
    });
    res.status(out.code).json(out.body);
  } catch (e) {
    console.error('Checkin error:', e.message);
    res.status(500).json({ status: 'error', message: 'Check-in failed' });
  }
});
/* ====================== LUCKY CARDS (Rewards tab) ======================
   A credited recharge gives one chance (see _creditDepositNow). A flip spends one chance and pays what the server drew: earnings (a whole amount in the admin's range) or, a set
   share of the time, one of the products the admin listed. The member only ever sends "flip"; the card they tapped is just where the prize is shown. The other eight cards
   come back as what they would have held (a show, never paid). The chance is taken first (atomic, only while one is left) and handed back if the prize cannot be paid. */
const LUCKY_CARDS = 9;
function luckyCfg(sett) {
  const n = (v, d) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? Math.round(x) : d; };
  const lo = n(sett.luckyMinAmount, 500), hi = n(sett.luckyMaxAmount, 5000);
  return {
    on: sett.luckyOn !== false, minDeposit: n(sett.luckyMinDeposit, 0), minAmount: Math.min(lo, hi), maxAmount: Math.max(lo, hi),
    minVip: n(sett.luckyMinVip, 0), productPct: Math.min(100, n(sett.luckyProductPct, 10)),
    productKeys: Array.isArray(sett.luckyProducts) ? sett.luckyProducts.map(String) : [],
  };
}
// Whole amounts; in steps of 100 once the range is wide, so a prize reads like a prize (UGX 2,300, not UGX 2,317).
function luckyRollAmount(cfg) {
  const lo = cfg.minAmount, hi = cfg.maxAmount;
  if (hi <= lo) return lo;
  const step = hi - lo >= 1000 ? 100 : 1;
  return Math.min(hi, lo + crypto.randomInt(0, Math.floor((hi - lo) / step) + 1) * step);
}
async function luckyPrizeProducts(cfg) {
  if (!cfg.productKeys.length) return [];
  const list = await getProducts();
  const byKey = new Map(list.filter(p => !p.deleted && Number(p.price) > 0).map(p => [p.key, p]));
  return cfg.productKeys.map(k => byKey.get(k)).filter(Boolean);
}
const luckyProductView = p => ({ kind: 'robot', key: p.key, name: p.name, image: p.image || '', price: Number(p.price) || 0 });
async function luckyView(u, vip) {
  try {
    const cfg = luckyCfg(await getSettings());
    return { on: cfg.on, vip: Number(vip) || 0, chances: Math.max(0, Math.floor(Number(u.luckyChances) || 0)), minVip: cfg.minVip, minAmount: cfg.minAmount, maxAmount: cfg.maxAmount, hasProducts: cfg.productPct > 0 && (await luckyPrizeProducts(cfg)).length > 0 };
  } catch (_) { return { on: false, chances: 0, minVip: 0, minAmount: 0, maxAmount: 0, hasProducts: false }; }
}
async function luckyGrantProduct(uid, tier, flipId, sett) {
  const invRef = db.collection('investments').doc('lucky-' + flipId);
  const price = Number(tier.price) || 0, cycle = Number(tier.cycle) || 150, expectedReturn = productExpectedReturn(tier, sett);
  const { date, time } = nowStr();
  const uRef = db.collection('users').doc(uid);
  const boughtAt = new Date();   // ONE instant for the purchase: createdAt and the first payout time are both read from it, to the millisecond
  armPayoutAt(boughtAt.getTime() + 86400000);
  const created = await invRef.createIfAbsent({
    userId: uid, tierKey: tier.key, tierLabel: tier.name, amount: price, cycle, expectedReturn,
    status: 'active', nextPayoutAt: new Date(payoutDueAtMs(boughtAt.getTime(), 1)), dailyPayout: Math.round(expectedReturn / cycle), payoutsTotal: cycle, payoutsMade: 0, paidOut: 0,
    isFirstInvestment: false, commissionBasis: 'deposit', commissionPaidLevels: [], commissionPending: false,
    granted: true, grantedBy: 'lucky-cards', luckyFlipId: flipId, date, time, createdAt: boughtAt
  });
  if (!created) return false;
  await uRef.update({ totalInvested: FieldValue.increment(price), firstInvestmentDone: true });
  await db.collection('transactions').doc('lucky-asset:' + flipId).createIfAbsent({
    userId: uid, statementId: newStatementId(), type: 'investment', description: `${tier.name} won in Lucky Cards`, amount: 0,
    status: 'success', date, time, investmentId: invRef.id, createdAt: FieldValue.serverTimestamp()
  }).catch(e => console.warn('lucky ledger row failed (robot is active):', e.message));
  _vipCache.delete(uid);
  return true;
}
app.post('/lucky/flip', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const out = await withLock('lucky:' + uid, async () => {
      const sett = await getSettings(), cfg = luckyCfg(sett);
      if (!cfg.on) return { code: 400, body: { status: 'error', code: 'LUCKY_OFF', message: 'Lucky Cards are not available right now.' } };
      const ref = db.collection('users').doc(uid);
      const snap = await ref.get();
      if (!snap.exists) return { code: 404, body: { status: 'error', code: 'NOT_FOUND', message: 'User not found' } };
      const u = snap.data();
      if (u.status === 'banned') return { code: 403, body: { status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' } };
      if (u.registrationDone === false) return { code: 409, body: { status: 'error', code: 'REGISTRATION_REQUIRED', message: 'Finish signing up first.' } };
      if (cfg.minVip > 0 && (await memberVipLevel(uid)) < cfg.minVip)
        return { code: 403, body: { status: 'error', code: 'VIP_REQUIRED', message: `Reach VIP ${cfg.minVip} to open your cards.` } };
      if ((Number(u.luckyChances) || 0) < 1) return { code: 400, body: { status: 'error', code: 'NO_CHANCE', message: 'You have no chance left. Recharge to get one.' } };
      // 1. what the card holds (drawn before anything is spent)
      const pool = cfg.productPct > 0 ? await luckyPrizeProducts(cfg) : [];
      const wantsRobot = pool.length > 0 && crypto.randomInt(0, 100) < cfg.productPct;
      const tier = wantsRobot ? pool[crypto.randomInt(0, pool.length)] : null;
      const cash = tier ? 0 : luckyRollAmount(cfg);
      if (!tier && !(cash > 0)) return { code: 400, body: { status: 'error', code: 'LUCKY_UNSET', message: 'Lucky Cards are not ready yet.' } };
      // 2. the chance is taken (atomic: only while one is left)
      const taken = await withLock('bal:' + uid, () => ref.updateIf({ luckyChances: { $gt: 0 }, status: { $ne: 'banned' } }, { luckyChances: FieldValue.increment(-1) }));
      if (!taken) return { code: 400, body: { status: 'error', code: 'NO_CHANCE', message: 'You have no chance left. Recharge to get one.' } };
      const flipId = uid.slice(0, 12) + '-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
      const { date, time } = nowStr();
      // 3. the prize is paid; if that fails the chance goes back
      try {
        if (tier) {
          if (!(await luckyGrantProduct(uid, tier, flipId, sett))) throw new Error('product not created');
        } else {
          const paid = await withLock('bal:' + uid, () => ref.updateIf({ status: { $ne: 'banned' } }, { walletBalance: FieldValue.increment(cash), totalEarned: FieldValue.increment(cash) }));
          if (!paid) throw new Error('wallet not credited');
          const row = () => db.collection('transactions').doc('lucky:' + flipId).createIfAbsent({
            userId: uid, statementId: newStatementId(), type: 'lucky_card', description: 'Lucky card reward',
            amount: cash, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
          try { await row(); } catch (e1) { try { await row(); } catch (e2) { console.error('Lucky ledger row failed (credit is applied):', e2.message); } }
        }
      } catch (e) {
        await withLock('bal:' + uid, () => ref.update({ luckyChances: FieldValue.increment(1) })).catch(err => console.error('LUCKY CHANCE NOT RETURNED', uid, err.message));
        console.error('Lucky flip failed (chance returned):', e.message);
        return { code: 500, body: { status: 'error', message: 'Could not open the card. Your chance is still there.' } };
      }
      db.collection('luckyFlips').doc(flipId).set({ userId: uid, kind: tier ? 'robot' : 'cash', amount: cash, tierKey: tier ? tier.key : '', tierName: tier ? tier.name : '', date, time, createdAt: FieldValue.serverTimestamp() }).catch(() => {});
      // 4. what the other eight cards would have held (never paid)
      const others = [];
      for (let i = 0; i < LUCKY_CARDS - 1; i++) {
        others.push(pool.length && crypto.randomInt(0, 100) < Math.max(cfg.productPct, 12) ? luckyProductView(pool[crypto.randomInt(0, pool.length)]) : { kind: 'cash', amount: luckyRollAmount(cfg) });
      }
      const left = Math.max(0, (Number(u.luckyChances) || 0) - 1);
      return { code: 200, body: { status: 'success', prize: tier ? luckyProductView(tier) : { kind: 'cash', amount: cash }, others, chances: left } };
    });
    res.status(out.code).json(out.body);
  } catch (e) {
    console.error('Lucky flip error:', e.message);
    res.status(500).json({ status: 'error', message: 'Could not open the card' });
  }
});
// The live-activity strip on Home. Simulated on purpose and the same for everybody (made here, cached, refreshed every ~25 s): it is not the member's
// own money and not a list of real people. Both floors follow the admin's minimums, so a row can never be below what the app itself allows.
// The sizes of the made-up amounts follow the app's OWN money scale: the admin's product prices and minimums, never fixed numbers, so the strip is right in
// whatever currency and size the owner sets. (It used to hold a ladder of shilling amounts, which read as thousands of dollars.)
const _ACT_DEPOSIT_MULTS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 50];
const _ACT_WIRE_MULTS = [1, 1.5, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50];
const _actNice = n => { const v = Number(n) || 0; return v >= 100 ? Math.round(v / 5) * 5 : v >= 10 ? Math.round(v) : Math.round(v * 2) / 2; };
// A masked number from ANY country on the list, in turn at random: "<code>****<4 digits>". The strip is made-up, so the countries mix freely.
function activityMaskedMsisdn(used) {
  const make = () => ACCOUNT_COUNTRIES[Math.floor(Math.random() * ACCOUNT_COUNTRIES.length)].dial + '****' + String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  for (let tries = 0; tries < 50; tries++) { const n = make(); if (!used.has(n)) { used.add(n); return n; } }
  return make();
}
async function buildActivityFeed() {
  const sett = await getSettings();
  const minDep = Number(sett.minDeposit) || 0, minWit = Number(sett.minWithdraw) || 0;
  const withdrawOpen = withdrawWindowState(sett, Date.now()).open;
  let prices = [];
  try { prices = (await getProducts()).filter(p => !p.deleted).map(p => Number(p.price)).filter(n => n > 0); } catch (_) {}
  const baseDep = minDep > 0 ? minDep : (prices.length ? Math.min(...prices) : 10);
  const baseWit = minWit > 0 ? minWit : baseDep;
  // An admin minimum above the whole range must not leave an empty pool: the minimum itself is always in it.
  const depositPool = Array.from(new Set(_ACT_DEPOSIT_MULTS.map(m => _actNice(baseDep * m)).concat(prices))).filter(n => n >= minDep && n > 0);
  const withdrawPool = Array.from(new Set(_ACT_WIRE_MULTS.map(m => _actNice(baseWit * m)))).filter(n => n >= minWit && n > 0);
  if (!depositPool.length) depositPool.push(baseDep);
  if (!withdrawPool.length) withdrawPool.push(baseWit);
  const rows = [], used = new Set();
  for (let i = 0; i < 18; i++) {
    // Outside the withdrawal window only recharges are shown (nobody can cash out then), so none are made.
    const kind = (!withdrawOpen || Math.random() < 0.6) ? 'deposit' : 'withdraw';
    const pool = kind === 'deposit' ? depositPool : withdrawPool;
    rows.push({ kind, phone: activityMaskedMsisdn(used), amount: pool[Math.floor(Math.random() * pool.length)] });
  }
  return rows;
}
let _activityFeed = [], _activityTs = 0, _activityBuilding = false;
app.get('/public/activity-feed', async (_req, res) => {
  if (!_activityFeed.length && !_activityBuilding) {
    _activityBuilding = true;
    try { _activityFeed = await buildActivityFeed(); _activityTs = Date.now(); }
    catch (e) { console.error('Activity feed error:', e.message); }
    finally { _activityBuilding = false; }
  } else if (!_activityBuilding && Date.now() - _activityTs > 25000) {
    _activityBuilding = true;
    buildActivityFeed().then(f => { _activityFeed = f; _activityTs = Date.now(); })
      .catch(e => console.error('Activity feed error:', e.message)).finally(() => { _activityBuilding = false; });
  }
  res.set('Cache-Control', 'no-store');
  // The saved feed can be up to 25 s old: if the withdrawal window has closed since it was made, its cash-out rows are left out now.
  let feed = _activityFeed;
  try { if (!withdrawWindowState(await getSettings(), Date.now()).open) feed = feed.filter(r => r.kind !== 'withdraw'); } catch (_) {}
  res.json({ status: 'success', feed });
});
// The member's own top-ups and cash-outs INCLUDING the ones still waiting or declined (the general ledger only gets a row once money has moved).
// Only the fields the Ledger shows are sent: the rows also hold gateway references and internal notes that never leave the server.
async function memberRecords(uid, collection, pick) {
  const snap = await db.collection(collection).where('userId', '==', uid).orderBy('createdAt', 'desc').limit(200).get();
  const list = snap.docs.map(d => ({ id: d.id, ...pick(d.data()) }));
  list.sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
  return list.slice(0, 100);
}
const _depositView = r => ({ ref: r.ref || '', amount: r.amount, network: r.network || '', phone: r.phone || r.senderPhone || '',   // a manual recharge keeps the number paid FROM as senderPhone
  status: r.status || '', failureReason: r.status === 'failed' ? (r.failureReason || '') : '', date: r.date || '', time: r.time || '', createdAt: r.createdAt || null });
const _withdrawalView = r => ({ ref: r.ref || '', amount: r.amount, fee: r.fee, net: r.net, holder: r.holder || '', network: r.network || '', phone: r.phone || '', status: r.status || '',
  failureReason: (r.status === 'declined' || r.status === 'rejected') ? (r.failureReason || r.rejectReason || '') : '', date: r.date || '', time: r.time || '', createdAt: r.createdAt || null });
// ═══════════════════════════════════════════════════════════════════════════════════════════
// CUSTOMER SERVICE CHAT
// ══════════════════════════════════════════════════════════════════════════════════�
// Owner: customer-service profiles (a photo and a name each, added and deleted in the admin panel) on the Support page; a member taps one and chats; every
// message lands in ONE thread per member in the admin panel whichever profile was tapped, and the reply goes back to that member under the profile they
// wrote to; ticks (sent, delivered, read), online, and a notice in the panel when a member writes.
//
// NO KEYS (owner: "remove things of keys, let every device send and view messages so long as it is own"). A message is plain text (and a picture or voice note,
// each a plain file kept as bytes) stored against the member's account, so it can be read and written from ANY device signed in to that account, and from the admin
// panel in any browser, with nothing to set up, back up or restore. Travels over HTTPS only. (An earlier version locked every message on the sender's phone; the
// messages and files of that time stay in the database but cannot be shown, and are listed as "earlier message".)
const CHAT_MAX_AGENTS = 12, CHAT_TEXT_MAX = 1000, CHAT_PAGE = 300, CHAT_ONLINE_MS = 45000;
// How long a "wait" request is held open for news (see LIVE DELIVERY below). Under a minute, the web server's own limit; the apps' request timers are longer.
const CHAT_WAIT_MS = Number(process.env.CHAT_WAIT_MS) || 22000;
const CHAT_THUMB = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+\/]+={0,2}$/;
const _chat = { adminAt: 0, agents: null, agentsAt: 0, seenWrite: new Map(), sendLog: new Map(), pushAt: new Map(), users: new Map() };
// What a member or the panel may send: some text, a picture and/or a voice note (the file itself is uploaded first, see "pictures and voice notes"). Rebuilt field by
// field, so only known, checked things are ever stored; anything else is dropped.
function chatBody(b) {
  if (!b || typeof b !== 'object') return null;
  const text = typeof b.text === 'string' ? b.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r\n?/g, '\n').trim().slice(0, CHAT_TEXT_MAX) : '';
  let img = null, voice = null;
  const i = b.img;
  if (i && typeof i === 'object') {
    if (!/^[0-9a-f]{24}$/.test(String(i.id || '')) || !/^image\/(webp|jpeg|png)$/.test(String(i.m || ''))) return null;
    const w = Math.round(Number(i.w)), h = Math.round(Number(i.h)), th = String(i.th || '');
    if (!(w >= 1 && w <= 4000 && h >= 1 && h <= 4000) || (th && (th.length > 8000 || !CHAT_THUMB.test(th)))) return null;
    img = { id: i.id, w, h, m: i.m, th };
  }
  const a = b.voice;
  if (a && typeof a === 'object') {
    if (!/^[0-9a-f]{24}$/.test(String(a.id || '')) || !/^audio\/(webm|ogg|mp4|mpeg|aac)$/.test(String(a.m || ''))) return null;
    const d = Math.round(Number(a.d));
    if (!(d >= 0 && d <= 300)) return null;
    voice = { id: a.id, d, m: a.m };
  }
  if (!text && !img && !voice) return null;
  return { text, img, voice };
}
// The one line the panel's inbox shows for a conversation.
const chatPreview = c => (c.voice ? 'Voice note' : (c.img ? (c.text ? 'Photo: ' + c.text : 'Photo') : c.text)).slice(0, 90);
// ---- LIVE DELIVERY ----
// A message reaches the other side the instant it is stored: the app keeps one request OPEN ("wait") and the server answers it the moment something happens for that
// side, carrying the message itself, so nothing is polled and nothing is fetched twice. Every event gets a rising number (seq); a side that asks "anything after N?"
// is answered at once from the recent events, or parked until there is one (or CHAT_WAIT_MS passes, when it simply asks again). A side that has been away longer than the
// recent events reach (or the server restarted: numbers start above every earlier one) is told to reload its list. One server process only, like the locks.
const _cx = { seq: Date.now() * 1000, base: 0, floor: 0, ring: [], mw: new Map(), aw: new Set(), seen: new Map(), typing: new Map() };
_cx.base = _cx.floor = _cx.seq;
function chatMemberLive(uid) { const s = _cx.mw.get(uid); return !!(s && s.size); }
function chatAdminLive() { return _cx.aw.size > 0; }
function chatAdminOnline() { return chatAdminLive() || Date.now() - _chat.adminAt < CHAT_ONLINE_MS; }
function chatAdminSeenAt() { return chatAdminLive() ? Date.now() : _chat.adminAt; }
function chatMemberSeenAt(uid, dbAt) { return Math.max(Number(dbAt) || 0, _cx.seen.get(uid) || 0, chatMemberLive(uid) ? Date.now() : 0); }
function chatEmit(ev) {
  if (ev.kind === 'msg' && ev.msg) { const t = _cx.typing.get(ev.uid); if (t) { delete t[ev.msg.from === 'admin' ? 'admin' : 'member']; if (!t.admin && !t.member) _cx.typing.delete(ev.uid); } }   // sending ends "typing"
  ev.seq = ++_cx.seq; _cx.ring.push(ev);
  if (_cx.ring.length > 3000) { const gone = _cx.ring.splice(0, 1000); _cx.floor = gone[gone.length - 1].seq; }   // anyone behind this must reload
  if (ev.kind === 'adminSeen') { for (const set of _cx.mw.values()) for (const w of [...set]) w.fire(); }
  else if (ev.uid) { const set = _cx.mw.get(ev.uid); if (set) for (const w of [...set]) w.fire(); }
  for (const w of [..._cx.aw]) w.fire();
}
// "typing...": a short-lived fact, never stored. Each ping lasts 5 seconds; the other side's open request is woken at once to learn of it, and the answer carries
// who is typing right now. Nothing is kept for a side that is not connected.
const CHAT_TYPING_MS = 5000;
function chatTypingFor(side, uid) {   // side 'member': is the panel typing to this member? side 'admin': which members are typing to the panel?
  const now = Date.now();
  if (side === 'member') { const t = (_cx.typing.get(uid) || {}).admin; return t && now - t.at < CHAT_TYPING_MS ? { agentId: t.agentId } : null; }
  const out = []; for (const [id, t] of _cx.typing) if (t.member && now - t.member.at < CHAT_TYPING_MS) out.push({ userId: id, agentId: t.member.agentId });
  return out;
}
function chatSetTyping(uid, from, agentId, on) {
  const t = _cx.typing.get(uid) || {};
  if (on) t[from] = { at: Date.now(), agentId: String(agentId || '').slice(0, 40) }; else delete t[from];
  if (t.admin || t.member) _cx.typing.set(uid, t); else _cx.typing.delete(uid);
  if (_cx.typing.size > 5000) for (const [k, v] of _cx.typing) if ((!v.member || Date.now() - v.member.at > 60000) && (!v.admin || Date.now() - v.admin.at > 60000)) _cx.typing.delete(k);
  if (from === 'member') { for (const w of [..._cx.aw]) w.fire(true); }
  else { const set = _cx.mw.get(uid); if (set) for (const w of [...set]) w.fire(true); }
}
// The admin side coming online (after being away) tells every member's waiting phone, so their "sent" ticks become "delivered" at once.
function chatTouchAdmin() {
  const was = chatAdminOnline(); _chat.adminAt = Date.now();
  if (!was) chatEmit({ kind: 'adminSeen', at: _chat.adminAt });
}
// Holds the request until an event for this side arrives (pick says which events matter), then answers with them. since < base: the side is told to reload.
function chatPark(res, since, pick, bucket, extra, clientSig) {   // bucket = { add(w), del(w) }; clientSig = the "typing" answer the caller last saw
  const reply = (evs, reset) => { res.set('Cache-Control', 'no-store'); res.json(Object.assign({ status: 'success', seq: _cx.seq, events: evs }, reset ? { reset: true } : {}, extra())); };
  if (since < _cx.floor) { reply([], true); return; }
  const have = () => { const out = []; for (let i = _cx.ring.length - 1; i >= 0 && _cx.ring[i].seq > since; i--) if (pick(_cx.ring[i])) out.push(_cx.ring[i]); return out.reverse(); };
  const now = have();
  // A "typing" ping that arrived while the caller was between two requests must not be lost: if what is happening now differs from what the caller last saw, answer at once.
  if (now.length || (clientSig !== undefined && clientSig !== JSON.stringify(extra().typing))) { reply(now); return; }
  let done = false, timer = null;
  const end = evs => { if (done) return; done = true; clearTimeout(timer); bucket.del(w); reply(evs); };
  const w = { fire: force => { const e = have(); if (e.length || force === true) end(e); }, cancel: () => end([]) };
  timer = setTimeout(() => end([]), CHAT_WAIT_MS);
  res.on('close', () => { if (!done) { done = true; clearTimeout(timer); bucket.del(w); } });
  bucket.add(w);
}
function chatNoteMemberSeen(uid) {
  const now = Date.now(), before = _cx.seen.get(uid) || 0;
  _cx.seen.set(uid, now);
  if (now - before > 30000) chatEmit({ kind: 'memberSeen', uid, at: now });   // back after a while: the panel's "delivered" ticks
  if (now - (_chat.seenWrite.get(uid) || 0) < 4000) return;
  _chat.seenWrite.set(uid, now);
  if (_chat.seenWrite.size > 20000) for (const [k, t] of _chat.seenWrite) if (now - t > 60000) _chat.seenWrite.delete(k);
  if (_cx.seen.size > 20000) for (const [k, t] of _cx.seen) if (now - t > 600000) _cx.seen.delete(k);
  db.collection('chatThreads').doc(uid).update({ memberSeenAt: now }).catch(() => {});
}
async function chatAgents(fresh) {
  if (!fresh && _chat.agents && Date.now() - _chat.agentsAt < 15000) return _chat.agents;
  const snap = await db.collection('chatAgents').get();
  _chat.agents = snap.docs.map(d => ({ id: d.id, name: String(d.data().name || ''), photo: String(d.data().photo || ''), order: Number(d.data().order) || 0 })).sort((a, b) => a.order - b.order);
  _chat.agentsAt = Date.now();
  return _chat.agents;
}
const chatMsgOut = d => { const v = d.data(); return { id: d.id, from: v.from, agentId: v.agentId, text: typeof v.text === 'string' ? v.text : null, img: v.img || null, voice: v.voice || null, legacy: v.text === undefined && !v.img && !v.voice, at: v.at }; };

// ---- public: the profiles and whether someone is there ----
app.get('/public/chat-config', async (_req, res) => {
  try {
    const agents = await chatAgents();
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', agents: agents.map(a => ({ id: a.id, name: a.name, photo: a.photo })), online: chatAdminOnline() });
  } catch (e) { console.error('chat config:', e.message); res.status(500).json({ status: 'error', message: 'Could not load support' }); }
});

// ---- member ----
// The sender's own account facts, remembered for half a minute so a message does not wait for a database read of the user first.
const CHAT_RESTRICTED_MSG = 'Customer service has turned off sending messages on your account. You can still read replies.';
async function chatUser(uid) {
  const c = _chat.users.get(uid);
  if (c && Date.now() - c.at < 30000) return c;
  const s = await db.collection('users').doc(uid).get();
  if (!s.exists) return null;
  const u = s.data(), v = { at: Date.now(), status: u.status || '', phone: String(u.phone || ''), publicId: String(u.publicId || ''), restricted: u.chatRestricted === true };
  _chat.users.set(uid, v);
  if (_chat.users.size > 5000) for (const [k, x] of _chat.users) if (Date.now() - x.at > 60000) _chat.users.delete(k);
  return v;
}
app.post('/chat/send', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const env = chatBody(req.body), agentId = String((req.body || {}).agentId || '');
    if (!env) return res.status(400).json({ status: 'error', message: 'Could not send' });
    const now = Date.now(), log = (_chat.sendLog.get(uid) || []).filter(t => now - t < 60000);
    if (log.length >= 20) return res.status(429).json({ status: 'error', message: 'You are sending too fast. Wait a moment.' });
    log.push(now); _chat.sendLog.set(uid, log);
    if (_chat.sendLog.size > 20000) for (const [k, v] of _chat.sendLog) if (!v.length || now - v[v.length - 1] > 60000) _chat.sendLog.delete(k);
    const [agents, u] = await Promise.all([chatAgents(), chatUser(uid)]);
    const agent = agents.find(a => a.id === agentId);
    if (!agent) return res.status(404).json({ status: 'error', message: 'This customer service profile is no longer available.' });
    if (!u) return res.status(404).json({ status: 'error', message: 'User not found' });
    if (u.status === 'banned') return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    if (u.restricted) return res.status(403).json({ status: 'error', code: 'CHAT_RESTRICTED', message: CHAT_RESTRICTED_MSG });
    const msg = { threadId: uid, agentId, from: 'member', text: env.text, img: env.img, voice: env.voice, at: now };
    _cx.seen.set(uid, now);
    // The message is stored and the thread updated TOGETHER (not one after the other); the panel is told the instant the message is stored.
    const addP = db.collection('chatMessages').add(msg).then(a => {
      chatEmit({ kind: 'msg', uid, who: { phone: u.phone, publicId: u.publicId }, msg: { id: a.id, from: 'member', agentId, text: env.text, img: env.img, voice: env.voice, at: now } });
      return a;
    });
    const thrP = withLock('chat:' + uid, async () => {
      const ref = db.collection('chatThreads').doc(uid), s = await ref.get();
      const meta = { userId: uid, phone: u.phone, publicId: u.publicId, lastAt: now, lastFrom: 'member', lastAgentId: agentId, preview: chatPreview(env), memberSeenAt: now };
      if (s.exists) await ref.update(Object.assign(meta, { unreadAdmin: FieldValue.increment(1) }));
      else await ref.set(Object.assign(meta, { unreadAdmin: 1, adminReadAt: 0, memberReadMap: {}, createdAt: now }));
    });
    const [added] = await Promise.all([addP, thrP]);
    // The phone alert carries no word of the message (the notice says only that someone wrote). A panel that is open already has it.
    if (!chatAdminLive() && now - (_chat.pushAt.get(uid) || 0) > 20000) {
      _chat.pushAt.set(uid, now);
      if (_chat.pushAt.size > 5000) for (const [k, t] of _chat.pushAt) if (now - t > 120000) _chat.pushAt.delete(k);
      sendAdminPush('New customer message', `${agent.name}: a member${u.publicId ? ' (ID ' + u.publicId + ')' : ''} wrote to you. Open Chat.`, { type: 'chat', userId: uid }).catch(() => {});
    }
    res.json({ status: 'success', id: added.id, at: now, delivered: chatAdminOnline() });
  } catch (e) { console.error('chat send:', e.message); res.status(500).json({ status: 'error', message: 'Could not send. Try again.' }); }
});
// The newest messages of a conversation, oldest first. With `after`, everything from that moment on (inclusive: two messages in the same millisecond are never lost, the apps drop repeats by id).
async function chatMessages(threadId, agentId, after) {
  let q = db.collection('chatMessages').where('threadId', '==', threadId);
  if (agentId) q = q.where('agentId', '==', agentId);
  if (after > 0) { const snap = await q.where('at', '>=', after).orderBy('at', 'asc').limit(CHAT_PAGE).get(); return snap.docs.map(chatMsgOut); }
  const snap = await q.orderBy('at', 'desc').limit(CHAT_PAGE).get();
  return snap.docs.map(chatMsgOut).reverse();
}
app.get('/chat/history', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const agentId = String(req.query.agentId || ''), after = Number(req.query.after) || 0;
    if (!agentId) return res.status(400).json({ status: 'error', message: 'Choose a profile' });
    const seq = _cx.seq;   // taken BEFORE the read: whatever happens after it still arrives by "wait"
    const [rows, tSnap, hu] = await Promise.all([chatMessages(uid, agentId, after), db.collection('chatThreads').doc(uid).get(), chatUser(uid)]);
    const t = tSnap.exists ? tSnap.data() : {};
    chatNoteMemberSeen(uid);
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', messages: rows, adminReadAt: Number(t.adminReadAt) || 0, adminSeenAt: chatAdminSeenAt(), online: chatAdminOnline(), restricted: !!(hu && hu.restricted), now: Date.now(), seq });
  } catch (e) { console.error('chat history:', e.message); res.status(500).json({ status: 'error', message: 'Could not load the chat' }); }
});
app.post('/chat/read', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const agentId = String((req.body || {}).agentId || '').slice(0, 40), now = Date.now();
    await withLock('chat:' + uid, async () => {
      const ref = db.collection('chatThreads').doc(uid), s = await ref.get();
      if (!s.exists) return;
      const map = Object.assign({}, s.data().memberReadMap || {});
      if (agentId) map[agentId] = now;
      await ref.update({ memberReadMap: map, memberSeenAt: now });
    });
    _cx.seen.set(uid, now);
    chatEmit({ kind: 'memberRead', uid, agentId, at: now });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save' }); }
});
app.get('/chat/summary', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const seq = _cx.seq;
    const [tSnap, su] = await Promise.all([db.collection('chatThreads').doc(uid).get(), chatUser(uid)]);
    const unread = {};
    if (tSnap.exists) {
      const map = tSnap.data().memberReadMap || {};
      const snap = await db.collection('chatMessages').where('threadId', '==', uid).orderBy('at', 'desc').limit(120).get();
      snap.docs.forEach(d => { const v = d.data(); if (v.from === 'admin' && v.at > (Number(map[v.agentId]) || 0)) unread[v.agentId] = (unread[v.agentId] || 0) + 1; });
      chatNoteMemberSeen(uid);
    }
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', unread, online: chatAdminOnline(), restricted: !!(su && su.restricted), seq });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load' }); }
});
// The member's open request: answered the moment the panel replies, reads the chat, or comes online.
app.get('/chat/wait', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const since = Number(req.query.seq) || 0;
  chatNoteMemberSeen(uid);
  await chatUser(uid).catch(() => null);   // keeps the account facts warm: the answer below reports the restriction as it is when the answer is sent
  const bucket = {
    add: w => { const set = _cx.mw.get(uid) || new Set(); _cx.mw.set(uid, set); set.add(w); while (set.size > 3) { const old = set.values().next().value; set.delete(old); old.cancel(); } },   // one phone, a few tabs at most
    del: w => { const set = _cx.mw.get(uid); if (set) { set.delete(w); if (!set.size) _cx.mw.delete(uid); } },
  };
  chatPark(res, since, e => e.kind === 'adminSeen' || (e.uid === uid && (e.kind === 'msg' || e.kind === 'adminRead' || e.kind === 'restrict')), bucket,   // a message of this member's own, written on another phone, reaches this one too
    () => { const c = _chat.users.get(uid); return { online: chatAdminOnline(), adminSeenAt: chatAdminSeenAt(), typing: chatTypingFor('member', uid), restricted: c ? !!c.restricted : undefined }; }, req.query.ts === undefined ? undefined : String(req.query.ts));
});

app.post('/chat/typing', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const b = req.body || {}, last = (_cx.typing.get(uid) || {}).member, tu = await chatUser(uid);
  if (tu && tu.restricted) return res.json({ status: 'success' });   // a restricted member cannot send, so nothing is shown as "typing"
  if (!last || Date.now() - last.at > 1000 || b.typing === false) chatSetTyping(uid, 'member', b.agentId, b.typing !== false);
  res.json({ status: 'success' });
});
// ---- pictures and voice notes (both are plain files, uploaded first and then named in the message) ----
// The server keeps the bytes as they come. Whoever has the id still needs to be the member it belongs to, or an admin, to fetch it.
const CHAT_BLOB_MAX = 600 * 1024, chatBlobParser = express.raw({ type: () => true, limit: '1mb' });
const _chatBlobLog = new Map();
async function chatStoreBlob(req, res, owner, by) {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || buf.length < 32 || buf.length > CHAT_BLOB_MAX) return res.status(400).json({ status: 'error', message: 'That file is too large. Send a smaller picture or a shorter voice note.' });
  const now = Date.now(), log = (_chatBlobLog.get(by + ':' + owner) || []).filter(t => now - t < 3600000);
  if (log.length >= 40) return res.status(429).json({ status: 'error', message: 'Too many pictures and voice notes. Try again later.' });
  log.push(now); _chatBlobLog.set(by + ':' + owner, log);
  if (_chatBlobLog.size > 5000) for (const [k, v] of _chatBlobLog) if (!v.length || now - v[v.length - 1] > 3600000) _chatBlobLog.delete(k);
  const id = crypto.randomBytes(12).toString('hex');
  await db.collection('chatBlobs').doc(id).set({ uid: owner, by, size: buf.length, data: buf.toString('base64'), plain: true, at: now });
  res.json({ status: 'success', id, size: buf.length });
}
async function chatSendBlob(res, id, owner) {
  if (!/^[0-9a-f]{24}$/.test(String(id || ''))) return res.status(404).json({ status: 'error', message: 'Not found' });
  const s = await db.collection('chatBlobs').doc(id).get();
  if (!s.exists || (owner && s.data().uid !== owner)) return res.status(404).json({ status: 'error', message: 'Not found' });
  res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable' });
  res.send(Buffer.from(s.data().data, 'base64'));
}
app.post('/chat/blob', chatBlobParser, async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const u = await chatUser(uid);
  if (!u || u.status === 'banned') return res.status(403).json({ status: 'error', message: 'Account suspended. Contact customer service.' });
  if (u.restricted) return res.status(403).json({ status: 'error', code: 'CHAT_RESTRICTED', message: CHAT_RESTRICTED_MSG });
  await chatStoreBlob(req, res, uid, 'member');
});
app.get('/chat/blob/:id', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  await chatSendBlob(res, req.params.id, uid);
});

// ---- admin panel ----
app.get('/admin/chat/summary', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    chatTouchAdmin();
    const seq = _cx.seq;
    const snap = await db.collection('chatThreads').where('unreadAdmin', '>', 0).limit(500).get();
    let unread = 0, latestAt = 0, latestUser = '';
    snap.docs.forEach(d => { const v = d.data(); unread += Number(v.unreadAdmin) || 0; if ((v.lastAt || 0) > latestAt) { latestAt = v.lastAt; latestUser = d.id; } });
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', unread, threads: snap.size, latestAt, latestUser, seq });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load' }); }
});
app.get('/admin/chat/threads', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    chatTouchAdmin();
    const [snap, agents] = await Promise.all([db.collection('chatThreads').orderBy('lastAt', 'desc').limit(300).get(), chatAgents()]);
    const now = Date.now();
    const threads = snap.docs.map(d => { const v = d.data(); return { userId: d.id, phone: v.phone || '', publicId: v.publicId || '', lastAt: v.lastAt || 0, lastFrom: v.lastFrom || '', lastAgentId: v.lastAgentId || '', unread: Number(v.unreadAdmin) || 0, restricted: v.restricted === true, memberOnline: now - chatMemberSeenAt(d.id, v.memberSeenAt) < CHAT_ONLINE_MS, preview: typeof v.preview === 'string' ? v.preview : null }; });
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', threads, agents: agents.map(a => ({ id: a.id, name: a.name })), now });
  } catch (e) { console.error('chat threads:', e.message); res.status(500).json({ status: 'error', message: 'Could not load the chats' }); }
});
app.get('/admin/chat/thread', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    chatTouchAdmin();
    const userId = String(req.query.userId || '').slice(0, 80), after = Number(req.query.after) || 0;
    if (!userId) return res.status(400).json({ status: 'error', message: 'Missing member' });
    const [tSnap, rows, uSnap] = await Promise.all([db.collection('chatThreads').doc(userId).get(), chatMessages(userId, '', after), db.collection('users').doc(userId).get()]);
    if (!tSnap.exists) return res.status(404).json({ status: 'error', message: 'No chat with this member' });
    const t = tSnap.data(), now = Date.now(), seen = chatMemberSeenAt(userId, t.memberSeenAt);
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', messages: rows,
      memberReadAt: Math.max(0, ...Object.values(t.memberReadMap || {}).map(Number)), memberSeenAt: seen, memberOnline: now - seen < CHAT_ONLINE_MS,
      lastAgentId: t.lastAgentId || '', phone: t.phone || '', publicId: t.publicId || '', memberReadMap: t.memberReadMap || {}, restricted: !!(uSnap.exists && uSnap.data().chatRestricted === true), now });
  } catch (e) { console.error('chat thread:', e.message); res.status(500).json({ status: 'error', message: 'Could not load the chat' }); }
});
// Stops (or allows again) a member's sending in the chat. They keep reading replies; nothing is deleted. Kept on the account (chatRestricted) and mirrored on the chat thread for the inbox.
app.post('/admin/chat/restrict', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const userId = String((req.body || {}).userId || '').slice(0, 80), on = (req.body || {}).restricted === true;
    if (!userId) return res.status(400).json({ status: 'error', message: 'Missing member' });
    const uRef = db.collection('users').doc(userId), uSnap = await uRef.get();
    if (!uSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    await uRef.update({ chatRestricted: on });
    const tRef = db.collection('chatThreads').doc(userId), tSnap = await tRef.get();
    if (tSnap.exists) await tRef.update({ restricted: on });
    const c = _chat.users.get(userId); if (c) c.restricted = on; else _chat.users.delete(userId);
    chatEmit({ kind: 'restrict', uid: userId, restricted: on });
    console.log(`chat ${on ? 'restricted' : 'allowed'}: ${userId} by ${String((req.adminUser && req.adminUser.username) || 'owner').slice(0, 40)}`);
    res.json({ status: 'success', restricted: on });
  } catch (e) { console.error('chat restrict:', e.message); res.status(500).json({ status: 'error', message: 'Could not save' }); }
});
app.post('/admin/chat/send', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const userId = String((req.body || {}).userId || '').slice(0, 80), agentId = String((req.body || {}).agentId || ''), env = chatBody(req.body);
    if (!userId || !env) return res.status(400).json({ status: 'error', message: 'Could not send' });
    const [tSnap, agents] = await Promise.all([db.collection('chatThreads').doc(userId).get(), chatAgents()]);
    if (!tSnap.exists) return res.status(404).json({ status: 'error', message: 'No chat with this member' });
    if (!agents.some(a => a.id === agentId)) return res.status(400).json({ status: 'error', message: 'That profile no longer exists. Pick another one to reply as.' });
    const now = Date.now(), by = String((req.adminUser && req.adminUser.username) || 'owner').slice(0, 40), delivered = chatMemberLive(userId);
    if (delivered) _cx.seen.set(userId, now);
    const addP = db.collection('chatMessages').add({ threadId: userId, agentId, from: 'admin', by, text: env.text, img: env.img, voice: env.voice, at: now }).then(a => {
      chatEmit({ kind: 'msg', uid: userId, msg: { id: a.id, from: 'admin', agentId, text: env.text, img: env.img, voice: env.voice, at: now }, delivered });
      return a;
    });
    const thrP = withLock('chat:' + userId, () => db.collection('chatThreads').doc(userId).update(Object.assign(
      { lastAt: now, lastFrom: 'admin', lastAgentId: agentId, preview: chatPreview(env), adminReadAt: now, unreadAdmin: 0 }, delivered ? { memberSeenAt: now } : {})));
    const [added] = await Promise.all([addP, thrP]);
    chatTouchAdmin();
    res.json({ status: 'success', id: added.id, at: now, delivered });
  } catch (e) { console.error('chat admin send:', e.message); res.status(500).json({ status: 'error', message: 'Could not send' }); }
});
app.post('/admin/chat/read', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const userId = String((req.body || {}).userId || '').slice(0, 80), now = Date.now();
    await withLock('chat:' + userId, async () => {
      const ref = db.collection('chatThreads').doc(userId), s = await ref.get();
      if (s.exists) await ref.update({ adminReadAt: now, unreadAdmin: 0 });
    });
    chatTouchAdmin();
    chatEmit({ kind: 'adminRead', uid: userId, at: now });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save' }); }
});
// The panel's open request: answered the moment a member writes, reads a reply, or comes back.
app.get('/admin/chat/wait', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const since = Number(req.query.seq) || 0;
  const bucket = {
    add: w => { chatTouchAdmin(); _cx.aw.add(w); while (_cx.aw.size > 10) { const old = _cx.aw.values().next().value; _cx.aw.delete(old); old.cancel(); } },
    del: w => { _cx.aw.delete(w); _chat.adminAt = Date.now(); },   // leaving counts as "seen just now": online for another 45 seconds
  };
  chatTouchAdmin();
  chatPark(res, since, () => true, bucket, () => ({ typing: chatTypingFor('admin') }), req.query.ts === undefined ? undefined : String(req.query.ts));
});
app.post('/admin/chat/typing', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const b = req.body || {}, userId = String(b.userId || '').slice(0, 80);
  if (userId) { const last = (_cx.typing.get(userId) || {}).admin; if (!last || Date.now() - last.at > 1000 || b.typing === false) chatSetTyping(userId, 'admin', b.agentId, b.typing !== false); chatTouchAdmin(); }
  res.json({ status: 'success' });
});
app.post('/admin/chat/blob', chatBlobParser, async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.query.userId || '').slice(0, 80);
  const t = userId ? await db.collection('chatThreads').doc(userId).get() : null;
  if (!t || !t.exists) return res.status(404).json({ status: 'error', message: 'No chat with this member' });
  await chatStoreBlob(req, res, userId, 'admin');
});
app.get('/admin/chat/blob/:id', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  await chatSendBlob(res, req.params.id, '');
});
// The profiles: owner only.
const CHAT_PHOTO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
app.get('/admin/chat/agents', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { res.json({ status: 'success', agents: await chatAgents(true) }); } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load' }); }
});
app.post('/admin/chat/agent/save', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const b = req.body || {}, name = cleanAgentName(b.name).slice(0, 30), id = String(b.id || '');
    if (!name) return res.status(400).json({ status: 'error', message: 'Give the profile a name.' });
    const photo = b.photo == null ? null : String(b.photo);
    if (photo !== null && photo !== '' && (!CHAT_PHOTO.test(photo) || photo.length > 90000)) return res.status(400).json({ status: 'error', message: 'Use a smaller picture (PNG, JPG or WebP).' });
    const list = await chatAgents(true);
    let doc;
    if (id) {
      const cur = list.find(a => a.id === id);
      if (!cur) return res.status(404).json({ status: 'error', message: 'That profile no longer exists.' });
      doc = db.collection('chatAgents').doc(id);
      await doc.update(Object.assign({ name }, photo === null ? {} : { photo }));
    } else {
      if (list.length >= CHAT_MAX_AGENTS) return res.status(400).json({ status: 'error', message: `At most ${CHAT_MAX_AGENTS} profiles.` });
      doc = db.collection('chatAgents').doc(crypto.randomBytes(4).toString('hex'));
      await doc.set({ name, photo: photo || '', order: Date.now(), createdAt: Date.now() });
    }
    _chat.agentsAt = 0;
    logAdminAction(req, 'chat_agent_saved', { id: doc.id, name });
    res.json({ status: 'success', agents: await chatAgents(true) });
  } catch (e) { console.error('chat agent save:', e.message); res.status(500).json({ status: 'error', message: 'Could not save the profile' }); }
});
app.post('/admin/chat/agent/delete', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const id = String((req.body || {}).id || '');
    if (!id) return res.status(400).json({ status: 'error', message: 'Missing profile' });
    await db.collection('chatAgents').doc(id).delete();
    _chat.agentsAt = 0;
    logAdminAction(req, 'chat_agent_deleted', { id });
    res.json({ status: 'success', agents: await chatAgents(true) });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not delete the profile' }); }
});

// ── USDT RECHARGE (the admin's own wallet addresses) ──
// The admin types the wallet addresses members pay to (network USDT TRC20 or USDT BEP20, the address). A member taps an amount, picks the network, and the server
// shows one of the admin's addresses of that network for one hour. Opening the pages or picking a network is ALWAYS a new order with a fresh clock and a new
// reference (the member's older unsent orders are closed); only coming back to the pages (resume: true) picks the SAME still-open order up again. The member sends
// the USDT and then gives the transaction hash. The claim goes to the admin Deposits tab (status 'review') where Force-credit approves it or Reject refuses it.
// Nothing in this block credits a wallet: creditDeposit() stays the only thing that ever moves money.
// ── USDT (TRC20 and BEP20): wallet addresses, transaction hashes and the on-chain check ──────────────────────────────────────────────────────
// Dollars are paid in USDT on one of two networks. The owner keeps his receiving wallet addresses in Admin ->
// Payments; a member pays an order by sending USDT to one of them and then gives the transaction hash (TXID). That claim goes to the admin Deposits tab, with an automatic CHECK of the blockchain next to it (did that transaction send USDT to THIS address, and how much). The check only
// ADVISES: nothing credits a wallet except the admin's approval, exactly as before. A member's payout wallet is saved on the same Payout Account page and a
// withdrawal to it is always sent BY HAND (the admin sends the USDT, then records it as paid): no gateway and no automatic send ever touches it.
const CRYPTO_NETWORKS = Object.freeze({
  'USDT TRC20': Object.freeze({ key: 'trc20', chain: 'Tron (TRC20)', decimals: 6, contract: 'a614f803b6fd780986a42c78ec9c7f77e6ded13c' }),
  'USDT BEP20': Object.freeze({ key: 'bep20', chain: 'BNB Smart Chain (BEP20)', decimals: 18, contract: '55d398326f99059ff775485246999027b3197955' }),
});
function cryptoNetworkOf(v) {
  const t = String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return t === 'USDTTRC20' || t === 'TRC20' ? 'USDT TRC20' : t === 'USDTBEP20' || t === 'BEP20' ? 'USDT BEP20' : '';
}
const CRYPTO_ORDER_MS = 60 * 60 * 1000;   // a chain transfer is slower than a card prompt
const _B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58Decode(str) {
  let n = 0n;
  for (const ch of String(str)) { const i = _B58.indexOf(ch); if (i < 0) return null; n = n * 58n + BigInt(i); }
  let hex = n.toString(16); if (hex.length % 2) hex = '0' + hex;
  let buf = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, 'hex');
  let zeros = 0; for (const ch of String(str)) { if (ch === '1') zeros++; else break; }
  return Buffer.concat([Buffer.alloc(zeros), buf]);
}
function base58Encode(buf) {
  let n = BigInt('0x' + (buf.toString('hex') || '0')), out = '';
  while (n > 0n) { out = _B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of buf) { if (b === 0) out = '1' + out; else break; }
  return out;
}
// A Tron address is base58 with a 4-byte double-SHA-256 checksum on a 0x41 + 20-byte payload; the hex form (41...) is returned, or null.
function tronAddressHex(addr) {
  const raw = String(addr || '');
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(raw)) return null;
  const b = base58Decode(raw);
  if (!b || b.length !== 25 || b[0] !== 0x41) return null;
  const sum = crypto.createHash('sha256').update(crypto.createHash('sha256').update(b.subarray(0, 21)).digest()).digest().subarray(0, 4);
  return sum.equals(b.subarray(21)) ? b.subarray(0, 21).toString('hex') : null;
}
function tronHexToBase58(hex41) {
  const body = Buffer.from(hex41, 'hex');
  const sum = crypto.createHash('sha256').update(crypto.createHash('sha256').update(body).digest()).digest().subarray(0, 4);
  return base58Encode(Buffer.concat([body, sum]));
}
// The wallet address as it is stored, or null. TRC20: a valid Tron address. BEP20: 0x + 40 hex digits (stored lower-case), never the zero address.
function cleanCryptoAddress(network, raw) {
  const t = String(raw == null ? '' : raw).trim();
  const net = cryptoNetworkOf(network);
  if (!net || t.length > 64) return null;
  if (net === 'USDT TRC20') return tronAddressHex(t) ? t : null;
  if (!/^0x[0-9a-fA-F]{40}$/.test(t) || /^0x0{40}$/i.test(t)) return null;
  return t.toLowerCase();
}
// A transaction hash as it is stored: TRC20 = 64 hex digits (lower-case), BEP20 = 0x + 64 hex digits (lower-case).
function cleanCryptoTxId(network, raw) {
  const net = cryptoNetworkOf(network), t = String(raw == null ? '' : raw).trim();
  if (!net) return null;
  const m = /^(?:0x)?([0-9a-fA-F]{64})$/.exec(t);
  if (!m) return null;
  return (net === 'USDT BEP20' ? '0x' : '') + m[1].toLowerCase();
}
// The hash out of whatever the member pasted (a bare hash, or a line / explorer link that contains one).
function findCryptoTxId(network, text) {
  const m = /(?:0x)?[0-9a-fA-F]{64}/.exec(String(text || ''));
  return m ? cleanCryptoTxId(network, m[0]) : null;
}
const _TRANSFER_TOPIC = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const CHAIN_TIMEOUT_MS = 8000;
async function chainPost(url, body, extraHeaders) {
  const r = await fetch(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json', accept: 'application/json' }, extraHeaders || {}), body: JSON.stringify(body), signal: AbortSignal.timeout(CHAIN_TIMEOUT_MS) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return await r.json();
}
// Keys for the two blockchain services (saved on the VPS with deploy/set-secret.sh, never in git). TronGrid works without a key but slowly and with a low daily limit.
// BSC_RPC_URL is the full address of a BNB Smart Chain node WITH its key inside (NodeReal, Ankr, Alchemy, QuickNode...); without it the free public node is used.
const BSC_PUBLIC_RPC = 'https://bsc-dataseed.binance.org/';
const tronHeaders = () => (process.env.TRONGRID_API_KEY ? { 'TRON-PRO-API-KEY': String(process.env.TRONGRID_API_KEY).trim() } : {});
async function bscCall(method, params) {
  const url = String(process.env.BSC_RPC_URL || '').trim();
  const body = { jsonrpc: '2.0', id: 1, method, params };
  if (url) { try { const r = await chainPost(url, body); if (r && !r.error) return r; } catch (_) { /* fall back to the public node */ } }
  return await chainPost(BSC_PUBLIC_RPC, body);
}
const _hexTail20 = h => String(h || '').replace(/^0x/i, '').toLowerCase().slice(-40);
function usdtFromHex(dataHex, decimals) {
  const raw = BigInt('0x' + (String(dataHex || '').replace(/^0x/i, '') || '0'));
  return Number(raw * 1000000n / (10n ** BigInt(decimals))) / 1e6;
}
// Reads the transaction from the blockchain and says what it paid to `toAddress`. States: verified (USDT arrived at this address, at least `expected`, and the
// network has confirmed it), short (less than expected arrived), other (a valid transaction but no USDT to this address: wrong address or network), confirming
// (BEP20, not deep enough yet), pending (not found yet), failed (the transaction was rejected by the chain), unreachable (the chain service did not answer).
// Never throws, never writes: the caller stores the answer.
async function checkUsdtTransfer({ network, txId, toAddress, expected }) {
  const net = cryptoNetworkOf(network), cfg = CRYPTO_NETWORKS[net];
  const out = (state, extra) => Object.assign({ state, expected: Number(expected) || 0, checkedAt: Date.now() }, extra || {});
  if (!cfg) return out('unreachable');
  try {
    if (net === 'USDT TRC20') {
      const want = tronAddressHex(toAddress);
      if (!want) return out('unreachable');
      const info = await chainPost('https://api.trongrid.io/walletsolidity/gettransactioninfobyid', { value: String(txId).replace(/^0x/i, '') }, tronHeaders());
      if (!info || !info.id) return out('pending');
      if (info.receipt && info.receipt.result && info.receipt.result !== 'SUCCESS') return out('failed');
      let got = 0, any = false;
      for (const lg of (Array.isArray(info.log) ? info.log : [])) {
        const topics = (lg.topics || []).map(x => String(x).replace(/^0x/i, '').toLowerCase());
        const addr = String(lg.address || '').replace(/^0x/i, '').toLowerCase().replace(/^41(?=[0-9a-f]{40}$)/, '');
        if (addr !== cfg.contract || topics[0] !== _TRANSFER_TOPIC || topics.length < 3) continue;
        any = true;
        if (_hexTail20(topics[2]) === want.slice(2)) got += usdtFromHex(lg.data, cfg.decimals);
      }
      if (!any) return out('other', { amount: 0 });
      if (got <= 0) return out('other', { amount: 0 });
      return out(got + 0.0001 >= Number(expected) ? 'verified' : 'short', { amount: got, confirmations: null, at: Number(info.blockTimeStamp) || null });
    }
    const rec = await bscCall('eth_getTransactionReceipt', [String(txId)]);
    const r = rec && rec.result;
    if (!r) return out('pending');
    if (r.status === '0x0') return out('failed');
    let got = 0, any = false;
    for (const lg of (Array.isArray(r.logs) ? r.logs : [])) {
      const topics = (lg.topics || []).map(x => String(x).toLowerCase());
      if (String(lg.address || '').toLowerCase() !== '0x' + cfg.contract || String(topics[0] || '').replace(/^0x/, '') !== _TRANSFER_TOPIC || topics.length < 3) continue;
      any = true;
      if (_hexTail20(topics[2]) === _hexTail20(toAddress)) got += usdtFromHex(lg.data, cfg.decimals);
    }
    if (!any || got <= 0) return out('other', { amount: 0 });
    let conf = null, at = null;
    try { const bn = await bscCall('eth_blockNumber', []); conf = Number(BigInt(bn.result) - BigInt(r.blockNumber) + 1n); } catch (_) {}
    try { const bl = await bscCall('eth_getBlockByNumber', [r.blockNumber, false]); at = Number(BigInt(bl.result.timestamp)) * 1000 || null; } catch (_) {}
    if (got + 0.0001 < Number(expected)) return out('short', { amount: got, confirmations: conf, at });
    if (conf == null || conf < 12) return out('confirming', { amount: got, confirmations: conf, at });
    return out('verified', { amount: got, confirmations: conf, at });
  } catch (e) { return out('unreachable', { error: String(e && e.message || e).slice(0, 80) }); }
}
// Runs the check for one claimed recharge and stores the answer on it (admin Deposits shows it). A claim still waiting for a person is looked at again after
// 1, 5 and 15 minutes while the chain has not settled; the admin's Re-check button does the same on demand.
// AUTOMATIC CREDIT of a USDT recharge. The wallet is credited by creditDeposit() (the one place that moves money) only when ALL of this holds:
//  - the setting `usdtAutoCredit` is not switched off;
//  - the claim is waiting (status 'review') and its transfer is VERIFIED on the chain: success, the real USDT contract, paid to THIS order's address, at least the
//    ordered amount, deep enough (Tron: solidified; BSC: 12 blocks), and its block time is not before the order was made;
//  - no OTHER open order on the same address could be the one this payment belongs to (an open order of the same size or smaller, made before the payment): then two
//    members could be claiming one transfer and a person decides, so the claim stays in Needs Review with a note.
// One transfer backs one claim (the hash lock at submit); the credit itself is idempotent. The amount credited is the ORDERED amount.
const _autoCrediting = new Set();
async function maybeAutoCreditUsdt(depositId) {
  const id = String(depositId);
  if (_autoCrediting.has(id)) return false;
  _autoCrediting.add(id);
  try {
    const sett = await getSettings();
    if (sett.usdtAutoCredit === false) return false;
    const ref = db.collection('pendingDeposits').doc(id), snap = await ref.get();
    if (!snap.exists) return false;
    const d = snap.data(), cc = d.chainCheck || {};
    if (d.status !== 'review' || !cryptoNetworkOf(d.network) || !d.pastedSmsTxId || depositFullyCredited(d)) return false;
    if (cc.state !== 'verified' || !(Number(cc.amount) + 0.0001 >= Number(d.amount)) || !(Number(cc.at) > 0)) return false;
    const made = tsMillis(d.createdAt) || 0;
    if (!made || cc.at < made - 120000) { await ref.update({ autoCreditNote: 'The payment is older than the order: a person must check it' }).catch(() => {}); return false; }
    const others = await db.collection('pendingDeposits').where('assignedNumber', '==', d.assignedNumber).get();
    const clash = others.docs.some(o => { const x = o.data(); return o.id !== id && x.method === 'manual' && (x.status === 'pending' || x.status === 'review') && Number(x.amount) <= Number(cc.amount) + 0.0001 && (tsMillis(x.createdAt) || 0) <= cc.at + 120000; });
    if (clash) { await ref.update({ autoCreditNote: 'Another open order on this address could own this payment: a person must check it' }).catch(() => {}); return false; }
    const ok = await creditDeposit(snap, 'blockchain (automatic)');
    if (ok) await ref.update({ autoCredited: true, autoCreditedAt: Date.now(), autoCreditNote: FieldValue.delete() }).catch(() => {});
    return !!ok;
  } finally { _autoCrediting.delete(id); }
}
async function runChainCheck(depositId, attempt) {
  try {
    const ref = db.collection('pendingDeposits').doc(String(depositId));
    const snap = await ref.get();
    if (!snap.exists) return null;
    const d = snap.data();
    if (!cryptoNetworkOf(d.network) || !d.pastedSmsTxId || d.status !== 'review') return null;
    const res = await checkUsdtTransfer({ network: d.network, txId: d.pastedSmsTxId, toAddress: d.assignedNumber, expected: d.amount });
    await ref.update({ chainCheck: res }).catch(() => {});
    if (res.state === 'verified') await maybeAutoCreditUsdt(depositId).catch(e => console.error('USDT auto credit:', e.message));
    const delays = [60000, 300000, 900000], n = Number(attempt) || 0;
    if (['pending', 'confirming', 'unreachable'].includes(res.state) && n < delays.length) setTimeout(() => runChainCheck(depositId, n + 1), delays[n]).unref();
    return res;
  } catch (e) { console.error('chain check:', e.message); return null; }
}
const MANUAL_ORDER_MS = 15 * 60 * 1000;
const MAX_PAY_CHANNELS = 30;
// The QR picture of a wallet address, made here so every phone shows exactly the same, correct code (the plain address, level H so a coin picture can sit in the middle).
// Sent as one SVG path on a grid of n x n squares; the page draws it and adds the quiet border.
const _qrMake = require('./vendor/qrcode.js');
const _qrCache = new Map();
function qrForAddress(text) {
  const key = String(text || '');
  if (!key) return null;
  if (_qrCache.has(key)) return _qrCache.get(key);
  const q = _qrMake(0, 'H'); q.addData(key); q.make();
  // A round hole is left in the middle for the coin picture (the squares under it are not drawn), so the bars never run into the picture; level H repairs the missing squares.
  const n = q.getModuleCount(), hole = Math.round(n * 0.15 * 10) / 10, mid = n / 2; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c) && Math.hypot(c + 0.5 - mid, r + 0.5 - mid) > hole + 0.5) d += 'M' + c + ' ' + r + 'h1v1h-1z';
  const out = { n, d, r: hole };
  if (_qrCache.size > 200) _qrCache.clear();
  _qrCache.set(key, out);
  return out;
}
let _payChannelsCache = null;
async function readPayChannels() {
  const now = Date.now();
  if (_payChannelsCache && now - _payChannelsCache.at < 10000) return _payChannelsCache.rows;
  const snap = await db.collection('payChannels').get();
  const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || (tsMillis(a.createdAt) || 0) - (tsMillis(b.createdAt) || 0));
  _payChannelsCache = { at: now, rows };
  return rows;
}
function dropPayChannelsCache() { _payChannelsCache = null; }
// A payment method is either one of the two USDT networks (paid to a wallet, checked on the blockchain) or a method the OWNER names himself in the admin
// panel ("Personal Care C", ...): a number the member pays to, then the transaction ID, then the admin approves. A method's name is its identity.
function manualNameOf(v) { return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40); }
// MTN and Airtel (the two mobile-money methods the app had before USDT) are named methods like any other; a row saved long ago under those names, with no kind,
// counts as one too, so the numbers the owner once entered work again.
const MTN_PREFIXES = ['076', '077', '078', '079'], AIRTEL_PREFIXES = ['070', '073', '074', '075'];
function mobileNameOf(v) { const t = manualNameOf(v).toLowerCase(); return t === 'mtn' ? 'MTN' : t === 'airtel' ? 'Airtel' : ''; }
function networkOfNumber(local9) {
  const p = '0' + String(local9 || '').replace(/\D/g, '').slice(0, 2);
  return MTN_PREFIXES.includes(p) ? 'MTN' : AIRTEL_PREFIXES.includes(p) ? 'Airtel' : '';
}
function isManualChannel(c) { return !!c && !!manualNameOf(c.network || c.name) && (c.kind === 'manual' || (!c.kind && !!mobileNameOf(c.network || c.name))); }
async function activePayChannels() {
  try { return (await readPayChannels()).filter(c => c.active !== false && c.accountNumber && (isManualChannel(c) || payNetworkOf(c.network || c.name))); }
  catch (_) { return []; }
}
function payNetworkOf(v) { return cryptoNetworkOf(v); }   // the two USDT networks
// What the member picked, as the exact name of a method that is open: a USDT network, or the owner's own name (any capitals).
function payMethodOf(channels, v) {
  const n = cryptoNetworkOf(v); if (n) return n;
  const t = manualNameOf(v).toLowerCase(); if (!t) return '';
  const c = channels.find(x => isManualChannel(x) && manualNameOf(x.network || x.name).toLowerCase() === t);
  return c ? manualNameOf(c.network || c.name) : '';
}
function cleanPayText(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
// The members only learn WHICH networks can be paid with; the numbers themselves are shown only inside an order.
app.get('/public/pay-channels', async (req, res) => {
  try {
    const rows = await activePayChannels();
    const coins = Object.keys(CRYPTO_NETWORKS).filter(n => rows.some(c => payNetworkOf(c.network || c.name) === n));
    const names = []; for (const c of rows) if (isManualChannel(c)) { const nm = manualNameOf(c.network || c.name); if (!names.some(x => x.toLowerCase() === nm.toLowerCase())) names.push(nm); }
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', crypto: coins.map(n => ({ network: n, chain: CRYPTO_NETWORKS[n].chain })), manual: names.map(name => ({ name })) });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load payment options' }); }
});
app.post('/admin/pay-channels/list', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { dropPayChannelsCache(); res.json({ status: 'success', channels: (await readPayChannels()).map(c => isManualChannel(c) && c.kind !== 'manual' ? { ...c, kind: 'manual', name: manualNameOf(c.network || c.name) } : c) }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not load payment numbers' }); }
});
app.post('/admin/pay-channels/save', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const b = req.body || {};
    const rows = await readPayChannels();
    const id = b.id ? String(b.id) : '';
    const existing = id ? rows.find(r => r.id === id) : null;
    if (id && !existing) return res.status(404).json({ status: 'error', message: 'That payment number no longer exists.' });
    // A method the owner names himself (kind 'manual'), or one of the two USDT networks. An existing row keeps its kind.
    const wantManual = existing ? isManualChannel(existing) : b.kind === 'manual';   // only an explicit request makes a named method (a bare "MTN" is still refused)
    let doc, dupe;
    if (wantManual) {
      const name = manualNameOf(b.name || b.network);
      if (name.length < 2) return res.status(400).json({ status: 'error', message: 'Give the payment method a name (at least 2 letters).' });
      if (cryptoNetworkOf(name) || /^usdt\b/i.test(name)) return res.status(400).json({ status: 'error', message: 'That name is used by the USDT methods. Choose another name.' });
      const accountNumber = cleanPayText(b.accountNumber, 60);
      if (accountNumber.length < 3) return res.status(400).json({ status: 'error', message: 'Enter the number members pay to.' });
      const accountName = cleanPayText(b.accountName, 80) || 'Smart AI';
      dupe = r => r.id !== id && isManualChannel(r) && manualNameOf(r.network || r.name).toLowerCase() === name.toLowerCase() && String(r.accountNumber) === accountNumber;
      doc = { network: name, name, kind: 'manual', accountName, accountNumber };
    } else {
      const network = payNetworkOf(b.network);
      if (!network) return res.status(400).json({ status: 'error', message: 'Choose the network: USDT TRC20 or USDT BEP20.' });
      const accountName = cleanPayText(b.accountName, 80) || 'Smart AI';
      const accountNumber = cleanCryptoAddress(network, b.accountNumber);
      if (!accountNumber) return res.status(400).json({ status: 'error', message: network === 'USDT TRC20' ? 'Enter a valid Tron wallet address (starts with T, 34 characters).' : 'Enter a valid BNB Smart Chain wallet address (0x followed by 40 letters or digits).' });
      dupe = r => r.id !== id && r.accountNumber === accountNumber && payNetworkOf(r.network || r.name) === network;
      doc = { network, name: network, kind: 'crypto', accountName, accountNumber };
    }
    if (!existing && rows.length >= MAX_PAY_CHANNELS) return res.status(400).json({ status: 'error', message: `You can keep up to ${MAX_PAY_CHANNELS} payment numbers. Remove one first.` });
    if (rows.some(dupe)) return res.status(400).json({ status: 'error', message: wantManual ? 'This number is already in the list for that method.' : 'This wallet address is already in the list.' });
    Object.assign(doc, {
      active: b.active !== false,
      order: Number.isFinite(Number(b.order)) ? Math.max(0, Math.min(999, Math.round(Number(b.order)))) : (existing ? Number(existing.order) || 0 : rows.length),
      updatedAt: FieldValue.serverTimestamp(),
    });
    const ref = existing ? db.collection('payChannels').doc(existing.id) : db.collection('payChannels').doc();
    if (existing) await ref.update(doc); else await ref.set({ ...doc, createdAt: FieldValue.serverTimestamp() });
    dropPayChannelsCache();
    logAdminAction(req, 'pay_channel_saved', { id: ref.id, network: doc.network, kind: doc.kind, active: doc.active });
    res.json({ status: 'success', id: ref.id });
  } catch (e) { console.error('pay-channels save:', e.message); res.status(500).json({ status: 'error', message: 'Could not save this payment number' }); }
});
app.post('/admin/pay-channels/delete', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const id = String((req.body || {}).id || '');
    if (!id) return res.status(400).json({ status: 'error', message: 'id required' });
    const ref = db.collection('payChannels').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ status: 'error', message: 'That payment number no longer exists.' });
    await ref.delete();
    dropPayChannelsCache();
    logAdminAction(req, 'pay_channel_deleted', { id, network: snap.data().network || snap.data().name });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not remove this payment number' }); }
});
// The admin's numbers of one network are handed out in turn, so the load is shared and no number is used twice in a row while another is free.
const _payRotation = Object.create(null);
function pickPayChannel(channels, network) {
  const list = channels.filter(c => (isManualChannel(c) ? manualNameOf(c.network || c.name).toLowerCase() === String(network).toLowerCase() : payNetworkOf(c.network || c.name) === network));
  if (!list.length) return null;
  const c = list[(_payRotation[network] || 0) % list.length];
  _payRotation[network] = ((_payRotation[network] || 0) + 1) % 1000000;
  return c;
}
// Creates a NEW order (fresh clock) and returns the account to pay, or, with resume:true and the open order's depositId, returns that same order again.
app.post('/deposit/manual/order', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const amt = paymentAmount(req.body.amount);
  if (isNaN(amt) || amt <= 0) return res.status(400).json({ status: 'error', message: 'Invalid amount' });
  if (amt > MAX_MONEY_AMOUNT) return res.status(400).json({ status: 'error', message: `Amount is too large (max ${fmtMoney(MAX_MONEY_AMOUNT)}).` });
  // A USDT order has no payer number: the member pays from any wallet and later gives the transaction hash. A method the owner named works the same way
  // with a number: the member pays to it and gives the transaction ID.
  try {
    const [uSnap, sett, channels] = await Promise.all([db.collection('users').doc(userId).get(), getSettings(), activePayChannels()]);
    let network = payMethodOf(channels, req.body.network);
    if (!network) return res.status(400).json({ status: 'error', message: 'Please select a payment method' });
    // A method that is not a coin asks for the number the member pays FROM (shown to the admin, and shown back on the page). MTN and Airtel numbers are Ugandan
    // ones; a number of the other network switches the method to that one when the admin has it (the money stays inside one network); any other named method
    // takes any phone number.
    const isCoin = !!cryptoNetworkOf(network), isMobile = !!mobileNameOf(network);
    let payerShown = '', payerStored = '';
    if (!isCoin && !(req.body.resume === true)) {
      const digits = String(req.body.phone == null ? '' : req.body.phone).replace(/\D/g, '');
      if (isMobile) {
        const local = localDigits(req.body.phone);
        if (!local) return res.status(400).json({ status: 'error', code: 'BAD_PHONE', message: 'The mobile phone number format is incorrect' });
        const byNumber = networkOfNumber(local);
        if (byNumber && byNumber !== network && channels.some(c => isManualChannel(c) && mobileNameOf(c.network || c.name) === byNumber)) network = byNumber;
        payerStored = '+256' + local; payerShown = '0' + local;
      } else {
        if (digits.length < 6 || digits.length > 15) return res.status(400).json({ status: 'error', code: 'BAD_PHONE', message: 'The mobile phone number format is incorrect' });
        payerStored = digits; payerShown = digits;
      }
    }
    if (!uSnap.exists) return res.status(404).json({ status: 'error', message: 'User not found' });
    if (uSnap.data().status === 'banned') return res.status(403).json({ status: 'error', code: 'BANNED', message: 'Account suspended. Contact customer service.' });
    if (_userBeingDeleted.has(userId)) return res.status(400).json({ status: 'error', message: 'This account is currently being processed. Try again shortly.' });
    if (uSnap.data().registrationDone === false) return res.status(403).json({ status: 'error', code: 'REGISTRATION_REQUIRED', message: 'Finish signing up before topping up.' });
    if (!channels.length) return res.status(400).json({ status: 'error', message: 'Recharges are not available right now.' });
    if (amt < sett.minDeposit) return res.status(400).json({ status: 'error', message: `Minimum amount is ${fmtMoney(sett.minDeposit)}` });
    const now = Date.now();
    const openSnap = await db.collection('pendingDeposits').where('userId', '==', userId).where('status', '==', 'pending').get();
    const open = openSnap.docs.filter(d => d.data().method === 'manual' && !d.data().pastedSms && (tsMillis(d.data().expiresAt) || 0) > now);
    const mine = req.body.resume === true && req.body.depositId ? open.find(d => d.id === String(req.body.depositId)) : null;
    if (req.body.resume === true && !mine) return res.status(409).json({ status: 'error', code: 'ORDER_GONE', message: 'This order is no longer open.' });
    let depRef, ref, expiresMs, fields;
    if (mine) {
      depRef = mine.ref; ref = mine.data().ref; expiresMs = tsMillis(mine.data().expiresAt);
      fields = { network: mine.data().network, assignedNumber: mine.data().assignedNumber, assignedName: mine.data().assignedName, amount: mine.data().amount };
      const sp = String(mine.data().senderPhone || ''); payerShown = sp.startsWith('+256') ? '0' + sp.slice(4) : sp;
    } else {
      const ch = pickPayChannel(channels, network);
      if (!ch) return res.status(400).json({ status: 'error', message: `${network} payments are not available right now. Please choose another method.` });
      // Older unsent orders of this member are closed so they do not pile up.
      for (const o of open) await o.ref.updateIf({ status: 'pending' }, { status: 'failed', failureReason: 'Replaced by a newer payment order' }).catch(() => {});
      ref = await uniqueRef();
      const { date, time } = nowStr();
      depRef = db.collection('pendingDeposits').doc();
      expiresMs = now + (isManualChannel(ch) ? MANUAL_ORDER_MS : CRYPTO_ORDER_MS);
      await depRef.set({
        userId, method: 'manual', provider: 'manual', amount: amt, ref, status: 'pending',
        network, channelId: ch.id, channelKind: isManualChannel(ch) ? 'manual' : 'crypto', assignedNumber: ch.accountNumber, assignedName: ch.accountName, senderPhone: payerStored,
        commissionBasis: 'deposit', commissionPending: true, commissionPaidLevels: [],
        regionKey: currentRegionKey(), date, time,
        expiresAt: new Date(expiresMs), createdAt: FieldValue.serverTimestamp(),
      });
      fields = { network, assignedNumber: ch.accountNumber, assignedName: ch.accountName, amount: amt };
    }
    const coin = cryptoNetworkOf(fields.network);
    res.json({ status: 'success', depositId: depRef.id, reference: ref, amount: fields.amount, expiresAt: expiresMs, serverNow: now,
      network: fields.network, accountNumber: fields.assignedNumber, accountName: fields.assignedName, payerPhone: payerShown,
      ...(coin ? { crypto: true, chain: CRYPTO_NETWORKS[coin].chain, qr: qrForAddress(fields.assignedNumber) } : { crypto: false }) });
  } catch (e) { console.error('manual order:', e.message); res.status(500).json({ status: 'error', message: 'Could not start recharge' }); }
});
const _manualSubmitDebounce = new Map();
// A USDT claim: the member gives the transaction hash of the transfer. One transfer backs ONE claim, by anybody, under a lock
// on the hash; the claim waits for the admin, plus the automatic blockchain check stored next to it.
async function cryptoManualSubmit(req, res, userId, snap) {
  const dep = snap.data(), net = cryptoNetworkOf(dep.network);
  const txId = findCryptoTxId(net, String((req.body || {}).txnId || (req.body || {}).sms || '').slice(0, 400));
  if (!txId) return res.status(400).json({ status: 'error', code: 'BAD_TXN', message: 'Enter the transaction hash (TXID) of your USDT transfer.' });
  const last = _manualSubmitDebounce.get(userId) || 0;
  if (Date.now() - last < 3000) return res.status(429).json({ status: 'error', message: 'Please wait a moment.' });
  _manualSubmitDebounce.set(userId, Date.now());
  if (dep.status === 'review') return res.json({ status: 'success', state: 'review', depositId: snap.id, alreadySubmitted: true, message: 'This transaction was already submitted and is being verified.' });
  if (dep.status !== 'pending') return res.status(400).json({ status: 'error', message: 'This recharge is no longer open. Start a new one.' });
  const depRef = db.collection('pendingDeposits').doc(snap.id);
  const claim = await withLock('manualtx:' + txId, async () => {
    const dupSnap = await db.collection('pendingDeposits').where('pastedSmsTxId', '==', txId).get();
    if (dupSnap.docs.some(d => d.id !== snap.id && d.data().status !== 'failed')) return 'dup';
    return (await depRef.updateIf({ status: 'pending' }, {
      status: 'review', reviewReason: 'Waiting for the admin to check the USDT transfer',
      pastedSms: 'Transaction hash: ' + txId, pastedAt: FieldValue.serverTimestamp(), pastedSmsTxId: txId, pastedSmsKind: CRYPTO_NETWORKS[net].key, pastedSmsParsed: true,
    })) ? 'ok' : 'gone';
  });
  if (claim === 'dup') return res.status(409).json({ status: 'error', code: 'USED', message: 'This transaction ID has already been submitted.' });
  if (claim !== 'ok') return res.json({ status: 'success', state: 'review', depositId: snap.id, alreadySubmitted: true, message: 'This transaction was already submitted and is being verified.' });
  const { date, time } = nowStr();
  await db.collection('transactions').add({
    userId, statementId: newStatementId(), type: 'deposit', description: `Deposit: Processing (${fmtMoney(dep.amount)})`,
    amount: dep.amount, displayAmount: dep.amount, status: 'pending', date, time, ref: dep.ref, depositId: snap.id, createdAt: FieldValue.serverTimestamp()
  }).catch(e => console.error(`USDT deposit ledger row create failed for dep=${snap.id}:`, e.message));
  sendAdminPush('Recharge to check', `${fmtMoney(dep.amount)} via ${dep.network}: open Deposits to approve or reject`, { type: 'deposit', depositId: snap.id }).catch(() => {});
  runChainCheck(snap.id, 0).catch(() => {});
  res.json({ status: 'success', state: 'review', depositId: snap.id, reference: dep.ref, message: 'Submitted. Our team is checking your payment.' });
}
// The transaction ID of a payment made to a number the owner named: typed on its own, or found inside the pasted payment message.
function extractManualTxId(text) {
  const t = String(text == null ? '' : text).trim();
  if (!t) return null;
  const up = x => String(x).toUpperCase().replace(/[._-]+$/, '');   // a full stop that ends the sentence is not part of the ID
  if (/^[A-Za-z0-9][A-Za-z0-9._-]{3,39}$/.test(t)) return up(t);
  const m = /(?:transaction\s*(?:id|no\.?|number)?|trans\.?\s*id|txn\s*(?:id|no\.?)?|reference(?:\s*(?:id|no\.?|number))?|ref\.?(?:\s*(?:id|no\.?|number))?|receipt(?:\s*(?:id|no\.?|number))?|\bid)\s*[:#=-]?\s*([A-Za-z0-9][A-Za-z0-9._-]{3,39})/i.exec(t);
  if (m) return up(m[1]);
  const tokens = (t.match(/[A-Za-z0-9][A-Za-z0-9._-]{7,39}/g) || []).filter(x => /\d/.test(x) && /[A-Za-z]/.test(x));
  return tokens.length ? up(tokens[0]) : null;
}
// A claim on a method the owner named: the member gives the transaction ID (or pastes the payment message); one transfer backs ONE claim, by anybody, under a lock on
// the ID; the claim waits for the admin (Admin > Deposits > Approve), and the member's Refresh turns to Paid once it is approved.
async function namedMethodSubmit(req, res, userId, snap) {
  const dep = snap.data(), body = req.body || {};
  const sms = String(body.sms || '').trim().slice(0, 2000), typed = String(body.txnId || '').trim().slice(0, 2000);
  const text = typed || sms;
  if (!text) return res.status(400).json({ status: 'error', code: 'EMPTY_SMS', message: 'Please enter payment SMS' });
  const txId = extractManualTxId(text);
  if (!txId) return res.status(400).json({ status: 'error', code: text.length > 40 ? 'NEED_TXN_ID' : 'BAD_TXN', message: text.length > 40 ? 'We could not read the transaction ID in the message. Enter the transaction ID' : 'Please enter the correct transaction ID' });
  const last = _manualSubmitDebounce.get(userId) || 0;
  if (Date.now() - last < 3000) return res.status(429).json({ status: 'error', message: 'Please wait a moment.' });
  _manualSubmitDebounce.set(userId, Date.now());
  if (_manualSubmitDebounce.size > 20000) for (const [k, t] of _manualSubmitDebounce) if (Date.now() - t > 60000) _manualSubmitDebounce.delete(k);
  if (dep.status === 'review') return res.json({ status: 'success', state: 'review', depositId: snap.id, alreadySubmitted: true, message: 'This transaction was already submitted and is being verified.' });
  if (dep.status !== 'pending') return res.status(400).json({ status: 'error', message: 'This recharge is no longer open. Start a new one.' });
  const depRef = db.collection('pendingDeposits').doc(snap.id);
  const claim = await withLock('manualtx:' + txId, async () => {
    const dupSnap = await db.collection('pendingDeposits').where('pastedSmsTxId', '==', txId).get();
    if (dupSnap.docs.some(d => d.id !== snap.id && d.data().status !== 'failed')) return 'dup';
    return (await depRef.updateIf({ status: 'pending' }, {
      status: 'review', reviewReason: 'Waiting for the admin to check the payment',
      pastedSms: sms && !typed ? sms : ('Transaction ID: ' + txId), pastedAt: FieldValue.serverTimestamp(), pastedSmsTxId: txId, pastedSmsKind: 'manual', pastedSmsParsed: true,
    })) ? 'ok' : 'gone';
  });
  if (claim === 'dup') return res.status(409).json({ status: 'error', code: 'USED', message: 'This transaction ID has already been submitted.' });
  if (claim !== 'ok') return res.json({ status: 'success', state: 'review', depositId: snap.id, alreadySubmitted: true, message: 'This transaction was already submitted and is being verified.' });
  const { date, time } = nowStr();
  await db.collection('transactions').add({
    userId, statementId: newStatementId(), type: 'deposit', description: `Deposit: Processing (${fmtMoney(dep.amount)})`,
    amount: dep.amount, displayAmount: dep.amount, status: 'pending', date, time, ref: dep.ref, depositId: snap.id, createdAt: FieldValue.serverTimestamp()
  }).catch(e => console.error(`Deposit ledger row create failed for dep=${snap.id}:`, e.message));
  sendAdminPush('Recharge to check', `${fmtMoney(dep.amount)} via ${dep.network}: open Deposits to approve or reject`, { type: 'deposit', depositId: snap.id }).catch(() => {});
  res.json({ status: 'success', state: 'review', depositId: snap.id, reference: dep.ref, message: 'Submitted. Our team is checking your payment.' });
}
app.post('/deposit/manual/submit', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const snap = await db.collection('pendingDeposits').doc(String((req.body || {}).depositId || '_')).get();
    if (!snap.exists || snap.data().userId !== userId || snap.data().method !== 'manual')
      return res.status(404).json({ status: 'error', message: 'Recharge not found' });
    if (!cryptoNetworkOf(snap.data().network)) return await namedMethodSubmit(req, res, userId, snap);
    return await cryptoManualSubmit(req, res, userId, snap);
  } catch (e) { console.error('manual submit:', e.message); res.status(500).json({ status: 'error', message: 'Could not submit your recharge. Please try again.' }); }
});
const _chainAskAt = new Map();
const CHAIN_WORDS = {
  pending: 'Your transfer is not on the blockchain yet. Wait a minute, then tap Refresh again.',
  confirming: 'Your transfer was found and is being confirmed. Tap Refresh again in a minute.',
  verified: 'Your payment was found. Our team is confirming it.',
  short: 'The amount we received is less than your order. Our team will check it.',
  other: 'We could not find a USDT transfer to our address in this transaction. Our team will check it.',
  failed: 'That transaction failed on the blockchain.',
  unreachable: 'Could not reach the blockchain just now. Try again in a moment.',
};
// The Refresh button of the payment page: where is this order now? (pending = nothing seen yet, review = the claim is being checked, matched = credited,
// failed = refused or replaced, expired = the hour ran out unpaid.) With { check: true } (the member tapped Refresh) a claim in review is checked against the
// blockchain right now (at most every 4 seconds per order), and a verified payment is credited on the spot.
app.post('/deposit/manual/status', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  try {
    const ref = db.collection('pendingDeposits').doc(String((req.body || {}).depositId || '_'));
    let snap = await ref.get();
    if (!snap.exists || snap.data().userId !== userId || snap.data().method !== 'manual') return res.status(404).json({ status: 'error', message: 'Recharge not found' });
    let d = snap.data(), chain = '';
    if ((req.body || {}).check === true && d.status === 'review' && cryptoNetworkOf(d.network) && !depositFullyCredited(d)) {
      const last = _chainAskAt.get(ref.id) || 0;
      if (Date.now() - last >= 4000) {
        _chainAskAt.set(ref.id, Date.now());
        if (_chainAskAt.size > 5000) for (const [k, t] of _chainAskAt) if (Date.now() - t > 60000) _chainAskAt.delete(k);
        await runChainCheck(ref.id, 9);
      }
      snap = await ref.get(); d = snap.data(); chain = (d.chainCheck && d.chainCheck.state) || '';
    }
    const exp = tsMillis(d.expiresAt) || 0;
    let state = 'pending';
    if (depositFullyCredited(d)) state = 'matched';
    else if (d.status === 'failed') state = 'failed';
    else if (d.status === 'review') state = 'review';
    else if (exp && Date.now() > exp) state = 'expired';
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', state, chain, amount: Number(d.amount) || 0, amountPaid: state === 'matched' ? Number(d.amount) || 0 : 0, expiresAt: exp, serverNow: Date.now(),
      message: state === 'failed' ? String(d.failureReason || 'This payment was not completed.') : state === 'review' && chain ? (CHAIN_WORDS[chain] || '') : '' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not check the payment right now' }); }
});
// An order nobody paid for is closed after the clock (15 min) plus a grace of 15.
async function sweepManualOrders() {
  try {
    const snap = await db.collection('pendingDeposits').where('status', '==', 'pending').where('method', '==', 'manual').limit(1000).get();
    const cut = Date.now() - 15 * 60 * 1000;
    for (const d of snap.docs) {
      const x = d.data();
      if (x.method !== 'manual' || x.pastedSms) continue;
      if ((tsMillis(x.expiresAt) || 0) > cut) continue;
      await d.ref.updateIf({ status: 'pending' }, { status: 'failed', failureReason: 'The payment order expired' }).catch(() => {});
    }
  } catch (e) { console.error('sweepManualOrders:', e.message); }
}
// The admin's Re-check button on a USDT claim: reads the blockchain again and stores / returns the answer (advice only; nothing is credited here).
app.post('/admin/deposit/chain-check', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const depositId = String((req.body && req.body.depositId) || '').trim();
  if (!depositId) return res.status(400).json({ status: 'error', message: 'depositId required' });
  const out = await runChainCheck(depositId, 9);
  if (!out) return res.status(400).json({ status: 'error', message: 'This is not a USDT recharge that is waiting to be checked.' });
  res.json({ status: 'success', chainCheck: out });
});
app.post('/admin/deposit/reject', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const depositId = String((req.body && req.body.depositId) || '').trim();
  if (!depositId) return res.status(400).json({ status: 'error', message: 'depositId required' });
  const reason = stripHtml(textOf(req.body && req.body.reason)).slice(0, 200) || 'Rejected: the payment was not found';
  try {
    const out = await withLock('dep:' + depositId, async () => {
      const ref = db.collection('pendingDeposits').doc(depositId);
      const snap = await ref.get();
      if (!snap.exists) return { code: 404, message: 'Recharge not found' };
      const d = snap.data();
      if (d.status === 'matched' || d.walletCredited) return { code: 400, message: 'This recharge was already credited, so it cannot be rejected.' };
      if (d.status === 'failed') return { code: 200, message: 'Already rejected', already: true };
      if (d.status !== 'review' && d.status !== 'pending') return { code: 400, message: `Cannot reject, the status is '${d.status}'` };
      const done = await ref.updateIf({ status: d.status, walletCredited: { $ne: true } }, {
        status: 'failed', failureReason: reason, rejectedBy: req.adminUser?.username || 'owner', rejectedAt: FieldValue.serverTimestamp(),
      });
      if (!done) return { code: 409, message: 'This recharge changed before it could be rejected. Refresh and try again.' };
      try {
        const txSnap = await db.collection('transactions').where('depositId', '==', depositId).limit(5).get();
        await Promise.all(txSnap.docs.filter(t => t.data().status !== 'success').map(t => t.ref.update({
          status: 'failed', description: `Deposit: Failed (${fmtMoney(d.amount)})`, amount: 0, displayAmount: Number(d.amount) || 0,
        })));
      } catch (e) { console.warn('Rejected recharge: its record could not be updated (the order itself is rejected):', e.message); }
      return { code: 200, message: 'Recharge rejected', amount: d.amount, userId: d.userId };
    });
    if (out.code === 200 && !out.already) logAdminAction(req, 'deposit_rejected', { depositId, amount: out.amount, userId: out.userId, reason });
    res.status(out.code).json({ status: out.code === 200 ? 'success' : 'error', message: out.message });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not reject this recharge' }); }
});
// END USDT RECHARGE
app.get('/deposits', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { res.json({ status: 'success', deposits: await memberRecords(uid, 'pendingDeposits', _depositView) }); }
  catch (e) { console.error('Deposits list error:', e.message); res.status(500).json({ status: 'error', message: 'Could not load your recharges' }); }
});
app.get('/withdrawals', async (req, res) => {
  const uid = await verifyAuth(req);
  if (!uid) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { res.json({ status: 'success', withdrawals: await memberRecords(uid, 'withdrawals', _withdrawalView) }); }
  catch (e) { console.error('Withdrawals list error:', e.message); res.status(500).json({ status: 'error', message: 'Could not load your withdrawals' }); }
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
app.post('/redeem', async (req, res) => {
  const userId = await verifyAuth(req);
  if (!userId) return res.status(401).json({ status: 'error', message: 'Please sign in again' });
  const raw = String(req.body.code || '').replace(/\s+/g, '').slice(0, 32);   // spaces are ignored (a pasted "ABCDE FGHIJ" is the same code)
  if (!raw) return res.status(400).json({ status: 'error', message: 'Please enter the treasure chest key' });
  if (!/^[A-Za-z0-9-]+$/.test(raw)) { noteWrongTreasureKey(userId); return res.status(400).json({ status: 'error', message: 'Wrong treasure chest password' }); }
  if (treasureKeyLockedOut(userId)) return res.status(429).json({ status: 'error', code: 'TOO_MANY_WRONG_KEYS', message: 'Too many wrong keys. Please wait a few minutes and try again.' });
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
      if (userSnap.data().registrationDone === false) { result = { code: 403, body: { status: 'error', code: 'REGISTRATION_REQUIRED', message: 'Finish signing up first.' } }; return; }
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
        if (!priorSnap.empty) { result = { code: 400, body: { status: 'error', message: "You've already used this code" } }; return; }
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
function passwordLengthMessage(p) { return String(p).length > MEMBER_PASSWORD_MAX ? `Password must be at most ${MEMBER_PASSWORD_MAX} characters.` : `Password must be at least ${MEMBER_PASSWORD_MIN} characters.`; }
const DUMMY_MEMBER_HASH = scryptHash(crypto.randomBytes(24).toString('hex'));
// ── Optional e-mail on an account ─────────────────────────────────────────────
// A member may add an e-mail when signing up and then sign in with the e-mail OR the number. The e-mail is lower-cased and must be unique:
// `authEmails` holds one document per claimed e-mail (id = "e" + sha256 of the address, so any text is a safe id), pointing at the member's uid.
// createIfAbsent() on that document is the whole uniqueness guarantee, exactly as for the phone. The address is only ever used to find the login.
function normalizeEmail(raw) {
  if (typeof raw !== 'string') return '';
  const e = raw.trim().toLowerCase();
  if (!e) return '';   // an empty box is allowed: the e-mail is optional
  if (e.length > 120 || /\s/.test(e)) return null;
  return /^[a-z0-9._%+'\-]+@[a-z0-9\-]+(\.[a-z0-9\-]+)*\.[a-z]{2,}$/.test(e) ? e : null;
}
const emailDocId = email => 'e' + crypto.createHash('sha256').update(String(email)).digest('hex');
async function releaseEmail(email, uid) {
  if (!email) return;
  try {
    const ref = db.collection('authEmails').doc(emailDocId(email));
    const snap = await ref.get();
    if (snap.exists && (!uid || snap.data().uid === uid)) await ref.delete();
  } catch (e) { console.error('Could not release an e-mail claim:', e.message); }
}
const memberAccountId = phone => 'p' + String(phone).replace(/\D/g, '');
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
  await acct.ref.update({ passwordHash: await scryptHashAsync(newPassword), failCount: 0, lockedUntil: FieldValue.delete(), passwordChangedAt: FieldValue.serverTimestamp() });
  await sessionPolicy.revokeAllMemberSessions(db, uid, exceptKey);
}
async function deleteMemberLogin(uid) {
  const acct = await findAccountByUid(uid);
  if (acct) { await acct.ref.delete(); await releaseEmail(acct.email, uid); }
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
  message: { status: 'error', code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait a few minutes and try again.' } });
const memberSignupLimiter = rateLimit({ windowMs: 5 * 60 * 1000, max: 150, standardHeaders: true, legacyHeaders: false,
  message: { status: 'error', code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait a few minutes and try again.' } });
const sessionReply = (res, uid, sess) => res.json({ status: 'success', token: sess.token, uid, authTime: sess.authTime, expiresAt: sess.expiresAt });
// Log in, sign up and finishing a sign-up are the three requests a new member waits on: any that takes over 0.6 s is written to the log
// ("SLOW /auth/login 840 ms"), so a slow moment can be seen later with  pm2 logs smartai-server | grep SLOW
app.use(['/auth/login', '/auth/signup', '/register'], (req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => { const ms = Date.now() - t0; if (ms > 600) console.warn(`SLOW ${req.path} ${ms} ms (status ${res.statusCode})`); });
  next();
});
app.post('/auth/signup', memberSignupLimiter, async (req, res) => {
  try {
    const phone = accountPhone(textOf(req.body.phone), { signup: true });
    if (!phone) return res.status(400).json({ status: 'error', code: 'INVALID_PHONE', message: 'That phone number is not valid for the country you chose.' });
    const email = normalizeEmail(req.body.email);
    if (email === null) return res.status(400).json({ status: 'error', code: 'INVALID_EMAIL', message: 'That e-mail address is not valid.' });
    const password = tidyPassword(passwordOf(req.body.password));
    if (password.length < MEMBER_PASSWORD_MIN || password.length > MEMBER_PASSWORD_MAX)
      return res.status(400).json({ status: 'error', code: 'WEAK_PASSWORD', message: passwordLengthMessage(password) });
    const uid = newMemberUid();
    // The e-mail is claimed first (so two sign-ups cannot both get it); an account that already exists for this number and e-mail is the
    // unfinished-sign-up retry and is let through.
    let claimed = false;
    if (email) {
      claimed = await db.collection('authEmails').doc(emailDocId(email)).createIfAbsent({ email, uid, createdAt: FieldValue.serverTimestamp() });
      if (!claimed) {
        const have = await db.collection('authAccounts').doc(memberAccountId(phone)).get();
        const mine = have.exists && have.data().email === email;
        if (!mine) return res.status(409).json({ status: 'error', code: 'EMAIL_IN_USE', message: 'An account with this e-mail already exists.' });
      }
    }
    const doc = { uid, phone, passwordHash: await scryptHashAsync(password), failCount: 0, createdAt: FieldValue.serverTimestamp() };
    if (email) doc.email = email;
    const created = await db.collection('authAccounts').doc(memberAccountId(phone)).createIfAbsent(doc);
    if (!created) {
      if (claimed) await releaseEmail(email, uid);
      return res.status(409).json({ status: 'error', code: 'PHONE_IN_USE', message: 'An account with this phone number already exists.' });
    }
    sessionReply(res, uid, await sessionPolicy.createMemberSession(db, uid, phone));
  } catch (e) {
    console.error('Signup error:', e.message);
    res.status(500).json({ status: 'error', code: 'SERVER_ERROR', message: 'Could not create your account right now. Please try again.' });
  }
});
app.post('/auth/login', memberAuthLimiter, async (req, res) => {
  try {
    // The member types an e-mail or a number; either one finds the same login. (`phone` below is only the typed identifier, used for the log line.)
    const typed = textOf(req.body.login) || textOf(req.body.email) || textOf(req.body.phone);
    const byEmail = typed.includes('@');
    const email = byEmail ? normalizeEmail(typed) : '';
    const phone = byEmail ? (email || null) : accountPhone(typed);
    const password = passwordOf(req.body.password);
    const bad = () => res.status(401).json({ status: 'error', code: 'INVALID_CREDENTIAL', message: 'Incorrect phone number, e-mail or password.' });
    if (!phone || !password || password.length > MEMBER_PASSWORD_MAX) { logLoginFailure(!phone ? 'not a valid number or e-mail' : !password ? 'empty password' : 'password too long', phone || typed.slice(-3)); return bad(); }
    const ipLeft = memberLoginIpGuard.locked(req.ip);
    if (ipLeft) return res.status(429).json({ status: 'error', code: 'TOO_MANY_ATTEMPTS', retryAfterSec: Math.ceil(ipLeft / 1000),
      message: `Too many wrong attempts from this network. Try again in ${Math.ceil(ipLeft / 60000)} minutes.` });
    let id;
    if (byEmail) {
      // The e-mail points at a member; the login document is found through that member. An unknown address gets an id that matches nothing,
      // so it takes the same time and the same path as a wrong password.
      const claim = await db.collection('authEmails').doc(emailDocId(email)).get();
      const found = claim.exists ? await findAccountByUid(claim.data().uid) : null;
      id = found ? found.id : 'e-none-' + emailDocId(email).slice(1, 21);
    } else id = memberAccountId(phone);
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
      let retried = false;
      if (acct && !ok) {
        for (const alt of passwordRetries(password)) { if (await scryptVerifyAsync(alt, acct.passwordHash)) { ok = true; retried = true; break; } }
      }
      if (retried) console.warn(`Login ok after tidying the password (stray space or invisible character at an end) number ***${phone.slice(-3)}`);
      if (!acct || !ok) {
        memberLoginIpGuard.fail(req.ip);
        if (acct) await recordLoginFailure(id);
        logLoginFailure(acct ? 'wrong password' : 'no account for this number', phone, acct ? `(attempt ${(Number(acct.failCount) || 0) + 1}, length ${password.length}${/^\s|\s$/.test(password) ? ', space at an end' : ''})` : '');
        return { bad: true };
      }
      if (Number(acct.failCount) > 0) await snap.ref.update({ failCount: 0 }).catch(() => {});
      return { acct };
    });
    if (outcome.locked) return res.status(429).json({ status: 'error', code: 'TOO_MANY_ATTEMPTS', retryAfterSec: outcome.locked,
      message: `Too many wrong attempts. Try again in ${Math.ceil(outcome.locked / 60)} minute${outcome.locked > 60 ? 's' : ''}.` });
    if (outcome.bad) return bad();
    const acct = outcome.acct;
    sessionReply(res, acct.uid, await sessionPolicy.createMemberSession(db, acct.uid, acct.phone));
  } catch (e) {
    console.error('Login error:', e.message);
    res.status(500).json({ status: 'error', code: 'SERVER_ERROR', message: 'Could not sign you in right now. Please try again.' });
  }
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
  if (!req.adminUser) return res.status(401).json({ status: 'error', message: 'Session expired. Sign in again.' });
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
    await ref.set(fields);
    // The device is saved either way (alerts start the moment the key is set),
    // but the panel is told plainly when the server cannot send anything yet.
    if (typeof pushAdminReady !== 'undefined' && !pushAdminReady) return res.json({ status: 'success', pushReady: false, pushWhy: pushAdminWhy });
    res.json({ status: 'success' });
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
  try { res.json({ status: 'success', settings: Object.assign({}, await getSettings(), { regionName: currentRegion().name, regionOffsetMin: currentRegion().utcOffsetMin != null ? currentRegion().utcOffsetMin : 180 }) }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not load settings' }); }
});
const SETTINGS_CRITICAL_RANGES = {
  withdrawFeePct: [0, 100], minWithdraw: [0, MAX_MONEY_AMOUNT], minDeposit: [0, MAX_MONEY_AMOUNT],
  welcomeBonus: [0, MAX_MONEY_AMOUNT], commL1: [0, 100], commL2: [0, 100], commL3: [0, 100],
  maxWithdrawalsPerDay: [0, 1000],
  dailyCheckin: [0, MAX_MONEY_AMOUNT],
  luckyMinDeposit: [0, MAX_MONEY_AMOUNT], luckyMinAmount: [0, MAX_MONEY_AMOUNT], luckyMaxAmount: [0, MAX_MONEY_AMOUNT], luckyMinVip: [0, 100], luckyProductPct: [0, 100],
  myBannerOpacity: [0, 100], myBannerBlur: [0, 40],
  navIconSize: [14, 48], homeIconSize: [20, 64], meIconSize: [20, 64],
};
const SETTINGS_BOOLEAN_FIELDS = ['maintenanceMode', 'requireInvestToWithdraw', 'usdtAutoCredit', 'withdrawWindowEnabled', 'blockRootDomain', 'luckyOn', 'guideOn'];
// subagent-audit-caught XSS: these free-text fields are rendered straight
// into `href="${esc(...)}"` (Help Centre buttons, the announcement dialog's
// OK button) in user-src/original_module.js. esc() only HTML-escapes
// &<>"' -- it does nothing to the URI *scheme*, so a value like
// "javascript:fetch(...)" would render as a normal-looking button that
// executes arbitrary JS in the app's origin (STATE, api(), fbAuth all in
// scope) the instant any member taps it. Rejecting anything but a genuine
// http(s) link at save time closes this for every place these fields are
// ever rendered, in one spot, rather than patching each render site.
const SETTINGS_URL_FIELDS = ['telegramGroup', 'supportTelegram', 'telegramChannel', 'whatsappGroup', 'whatsappContact'];
function isSafeExternalUrl(v) {
  if (!v) return true; // blank clears the field -- always allowed
  try { const u = new URL(String(v)); return u.protocol === 'http:' || u.protocol === 'https:'; }
  catch (_) { return false; }
}
app.post('/admin/settings/update', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const updates = req.body.settings || {};
    if ('strictRegionHosts' in updates || 'rotateEntry' in updates)
      return res.status(400).json({ status: 'error', message: 'Country address options have been retired.' });
    if (req.body.region && req.body.region !== DEFAULT_REGION_KEY)
      return res.status(400).json({ status: 'error', message: 'Only Uganda settings are supported.' });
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
    if ('luckyProducts' in updates) {
      const raw = Array.isArray(updates.luckyProducts) ? updates.luckyProducts : String(updates.luckyProducts || '').split(',');
      updates.luckyProducts = Array.from(new Set(raw.map(x => String(x == null ? '' : x).replace(/[<>]/g, '').trim().slice(0, 60)).filter(Boolean))).slice(0, 100);
    }
    {
      const lo = 'luckyMinAmount' in updates ? updates.luckyMinAmount : null, hi = 'luckyMaxAmount' in updates ? updates.luckyMaxAmount : null;
      if (lo != null && hi != null && lo > hi) return res.status(400).json({ status: 'error', message: 'The lowest Lucky Cards amount cannot be higher than the highest.' });
    }
    if ('shareMessage' in updates) {
      const words = String(updates.shareMessage == null ? '' : updates.shareMessage).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
      updates.shareMessage = words || DEFAULT_SETTINGS.shareMessage;
    }
    if ('pageParticles' in updates) updates.pageParticles = updates.pageParticles === true;
    if ('annEnabled' in updates) updates.annEnabled = updates.annEnabled === true;
    if ('annTitle' in updates) updates.annTitle = String(updates.annTitle == null ? '' : updates.annTitle).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if ('annBody' in updates) updates.annBody = String(updates.annBody == null ? '' : updates.annBody).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/g, '').replace(/\r\n?/g, '\n').trim().slice(0, 2000);
    if ('checkinLadder' in updates) updates.checkinLadder = cleanCheckinLadder(updates.checkinLadder);
    if ('giftCodeHint' in updates) {
      const hint = String(updates.giftCodeHint == null ? '' : updates.giftCodeHint).replace(/[<>]/g, '').trim().slice(0, 40);
      updates.giftCodeHint = hint || DEFAULT_SETTINGS.giftCodeHint;
    }
    if ('homeBannerTitle' in updates) updates.homeBannerTitle = String(updates.homeBannerTitle == null ? '' : updates.homeBannerTitle).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if ('homeBannerText' in updates) updates.homeBannerText = String(updates.homeBannerText == null ? '' : updates.homeBannerText).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    if ('signupJoin' in updates && !['auto', 'whatsappGroup', 'telegramGroup', 'telegramChannel', 'off'].includes(updates.signupJoin)) updates.signupJoin = 'auto';
    // Plain text shown in the app: the hours under Support (one short line) and the Terms & Rules page (capped; the app writes it as text, never as markup).
    if ('supportHours' in updates) updates.supportHours = String(updates.supportHours == null ? '' : updates.supportHours).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    if ('rulesText' in updates) updates.rulesText = String(updates.rulesText == null ? '' : updates.rulesText).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/g, '').replace(/\r\n?/g, '\n').trim().slice(0, 20000);
    if ('brandName' in updates) {
      const name = String(updates.brandName == null ? '' : updates.brandName).trim();
      if (!name) return res.status(400).json({ status: 'error', message: 'App name cannot be blank.' });
      if (name.length > 24) return res.status(400).json({ status: 'error', message: 'App name must be 24 characters or fewer.' });
      if (/[<>]/.test(name)) return res.status(400).json({ status: 'error', message: 'App name cannot contain < or >.' });
      updates.brandName = name;
    }
    delete updates.referencePrefix;   // retired: payment references are fully random now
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
app.get('/admin/about-html', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { const snap = await db.collection('content').doc('about').get(); res.json({ status: 'success', html: snap.exists && typeof snap.data().html === 'string' ? snap.data().html : '' }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not load the About page' }); }
});
app.post('/admin/about-html/set', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const html = cleanAboutHtml(req.body.html);
    await db.collection('content').doc('about').set({ html });
    _aboutCacheTs = 0; _aboutCache = null;
    logAdminAction(req, 'about_html_set', { length: html.length });
    res.json({ status: 'success', html });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save the About page' }); }
});
/* ====================== GUIDE PDF ======================
   The owner writes a guide in the admin (a title and blocks: heading, text, picture, new page). It is stored as data in content/guide; the member's app fetches it when "Download guide PDF"
   is tapped on the welcome dialog and writes the PDF itself on the phone (so nothing heavy runs here). Pictures arrive from the admin already shrunk to JPEG. */
const GUIDE_MAX_BLOCKS = 300, GUIDE_MAX_IMG_CHARS = 1_300_000, GUIDE_MAX_TOTAL_CHARS = 7_000_000;
function cleanGuide(raw) {
  const plain = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r\n?/g, '\n').slice(0, max);
  const title = plain(raw && raw.title, 80).replace(/\s+/g, ' ').trim();
  const blocks = [];
  let total = 0;
  for (const b of (raw && Array.isArray(raw.blocks) ? raw.blocks : []).slice(0, GUIDE_MAX_BLOCKS)) {
    const t = b && b.t;
    if (t === 'h' || t === 'p') {
      const text = plain(b.text, t === 'h' ? 200 : 8000).replace(t === 'h' ? /\s+/g : /[ \t]+\n/g, t === 'h' ? ' ' : '\n').trim();
      if (text) { blocks.push({ t, text }); total += text.length; }
    } else if (t === 'img') {
      const image = String(b.image || '');
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length > GUIDE_MAX_IMG_CHARS) return { error: 'One picture is not a valid JPEG or is too large. Pictures are shrunk automatically; try another one.' };
      blocks.push({ t, image, caption: plain(b.caption, 200).replace(/\s+/g, ' ').trim() }); total += image.length;
    } else if (t === 'pb') blocks.push({ t });
    if (total > GUIDE_MAX_TOTAL_CHARS) return { error: 'The guide is too big (more than about 5 MB of pictures). Remove or shrink some pictures.' };
  }
  return { title, blocks };
}
let _guideCache = null, _guideCacheVer = -1;
app.get('/admin/guide', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { const snap = await db.collection('content').doc('guide').get(); const d = snap.exists ? snap.data() : {}; const ps = await db.collection('content').doc('guidePdf').get(); const pd = ps.exists ? ps.data() : null;
    res.json({ status: 'success', title: d.title || '', blocks: Array.isArray(d.blocks) ? d.blocks : [], pdf: pd && pd.data ? { name: pd.name || 'guide.pdf', size: Number(pd.size) || 0 } : null }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not load the guide' }); }
});
app.post('/admin/guide/set', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const g = cleanGuide(req.body);
  if (g.error) return res.status(400).json({ status: 'error', message: g.error });
  try {
    await db.collection('content').doc('guide').set({ title: g.title, blocks: g.blocks });
    // guideVer is when it was saved (0 = no guide): the app shows the button only for a guide that exists, and keeps its copy per version.
    const pdfNow = await db.collection('content').doc('guidePdf').get();   // an uploaded PDF counts as a guide too: saving empty blocks must not hide the button
    await db.collection('settings').doc('main').set({ guideVer: (g.blocks.length || (pdfNow.exists && pdfNow.data().data)) ? Date.now() : 0 }, { merge: true });
    _settingsCacheTs = 0; _guideCache = null; _guideCacheVer = -1;
    logAdminAction(req, 'guide_saved', { blocks: g.blocks.length, pictures: g.blocks.filter(b => b.t === 'img').length });
    res.json({ status: 'success', blocks: g.blocks.length });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save the guide' }); }
});
// ── The owner's own PDF: uploaded here and handed to members exactly as it is (no rebuilding). Up to 8 MB; it must really be a PDF (starts with %PDF-). ──
const GUIDE_PDF_MAX = 8 * 1024 * 1024;
let _guidePdfCache = null;   // { ver, name, buf }
app.post('/admin/guide/pdf/set', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const raw = typeof (req.body || {}).pdf === 'string' ? req.body.pdf : '';
  const b64 = raw.replace(/^data:application\/pdf;base64,/i, '').replace(/\s+/g, '');
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return res.status(400).json({ status: 'error', message: 'That is not a PDF file.' });
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > GUIDE_PDF_MAX) return res.status(400).json({ status: 'error', message: 'That PDF is bigger than 8 MB. Make it smaller and try again.' });
  if (buf.length < 100 || buf.slice(0, 5).toString('latin1') !== '%PDF-') return res.status(400).json({ status: 'error', message: 'That is not a PDF file.' });
  const name = (String((req.body || {}).name || 'guide.pdf').replace(/[^A-Za-z0-9._ -]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'guide.pdf').replace(/(\.pdf)?$/i, '.pdf');
  try {
    const ver = Date.now();
    await db.collection('content').doc('guidePdf').set({ name, size: buf.length, data: buf.toString('base64'), ver });
    await db.collection('settings').doc('main').set({ guidePdfVer: ver, guidePdfName: name, guideVer: ver }, { merge: true });
    _settingsCacheTs = 0; _guidePdfCache = null;
    logAdminAction(req, 'guide_pdf_uploaded', { name, bytes: buf.length });
    res.json({ status: 'success', name, size: buf.length });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save the PDF' }); }
});
app.post('/admin/guide/pdf/clear', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    await db.collection('content').doc('guidePdf').delete();
    const g = await db.collection('content').doc('guide').get();
    const hasBlocks = g.exists && Array.isArray(g.data().blocks) && g.data().blocks.length > 0;
    await db.collection('settings').doc('main').set({ guidePdfVer: 0, guidePdfName: '', guideVer: hasBlocks ? Date.now() : 0 }, { merge: true });
    _settingsCacheTs = 0; _guidePdfCache = null; _guideCache = null; _guideCacheVer = -1;
    logAdminAction(req, 'guide_pdf_removed', {});
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not remove the PDF' }); }
});
app.get('/public/guide.pdf', async (req, res) => {
  try {
    const sett = await getSettings(), ver = Number(sett.guidePdfVer) || 0;
    if (sett.guideOn !== true || !(ver > 0)) return res.status(404).json({ status: 'error', message: 'There is no guide right now' });
    if (!_guidePdfCache || _guidePdfCache.ver !== ver) {
      const snap = await db.collection('content').doc('guidePdf').get();
      if (!snap.exists || !snap.data().data) return res.status(404).json({ status: 'error', message: 'There is no guide right now' });
      _guidePdfCache = { ver, name: snap.data().name || 'guide.pdf', buf: Buffer.from(snap.data().data, 'base64') };
    }
    res.set({ 'Content-Type': 'application/pdf', 'Content-Length': String(_guidePdfCache.buf.length), 'Content-Disposition': 'attachment; filename="' + _guidePdfCache.name.replace(/"/g, '') + '"', 'Cache-Control': 'public, max-age=60', 'X-Content-Type-Options': 'nosniff' });
    res.end(_guidePdfCache.buf);
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load the guide' }); }
});
app.get('/public/guide', async (req, res) => {
  try {
    const sett = await getSettings();
    if (sett.guideOn !== true || !(Number(sett.guideVer) > 0)) return res.status(404).json({ status: 'error', message: 'There is no guide right now' });
    if (!_guideCache || _guideCacheVer !== Number(sett.guideVer)) {
      const snap = await db.collection('content').doc('guide').get(); const d = snap.exists ? snap.data() : {};
      _guideCache = { status: 'success', ver: Number(sett.guideVer), title: d.title || '', blocks: Array.isArray(d.blocks) ? d.blocks : [] }; _guideCacheVer = Number(sett.guideVer);
    }
    res.set('Cache-Control', 'public, max-age=60');
    res.json(_guideCache);
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not load the guide' }); }
});
app.get('/admin/smartai-images', async (req, res) => {
  if (!verifyAdmin(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    const [banners, icons] = await Promise.all([getSmartAIImages(SMARTAI_BANNER_SLOTS), getSmartAIImages(SMARTAI_ICON_SLOTS)]);
    res.json(Object.assign({ status: 'success' }, banners, { icons }));
  } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});
app.post('/admin/smartai-image/set', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const slot = String(req.body.slot || '');
  if (!SMARTAI_IMAGE_SLOTS.includes(slot)) return res.status(400).json({ status: 'error', message: 'Unknown image slot' });
  const image = String(req.body.image || '');
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length > 2_800_000)
    return res.status(400).json({ status: 'error', message: 'Invalid image' });
  // An icon is a transparent cut-out: anything but a PNG (a JPEG cannot hold transparency) means the background removal did not run.
  if (SMARTAI_ICON_SLOTS.includes(slot) && !image.startsWith('data:image/png;base64,'))
    return res.status(400).json({ status: 'error', message: 'Icons must be PNG pictures with a transparent background.' });
  try {
    await db.collection('banners').doc('smartai-' + slot).set({ image });
    delete _smartaiImageCache[slot];
    logAdminAction(req, 'smartai_image_set', { slot });
    res.json({ status: 'success' });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not save this image' }); }
});
app.post('/admin/smartai-image/clear', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const slot = String(req.body.slot || '');
  if (!SMARTAI_IMAGE_SLOTS.includes(slot)) return res.status(400).json({ status: 'error', message: 'Unknown image slot' });
  try {
    await db.collection('banners').doc('smartai-' + slot).set({ image: null });
    delete _smartaiImageCache[slot];
    logAdminAction(req, 'smartai_image_cleared', { slot });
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
  return { key, name, price, cycle, expectedReturn, multiplier, buyLimit, vip, image, active: p?.active !== false, comingSoon: p?.comingSoon === true || p?.soldOut === true, openAt, openFrom, openTo, order: Number.isFinite(order) ? order : fallbackOrder, deleted: false };
}
// `?region=ke` hands the editor that region's view of every product -- its
// own price where it has one, Uganda's where it has not -- plus `overrides`,
// the per-product list of fields that region has actually set, so the panel
// can show which figures are its own and which are still inherited.
// Without a region it returns the RAW documents exactly as before, which is
// the founding region's own editor.
// ── STARTER ASSETS: Smart AI A to Smart AI J ──
// Owner: "name them Smart AI A, B, C, D ... so they will be 10, I will come and edit the
// existing prices from the admin panel, and the names are editable too." They are
// ordinary saved assets (name, price, cycle, multiplier, VIP, picture all editable or
// deletable in Admin > Assets). The prices below are only placeholders for the owner to
// replace. Created once ever, on the first start with an empty asset list, and on demand
// by the admin button "Add Smart AI A to J" (which never touches an asset that already exists).
const STARTER_ASSETS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((letter, i) => ({
  key: 'smartai' + letter.toLowerCase(), name: 'Smart AI ' + letter,
  price: [30000, 60000, 90000, 120000, 150000, 200000, 300000, 500000, 700000, 1000000][i],
  cycle: 8, multiplier: 3, buyLimit: 0, vip: 0, order: i,
}));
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
// "Number VIP levels": one tap gives the products VIP 1, 2, 3 ... up to the last one, in the arrangement the list and the app show (position first, then price), so the owner never types them.
// A deleted product is skipped. A member's VIP follows the products they own, so every member's level updates at once (the cache is dropped).
app.post('/admin/products/number-vips', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try {
    _productsCacheTs = 0;
    const list = (await getProductsRaw()).filter(p => !p.deleted);
    let changed = 0;
    for (let i = 0; i < list.length; i++) {
      if (Number(list[i].vip) === i + 1) continue;
      await db.collection('products').doc(list[i].key).set({ vip: i + 1 }, { merge: true });
      changed++;
    }
    _productsCacheTs = 0; _vipCache.clear();
    logAdminAction(req, 'products_vip_numbered', { total: list.length, changed });
    res.json({ status: 'success', total: list.length, changed, order: list.map((p, i) => ({ key: p.key, name: p.name, vip: i + 1 })) });
  } catch (e) { res.status(500).json({ status: 'error', message: 'Could not number the VIP levels' }); }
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
      return res.status(400).json({ status: 'error', message: 'Only Uganda products are supported.' });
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
        const owned = await db.collection('investments').where('tierKey', '==', oldKey).get();
        for (const d of owned.docs) await d.ref.update({ tierKey: newKey });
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
    const code = await generateUniqueGiftCode();
    const hash = tcHash(code);
    const doc = {
      code: 'tc_' + hash.slice(0, 20), codeLower: hash, codeEnc: tcEncrypt(code), minReward, maxReward, maxUses: maxUses || null, usedBy: [], active: true, buyersOnly,
      createdBy: req.adminUser?.username || 'owner', createdAt: FieldValue.serverTimestamp(),
    };
    if (durationSeconds) doc.expiresAt = new Date(Date.now() + durationSeconds * 1000);
    await db.collection('promoCodes').add(doc);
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

// Legacy rows may carry a currency tag, but all new Smart AI activity is UGX.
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
    let users = snap.docs.map(d => { const { transactionPinHash, ...safe } = d.data(); return { id: d.id, ...safe }; });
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
    // A Trade Password hash left on an old account (the feature was removed) never leaves this server, even to an admin.
    const { transactionPinHash, ...userSafe } = uSnap.data();
    const earnedBreakdown = {};
    EARNING_TX_TYPES.forEach(t => { earnedBreakdown[t] = 0; });
    earnedTxSnap.forEach(d => {
      const t = d.data();
      if (EARNING_TX_TYPES.includes(t.type)) earnedBreakdown[t.type] += finiteMoney(t.amount);
    });
    res.json({
      status: 'success', user: { id: uSnap.id, ...userSafe },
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
// Owner: make one member "unrestricted by withdrawal time": they can request a withdrawal at any hour even when the withdrawal hours are
// switched on in Settings, and the daily number of withdrawals does not stop them. Everything else (minimum, fee, one at a time) still applies.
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
// The saved payout account (USDT wallet) is deleted, so the member has none until they bind a new one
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
app.post('/admin/user/set-phone', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const userId = String(req.body.userId || '');
  const phone = accountPhone(textOf(req.body.phone));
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
    // A member who signed up but never finished registering has a login and no profile yet: the number still moves, the profile follows when there is one.
    const profile = await db.collection('users').doc(userId).get();
    if (profile.exists) await db.collection('users').doc(userId).update({ phone });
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
      const boughtAt = new Date();   // ONE instant for the purchase: createdAt and the first payout time are both read from it, to the millisecond
      armPayoutAt(boughtAt.getTime() + 86400000);
      const created = await invRef.createIfAbsent({
        userId, tierKey: tier.key, tierLabel: tier.name, amount: price, cycle, expectedReturn,
        status: 'active', nextPayoutAt: new Date(payoutDueAtMs(boughtAt.getTime(), 1)), dailyPayout: Math.round(expectedReturn / cycle), payoutsTotal: cycle, payoutsMade: 0, paidOut: 0,
        isFirstInvestment: false, commissionBasis: 'deposit', commissionPaidLevels: [], commissionPending: false,
        granted: true, grantedBy: (req.adminUser && req.adminUser.username) || 'owner', requestId,
        date, time, createdAt: boughtAt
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
    const result = await completeRegistrationCore(userId, req.body.referralCode, pin, phone);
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
// ═══════════════════════════════════════════
// DELETE DATABASE (owner only)
// ═══════════════════════════════════════════
// Owner: "In Smart AI admin, add delete database". The browser only ASKS; what may be deleted is fixed in db-wipe.js (members' data and money
// records, and optionally the setup the owner built; the markers in `meta`, the admin log and admin sessions are never deleted). It needs the owner
// login AND the admin key typed again (and the authenticator code when one is configured) AND the words DELETE DATABASE. Every collection about to be
// deleted is first saved to a compressed file on this server (SMARTAI_BACKUP_DIR, default /srv/smartai-backups); if that cannot be done nothing is deleted.
// When it is done the process restarts itself (pm2 starts it again) so no member, balance or counter is left in memory.
function dbWipeRestart() { setTimeout(() => process.exit(0), 1500); }
app.get('/admin/database/preview', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  try { res.json({ status: 'success', collections: await dbWipe.preview(dbHandle()), phrase: dbWipe.PHRASE, needsCode: !!ADMIN_TOTP_SECRET }); }
  catch (e) { res.status(500).json({ status: 'error', message: 'Could not read the database' }); }
});
app.post('/admin/database/delete', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  if (!ADMIN_KEY) return res.status(500).json({ status: 'error', message: 'Admin key not configured' });
  const b = req.body || {};
  if (_dbWipeRunning) return res.status(409).json({ status: 'error', message: 'A delete is already running.' });
  if (String(b.phrase || '').trim() !== dbWipe.PHRASE) return res.status(400).json({ status: 'error', message: 'Type DELETE DATABASE exactly to confirm.' });
  const groups = [...new Set((Array.isArray(b.groups) ? b.groups : []).map(String))].filter(g => g === 'members' || g === 'setup');
  if (!groups.length) return res.status(400).json({ status: 'error', message: 'Choose what to delete.' });
  if (ownerKeyGuard.locked(req.ip) || ownerKeyGlobalGuard.locked('all')) return res.status(429).json({ status: 'error', message: 'Too many attempts. Try again in 15 minutes.' });
  if (!safeEqual(String(b.key || ''), ADMIN_KEY)) { ownerKeyGuard.fail(req.ip); ownerKeyGlobalGuard.fail('all'); return res.status(401).json({ status: 'error', message: 'The admin key is wrong.' }); }
  if (ADMIN_TOTP_SECRET) {
    const v = totp.verify(ADMIN_TOTP_SECRET, String(b.totp || '').replace(/\s/g, ''), Date.now(), _lastTotpStep);
    if (!v.ok) { ownerKeyGuard.fail(req.ip); ownerKeyGlobalGuard.fail('all'); return res.status(401).json({ status: 'error', code: 'TOTP_REQUIRED', message: 'Enter the 6-digit code from your authenticator app (a new one, not used before).' }); }
    _lastTotpStep = v.step;
  }
  ownerKeyGuard.clear(req.ip);
  _dbWipeRunning = true;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  try {
    const out = await dbWipe.backupAndDelete(dbHandle(), groups, process.env.SMARTAI_BACKUP_DIR || '/srv/smartai-backups', stamp);
    await db.collection('adminAuditLog').add({ actor: req.adminUser?.username || 'owner-key', role: 'owner', action: 'database_deleted', meta: { groups, backupDir: out.backupDir, deleted: out.deleted }, ip: req.ip || null, createdAt: FieldValue.serverTimestamp() }).catch(() => {});
    res.json({ status: 'success', backupDir: out.backupDir, deleted: out.deleted, restarting: true });
    dbWipeRestart();
  } catch (e) {
    _dbWipeRunning = false;
    console.error('delete database failed:', e && e.message);
    await db.collection('adminAuditLog').add({ actor: req.adminUser?.username || 'owner-key', role: 'owner', action: 'database_delete_failed', meta: { groups, error: String(e && e.message || e).slice(0, 200) }, ip: req.ip || null, createdAt: FieldValue.serverTimestamp() }).catch(() => {});
    res.status(500).json({ status: 'error', message: 'Nothing was deleted: the backup could not be completed (' + String(e && e.message || 'unknown error').slice(0, 120) + ').' });
  }
});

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
    // resolved yet, not a dead end. If the payment was later confirmed (
    // collection (webhook, or the client's own status poll) after this ran,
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
    // The member's customer-service chat goes with the account (their messages, their chat keys and the admin's thread of them).
    try {
      const chatSnap = await db.collection('chatMessages').where('threadId', '==', userId).get();
      const blobSnap = await db.collection('chatBlobs').where('uid', '==', userId).get();
      await Promise.all([...chatSnap.docs.map(d => d.ref.delete()), ...blobSnap.docs.map(d => d.ref.delete()), db.collection('chatThreads').doc(userId).delete(), db.collection('chatMembers').doc(userId).delete()]);
    } catch (e) { console.warn('Chat cleanup for a deleted member failed:', e.message); }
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
const _adminCreditDebounce = new Map();
const _adminDebitDebounce = new Map();
app.post('/admin/deposit', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const { amount, note } = req.body;
  const userId = typeof req.body.userId === 'string' ? req.body.userId : '';   // an id is text, never an object (a database operator must not reach a look-up)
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
      t.update(uRef, { walletBalance: FieldValue.increment(amt), totalDeposited: FieldValue.increment(amt) });
      t.set(db.collection('transactions').doc(), { userId, statementId: newStatementId(), type: 'admin_credit', description: creditDesc, amount: amt, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
    }));
    logAdminAction(req, 'manual_credit', { userId, amount: amt, note });
    res.json({ status: 'success', message: `Credited ${fmtMoney(amt)}` });
  } catch (e) { _adminCreditDebounce.delete(userId); res.status(adminFailCode(e)).json({ status: 'error', message: e.message }); }   // nothing was credited: the corrected retry may go straight away
});
app.post('/admin/debit', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const { amount, note } = req.body;
  const userId = typeof req.body.userId === 'string' ? req.body.userId : '';   // an id is text, never an object (a database operator must not reach a look-up)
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
      // Only the wallet changes: "Topped up" (totalDeposited) is what the member recharged and a debit does not undo a recharge.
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
  const d = splitAccountPhone(phone).local.replace(/^0+/, '');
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
// Groups already-processed rows by calendar day (Kampala time, matching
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
app.post('/admin/deposit/force-credit', async (req, res) => {
  if (!verifyOwner(req)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const depositId = typeof req.body.depositId === 'string' ? req.body.depositId : '';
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
    res.json({ status: 'success', withdrawals: rows, counts, total: rows.length, processedByDay, processedAmount, truncated, regionKey: want || 'all' });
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
    // Only a withdrawal that is still waiting can be rejected (and refunded); one already marked paid has gone out.
    if (w.status !== 'pending') return res.status(400).json({ status: 'error', message: `Cannot reject, the status is '${w.status}'` });
    const { declined, refunded } = await declineWithdrawalAndRefund(ref, w.userId, stripHtml(textOf(req.body.reason)).slice(0, 200) || 'Rejected by admin', ['pending'], req.adminUser?.username || 'owner');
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
    let totalUsers = 0, activeUsers = 0, bannedUsers = 0, walletTotal = 0;
    usersSnap.forEach(d => {
      const u = d.data();
      totalUsers++;
      if (u.status === 'banned') bannedUsers++; else activeUsers++;
      walletTotal += finiteMoney(u.walletBalance);
    });
    let depositAmount = 0;
    depSnap.forEach(d => { if (depositFullyCredited(d.data())) depositAmount += finiteMoney(d.data().amount); });   // a matched row whose wallet credit is still stuck is not topped up yet
    // A debit (the Debit button) only takes money out of a wallet: it is NOT a recharge undone, so it never changes this total (owner: "debiting reduces the total topup, why, huge bug").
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
        totalUsers, activeUsers, bannedUsers,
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
// ── LIVE CHANGE CHECK ──
// Owner: "improve live check speed in admin panel just like how fast the user app updates". The panel calls this every second. It
// reads NO database: it returns the in-memory write counters of the collections the panel shows (db.js writeVersions), and the panel
// reloads the open tab only when one of them moved. Session collections are left out on purpose (every request touches them).
const SERVER_BOOT_ID = require('crypto').randomBytes(6).toString('hex');   // a restart resets the counters: the panel treats a new id as "changed"
const ADMIN_LIVE_COLLECTIONS = ['users', 'pendingDeposits', 'withdrawals', 'transactions', 'investments', 'products', 'promoCodes',
  'promoRedemptions', 'bankAccounts', 'adminAuditLog', 'settings', 'banners', 'adminUsers'];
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
    // reviewDeposits: recharges whose payment message is in and that wait for Approve or Reject (the number on the Deposits tab)
    res.json({ status: 'success', pendingDeposits: pendingDep.size, reviewDeposits: pendingDep.docs.filter(d => d.data().status === 'review').length, pendingWithdrawals: pendingWit.size });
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
// Read-only schedule math mirrors settlement's cumulative rounding. Each instalment falls 24 hours after the last one,
// the first one 24 hours after purchase (see payoutDueAtMs).
function analyticsContractDay(inv, start, end, now) {
  const created0 = tsMillis(inv.createdAt);
  const total = Number(inv.payoutsTotal);
  const expected = Number(inv.expectedReturn);
  const made = Number(inv.payoutsMade);
  const paid = Number(inv.paidOut);
  if (!created0 || !Number.isInteger(total) || total <= 0 ||
      !Number.isFinite(expected) || expected < 0 || !Number.isInteger(made) ||
      made < 0 || made > total || !Number.isFinite(paid) || paid < 0) return null;
  const target = n => Math.round(expected * n / total);
  // t[k-1] is the instant of the k-th payment (every 24 hours).
  const t = payoutInstants(created0, total);
  let first = 1, last = 0, due = 0;
  while (first <= total && t[first - 1] < start) first++;      // first payment at or after `start`
  last = first - 1;
  while (last < total && t[last] < end) last++;                // last payment before `end`
  while (due < total && t[due] <= now) due++;                  // payments already due
  const scheduled = last >= first ? target(last) - target(first - 1) : 0;
  const unpaidFirst = Math.max(first, made + 1);
  const unpaid = inv.status === 'active' && last >= unpaidFirst
    ? Math.max(0, target(last) - Math.max(paid, target(unpaidFirst - 1))) : 0;
  const overdue = inv.status === 'active' && due > made ? Math.max(0, target(due) - paid) : 0;
  const maturity = t[total - 1];
  return { scheduled, unpaid, overdue, matures: maturity >= start && maturity < end };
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

    const accounts = new Map();
    usersSnap.forEach(d => accounts.set(d.id, d.data()));
    const schedule = { scheduledAmount: 0, unpaidAmount: 0, overdueNowAmount: 0,
      pausedUnpaidAmount: 0, pausedOverdueAmount: 0, maturingCount: 0, invalidContracts: 0 };
    // Include matured contracts so selecting a past day does not lose its
    // schedule merely because the contract has since finished.
    contractSnap.forEach(d => {
      const inv = d.data();
      if (!mine(inv)) return;
      const day = analyticsContractDay(inv, selectedDayStart, selectedDayEnd, nowMs);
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
      const day = analyticsContractDay(inv, selectedDayStart, selectedDayEnd, nowMs);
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
        const at = payoutDueAtMs(created, total);   // the last payment, 24 hours x total after the purchase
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
    // and a balance that reaches the minimum.
    const wSett = await getSettings();
    const wMin = Number(wSett.minWithdraw) || 0;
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
      const amt = Math.floor(bal);
      if (amt < wMin || amt <= 0) { blocked.belowMin++; return; }
      const net = amt - Math.round(amt * wFee / 100);
      canDo.count++; canDo.gross += amt; canDo.net += net;
      if (runningUsers.has(d.id)) { canDo.runningCount++; canDo.runningNet += net; }
    });
    const withdrawToday = {
      waiting, canDo, blocked,
      rules: { min: wMin, feePct: wFee, perDay: wPerDay, needProduct: wNeedProduct,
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
const EARNING_TX_TYPES = ['cashback', 'commission', 'team_reward', 'promocode', 'mission_salary', 'mission_deposit_reward', 'checkin', 'lucky_card', 'agent_salary'];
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
    if (t.type === 'deposit' || t.type === 'admin_credit' || t.type === 'deposit_reversal') deposited += walletLedgerAmount(t);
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
    if (t.type === 'deposit' || t.type === 'admin_credit' || t.type === 'deposit_reversal') row.deposited += walletLedgerAmount(t);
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
// A payment is due EXACTLY 24 hours after the purchase, to the millisecond (15:02:34.217 -> 15:02:34.217 the next day). The 0.5 s sweep is only
// the safety net: every purchase and every payment also aims a one-shot timer at the next due instant, so the sweep starts the moment it falls due.
const _payoutTimers = new Map();
function armPayoutAt(dueMs) {
  const wait = dueMs - Date.now();
  if (!(wait < 2147000000)) return;   // not within setTimeout's range (never the case for a 24-hour step)
  if (_payoutTimers.has(dueMs)) return;
  const t = setTimeout(() => { _payoutTimers.delete(dueMs); reconcileCashback(); }, Math.max(0, wait) + 3);   // +3 ms: a timer may fire a hair early, and the sweep must see it as due
  if (t.unref) t.unref();
  _payoutTimers.set(dueMs, t);
}
// Every 0.5 s only the investments whose next payout time has come are looked at (a handful), instead of
// reading every running investment twice a second. A full pass still runs every 5 minutes as a safety net
// for any investment without a `nextPayoutAt`; settleInvestmentIfDue() does the real due-date arithmetic
// either way, so a wrong or missing `nextPayoutAt` can only delay a payout, never cause a wrong one.
let _sweepAgain = false;
async function reconcileCashback() {
  if (_sweepingCashback) { _sweepAgain = true; return; }   // a sweep is running: run once more the moment it ends, so no due payment waits for the next tick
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
    // One line per sweep that really paid something, so the pm2 log shows how punctual the payouts are (this is the whole story).
    try {
      if (paid > 0 && oldestDue !== Infinity) {
        console.log(`Cashback sweep: paid ${paid} payment(s) in ${((Date.now() - sweepStart) / 1000).toFixed(1)}s; the oldest was due ${((sweepStart - oldestDue) / 1000).toFixed(1)}s before the sweep began, the last was paid ${((Date.now() - oldestDue) / 1000).toFixed(1)}s after its due time`);
      }
    } catch (_) {}
    // Many running products can fall due in the same second. A full page means more are waiting: carry on at
    // once instead of waiting for the next 0.5 s tick, so the last member is paid seconds after the first, not minutes.
    if (!full && snap.docs.length >= 1000) setImmediate(reconcileCashback);
  } catch (e) { console.error('Reconcile cashback error:', e.message); }
  finally { _sweepingCashback = false; if (_sweepAgain) { _sweepAgain = false; setImmediate(reconcileCashback); } }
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
// One-time, automatic: every member whose referral code is not in the new 6-character format is given a new one; the old code is kept as legacyReferralCodeLower so it
// still finds them. Safe to run again (a member already in the new format is skipped; the marker is written only when everyone is done).
// One time, at start-up: everything left over from the time chat had keys is deleted (owner: "delete them, even saying so from the admin panel"): the locked messages (they
// have no readable text, picture or voice note), the locked files (no `plain` stamp), the stored public keys, and the conversations that held nothing else. A conversation
// that also has new messages stays, with its newest one shown as the preview.
async function purgeLockedChatOnce() {
  const marker = db.collection('meta').doc('chatLockedPurged');
  if ((await marker.get()).exists) return 0;
  const snap = await db.collection('chatMessages').limit(200000).get();
  const touched = new Set(); let n = 0;
  for (const d of snap.docs) {
    const v = d.data();
    if (typeof v.text === 'string' || v.img || v.voice) continue;
    touched.add(v.threadId); await d.ref.delete(); n++;
  }
  const blobs = await db.collection('chatBlobs').limit(200000).get();
  for (const d of blobs.docs) if (d.data().plain !== true) await d.ref.delete();
  const keys = await db.collection('chatMembers').limit(200000).get();
  for (const d of keys.docs) await d.ref.delete();
  await db.collection('meta').doc('chatKey').delete().catch(() => {});
  for (const uid of touched) {
    if (!uid) continue;
    const last = await db.collection('chatMessages').where('threadId', '==', uid).orderBy('at', 'desc').limit(1).get();
    const tRef = db.collection('chatThreads').doc(uid);
    if (last.empty) await tRef.delete().catch(() => {});
    else { const v = last.docs[0].data(); await tRef.update({ lastAt: v.at, lastFrom: v.from, lastAgentId: v.agentId, preview: chatPreview(v) }).catch(() => {}); }
  }
  await marker.set({ at: new Date(), messages: n });
  return n;
}
async function migrateReferralCodesOnce() {
  const marker = db.collection('meta').doc('referralCode6');
  if ((await marker.get()).exists) return 0;
  const snap = await db.collection('users').get();
  let n = 0;
  for (const d of snap.docs) {
    const u = d.data(), old = typeof u.referralCode === 'string' ? u.referralCode : '';
    if (!old || REFERRAL_FORMAT.test(old)) continue;
    try {
      await d.ref.update({ legacyReferralCodeLower: old.toLowerCase() });
      await generateUniqueReferralCode(d.id);
      n++;
    } catch (e) { console.error('Referral code migration, member ' + d.id + ':', e.message); }
  }
  await marker.set({ at: new Date(), moved: n });
  return n;
}
// One time, at start-up: puts back what an earlier version of this server wrongly took off members' "Topped up" figures when the owner used the Debit button (a debit
// only takes money out of the wallet; it does not undo a recharge). Every debit row stamped depositApplied is added back to that member's figure and unstamped, so
// nothing is added twice. The wallet is not touched. (Team deposit totals add the members' figures up, so they come right with it.)
async function revertDebitsFromToppedUpOnce() {
  const marker = db.collection('meta').doc('debitToppedUpReverted');
  if ((await marker.get()).exists) return 0;
  const snap = await db.collection('transactions').where('type', '==', 'admin_debit').limit(50000).get();
  let n = 0;
  for (const d of snap.docs) {
    const x = d.data();
    if (x.depositApplied !== true || !x.userId) continue;
    const amt = Math.abs(finiteMoney(x.amount));
    try {
      await withLock('bal:' + x.userId, async () => {
        await d.ref.update({ depositApplied: false });
        const uRef = db.collection('users').doc(x.userId);
        if (amt && (await uRef.get()).exists) { await uRef.update({ totalDeposited: FieldValue.increment(amt) }); n++; }
      });
    } catch (e) { console.error('Debit revert, row ' + d.id + ':', e.message); }
  }
  await marker.set({ at: new Date(), restored: n });
  return n;
}
async function migratePayoutsTo24hOnce() {
  const marker = db.collection('meta').doc('payoutDaily24h');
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
// Every 30 seconds: finish any refund a declined withdrawal still owes, and pay any referral commission that was held back. (Nothing here talks to a payment
// provider any more: money in and out is USDT, checked and paid by the admin.)
function runReconciler() {
  if (_reconcilerRunning) return;
  _reconcilerRunning = true;
  reconcileWithdrawalCreations().then(reconcileStuckWithdrawalRefunds).then(() => reconcileCommissions()).catch(() => {}).finally(() => { _reconcilerRunning = false; });
}

// ── IN-MEMORY STATE SWEEPER ──
function sweepEphemeralState() {
  const now = Date.now();
  const dropStale = (map, maxAgeMs) => { for (const [k, ts] of map) if (now - ts > maxAgeMs) map.delete(k); };
  try {
    dropStale(_depCreateDebounce, 5 * 60 * 1000);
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

const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || '';
if (!MONGODB_URI) { console.error('MONGODB_URI env var is required'); process.exit(1); }
connectMongo(MONGODB_URI)
  .then(() => {
    // Listens on the loopback address ONLY: the whole world reaches this server through nginx (rate limits, headers, the separate admin host), never
    // directly on this port. BIND_HOST can override it for a test box; do not set it on the VPS.
    const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';
    const httpServer = app.listen(PORT, BIND_HOST, () => console.log(`Smart AI backend listening on ${BIND_HOST}:${PORT}`));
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
      httpServer.close(() => process.exit(0));
      if (httpServer.closeIdleConnections) httpServer.closeIdleConnections();
      setTimeout(() => process.exit(0), 10000).unref();
    };
    process.on('SIGTERM', () => gracefulStop('SIGTERM'));
    process.on('SIGINT', () => gracefulStop('SIGINT'));
    seedStarterAssetsOnce().then(n => { if (n) console.log(`Created ${n} starter assets (Smart AI A to J)`); }).catch(e => console.error('Starter assets:', e.message));
    setInterval(runReconciler, 30 * 1000);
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
    migrateReferralCodesOnce().then(n => { if (n) console.log(`Gave ${n} members a 6-character referral code`); }).catch(e => console.error('Referral code migration:', e.message));
    purgeLockedChatOnce().then(n => { if (n) console.log(`Deleted ${n} locked chat messages from the time chat had keys`); }).catch(e => console.error('Locked chat purge:', e.message));
    revertDebitsFromToppedUpOnce().then(n => { if (n) console.log(`Put ${n} debits back onto the members' Topped up figures`); }).catch(e => console.error('Debit revert:', e.message));
    migratePayoutsTo24hOnce().then(n => { if (n) console.log(`Moved ${n} running investments to the 24-hour payout schedule`); }).catch(e => console.error('24-hour schedule migration:', e.message)).then(() => backfillNextPayoutAt()).then(n => { if (n) console.log(`Set the next payout time on ${n} running investments`); }).catch(e => console.error('Backfill nextPayoutAt:', e.message)).then(() => { setInterval(reconcileCashback, 500); setTimeout(reconcileCashback, 500); });
    setInterval(sweepEphemeralState, 5 * 60 * 1000);
    setInterval(reconcileBlockedCommissions, 5 * 60 * 1000);
    setInterval(sweepManualOrders, 5 * 60 * 1000);
  })
  .catch(e => { console.error('Mongo connection failed:', e.message); process.exit(1); });
