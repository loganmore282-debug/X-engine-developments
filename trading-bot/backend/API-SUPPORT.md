# Support chat and translation API

For the web agent and the admin agent. Everything here is implemented in `routes-support.js` (routes), `support.js` (chat rules), `i18n.js` (provider adapters, protection) and `i18n-service.js` (cache, overrides, budget). Tests: `test-support.js`, `test-i18n.js`, `test-i18n-routes.js`.

Conventions (same as the rest of the API)
- Every answer is JSON. Success: `{ "status": "success", ... }`. Failure: HTTP 4xx/5xx and `{ "status": "error", "message": "plain words for the user" }`.
- User routes need `Authorization: Bearer <session token>`. `/admin/...` routes need the admin bearer token (`POST /admin/login`); without it they answer 401.
- Dates are ISO strings (UTC) in JSON.
- **All message text is PLAIN TEXT.** Users and admins can type `<script>` or `<b>`; the API stores and returns it exactly as typed (control characters removed). Clients MUST escape it when drawing (React does by default: never use `dangerouslySetInnerHTML`, never `innerHTML` with it). Keep line breaks with CSS `white-space: pre-wrap`.

---------------------------------------------------------------------------------------------------------------------------------

## 1. Support chat

One conversation ("thread") per user. A closed thread re-opens when the user writes again.

