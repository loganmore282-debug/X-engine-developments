# Choco QA report

Scope: the built member app (`choco/user/`) and the built admin (`choco/admin/`), driven in real Chromium (Playwright) against the real `server.js` (`DB_ENGINE=local`, fresh temp data dir, controllable clock). Both countries (Uganda EN/UGX/Africa/Kampala, Cote d'Ivoire FR/FCFA/Africa/Abidjan). Widths 320, 360x640, 390, 430 and a 390x380 "keyboard open" viewport; DPR 2-3. Admin at 390 and 1280, as owner and as staff.

Report-only: no app source was changed. Screenshot folder: `/tmp/claude-0/s/928644339500/scratchpad/choco-c/` (called `SHOTS` below).

## Summary

| Severity | Count |
|---|---|
| P0 (money / security / data loss) | 0 |
| P1 (broken flow) | 4 |
| P2 (visual / UX / language) | 11 |
| P3 (polish / accessibility) | 10 |

No P0 found. Money and security held up under every attack tried (see "Checks that passed").

---

## P1 - broken flow

### P1-1 The 18+/Terms checkbox is not enforced at sign-up
- Repro (UG and CI, 2 runs each, `node test-qa-terms.js`): open the app signed out, Register tab, enter a valid phone, password `secret123` twice, tap the Terms checkbox once so it is unticked (`aria-checked="false"`, class `cb off`), tap Create account.
- Expected: sign-up is blocked with a message asking the member to accept the terms / confirm 18+.
- Actual: one `/auth/signup` request is sent, the toast says "Registration successful" (CI: "Inscription reussie") and the member is signed in.
- Suspected: `user-src/original_module.js:2916` `doRegister` never reads `#regTermsBox`; the box is only toggled by `toggleRegTerms` at `:2641`.
- Screenshot: `SHOTS/flow-register.png` (form); the test prints the evidence.

### P1-2 A temporary network or server error when the app opens signs the member out
- Repro: sign in, then reload the app while the server is unreachable (Playwright `setServerDown(true)`; also reproducible with a 5xx on `/account`). Observed twice (`f5`, `f6`): session key `choco_auth_session` is wiped and the login screen is shown. After the server returns nothing recovers; the member must type the password again.
- Expected: keep the session and show "Could not reach the server - Try again"; only sign out on 401 / BANNED.
- Actual: any `/account` error signs out.
- Suspected: `user-src/original_module.js:3730-3735` (`if (r.status === 'error') { notify(...); await window.fbSignOut(); }`).
- Screenshot: `SHOTS/flow-serverdown.png`.

### P1-3 "Forgot PIN?" is a dead end
- Repro: Withdraw (PIN required) -> PIN pad -> "Forgot PIN?".
- Expected: a way to reset the PIN (SMS code, or clear instructions).
- Actual: opens the PIN setup page in "forgot" mode which still asks "Enter your current PIN" (CI: "Saisissez votre code actuel"); the page's own "Forgot PIN?" only toasts "Contact support to reset your PIN". UI-NEEDS #4 documents the gap. Also the PIN pad is fixed at 4 digits while the server accepts 4-6.
- Suspected: `user-src/ui/40-money.js:221` (`pinForgot`), `user-src/ui/50-more.js` pinset page.
- Screenshot: `SHOTS/flow-forgotpin.png`, `SHOTS/flow-pinsheet.png`.

### P1-4 Product images are broken everywhere (member app and admin)
- Repro: open Shop, a product, Orders, an order. Admin: Assets tab.
- Expected: product photos.
- Actual: broken-image icon plus alt text on every card, product page, order and order detail; 404 for `/products/product-1.jpg` ... `product-12.jpg` in the console of both apps (48 console errors per admin run). The default products point to `/products/product-N.jpg` but neither static host serves a `products/` folder.
- Suspected: default products `server.js:904-915` (`image: '/products/product-N.jpg'`); the files are not in `choco/user/` or `choco/admin/`.
- Screenshots: `SHOTS/sweep-ug-390-shop.png`, `SHOTS/sweep-ug-390-product.png`, `SHOTS/sweep-ug-390-orders.png`.

---

## P2 - visual / UX / language

### P2-1 English text inside the French (CI) member app
Each verified in the live CI UI or by DOM text (sweep + flows):
- Withdraw validation toast: "Minimum withdrawal is FCFA 8,000" (`user-src/ui/40-money.js:194`).
- Buy sheet: "150 days · Daily FCFA 71,000" (`20-shop.js:86`).
- Salary page: "Weekly Salary is not available" / "This salary is switched off right now." (`50-more.js:~208`).
- Orders tabs: "Active (2)" / "Finished (0)" (`20-shop.js:~131`).
- Settings rows "Not set yet", "Not added yet" (`50-more.js:~304`).
- "Deposits are paused", "Recharges are not available right now. Please try again later." (`40-money.js:~46`).
- "Checked in today · come back tomorrow" (`50-more.js:~91`), "Includes +1% from your VIP level." (`:~40`), "Next: VIP 3" (`:~66`), "New rewards are added regularly." (`:~178`), "Our team replies every day." (`:~289`).
- "Up to 27% commission on level 1." (`10-home.js:~41`), "Invite Code: xxx" (`30-rewards.js:~23`).
- Welcome notification body is English for CI members: "Welcome to the Choco Investment Returns app! You can earn daily income..." (`server.js:~8199`); in the French inbox it sits under the French "Bienvenue sur Choco" message.
- Check-in toast "Checked in! +FCFA 500" and exchange toast "Exchanged 200 P for FCFA 300" are English in CI (confirmed in `f10`).
- Ledger description "Daily check-in, day N" (`server.js:~4495/4534`).
- Screenshots: `SHOTS/sweep-ci-*`.

### P2-2 Server messages not translated for CI when the UI does not map them
Raw API (and any screen that shows `r.message` directly): lockout "Too many wrong attempts. Try again in 15 minutes." (`server.js` `lockedReply`), invalid-phone text on signup, "Could not create your account right now...", "Could not sign you in right now...", `/auth/password/change` messages ("Your current password is incorrect.", "Password changed."), `/bank/save` "Choose X or Y.", "Missing account id", "messageId required". The UI maps the lockout and change-password cases in the normal paths (they appear in French), so this only matters for unmapped paths and other clients.

### P2-3 Back button leaves the app from tab pages
- Repro: Home -> Shop -> Orders -> Team (tab bar), then phone Back.
- Expected: goes back step by step to Home.
- Actual: `uiGo` replaces history when both pages are tab-bar pages, so Back exits the app (about:blank) after Shop instead of returning to Home. Trail seen: `settings > profile > vip > team > orders > shop > (left the app)`.
- Suspected: `user-src/ui/00-core.js:129-131` (`sameTab` -> `replaceState`).

### P2-4 Wave payment pages (CI) look like another product
- Orange full-screen overlay unlike the Choco design, an "ENGLISH" language pill (there is no language switcher elsewhere), the validation hint shown in red before anything is typed, and the blue "Paiement Securise Protege" banner text is clipped at the bottom at 320/360/390 wide and in a 390x420 viewport.
- Suspected: Wave strings/markup `user-src/original_module.js:~4488` (`WV_T`).
- Screenshots: `SHOTS/flow-ci-wave-320x640.png`, `flow-ci-wave-360x640.png`, `flow-ci-wave-390x844.png`, `flow-ci-wave-390x420.png`, `flow-ci-wave-qr.png`, `flow-ci-wave-result.png`.

### P2-5 Admin top bar overflows at 390 px
- Repro: admin at 390 px, any tab. Document is 136 px wider than the screen; "Refresh" (x 388-465) and "Log out" (x 477-526) are off screen (also "Notify" is cut). Same for owner and staff.
- Expected: buttons wrap or move into a menu.
- Suspected: `admin-src/index.html` `.topbar-inner` (no wrap, many controls).
- Screenshot: `SHOTS/admin-owner-390-dashboard.png`, `admin-staff-390-users.png`.

### P2-6 Product card "Total Return" wraps in the middle of the number
UG 390 px shop card shows "UGX 5,400,00 / 0". Suspected: `user-src/ui/20-shop.js:20` figures row (needs `white-space:nowrap` or smaller font). Screenshot: `SHOTS/sweep-ug-390-shop.png`.

### P2-7 Reload on any page returns to Home
No URL routing: reload on Product, Order, Settings, etc. lands on Home and loses context (documented limitation, but confusing next to the Back-button behaviour in P2-3).

### P2-8 Bank page: a field can sit under the sticky Save button when the keyboard is open
At 390x380 the Account holder input (`#walHolder`) is at y 332-380 while the sticky CTA starts at y 298. Withdraw, Deposit and Change password were fine. Screenshot: `SHOTS/kbd-ug-withdraw.png` (reference).

### P2-9 Rejected withdrawal row loses the amount
In the member history a rejected withdrawal appears as amount 0 / status failed (the refund row is separate), so the member cannot see what they asked for. Suspected: ledger write on reject in `server.js` (withdraw reject path).

### P2-10 Team API returns unmasked phone numbers
`GET /team/members` returns full phone numbers; the app masks them client-side only. Anyone reading the response (or a modified client) sees full numbers of downline members. Suspected: `server.js` `/team/members`.

### P2-11 Double tap on "Exchange now" (points) can send two exchanges
- Repro: CI member with 640 points, Points page, double-click "Exchange now" (200 P). Run `f10`: two `/points/exchange` POSTs (both 200), balance +600 (two exchanges of 200 P -> FCFA 300 each). The UG run sent one. Each exchange is valid and the balance is correct, but the member spends 400 P when they tapped once.
- Expected: one request per tap (like the buy button).
- Suspected: `user-src/ui/50-more.js:~156-162` (`ptsDo`): `btn.disabled = true` is set only after `ptsSync()`, and a fresh `requestId` is made for every call, so the server cannot de-duplicate. Timing-dependent; re-verify after any fix.

---

## P3 - polish / accessibility

- Tap targets under 40 px (spec says 38 for back/bell): back and bell 38x38, chips 30 px tall, "Buy Now" 31 px, small buttons 34 px, `#depAmount` input 32 px, 17x17 icon buttons, avatar camera 20 px, "View All" 55x15, brand link 30 px, password eye button 18x18, "Forgot password?" 97x15 and "Back to log in" 72x14 links, form labels 15 px tall. Data: `scratchpad/qa/sweep-ug.json`, `sweep-ci.json`.
- Text under 9 px: counter units, salary subtitles, badge dot (8-8.8 px).
- Inputs without an accessible label: `depPhone`, `walPhone`, `walHolder`, `peName`, `lpOld`, `lpNew`, `lpNew2`; admin: `userSearch`, `depSearch`, `witSearch`, `txSearch`, `refSearch`, `cMinReward`, `cMaxReward`, `sMinDep`, `sMinWit`, `authHeroOp`, `authHeroBlur`, `ptOn`, `exOn`, `pinOn`, `mTitle`, `mId`, `aaUser`, `aaPass` (placeholder only).
- Change-password eye buttons (`button.eye`) have no accessible name.
- The Terms checkbox is a `span tabindex=0` with no keyboard handler (Space/Enter do nothing).
- Contrast: calendar day numbers 3.42:1, team "Code"/"Link" 3.97:1.
- Unknown route returns Express's HTML "Cannot GET /nope" instead of JSON.
- Default product placeholders: return is 30 x price over 150 days (owner's placeholder values; just flagging).
- Team share link format is `host/code=xxxx`; confirm the static host serves it.
- Chromium logs product-image 404s on every page (P1-4).

---

## Checks that passed (no bug found)

Server (real, parallel):
- 10 parallel buys with money for 5: exactly 5 succeeded, balance exact.
- 10 parallel redeems of a one-use gift code: 1 success; 10 parallel redeems by the same member: 1 success.
- 10 parallel check-ins: 1 success. 10 parallel withdrawals: 1 success, rest 429, debited once.
- 6 parallel admin force-credit: applied once. Reject / process / reject race: only the first reject won, refund correct.
- 3-level referral commission matched settings in both countries (L1 27%, L2 2%, L3 1%) and the upline's `team.commission` matched `/team/stats`.
- Reset-database refused without the phrase, with a wrong phrase, for members, for no token and for staff (`test-qa-reset.js`); data untouched.

Security:
- Staff token cannot reach any of 65 owner-only admin routes; member/garbage/no tokens cannot reach admin; a deactivated staff token returns 401.
- IDOR (another member's order, bank account) returns 404; mass-assignment of `walletBalance`/`points`/`vip` ignored; NoSQL/type-confusion on login and redeem refused; odd amounts refused on withdraw, deposit, exchange.
- CORS: foreign origin gets no allow header; HSTS, nosniff, X-Frame-Options DENY, no-referrer present; 413 on huge body; 400 on bad JSON.
- Profile name `<img onerror>` is stripped server-side (stored as an empty name) - no XSS.

Member UI (UG, 320/360/390/430, DPR 2-3): no horizontal overflow, no clipped/wide elements, no blurry images, no missing alt, no page JS errors. Sign-in lockout wording correct in EN and FR; session revoked shows the login screen and re-login works; logout clears the session and Back/Forward stay on the auth screen; buy double-tap sends one request; low-balance sheet sends nothing; PIN lockout message correct EN/FR; deposit validation toasts correct; check-in, gift code (wrong, empty, valid, reused), points exchange, notifications inbox and detail, change password (wrong old, too short, mismatch, success), profile validation all behave and are localized (apart from P2-1). Money is shown in full ("UGX 3,034,000", "FCFA 3,006,500"). Dates/times follow each country's zone (the same notification shows 13:16 in UG and 10:17 in CI for a clock at the same instant of the test run, i.e. each member's own time; CI formats as "24 dec. 2026").

Admin (owner and staff, 390 and 1280, ug/ci/all): every tab loaded with data, no JS errors, no failing API calls, no slow request (>300 ms) on the local server. Staff sees only dashboard, analytics, users, recharges, withdrawals, transactions, referrals and notifications; the owner-only tabs are hidden for staff.

Leak test (`test-qa-leak.js`): 200 navigations across 20 pages: DOM nodes +0, event listeners +0, document/window listeners +0, heap +0.6 MB, live intervals 3 -> 4 (one extra, not growing per navigation). No leak found.

Slow requests: none above 300 ms in the member or admin runs on the local server.

---

## How to re-run

```
cd choco
export NODE_PATH=$(npm root -g)
node test-qa-terms.js            # P1-1 (exits 1 while the bug exists)
node test-qa-reset.js            # reset-database refusals
node test-qa-leak.js ug          # 200-navigation leak check (also: ci)
node test-qa-admin-sweep.js out.json   # admin, every tab, 390/1280, owner+staff
node test-qa-ui-sweep.js ug out.json   # member pages x widths (about 3 min; also ci)
```
Shared helpers: `test-qa-lib.js` (server + static hosts + Chromium, route-proxy of the app's API origin, request/error logging, member seeding with a 3-level team), `test-qa-audit.js` (overflow, tap target, label, image sharpness, language and contrast audit).
