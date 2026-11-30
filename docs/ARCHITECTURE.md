# Architecture

Read first: `BRIEF.md` (site facts), `PRODUCT.md` (screens, progress rules, user stories), `UX.md` (tokens, focus model,
layouts), `PLATFORM.md` (webOS research). This file is the contract between the work packages.

## 1. Shape

```
┌──────────── LG TV (webOS 4.x+) ────────────────────────────────────────────────────────────┐
│  Web app  (Chromium 53+, Preact)            JS service (Node 8+)                           │
│  app/src  ── Luna call (JSON) ──────────▶   service/src                                     │
│   screens, focus, player, tracker            jut.su HTTP client (cookies, UA, Referer,     │
│   localStorage: session, settings            windows-1251), parsers, progress calls,        │
│   <video src=signed mp4 URL>                 optional 127.0.0.1 stream proxy                │
└─────────────┬────────────────────────────────────────┬──────────────────────────────────────┘
              │ video (https, signed for page UA)       │ pages + ajax (https)
              ▼                                        ▼
        *.yandexwebcache.org                         jut.su
```

- **The service is the site engine and is stateless.** The app keeps the cookie jar (`Session`) in `localStorage`
  and sends it with every call; every reply returns the updated jar. Nothing persists in the service, so service
  restarts, the jail and its file system do not matter. Only an in-memory cache (anime pages 5 min, filters 1 h) and
  the 1 req/s throttle live in the service process.
- **The app is UI + playback + the progress tracker.** It never talks to jut.su directly (no CORS, no forbidden
  headers, no cookie games in the web engine).
- **Desktop dev mode**: `npm run dev` serves the app at http://localhost:5173 and runs the same service handlers
  behind `POST /api/<method>`; the app's bridge picks HTTP when `window.PalmServiceBridge` is absent. Everything but
  the remote keys, voice and the TV's media pipeline can be built and screenshotted in a desktop browser at
  1920×1080.

## 2. Runtime targets and code rules

| part | engine on webOS 4.x | esbuild target | notes |
| --- | --- | --- | --- |
| app | Chromium 53 | `chrome53`, iife, minified | no CSS grid/`gap`/`aspect-ratio`; flexbox only |
| service | Node 0.12 (LG docs for 4.x; read the real one with `node -v` on the TV) | esbuild → Babel preset-env `node 0.12` + core-js, cjs, ES5 output | `webos-service` is external (provided by the TV); no `Buffer.from`, no `URL` class |

- esbuild lowers **syntax** (async/await → generators, `?.`, `??`, spread); it does not polyfill **built-ins** or
  **RegExp features**. ESLint (`eslint-plugin-es-x`, restrict-to-es2016 minus lowered syntax) and `tsc` (`lib:
  ES2016`) ban them: no `Object.entries/values/fromEntries`, `padStart`, `Array#flat`, `matchAll`, `replaceAll`,
  `Promise#finally`, `allSettled`, `AbortController`; no named groups, lookbehind, `s` flag, `\p{…}`. Write
  `[\s\S]*?` instead of `.*?` with `s`. Helpers for the common needs live in `shared/util.ts`.
- TypeScript strict everywhere; shared JSON types in `shared/types.ts`, method table in `shared/api.ts`.
- No runtime dependencies besides `preact` and `qrcode-generator` (MIT, ES5; draws the sign-in QR) in the app. The service uses only Node built-ins (`https`, `http`, `zlib`,
  `url`, `querystring`, `crypto`) + `webos-service` on the TV.

## 3. Repository layout and ownership (work packages)