### Message object (user and admin sides, and in live events)
```json
{ "id": "66f...", "from": "user" | "admin", "text": "plain text, 1..2000 characters", "at": "2026-12-28T10:00:00.000Z", "readAt": null }
```
`readAt` = when the OTHER side read it (a user's message: when the admin read it; an admin message: when the user read it). `null` = not yet.

### Thread object seen by the USER
```json
{ "id": "66f...", "status": "open" | "closed", "subject": "", "createdAt": "...", "lastMessageAt": "...", "lastFrom": "user" | "admin", "userUnread": 0 }
```
`userUnread` = admin messages the user has not read yet (use it for the badge on the Support tab). The user never sees admin counters.

### Thread object seen by the ADMIN
```json
{ "id": "66f...", "userId": "66e...", "status": "open", "subject": "", "createdAt": "...", "lastMessageAt": "...", "lastFrom": "user",
  "userUnread": 0, "adminUnread": 2, "closedAt": null }
```

### User routes (sign-in required, except help)

| Route | Request | Answer |
|---|---|---|
| `GET /support/thread` | optional `?before=<messageId>` | `{ status, thread: Thread \| null, messages: [Message], hasMore: boolean, help?: Help }` |
| `POST /support/message` | `{ "text": "...", "subject"?: "..." }` | `{ status, message: Message, thread: Thread, duplicate: boolean, reopened: boolean }` |
| `POST /support/read` | `{}` | `{ status, updated: number, thread: Thread \| null }` |
| `POST /support/typing` | `{}` | `{ status, sent: boolean }` |
| `GET /support/help` | none, **no sign-in needed** | `{ status, faq, troubleshooting, contact }` (see Help) |

- `GET /support/thread`: `thread` is `null` until the user writes the first message (then `messages` is `[]`). `messages` are the **last 50, oldest first** (draw them top to bottom). `hasMore: true` means older ones exist: call again with `?before=<id of the OLDEST message you have>` to get the previous 50 (same shape; `help` is only included when `before` is absent). A `before` id that is not a valid id gives 400. Ids of other users' messages can never expose anything: only the caller's own thread is ever read.
- `POST /support/message`
  - `text`: string, trimmed; 1 to 2000 characters (an emoji counts as 1). Control characters, direction overrides (U+202A-202E, U+2066-2069), zero-width spaces and broken surrogates are removed; `\n` is kept, runs of more than 3 blank lines are cut to 3. Empty / not a string / over 2000: **400** (`message` says why).
  - `subject` (optional, max 80): used only when this message creates the thread.
  - Same text as the user's PREVIOUS message within 3 seconds: ignored, answered **200** with `duplicate: true` and the first message (so a double tap is harmless). Nothing is stored or broadcast.
  - Limits: 20 messages per rolling minute and 300 per rolling 24 hours per user: **429** with a `Retry-After` header (seconds) and a plain message.
  - Banned/suspended user: **403**. Unknown user: 401.
  - `reopened: true` when this message re-opened a closed thread.
  - The server also pushes the message to the user's own live channel (their other tabs/devices) and to the admin: the tab that sent it will get it twice (HTTP answer + live event). **De-duplicate by `message.id`.**
- `POST /support/read`: marks every admin message in the user's thread as read (`readAt` set), `userUnread` becomes 0. `updated` = how many messages changed (0 = nothing to do). Call it when the support screen is open and visible.
- `POST /support/typing`: ephemeral "user is typing..." signal to the admin. Not stored. At most one per 2 seconds per user: a faster call answers 200 with `sent: false` (not an error). Call it from the input's change handler; the server throttles. 403 if banned.
- Not available: reading or writing another user's thread, passing a thread id. Any `userId` / `threadId` field in a user request is ignored.

### Help object
```json
{ "faq": [ { "q": "...", "a": "..." } ],
  "troubleshooting": [ { "title": "...", "steps": ["...", "..."] } ],
  "contact": { "telegram": "", "community": "", "email": "", "phone": "", "hours": "" } }
```
Texts come from the settings keys `supportFaq` and `supportTroubleshooting` (admin editable; while they are `null` the built-in English defaults are served) and `contact` from `supportTelegram`, `whatsappCommunity`, `supportEmail`, `supportPhone`, `supportHours`. The defaults cover: connecting MT5, wrong server name, investor vs trading password, "Login paused", bot not trading (news pause, engine off, demo only, market closed, plan ended, risk limits), payments (network, amount, txid), plan expiry, what the fee pays for, no profit guarantee. All texts are English: translate them on the client through the translation API (section 2) like any other interface text.

### Admin routes (admin token)

| Route | Request | Answer |
|---|---|---|
| `POST /admin/support/threads` | `{ status?: "open"\|"closed", q?: string, cursor?: string, limit?: 1..100 (default 30) }` | `{ status, threads: [Row], nextCursor: string \| null }` |
| `POST /admin/support/thread` | `{ id, before?: messageId }` | `{ status, thread: AdminThread, user: UserSummary, messages: [Message], hasMore }` |
| `POST /admin/support/reply` | `{ id, text }` | `{ status, message: Message, thread: AdminThread, delivered: boolean, notified: boolean }` |
| `POST /admin/support/read` | `{ id }` | `{ status, updated: number, thread: AdminThread }` |
| `POST /admin/support/close` | `{ id }` | `{ status, thread: AdminThread }` |
| `POST /admin/support/reopen` | `{ id }` | `{ status, thread: AdminThread }` |
| `POST /admin/support/typing` | `{ id }` | `{ status, sent: boolean }` |
| `POST /admin/support/canned/list` | `{}` | `{ status, canned: [{ id, title, text }] }` |
| `POST /admin/support/canned/save` | `{ id?, title, text }` | `{ status, canned: { id, title, text } }` |
| `POST /admin/support/canned/delete` | `{ id }` | `{ status }` |

`id` is the thread id (`AdminThread.id`, also in every Row). A bad id: 400; an unknown id: 404.

- `threads`: sorted **unread first (adminUnread > 0), then newest `lastMessageAt`**. `status` omitted = all. `q` = part of the user's name, or at least 4 digits of the phone (up to 40 characters). Paging: pass the previous answer's `nextCursor` as `cursor` (opaque; a made-up one gives 400); `nextCursor: null` = last page. **Row** = AdminThread fields plus:
  ```json
  { "name": "Alice Customer", "phone": "0704111001", "preview": "first 120 characters of the last message, one line",
    "subscribed": true, "subscriptionUntil": "..." | null }
  ```
  (`adminUnread` is the unread count to show. A deleted account shows `name: "(deleted account)"`.)
- `thread`: `UserSummary` = `{ id, name, phone, deleted, banned, createdAt, lastLoginAt, subscribed, subscriptionUntil, broker: null | { status, accountType: "demo"|"real"|null, login, server, error }, botRunning }`. No secrets. Paging back works like the user's (`before`, 50 per page, oldest first). Opening a thread does NOT mark it read: call `read` when the admin actually looks at it.
- `reply`: text rules as for users (1 to 2000). Answering marks the user's messages read and zeroes `adminUnread`. `delivered: true` = the user had a live connection open; `false` = they did not, and the server called `notifier.notify(userId, { type: "support", title: "New reply from support", body: <first 140 chars>, data: { threadId, messageId }, dedupeKey: "support:<messageId>" })` (`notified` tells whether that call was made without an error). **409** if the thread is closed ("Reopen it before replying").
- `close` / `reopen`: idempotent. Closing does not stop the user from writing; their next message re-opens it.
- `canned`: saved replies, stored in the settings key `supportCanned`. Six defaults are shipped (greeting, ask for details, investor password, payment check, bot not trading, closing). `save` without `id` creates one (id generated), with `id` edits it (404 if unknown). Title max 60, text max 2000, at most 50. Deleting every one leaves an empty list (it does not return to the defaults). Saving `null` into `supportCanned` through `/admin/settings/save` restores the defaults.
- **Audit log**: replies are logged as "Replied in support chat" with the thread id, user id and the number of characters; **the text is never logged**. Close, reopen and saved-reply changes are logged too.
- `POST /admin/stats` additionally returns `supportOpen` (threads with status open) and `supportUnread` (threads where `adminUnread > 0`, i.e. conversations waiting for an answer).

### Live events
Both use the existing live streams: users `GET /live`, admin `GET /admin/live` (Server-Sent Events). The SSE **event name is `support`**; the `data` JSON always has `kind`.

To the user (channel `user:<id>`, so all of that user's tabs):
```
event: support  data: { "kind":"message", "threadId":"..", "message": Message, "thread": UserThread }      admin replied (or the user's own message from another tab)
event: support  data: { "kind":"read",    "threadId":"..", "by":"admin"|"user", "at":"..", "thread": UserThread }
                      by "admin": the admin read the user's messages (show "seen").  by "user": the user read on another tab (clear the badge).
event: support  data: { "kind":"typing",  "threadId":"..", "from":"admin" }                                 show "support is typing..." for about 4 seconds
event: support  data: { "kind":"status",  "threadId":"..", "status":"open"|"closed", "thread": UserThread }
```
To the admin panel (channel `admin`, all admin tabs):
```
event: support  data: { "kind":"message", "threadId":"..", "userId":"..", "userName":"..", "message": Message, "thread": AdminThread }   userName only on user messages
event: support  data: { "kind":"read",    "threadId":"..", "userId":"..", "by":"user"|"admin", "at":"..", "thread": AdminThread }
event: support  data: { "kind":"typing",  "threadId": ".."|null, "userId":"..", "userName":"..", "from":"user" }   threadId null = the user has no thread yet
event: support  data: { "kind":"status",  "threadId":"..", "userId":"..", "status":"open"|"closed", "thread"?: AdminThread }  (thread missing when a user's message re-opened it)
```
Typing events are never stored and arrive at most once per 2 seconds per sender. If nobody has the live stream open, nothing is queued (the message itself is in the database and in the bell, see `delivered`).

---------------------------------------------------------------------------------------------------------------------------------

## 2. Translation API

The interface text is English. The site asks the server for translations of the strings it shows; the server translates them through a provider API once, remembers them (cache), and an admin can overwrite any string by hand (override). The client shows English for any string that is missing from the answer.

Order for every string: **admin override > cache > provider**. The provider is only called for strings that are safe to send (below) and only while the daily budget lasts.

### Public routes (no sign-in)

`GET /i18n/languages` ->
```json
{ "status": "success", "enabled": true, "defaultLang": "en",
  "languages": [ { "code": "en", "name": "English", "native": "English", "rtl": false },
                 { "code": "ar", "name": "Arabic", "native": "العربية", "rtl": true } ] }
```
`languages` is `[]` when translation is switched off (`enabled: false`). The list includes English first. `defaultLang` is the language the site should open in when the visitor has not chosen one (the stored choice should live in localStorage). The same object is in `GET /config` as `config.i18n`. For `rtl: true` set `dir="rtl"` on the page.

`POST /i18n/translate` `{ "lang": "sw", "strings": ["Hello {name}", "Press Start"] }` ->
```json
{ "status": "success", "lang": "sw", "translations": { "Hello {name}": "Habari {name}", "Press Start": "Bonyeza Anza" } }
```
- `lang`: an enabled language other than `en`; otherwise **400** ("That language is not available.").
- `strings`: array, at most **80** (else 400). Non-string and blank entries are ignored, duplicates are sent once. The key of each translation is the exact English string you sent.
- Strings **missing** from `translations` could not be translated (provider off/down, budget used up, protected/personal-looking, discarded because a placeholder was lost): show the English. Do not retry in a loop; try again on the next page load.
- Placeholders such as `{name}`, `{{name}}`, `%s`, `%d` and these terms are never translated and always survive: Pip Pilot (and the configured brand name), MT5, MT4, MetaTrader, MetaApi, MarzPay, TradingView, Telegram, WhatsApp, Exness, USDT, USDC, BTC, USD, UGX, TRC-20, BEP-20, TRC20, BEP20, and every enabled symbol name (XAUUSD, EURUSD ... US30, NAS100, BTCUSD ...). A string made only of such parts is returned unchanged for free.
- Strings that look like personal data are never sent to a provider and so come back missing: an e-mail address, a run of 7 or more digits (phone numbers and account numbers, separators ignored), or 32 or more letters/digits without a break. **Do not put personal data in strings you ask to translate.** Use placeholders and fill them on the client.
- Strings over **600** characters are never sent to a provider; strings over 3000 are ignored. An admin override for a long string (for example the risk warning) IS served, if the client sends that exact string.
- Limits: **60 requests per 10 minutes per IP address** (429 `Too many translation requests...`, standard `RateLimit-*` headers). Batch your strings (up to 80 per request) and cache the answers on the client (localStorage keyed by language + text).
- Daily budget (setting `i18nDailyCharBudget`, default 200000 characters per UTC day for all visitors together, counted only for characters actually sent to a provider): when it is used up the answer is still 200 with only override/cache strings, and the header **`X-Translate-Budget: exhausted`** is present on any answer where at least one string was held back for that reason.
- A string that a provider answered badly (lost a placeholder or brand term, invented a placeholder, empty) is discarded, logged on the server, not cached, and not tried again for an hour. After a provider failure the provider is left alone for 30 seconds.

### Admin routes (admin token). All are audit-logged where they change something (without the texts or keys).

| Route | Request | Answer |
|---|---|---|
| `POST /admin/i18n/catalog` | `{}` | `{ status, languages: [{code,name,native,rtl}] (every selectable language), enabledCodes: [code], providers: ["google","deepl","libretranslate"], defaults: { languages: [code] } }` |
| `POST /admin/i18n/test` | `{ lang, text }` | `{ status, result }` where `result` is `{ ok: true, provider, lang, source, text, ms }` or `{ ok: false, message, provider?, code? }` |
| `POST /admin/i18n/overrides/list` | `{ lang?, q?, cursor?, limit? (1..200, default 50) }` | `{ status, total, overrides: [{ id, lang, source, text, updatedAt }], nextCursor: string \| null }` |
| `POST /admin/i18n/overrides/save` | `{ lang, source, text }` | `{ status, override: { id, lang, source, text, updatedAt } }` |
| `POST /admin/i18n/overrides/delete` | `{ lang, source }` | `{ status }` (404 if none) |
| `POST /admin/i18n/cache/stats` | `{}` | `{ status, total, byLang: { sw: 12, fr: 9, ... } }` |
| `POST /admin/i18n/cache/clear` | `{ lang? }` | `{ status, deleted }` (no `lang` = all languages; overrides are never touched) |
| `POST /admin/i18n/usage` | `{}` | `{ status, usage: { date, charsUsed, budget, remaining, exhausted, provider, configured, cached: { sw: n }, overrides: { sw: n } } }` |

- `test` calls the provider for real (it ignores the on/off switch, does not use the cache and does not count against the daily budget). The answer is always HTTP 200: read `result.ok`. `result.message` is the provider's own error in plain words (the key is never in it). `code` can be `auth` (key refused), `rate_limited`, `server_error`, `timeout`, `network`, `rejected`, `bad_response`, `not_configured`, `discarded` (the provider answered but lost a placeholder or protected term, so the real site would show English).
- `overrides/save`: `lang` must be an offered language (not `en`); `source` is the exact English string (max 3000); `text` max 6000. The translation **must keep every placeholder** of the source exactly (`{name}` ...) or it is refused with 400. Saving the same `lang`+`source` again updates it. Use this for the risk warning and other legal text: always send the exact English text the site shows.
- `overrides/list`: `q` searches the English and the translated text.

### Settings (through `POST /admin/settings/save`, read with `POST /admin/settings/get`)

| Key | Type / default | Notes |
|---|---|---|
| `i18nEnabled` | boolean, `false` | Off: no languages offered, translate answers 400. |
| `i18nProvider` | `"google"` (default) \| `"deepl"` \| `"libretranslate"` | other values: 400 |
| `i18nApiKey` | string, **secret** | Never returned: get shows only `i18nApiKeySet: true/false`. A blank/missing value keeps the saved key; remove it with `{ "clear": ["i18nApiKey"] }`. 8..400 characters, no spaces. |
| `i18nApiUrl` | string, `""` | LibreTranslate: the server address, required (for example `https://translate.example.com`, or `http://localhost:5000` for a server on the same machine); the key is optional there. DeepL: only `https://api-free.deepl.com` or `https://api.deepl.com` are honoured (empty = chosen from the key: a key ending in `:fx` is a free-plan key). Google ignores it. Must be http(s), no embedded password, not 169.254.x.x. |
| `i18nDefaultLang` | `"en"` | Must be one of the offered languages (400 otherwise). |
| `i18nLanguages` | array of codes, `["en","sw","fr","ar","pt","es","hi","lg"]` | Codes from `/admin/i18n/catalog` only (30 languages); `en` is always first. |
| `i18nDailyCharBudget` | integer, `200000` | 0 to 50,000,000 characters per UTC day. 0 = never call the provider. |
| `supportFaq` | `[{q,a}]` or `null` | `null` = built-in defaults; `[]` = empty on purpose. q max 200, a max 2000, at most 50. |
| `supportTroubleshooting` | `[{title, steps:[...]}]` or `null` | title max 120, 1..15 steps of max 600, at most 30 guides. |
| `supportCanned` | `[{id,title,text}]` or `null` | Normally edited through the `canned/*` routes. |
| `supportPhone`, `supportWhatsapp`, `supportEmail`, `supportHours` | strings (existing) | The `contact` block of the help page. |

A provider counts as set up when: google/deepl have a key; libretranslate has an address.

---------------------------------------------------------------------------------------------------------------------------------

## 3. Collections and indexes

| Collection | Fields | Indexes |
|---|---|---|
| `supportThreads` | `userId` (string), `status`, `createdAt`, `lastMessageAt`, `lastFrom`, `userUnread`, `adminUnread`, `subject?`, `lastPreview`, `sortKey`, `closedAt?` | unique `{userId:1}` (one thread per user); `{sortKey:-1,_id:-1}`; `{status:1,sortKey:-1,_id:-1}`; `{adminUnread:1}` |
| `supportMessages` | `threadId` (string), `userId`, `from`, `text`, `at`, `readAt` | `{threadId:1,_id:-1}`; `{threadId:1,from:1,readAt:1}`; `{userId:1,from:1,at:-1}`; TTL `{at:1}` 2 years |
| `translations` | `lang`, `hash` (sha1 of the English source), `source`, `text`, `provider`, `createdAt` | unique `{lang:1,hash:1}` |
| `translationOverrides` | `lang`, `hash`, `source`, `text`, `updatedAt` | unique `{lang:1,hash:1}`; `{updatedAt:-1}` |
| `translationUsage` | `_id` = UTC date `YYYY-MM-DD`, `chars`, `calls`, `date`, `updatedAt` | TTL `{updatedAt:1}` 90 days |

`sortKey` = `lastMessageAt` in milliseconds, plus 1e13 while `adminUnread > 0` (one sortable number for "unread first, then newest"). Indexes are created at start-up from `db.js`.

---------------------------------------------------------------------------------------------------------------------------------

## 4. What is NOT verified live

- **The three provider adapters were written from the providers' public documentation and tested only against a pretend HTTP server** (`i18n-fake.testlib.js`). Never run against Google Cloud Translation, DeepL or a real LibreTranslate. First real check: admin Settings, save a key, press Test (`POST /admin/i18n/test`), try `sw`, `ar` and `lg`.
  - Google: v2 `POST https://translation.googleapis.com/language/translate/v2?key=...` with JSON `{ q: [...], target, source: "en", format: "html" }`; answers read from `data.translations[].translatedText` (HTML entities are decoded by us).
  - DeepL: `POST <api-free|api>.deepl.com/v2/translate`, header `Authorization: DeepL-Auth-Key ...`, JSON `{ text: [...], source_lang: "EN", target_lang: "SW" }`. **DeepL may not support every offered language** (for example Luganda and probably Swahili/Hindi depending on the plan and date): an unsupported target comes back as a provider error and the strings stay English.
  - LibreTranslate: `POST <url>/translate`, JSON `{ q: [...], source: "en", target, format: "text", api_key }`. Its language models differ in quality; `lg` is usually missing.
  - Brand/placeholder protection with numbered markers `[[1]]` (DeepL, LibreTranslate) and `<span translate="no">` (Google, html format) has only been tested against our own pretend provider, which obeys it. A real engine may mangle a marker; then the translation is thrown away (English shown) and the admin Test says `discarded`. Watch the server log for `[i18n] translation to xx discarded`.
  - Machine translation quality, especially for Luganda and Swahili finance words, is unchecked. Have a native speaker review the pages that matter and use overrides for legal text.
- Real-time delivery was tested with real Server-Sent-Events connections against the real server code and the in-memory database, not across nginx. `X-Accel-Buffering: no` is set by the existing live module.
- The bell (`notifier.notify(..., { type: "support" })`): the notification module's list of allowed types must include `"support"`, otherwise it answers `null` and the user gets no bell entry (the live event still arrives). This API calls it defensively and does not fail when it returns null or throws.
- The real MongoDB: only the in-memory fake was used. Indexes are in `db.js` and checked against a recording stub only.
- Not done: removing a user's chat when the admin deletes the account (the thread stays, shown as "(deleted account)"); attachments or images in the chat (text only); a per-thread "assigned to" owner; translation of the chat messages themselves (users and admins write in any language; only the interface and the help texts are translated).
