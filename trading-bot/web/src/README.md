# Pip Pilot website: source layout

React 18 + Vite + TypeScript, plain CSS, no router library (hash routes), no UI library.

```
src/
  main.tsx            starts the app: security guard, first downloads, error boundary, service worker
  App.tsx             the shell: header, visitor pages or the dashboard, footer, helpers (progress bar, banners, toasts, idle, live line)
  core/               no JSX of its own, no page knowledge
    api.ts            every server call (token, GET retry on 429/5xx, POSTs never repeated)
    query.ts          stale-while-revalidate cache: useQuery(key, fetcher, { staleMs, live, pollMs, scope })
    live.ts           the live stream (SSE over fetch), onLive(event), onReconnect()
    route.ts          hash routes, navigate(), scroll positions       nav.ts: scroll restore + swipe between tabs
    store.ts          createStore() helper, remember()               progress.ts: in-flight counter + network state
    security.ts       anti-copy deterrents                           idle.ts: 60 minute idle sign-out
    pwa.ts            service worker registration + update toast     toast.ts, testHooks.ts, theme.ts, i18n.ts, fmt.ts, util.tsx, types.ts
  pages/              one file per screen; each is a lazy chunk listed in pages/registry.ts
    Auth Home Bot Mt5 History Profile (= Account: plan, pairs, payments, preferences) Notifications Support Security
  features/           code that belongs to one area of the product (components, hooks, stores)
    dashboard/        tab shell, tab bar, shared context, page transitions   trading/  broker/  activate/ (payments)
    notifications/    support/    security/
  components/         UI building blocks with no product logic
    Icon Logo Charts Skeleton TopProgress OfflineBanner Toast ErrorBoundary Reveal LanguagePicker Footer ui
  styles/             plain CSS, imported in order by styles/index.ts (later files override earlier ones: do not reorder)
```

## Conventions
- **Dependencies point down**: pages -> features -> components -> core. `core` never imports from the others (the one exception: `core/` has no page code at all).
- **Pages are lazy.** Add a page in `pages/`, list it in `pages/registry.ts` (`loaders`), and give it a default export. Keep libraries that only one page needs (the QR code) behind a dynamic `import()`.
- **Server data goes through `useQuery`.** Pick a key (`'broker:overview'`), a `staleMs`, and `live: ['trade', ...]` for the events that should refresh it. Per-user answers are saved in localStorage and wiped on sign-out (`clearUserCache`); use `scope: 'public'` only for data that is the same for everybody. Never cache a secret.
- **Money and state changes are POSTs and are never retried automatically.** Only GETs are retried (`api.ts`).
- **No secrets in logs, URLs or errors.** The token lives only in localStorage `tb_token` and the `Authorization` header. The build removes `console` calls.
- **Text** shown to people goes through `t('English text {name}', { name })` (`useT`). Never pass user data into `t()`.
- **Touch targets are 44px, motion is transform/opacity only**, and the global reduced-motion rule in `styles/refine.css` turns animations off.
- Files stay under about 350 lines; split by responsibility, not by size alone.
- Test hooks: `window.__TB_TEST = { crash: 'bot', idleMs, warnMs }` (browser tests only; see `core/testHooks.ts`).

## Build
`VITE_API_BASE=https://api.example npm run build` (type check, bundle, **obfuscate our own chunks**, add the CSP meta tag, stamp the service worker version).
`NO_OBFUSCATE=1` switches the obfuscation off. Icons in `public/` were rendered from `public/favicon.svg` (192, 512, maskable, Apple touch).
Browser tests: see `e2e/` (run one at a time; they need `MOCK_METAAPI=1 node e2e/mock-server.cjs` and `npx vite preview --port 4174`).