```
shared/                 types.ts, api.ts, util.ts                              (integrator)
service/src/
  net/http.ts           request(): https/http, redirects, gzip, timeouts       WP-S
  net/cookies.ts        Set-Cookie parsing, jar ↔ Session, domain/path match   WP-S
  net/cp1251.ts         windows-1251 decode/encode (form bodies!)              WP-S
  net/throttle.ts       ≥1 s between jut.su requests, retries w/ backoff       WP-S
  net/proxy.ts          127.0.0.1 stream proxy (Range passthrough, UA)         WP-S
  pair.ts, pair-page.ts phone sign-in: LAN page server, one-time codes, the     WP-Q
                        phone page (§7)
  site/regex.ts         every jut.su regex/constant (port of site.py)          WP-P
  site/parse-*.ts       pure parsers: home, anime (+hub), episode, catalog,    WP-P
                        filters, login result
  site/progress.ts      pure builders of the progress queries                  WP-P
  jutsu.ts              JutsuClient: session + throttle + get/post + hashes     WP-S
  handlers.ts           one function per method of shared/api.ts                WP-S
  index.ts              webos-service registration (Luna)                       WP-S
  devserver.ts          desktop dev HTTP bridge (+ static files)                WP-S
app/src/
  main.tsx, app.tsx     bootstrap, router (screen stack), error boundary        WP-U
  platform/*.ts         bridge (Luna | HTTP), keys, pointer, storage, voice     WP-U
  focus/*.ts            spatial navigation engine                               WP-U
  ui/*.tsx              Button, Row, Grid, PosterCard, EpisodeCard, Keyboard,   WP-U
                        Toast, Spinner, Dialog, Icon
  styles/*.css          tokens + components (from UX.md)                        WP-U
  i18n/ru.ts            all UI strings (UX.md microcopy table)                  WP-U
  screens/Login.tsx, Settings.tsx                                               WP-U
  screens/Home.tsx, Search.tsx, Catalog.tsx, Anime.tsx                          WP-B
  player/*.tsx|ts       Player screen, OSD, tracker (pure), skip, autoplay      WP-V
scripts/build.mjs, package.mjs, dev.mjs, icons                                  integrator / WP-S (dev.mjs)
tests/service/**, tests/app/**, tests/fixtures/**                               each WP its own
```

A package edits only its own files; anything in `shared/` goes through the integrator (ask in the final report).

## 4. Service ↔ app protocol

- Luna: `luna://com.github.kleinpimmel.jutsu.service/<method>`, params = `Params<M>` JSON. The service answers
  `{returnValue: true, ok: true, data, session?}` or `{returnValue: true, ok: false, code, message, session?}`
  (`returnValue: true` even for site errors, so the app gets one shape; `returnValue: false` only for bus errors).
- Dev: `POST /api/<method>` with the same JSON; same reply without `returnValue`.
- App side: `platform/bridge.ts` exposes `call<M>(method, params): Promise<Result<M>>`; it injects `session` and
  `ua`, saves the returned session, and rejects with `ServiceError {code, message}`. A `login_required` error clears
  nothing by itself; the UI decides (re-login with stored credentials with the stored credentials, else the sign-in screen).

## 5. Video (the signed URL problem) — proven facts and the plan

Proven 2026-11-30 from a server: `hash2` binds the URL to the User-Agent that fetched the episode page; the video host
answers 403 to any other UA (including other Chrome UAs, GStreamer, curl). The `http://` form of the URL also works.

Plan, in order, decided on the real TV (spike S-V in `docs/SPIKES.md`):

1. **Direct** — the app passes `navigator.userAgent` as `ua` to `episode`; the service fetches the page with it;
   `<video src>` gets the URL. Works iff the webOS media pipeline sends the web engine's UA.
2. **Direct with the pipeline's UA** — if the media pipeline sends its own fixed UA (spike: log the UA a
   `<video>` sends to a test server), the app passes that UA instead.
3. **Proxy** — `proxyUrl` returns `http://127.0.0.1:<port>/v/<token>`; the service streams the upstream with the page
   UA, passing `Range` and the status/length headers through. Needs the service kept alive during playback (the
   player holds a subscribed `keepAlive` call).

The player tries the configured strategy and falls back to the next one on a media error before the first frame.
Settings → «Режим видео» (Авто / Напрямую / Через прокси) exists for support cases.

## 6. Progress tracker (app/src/player/tracker.ts, pure, unit-tested)

Exactly PRODUCT.md §5. Inputs: `tick(positionS, durationS, playing)`, `seeked`, `ended`, `leave`. Outputs: commands
`{type: "save", positionS, endMarked}` / `{type: "end"}` / `{type: "skipIntro", toS}` / `{type: "next"}` that the
player executes through the bridge. Rules:

- save every 37 s of *playback time* (not wall time) while playing, and once on pause > 5 s, on leaving, on app
  hide (`visibilitychange` / webOS `webOSRelaunch`); never for P ≤ 10 s;
- the service decides the endpoint: `previously_viewed.php` + `mark_as_viewed=yes` when P ≥ 74 s and no end mark,
  else `previously_viewed_time.php`; with `endMarked` → `mark_as_restart=yes`, `mark_as_viewed=no`;
- the end (first of): P ≥ outro start; P ≥ D − clamp(3 % D, 10, 90); `ended`. One end mark per play;
- autoplay: after the end, next episode exists and autoplay on → 10 s countdown overlay; after 3 autoplayed episodes
  without any key press, «Вы ещё смотрите?» pauses (OLED + sleep protection);
- never `dontshow`; never `anime_next_action` at all in v1.

## 7. Session, credentials, settings (app/src/platform/storage.ts)

`localStorage` keys: `jutsu.session` (cookie jar + login name), `jutsu.cred` (login + password, always stored after a
successful sign-in; used for a silent re-login on `login_required`), `jutsu.settings`
(`autoplay`, `skipOpening`, `skipEnding`, `quality`, `videoMode`), `jutsu.cache.home` (last home for an instant
first paint). Sign out removes all `jutsu.*` keys and bumps a session generation counter: service replies that were already
in flight (they started before the sign-out) never write their session back. A failed `login` reply never stores a session.
Bridge timeouts: 30 s, `progress` / `markEnded` 90 s (the service may retry the site for ~63 s). Nothing leaves the TV except requests to jut.su and the video host.

**Phone sign-in (`service/src/pair.ts`).** Methods `pairStart`, `pairPoll`, `pairResult`, `pairStop` (shared/api.ts). The
credentials travel **phone → TV over the home LAN in plain HTTP** (`http://<TV address>:47800/p/<code>`, port 47800 or a
random one when busy), never via any server of ours or anyone else's:

- the page server is the JS service's own `http` server on `0.0.0.0`; it starts on `pairStart` and closes when the sign-in
  screen leaves (`pairStop`; unclaimed codes die at once, an attempt in flight keeps it for ≤ 60 s so the phone can read the
  result) or 5 minutes after the last code expired;
- a code is 8 random characters (`crypto.randomBytes`, 31-letter alphabet without `I L O 0 1`), valid 5 minutes, **single use**;
  more than 10 unknown codes a minute from one address → 429 for a minute; bodies over 4 KB are refused;
- login and password live **in memory only**, from the POST until `pairPoll` hands them to the app exactly once (then wiped);
  they and the code are never logged; everything echoed into HTML is escaped; replies carry `no-store`, `no-referrer`
  and a CSP;
- the app then signs in through the normal `login` method (the credentials reach jut.su over https, as always) and reports the
  verdict with `pairResult`; a failure opens a fresh code for the phone's retry. The app keeps a `keepAlive` subscription while
  the QR is on screen, so the service is not reaped.

The exposure is the usual one of a LAN page without TLS: someone on the same Wi‑Fi who learns the code in the 5 minutes
before the owner scans it could submit _their own_ credentials (the TV would sign in as them); they cannot read anything
back. The dev server runs the same pairing (the page server binds `0.0.0.0` too, so a real phone on the LAN can test it).

## 8. Voice input

PLATFORM.md §1: webOS has no voice API for apps; the system puts dictated text into the **focused native text
input** (the mic key of the system virtual keyboard / the Magic Remote). So voice = a real `<input>` element:
the Search screen's mic button focuses a real `<input type="search">` (the system keyboard opens with its mic key; the
screen shows «Нажмите кнопку микрофона на пульте и скажите название»), `input`/`change` events feed the query (debounced
search). `platform/voice.ts`: `voice.available()` (true on webOS), `voice.start(inputEl, onText, onState)`,
`voice.stop()`. The own on-screen keyboard stays the default for typing (it never opens the system keyboard).
Verified on the TV in spike S-VOICE (docs/SPIKES.md).

## 9. Errors (UI mapping)

`login_required` → re-login or sign-in screen; `auth_failed` → «Неверный логин или пароль»; `gated` → «Эта серия
доступна только с Jutsu+»; `network` → «Нет связи с jut.su» + «Повторить»; `cloudflare` → «jut.su просит проверку
браузера, попробуйте позже»; `parse` → «Сайт изменился, обновите приложение» + link to the repo; `not_found` →
«Не найдено».

## 10. Tests and CI

- `npm test` (vitest): service parsers against trimmed fixtures in `tests/fixtures/site/` (no personal data: the
  logged-in fixtures are reduced to the markup the parsers need, with invented titles where a page was personal);
  cookie jar, cp1251, http client against a local test server, proxy Range passthrough; app: focus engine, tracker,
  keyboard layout, bridge (jsdom).
- `npm run lint` = ESLint + `tsc --noEmit`; `npm run format:check`.
- `npm run package` → `dist/<app id>_<version>_all.ipk` + `dist/manifest.json` (Homebrew Channel manifest with the
  sha256). CI runs lint, tests, package, and the webOS compat check; a tag `v*` publishes a GitHub release with the
  .ipk and the manifest.
