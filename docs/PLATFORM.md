# jutsu-webos — platform research (webOS 4.x+)

Researched 2026-11-30 for the reference TV LG OLED65E8 (webOS 4.4.3, rooted, Homebrew Channel). Every claim carries a
source. `[UNVERIFIED]` = no source found, or the source is third-party / for another webOS version. `[LOCAL]` = I ran it
on this Mac. Nothing here was tested on the TV itself.

Source shorthand used below:
- LG = https://webostv.developer.lge.com/ ; LGF = https://forum.webostv.developer.lge.com/
- HBC = https://github.com/webosbrew/webos-homebrew-channel (cloned and read at `main`, version 0.8.0)
- APPS = https://github.com/webosbrew/apps-repo ; TOOLBOX = https://github.com/webosbrew/dev-toolbox-cli
- YT = https://github.com/webosbrew/youtube-webos ; JF = https://github.com/jellyfin/jellyfin-webos
- ATLAS = https://github.com/ohmybahgosh/WEBOS-LUNA-SEND-ATLAS (third-party catalogue of luna methods, not LG-official)

## Recommendations

1. **Voice input: use a plain focused `<input>` and let the system do the work.** LG staff say the mic button on the
   virtual keyboard or the Magic Remote sends the recognised text to the active text field, "no additional implementation
   is required" (LGF `/t/voice-search-button/27940`, `/t/how-to-access-microphone-input-and-voice-recognition-on-webos-tv/28117`,
   2026 answers, written for recent webOS). LG also states "no APIs are provided for system-level voice control"
   (LGF `/t/listen-subscribe-to-os-level-voice-assistant-inside-hosted-web-application/4812`). Do not build on
   `voiceconductor` interactors: I found no public docs, only a third-party capture from webOS 7. Whether webOS 4.4
   does this for an `<input>` is `[UNVERIFIED]`: it is the first thing to test on the TV (Section 1.5). Fallback: an
   own on-screen Russian keyboard (always shipped) so the app works even if the mic path does not.
2. **Build targets.** Web app: Chromium 53 on webOS 4.x (LG "Web API and Web Engine"). Transpile to `chrome53` with esbuild
   (lowers async/await, object spread, optional catch, class fields `[LOCAL]`), but esbuild does NOT polyfill
   (`Object.entries`, `padStart`, `Promise.finally`) and leaves unsupported regex syntax as a runtime `new RegExp(...)`
   `[LOCAL]`: lint regexes by hand. Service: Node **0.12.2** on webOS 4.x (LG "JavaScript Service Basics"): no
   `const/let/arrow/class` at all; esbuild refuses to target it (`Transforming const ... "node0.12" is not supported`
   `[LOCAL]`), so write the service in plain ES5 or use Babel as HBC does (`webpack target: 'node0.10'` + babel).
3. **Keep the service tiny and do all jut.su HTTP in it with one fixed User-Agent**, then serve the video to the app's
   `<video>` through a loopback HTTP proxy with Range support. Reason: the signed video URL is bound to the UA that
   fetched the page (BRIEF) and nobody documents the UA of webOS's media pipeline (Section 5). A proxy makes the
   pipeline's UA irrelevant. Loopback `<video>` playback from a JS service is `[UNVERIFIED]` on 4.4: test it first
   (Section 3.5). Node 0.12 has an old CA store: bundle a Mozilla CA PEM and pass `ca` (HBC does exactly this, Section 4).
4. **Distribution.** Package with `@webos-tools/cli` 3.2.6 (`ares-package`, pure JS, needs Node >= 20, runs on
   ubuntu-latest without the LG SDK). Release `.ipk` + `*.manifest.json` as GitHub release assets (copy the YT
   workflow), generate the manifest with `webosbrew-toolbox-gen-manifest` or a 30-line script, submit one YAML file to
   `webosbrew/apps-repo/packages/`. Package id must be `com.github.kleinpimmel.jutsu` style (>= 3 segments, own GitHub
   namespace) per APPS `AGENTS.md`. Content rules of the repo (piracy) are a review risk for a jut.su client: be explicit
   that it only plays what the user's own account is entitled to.
5. **Install/debug on the rooted TV over SSH** with `luna-send-pub ... appInstallService/dev/install` and
   `ares-inspect -a <id>` (inspector forwarded from TV port 9998). Logs: `/var/log/messages` (pmlogd) or `journalctl`.
6. **Input:** Back = keyCode 461 with `"disableBackHistoryAPI": true`; at the root screen on 4.x
   `webOS.platformBack()` launches the Home launcher (LG), there is no exit popup before webOS 6.0.

## 1. Voice input

### 1.1 What the platform documents
- LG forum, LG staff (narae0.kim), Mar 2026: "webOS TV supports voice input by default. Pressing the voice button on the
  Virtual Keyboard or Magic Remote sends the spoken text to the active text input, so no additional implementation is needed."
  https://forum.webostv.developer.lge.com/t/how-to-access-microphone-input-and-voice-recognition-on-webos-tv/28117
  Same statement in https://forum.webostv.developer.lge.com/t/voice-search-button/27940 . Neither names a webOS version;
  the first thread is about a 2024 TV. Applicability to webOS 4.4: `[UNVERIFIED]`.
- Another user in the same thread: on webOS TV 2024 an app cannot read the remote's microphone, it only gets the
  transcribed text, not audio. Whether the Web Speech API works was not confirmed there.
- LG staff, Dec 2023: "Currently, no APIs are provided for system-level voice control." (question was about OS assistant
  deep intents for a hosted app; the OSE `com.webos.service.ai.voice` returns "service not found" on TV)
  https://forum.webostv.developer.lge.com/t/listen-subscribe-to-os-level-voice-assistant-inside-hosted-web-application/4812
- `com.webos.service.ai.voice` is webOS OSE (API level 11+), not TV: https://www.webosose.org/docs/reference/ls2-api/com-webos-service-ai-voice/
  and ATLAS `docs/services/com.webos.service.ai.voice.md`.

### 1.2 `voiceconductor` (interactor/register, setContext, ...)
- ATLAS lists `com.webos.service.voiceconductor` with 32 methods, including `interactor/register`, `interactor/setContext`,
  `interactor/reportActionResult`, `getContext`, `getVoiceUiEvents`, `recognizeIntentByText`, `recordVoice`,
  `stopRecordingVoice` (public ACG), others private. All "seen on webOS TV 7.0 (W22O)"; `interactor/register` has params
  `type` (String) and `subscribe` (Boolean) "observed in live LS2 bus traffic" (webOS 22). Everything else: "parameters
  are not publicly documented".
  https://raw.githubusercontent.com/ohmybahgosh/WEBOS-LUNA-SEND-ATLAS/main/docs/services/com.webos.service.voiceconductor.md
- Intents `UseIME / SelectItem / Search / Scroll`, `setContext`/`performAction` payloads, a manifest flag such as
  `supportsVoice`/`voiceControl`, and whether dev-mode/homebrew apps may register: **no source found** `[UNVERIFIED]`.
  I searched LG docs, forum, GitHub code search ("voiceconductor", "inAppVoiceIntent"). The only intent vocabulary I found
  is `PlayContent` / `SearchContent` in the launch parameters of partner apps (1.4).
- Whether `voiceconductor` exists on webOS 4.4 is `[UNVERIFIED]` (ATLAS only has webOS 7 captures for it).
- Raw audio on rooted TVs: third-party projects read the remote mic through private services:
  `voiceconductor/recordVoice {subscribe:true, socketType:"socket"}` (returns an AF_UNIX socket path, mono s16le 16 kHz;
  error 300 on some TVs) and fallback `com.webos.service.voiceinput/getDevices` + `startStreaming {deviceId,
  deviceType:"remote", keyType:"thinQtv", subscribe:true}`.
  Sources: https://github.com/RF1705/youtube-webos-cobalt-adfree/blob/main/docs/webos-microphone.md (docs/webos-microphone.md),
  https://github.com/lasharor/cleanyourtv-WebOS/blob/main/docs/voice.md (docs/voice.md; webOS 25 board).
  ATLAS records `voiceinput/getDevices` and `startStreaming` (ACG private+all) from `ls-monitor` on an OLED55B9PUA,
  **webOS 4.5 (4.10.2-31)**, parameters not read. So on 4.x the private audio route exists as a service, but needs
  root/private-bus access and an own speech recogniser (80 MB ONNX models in cleanyourtv): rejected for v1.
  Also: cleanyourtv pauses LG's `voiceconductor` process so LG's own voice screen does not open on the same button
  (same doc): this tells that on the TV the mic button is owned by LG's UI, not by the foreground app.

### 1.3 Virtual keyboard
- `webOS.keyboard.isShowing()` exists in webOSTV.js, "undefined on older webOS TV versions that don't support it".
  https://webostv.developer.lge.com/develop/references/webostvjs-webos
- Mic key on the on-screen keyboard of webOS 4.x and whether dictated text lands in a focused `<input>`: LG staff say
  yes (1.1), for 4.4 `[UNVERIFIED]`. Language: the voice language follows the TV's language setting / supported voice
  languages (`getSupportedLanguages` exists, ATLAS); Russian dictation on a 2018 TV `[UNVERIFIED]`.

### 1.4 System voice search launching the app
- Partner apps declare these `appinfo.json` keys (YT `assets/appinfo.json`):
  ```json
  "deeplinkingParams": "{\"contentTarget\":\"v=$CONTENTID\"}",
  "inAppSearchParams": "{\"target\":\"q=$SEARCH_KEYWORD\"}",
  "inAppVoiceIntent": "{\"target\":{\"intent\":\"$INTENT\",\"intentParam\":\"$INTENT_PARAM\",\"languageCode\":\"$LANG_CODE\"}}",
  "supportQueryRouting": "{\"amazonAlexa\":true,\"googleAssistant\":true}",
  "handlesRelaunch": true
  ```
  https://github.com/webosbrew/youtube-webos/blob/main/assets/appinfo.json . They are NOT in LG's appinfo.json reference
  (https://webostv.developer.lge.com/develop/references/appinfo-json documents only a subset, e.g. `disableBackHistoryAPI`,
  `handlesRelaunch`, `resolution`, `bgImage`). ATLAS lists `inAppVoiceIntent`/`inAppSearchParams` among appinfo fields.
- Launch params arrive in `window.launchParams` (JSON string, cold start) or the `webOSRelaunch` event (YT `src/utils.js`):
  ```js
  var p = window.launchParams ? JSON.parse(window.launchParams) : {};
  var t = p.target || p.contentTarget;        // string "q=..." or object {intent,intentParam,languageCode}
  // observed intents: "PlayContent", "SearchContent"; intentParam = the spoken phrase
  document.addEventListener('webOSRelaunch', function (e) { /* e.detail = same shape; needs handlesRelaunch:true */ });
  ```
  YT notes that launches with `contentTarget` "do not respect handlesRelaunch", so it adds its own `target` key via
  `inAppSearchParams`. Whether LG routes global voice search to a third-party id (not `youtube.leanback.v4`) is
  `[UNVERIFIED]`; YT replaces the stock YouTube app id, so it proves nothing for a new id. Treat global voice search as
  a bonus, never the main path.

### 1.5 Recommended approach + code sketch
```js
// Search screen: one visible <input>, plus our own keyboard as fallback.
var input = document.getElementById('q');
var lastValue = '';
function onText(v) { v = v.trim(); if (v && v !== lastValue) { lastValue = v; runSearch(v); } }
input.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { onText(input.value); }, 700); });
input.addEventListener('keydown', function (e) { if (e.keyCode === 13) onText(input.value); });   // OK/Enter on VKB
// log every key once on the TV to learn whether the Magic Remote mic delivers a keyCode to the page
document.addEventListener('keydown', function (e) { console.log('key', e.keyCode, e.key); }, true);
// optional: launch-param search (1.4)
```
Test plan on the E8 (cheap, decisive): focus `<input>`, press the mic on the Magic Remote and on the VKB, speak Russian,
check (a) text arrives, (b) `input` events fire, (c) what `keydown` the mic produces. If (a) fails, ship the own keyboard
only; do not chase `voiceconductor`.

## 2. Runtime versions

| webOS TV | Year | Chromium (web app) | Node (JS service) |
|---|---|---|---|
| 3.x | 2016-17 | 38 (QtWebEngine 5.2.1) | v0.12.2 |
| 4.0 / 4.5 (4.x) | 2018-19 | **53** (UA `Chrome/53.0.2785.34`) | **v0.12.2** |
| 5.x | 2020 | 68 | v8.12.0 |
| 6.x | 2021 | 79 | v8.12.0 |
| 22 | 2022 | 87 | v12.21.0 |
| 23 | 2023 | 94 | v12.22.2 |
| 24 | 2024 | 108 | v16.19.1 |
| 25 | 2025 | 120 | v16.20.2 |
| 26 | 2026 | 132 | v20.12.2 |

Sources: Chromium column https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine (also lists
the UA string `Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/53.0.2785.34 Safari/537.36 WebAppManager`);
Node column https://webostv.developer.lge.com/develop/guides/js-service-basics . LG lists 4.x as one row; there is no
separate 4.0 vs 4.5 entry. webOS 4.5 (2019) not distinguished. `youtube-webos` uses the same list in its `.browserslistrc` (`chrome 53 # webOS 4.x`), https://github.com/webosbrew/youtube-webos .
HBC confirms the Node 0.12 era: "NodeJS v0.12.2 used on webOS 3.x" (webpack.config.js) and builds the service for
`node0.10`. Whether real 4.4.3 firmware reports exactly v0.12.2: `[UNVERIFIED]` (check with `node -v` over SSH).

LG on JS: "in webOS TV 4.x or lower, the ES6 syntax, such as const/let, arrow functions, destructuring, is not supported"
(that sentence is about JS services; JS service basics page). LG no longer publishes ES charts for 4.0+ and points to MDN
(web-api-and-web-engine page).

### 2.1 Web app (Chromium 53) feature floor
From general Chrome release knowledge (not fetched, treat as checklist; confirm with caniuse):
- async/await ships in Chrome 55: not available (caniuse "Async functions": Chrome 55+; also found in search results).
- Not in 53: `Object.entries/values` (54), `String.prototype.padStart/padEnd` (57), CSS Grid (57), `position: sticky` (56),
  object rest/spread (60), `Promise.prototype.finally` (63), regex dotAll `s` and lookbehind (62), named groups (64),
  optional catch binding (66), optional chaining / `??` (80/80), `Array.prototype.flat` (69), `ResizeObserver` (64),
  flexbox `gap` (84), `aspect-ratio`, `inset`, `:is()`, `@supports selector`.
- In 53: ES2015 classes/arrows/template literals/Promise/Map/Set/Symbol/generators, `fetch`, `Array.includes`, `URLSearchParams`,
  CSS variables, flexbox, `IntersectionObserver`, `TextDecoder` (can decode `windows-1251`: needed for jut.su; check on TV).
- `[LOCAL]` esbuild 0.24 `--target=chrome53`: lowers spread, async/await (generator-based `__async`), optional catch,
  class fields; leaves `Object.entries`/`padStart` calls and turns an unsupported regex literal into
  `new RegExp("(?<y>\\d+)","u")`, i.e. a runtime SyntaxError, no build warning. Add `es-check es2015 dist/*.js`
  (YT uses `es-check` with `checkBrowser` in CI: https://github.com/webosbrew/youtube-webos `.escheckrc`) and a regex lint
  (YT uses `eslint-plugin-regexp`). Polyfills: core-js-pure via Babel `usage-pure` (YT babel.config.js) or manual.
- Recommended: `esbuild --bundle --target=chrome53 --format=iife`, no `async` in source if you want zero runtime helpers
  (Promises + generators fine), polyfill `Object.entries`, `padStart`, `finally`, `fetch` abort (AbortController is Chrome 66:
  not available, use XHR or a timeout flag).

### 2.2 Service (Node 0.12.2) feature floor
- V8 3.28-era: no `let/const/class/arrow/template literals/destructuring/spread/default params`; `Promise` exists
  (Chrome 32 era) but HBC polyfills with core-js for `includes` ("Array.prototype.includes() only available from around
  Node.js v6", services/elevate-service.ts) and ships `buffer-shim.js`. No `Buffer.from/alloc` `[UNVERIFIED but implied by HBC buffer-shim]`.
- HBC README: service "packaged using webpack & babel ... with enough shims and patches ... async functions, const ...
  while targeting NodeJS 0.10 (used on earliest webOS versions)". https://github.com/webosbrew/webos-homebrew-channel README.
  Its babel/webpack target is `node: "0.10"` (babel.config.json, webpack.config.js). Pure-JS npm modules only (LG: native
  add-ons unsupported, js-service-basics).
- Simplest for jutsu-webos: write the service as hand-written ES5 (~300 lines: login, fetch, regex, proxy) with
  `var`, callbacks, no dependencies except a pure-JS `iconv-lite`-like table for windows-1251 (or do all decoding in the
  Chromium app via `TextDecoder` and let the service return raw bytes base64/binary).

## 3. JS services in a homebrew/dev app

### 3.1 Layout and naming
Package (JF, HBC both ship this; tree as seen in https://github.com/jellyfin/jellyfin-webos):
```
frontend/  (app dir, or ares-package <appdir> <servicedir>)
  appinfo.json              {"id":"org.jellyfin.webos","type":"web","main":"index.html","disableBackHistoryAPI":true,...}
services/  (dir name = service id)
  services.json             {"id":"org.jellyfin.webos.service","description":"...","services":[{"name":"org.jellyfin.webos.service"}]}
  package.json              {"name":"org.jellyfin.webos.service","main":"service.js"}
  service.js                var Service=require('webos-service'); var service=new Service(pkgInfo.name);
```
`ares-package --no-minify --outdir build/ services frontend` (JF `package.json`). `webos-service` is NOT on npm (npm 404
`[LOCAL]`): the TV provides it; mark it `external` in bundlers (HBC webpack `externals: {'webos-service': 'commonjs2 webos-service'}`).
LG: a service needs `package.json`; bus names go in `services.json`; downloadable JS services must be packaged within a
web app (https://www.webosose.org/docs/guides/development/js-services/js-service-overview/).
Naming rules: service id must start with the app id and end up unique, e.g. app `com.x.jutsu` -> service
`com.x.jutsu.service` (JF/HBC/YT pattern: `org.webosbrew.hbchannel` -> `org.webosbrew.hbchannel.service`). The LG-side
rule "service name must start with the app id" is `[UNVERIFIED]` as a quote, but all examples follow it. Luna
disallows `-` and "`.` followed by a digit" in a JS service name (search summary of LG docs, js-service-basics; re-check):
use `com.github.kleinpimmel.jutsu.service`-style ids without hyphens or digits after dots.

### 3.2 Calling it from the web app
```js
// webOSTV.js (from webOS 4.0 it replaces webOS.js: LG luna-service-introduction)
var req = webOS.service.request('luna://com.github.kleinpimmel.jutsu.service', {
  method: 'login', parameters: {name: n, pass: p}, onSuccess: ok, onFailure: err });
// keep `req` referenced: LG warns unreferenced request objects can be GC'd before the reply; req.cancel() ends subscriptions
```
Source https://webostv.developer.lge.com/develop/references/luna-service-introduction . `PalmServiceBridge` direct use is
the old mechanism under webOS.js `[UNVERIFIED for 4.4]`; webOSTV.js is the supported path. Subscriptions:
`subscribe:true` + service-side `message.isSubscription` and a `cancel` handler (LG js-service-usage).
Library bundling: webOSTV.js must be shipped in the app (it is not injected) `[UNVERIFIED]`.

### 3.3 Lifetime
- LG: services "should not run for very long periods (minutes) primarily because of the cost of memory"; they "don't
  stay running all the time" (js-service-usage / js-service-overview). No idle timeout value is documented.
- `webos-service` creates an activity per request and "completes" it on response; an activity created by
  `service.activityManager.create("name", cb)` keeps the service from timing out while active
  (https://www.webosose.org/docs/reference/webos-service-library). Default idle timer: `[UNVERIFIED]` (HBC's
  `fake-activity-manager.ts` implements its own 30 s TTL stub, not a platform number).
- Practical pattern for a long proxy/stream: the app keeps one open subscription (`subscribe:true`) to a `keepalive`
  method that never responds-and-ends (store the Message in `service.subscriptions`), and the service also
  `activityManager.create('proxy')` while a play session is active; `complete` it when the app cancels.
  `[UNVERIFIED]` that a bare subscription is enough on 4.4; test with a 30-minute episode.
- Services die when idle even if a `setInterval` is pending, unless an activity is held `[UNVERIFIED but consistent with docs]`.
- Rooted alternative: the Homebrew Channel root service `luna://org.webosbrew.hbchannel.service/spawn` starts a
  long-running root process (README, "Luna service"): not needed for v1, adds a hard HBC dependency.

### 3.4 Jail, permissions, filesystem
- LG: services run in a jail with a consistent UID; "Data stored by a service should be saved to /media/internal";
  they can read what they wrote but not other apps' files; downloaded files are not accessible from web apps
  (js-service-usage, js-service-basics). Writability of `/media/internal` for a dev/HBC-installed service on 4.4:
  `[UNVERIFIED]`. Put user credentials/cookies in the web app's `localStorage` (hosted-file apps support it; LG says
  cookies work only in hosted (http/https) apps, not packaged file:// apps, web-api-and-web-engine) or in the service's
  own file and test both.
- Installed apps/services land under `/media/developer/apps/usr/palm/{applications,services}/<id>` (HBC `startup.sh`
  `SERVICE_DIR=/media/developer/apps/usr/palm/services/org.webosbrew.hbchannel.service`; ares-package builds
  `data/usr/palm/{applications,services}`).
- Stock `/usr/bin/run-js-service` has a `thirdparty_jail=` setting; HBC's patched wrapper forces `thirdparty_jail=off`
  and removes a devmode check, which shows services of third-party apps are jailed by default and that HBC un-jails
  only the services it elevates (`elevate-service`) (HBC `services/run-js-service`, `elevate-service.ts`). The exact
  restrictions of the jail (which paths, which syscalls) are `[UNVERIFIED]`.
- Network from a normal (non-elevated) service: Jellyfin's service opens a UDP socket (`dgram`) and broadcasts for server
  discovery, and ships through the HBC repository (JF `services/service.js`), so outbound sockets work in a
  non-elevated service. HTTPS/TCP client from the jail: expected, `[UNVERIFIED]` for 4.4.
- Service ACG on the Luna bus: a non-elevated service only reaches "public"/ACG-granted methods; HBC's own `exec`
  exists exactly because normal services cannot call private ones (README).

### 3.5 Loopback HTTP server + `<video>`
No source found for "JS service listens on 127.0.0.1, `<video src='http://127.0.0.1:PORT/...'>` plays" on any webOS
version `[UNVERIFIED]`. What is documented: Node `http`/`net` are core modules available to services (LG:
core modules via `require`); Jellyfin's service uses `dgram` successfully. Cleartext http from a packaged app page:
no CSP/mixed-content problem for `http://` page origin `[UNVERIFIED]`. The LG FAQ says only one media element may play
at a time (https://webostv.developer.lge.com/faq).
Minimal proxy sketch (ES5, Range aware):
```js
var http = require('http'), https = require('https'), url = require('url');
http.createServer(function (req, res) {
  var u = url.parse(sources[req.url.slice(1)]);              // signed yandexwebcache URL kept in the service
  var opt = {hostname: u.hostname, path: u.path, headers: {'User-Agent': UA}};   // same UA as the page fetch
  if (req.headers.range) opt.headers.Range = req.headers.range;
  https.get(opt, function (up) {                              // needs `ca` (Section 4)
    res.writeHead(up.statusCode, {'Content-Type': up.headers['content-type'], 'Content-Length': up.headers['content-length'],
      'Content-Range': up.headers['content-range'], 'Accept-Ranges': 'bytes'});
    up.pipe(res); req.on('close', function () { up.destroy(); });
  });
}).listen(0, '127.0.0.1', function () { port = this.address().port; });
```
Test first: (1) can the page load `http://127.0.0.1:port/x.mp4` and seek; (2) does the TV firewall/jail allow listen; (3) memory
of the service while streaming ~500 MB episodes (pipe, no buffering). If loopback fails on 4.4, fall back to testing whether
the media pipeline fetch uses the app's UA (Section 5) and plays the URL directly.

## 4. Node TLS on webOS 4.x

- HBC PR #189 "Fix CA certificates": "The `node` binary contains a built-in set of trusted CA certificates that never
  gets updated. Therefore, Node.js services are stuck using whatever certs were bundled when that potentially ancient
  Node version was released. Newer versions of Node.js (on webOS 5+) support `--use-openssl-ca` ... doesn't help us on
  older versions ... there doesn't seem to be a clean way to fix this globally on Node 0.10.x and 0.12.x." Fix: a
  `fetch` wrapper whose `https.Agent({ca})` trusts a bundled Mozilla CA PEM (`services/certs/cacert-2024-03-11.pem`,
  147 certs, from curl's caextract). https://github.com/webosbrew/webos-homebrew-channel/pull/189 ;
  code `services/fetch-wrapper.ts`, CHANGELOG 0.8.0: "Fix various certificate issues by using bundled Mozilla CA certs
  rather than OpenSSL/Node.js stores".
- Related user reports (closed): `#179` "unable to get local issuer certificate", `#167` "certificate has expired",
  `#181`, `#142`. https://github.com/webosbrew/webos-homebrew-channel/issues/179 /167 /181 /142 . These match old stores
  lacking ISRG Root X1 / having expired roots; which TV/webOS versions each hit: `[UNVERIFIED]` (not read in detail).
- So for ISRG Root X1 (Let's Encrypt), Google Trust Services, Cloudflare roots: assume the stock store of Node 0.12 on 4.4
  does NOT reliably trust them. Cloudflare-fronted jut.su/yandexwebcache chains use public roots; the actual chain of
  `jut.su` and `*.yandexwebcache.org` was not examined `[UNVERIFIED]`.
- Workaround (works without elevation; plain `ca` option):
  ```js
  var ca = fs.readFileSync(__dirname + '/cacert.pem');   // ship in services/; split into array if needed
  var agent = new https.Agent({ca: [ca]});
  https.get({hostname:'jut.su', path:'/', agent: agent, headers:{'User-Agent': UA}}, ...);
  ```
  Beware: a single huge PEM string may need splitting into one cert per array entry on old OpenSSL (HBC uses
  `@throwaway96/node-load-cert-dir` to load per-file/per-cert) `[UNVERIFIED]` for 0.12.
- TLS 1.2 / SNI / modern ciphers on Node 0.12: OpenSSL 1.0.x era supports TLS 1.2 and SNI `[UNVERIFIED]`; TLS 1.3-only hosts
  would fail. Test `https.get('https://jut.su')` and the video host on the TV before design is frozen.
- Chromium side (web app, not service): the Chrome 53 engine uses LG's system CA store, which also goes stale
  (Plex stock app "invalid certificate -202": HBC issue #203). Prefer doing HTTPS in the service with a bundled CA.

## 5. Video: who fetches `<video src>` and with which User-Agent?

- Documented: the browser engine's UA string "is also included in the HTTP request User-Agent header" and "the value of
  the HTTP request User-Agent header is fixed and cannot be changed" in a webOS TV app (LG staff, 2022):
  https://forum.webostv.developer.lge.com/t/how-i-can-set-custom-user-agent-for-my-webos-app/1131 and the UA section of
  https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine . Counter-evidence: partner
  appinfo (YT) has a `vendorExtension.userAgent` template
  (`"$browserName$/$browserVersion$ ($platformName$-$platformVersion$), _TV_O18/$firmwareVersion$ (LG, $modelName$, $networkMode$)"`,
  `"allowCrossDomain": true`) so a UA override seems to exist for certain ids; semantics `[UNVERIFIED]`, and the
  forum thread did not mention it.
- Whether a plain `<video src="https://...mp4">` is fetched by Chromium's network stack (UA = navigator.userAgent) or by
  LG's media pipeline (starfish/uMediaServer/GStreamer) with its own UA: **no source found** `[UNVERIFIED]`. I searched
  LG docs/forum, GitHub issues, code search. Weak signals only:
  - the BRIEF's own proof: GStreamer (the LG DLNA/photovideo path) gets 403 on the signed URL, i.e. that path does not
    send the page's UA. Says nothing about the web `<video>` path.
  - A LG developer gist shows a TV player launched by URL (photovideo app), also not conclusive: https://gist.github.com/aabytt/bddbb1bcf031a050d89a89aeee3a6737
  - DLNA control requests carry `Linux/4.4.3-... UPnP/1.0 LGE WebOS TV LGE_DLNA_SDK/...` (Universal Media Server forum
    log, https://www.universalmediaserver.com/forum/viewtopic.php?t=10494&start=10): control plane, not media fetch.
- Custom headers on `<video>`: none documented. `mediaOption` / `<source>` webOS parameters: the LG pages I could fetch do
  not mention them for HTML5 video (they exist for the legacy Media API `luna://com.webos.media`, `[UNVERIFIED]` for 4.4).
  MSE/EME is supported but LG's native playback is described as limited: HLS v5 on webOS 4.x, DASH not officially supported
  (Dolby/OptiView, https://optiview.dolby.com/resources/blog/playback/limitations-to-bringing-media-to-lgs-webos/).
- Range/seek for plain mp4: Chromium's media stack issues Range requests; jut.su's CDN answers 206 (BRIEF). The webOS
  native pipeline also range-seeks mp4 with `moov` at start `[UNVERIFIED]`.
- Decisive test (10 minutes): temporary service listening on `0.0.0.0:PORT`, log `req.headers` of
  `<video src="http://TV-IP:PORT/t.mp4">` made from the app (loopback and LAN address), once with the app UA. Compare to
  `navigator.userAgent`. This also answers 3.5. Note http only: LG's stock HTML5 video on 4.x can play plain http.
- Only one `<video>`/`<audio>` at a time (LG FAQ: https://webostv.developer.lge.com/faq); keep the `<video>` full-viewport
  at 0,0 without `transform/opacity/border` to avoid the screensaver (same FAQ).
- Packaged-app XHR/CORS to jut.su from the page: LG says webOS follows CORS (FAQ), so a page cannot read jut.su responses
  unless the server allows it; hence do requests in the service. Cookies are not supported in file:// packaged apps.

## 6. Remote keys, Magic Remote, Back

Key codes (LG https://webostv.developer.lge.com/develop/guides/magic-remote ):

| Key | keyCode |
|---|---|
| Left / Up / Right / Down | 37 / 38 / 39 / 40 |
| OK | 13 |
| Back | 461 |
| Red / Green / Yellow / Blue | 403 / 404 / 405 / 406 (LG lists them for the MR26GB only; whether the E8 remote emits them: `[UNVERIFIED]`) |
| Play / Pause / Stop | 415 / 19 / 413 |
| Fast-forward / Rewind | 417 / 412 |
| Channel up / down | 427 / 428 (LG page notes them without description) |

Mic key keyCode: `[UNVERIFIED]` (log it, Section 1.5).

- **Pointer vs 5-way:** pointer mode = mouse events; arrows switch to 5-way, shake switches back; the cursor is hidden in
  5-way mode and apps can track it with the `cursorStateChange` event; the launcher/settings overlays block pointer events
  (detect with focus/blur). LG: "all apps MUST also support 5-way mode". The `visibility` field in
  `event.detail` is `[UNVERIFIED]` from this doc (it only names the event).
  ```js
  var pointer = true;
  document.addEventListener('cursorStateChange', function (e) { pointer = !!(e.detail && e.detail.visibility); document.body.classList.toggle('pointer', pointer); });
  // hover must not steal focus in 5-way mode, and key focus must not fight the hover highlight:
  document.addEventListener('mouseover', function (e) { if (pointer && e.target.closest('.focusable')) e.target.closest('.focusable').focus(); });
  ```
  and style with `:focus` only (no separate `:hover` rule) so there is a single highlight. `webOSMouse`: not found in LG
  docs `[UNVERIFIED]` (probably a legacy Enyo/webOS 1-2 thing).
- Spatial navigation on Chrome 53: no native `navigate()`; YT bundles `spatial-navigation-polyfill` and an
  `ARROW_KEY_CODE` table (YT `src/ui.js`, `src/spatial-navigation-polyfill.js`). Use a polyfill or your own grid logic.
- **`disableBackHistoryAPI`**: "When true, the app receives the back button event and must handle it" (default false:
  platform pops history). LG appinfo reference. Both JF and YT set `"disableBackHistoryAPI": true`.
  Then keydown 461 reaches the page; call `e.preventDefault()` and handle it yourself.
- **Back on the root screen:** LG: short Back "returns to the previous page. On webOS TV 6.0 or higher, if there is no
  previous page, a popup asks whether to exit"; long press exits to Home. `webOS.platformBack()` "emulates the remote's
  back key... On 6.0+ shows a popup asking whether to exit; on 5.0 or lower it launches the Home launcher"
  (https://webostv.developer.lge.com/develop/references/webostvjs-webos). So on 4.4: root screen -> `webOS.platformBack()`
  = Home launcher; `window.close()` also closes web apps `[UNVERIFIED]`. Recommendation:
  ```js
  document.addEventListener('keydown', function (e) {
    if (e.keyCode !== 461) return;
    e.preventDefault();
    if (router.canGoBack()) router.back(); else (window.webOS && webOS.platformBack ? webOS.platformBack() : window.close());
  });
  ```
  The player: Back = leave player (and flush progress), not exit app.

## 7. Packaging and distribution

### 7.1 CLI and CI
- Package: **`@webos-tools/cli`** on npm (3.2.6, modified 2026-09-08, bins `ares`, `ares-package`, `ares-install`, `ares-launch`,
  `ares-inspect`, `ares-log`, `ares-setup-device`, ...; `engines.node >= 20`; repo github.com/webos-tools/cli) `[LOCAL]`
  (`npm view`). Older `@webosose/ares-cli` 2.4.0 is the OSE tool, still used by JF's package.json and HBC docs. YT pins a
  fork `@webos-tools/cli` via GitHub.
- `ares-package` is JS only: it zips `data/usr/palm/{applications,services,packages}` into `<id>_<version>_all.ipk`
  (read from lib/package.js in the 3.2.6 tarball `[LOCAL]`), so no LG SDK needed. Options (LG cli-dev-guide
  https://webostv.developer.lge.com/develop/tools/cli-dev-guide): `-o outdir`, `-c` check, `-n/--no-minify`, `-e` exclude.
- CI (copy of YT `.github/workflows`, ubuntu-latest): `npm ci && npm run build && npx ares-package -o out dist services`
  then on tag `v*` `ncipollo/release-action` with `artifacts: '*.ipk,*.manifest.json'`
  (https://github.com/webosbrew/youtube-webos/blob/main/.github/workflows/). YT also runs `es-check` (Section 2).

### 7.2 Homebrew Channel repository (webosbrew/apps-repo)
- Submit by PR: add `packages/<appid>.yml` (file name = package id = `id` in manifest). README:
  https://github.com/webosbrew/apps-repo (README.md, AGENTS.md, `.github/instructions/packages.instructions.md`).
- Fields (README + `repogen/lintpkg.py`): `title`, `iconUri` (public http(s) or data URI, <= 512 KiB), `manifestUrl`
  (public), `category` (slugs in `conf/categories.yml`: homemedia, streaming, multimedia, game, amblight, screensaver,
  launcher, ... ; YT uses `streaming`), `pool` (`main` = open source, else `non-free`), `description` (Markdown), optional
  `shortDescription`, `screenshots` (HTTPS URLs + caption; omission = lint warning), `funding`, `group`.
  Real example: `packages/youtube.leanback.v4.yml` (cloned) with
  `manifestUrl: https://github.com/webosbrew/youtube-webos/releases/latest/download/youtube.leanback.v4.manifest.json`.
- Manifest JSON (`repogen/pkg_manifest.py`, YT `tools/gen-manifest.cjs`):
  ```json
  {"id":"...","version":"0.1.0","type":"web","title":"...","iconUri":"https://raw.githubusercontent.com/.../icon.png",
   "sourceUrl":"https://github.com/kleinpimmel/jutsu-webos","rootRequired":false,
   "ipkUrl":"com.x.jutsu_0.1.0_all.ipk","ipkHash":{"sha256":"<hex>"}}
  ```
  `ipkUrl` may be relative to the manifest URL (repogen does `urljoin`); `ipkHash.sha256` required for installs (HBC
  `install` takes `ipkUrl`+`ipkHash`, README); `sourceUrl` is an ERROR for `pool: main` if missing (lintpkg.py).
  `rootRequired` is `true|false|"optional"`. If the service needs HBC root: say so.
- Release flow: tag `vX.Y` -> CI builds ipk + manifest -> release assets; the repo reads
  `releases/latest/download/<manifest>`, so no apps-repo PR per release (YT workflow `Build & Release`, `prerelease: true`).
- Rules: id reverse-DNS, >= 3 segments, own domain or `com.github.<user>.<app>` / `io.github.<user>.<app>`; `org.webosbrew.*`,
  `com.webos.*`, `com.lge.*` forbidden (APPS AGENTS.md). AI disclosure in the PR is required and "built with a coding agent"
  must be confirmed tested on a real TV. "Piracy-related content, DRM circumvention, non-legal IPTV not allowed" (README):
  position the app as a client for the user's own paid/free jut.su account (risk judged by maintainers, `[UNVERIFIED]` outcome).
- Self-hosted repo: HBC supports "multiple repositories (outside of official repo.webosbrew.org)"; add via Settings or by
  `ares-launch org.webosbrew.hbchannel -p '{"launchMode":"addRepository","url":"https://your.host/repo"}'` (HBC README).
  Exact format of a self-hosted repo index (`/api/apps.json`?) is not in the README `[UNVERIFIED]`; apps-repo's
  `repogen/` generates it (`apidata.py`, `openapi.py`): read before choosing this route.

### 7.3 Lint / compat checker
- `webosbrew/dev-toolbox-cli` (Rust; replaces `compat-checker`): tools `webosbrew-ipk-verify`, `webosbrew-elf-verify`,
  `webosbrew-toolbox-gen-manifest`, `fw-extract`. Releases ship `.deb` for amd64/arm64 (v0.10.0, 2026-10-17). ipk-verify
  args: `<packages...>`, `--format markdown`, `--details`, `--fw-releases <rel>`; exit codes 0 ok, 1 incompatible, 2 bad CLI,
  3 bad/missing input, 4 no firmware data, 5 write failed, 6 package no TV will install. For web apps it reports "the
  detected web app (framework, SDK, ES level)" as supplementary info that never affects the verdict
  (`ipk-verify/src/main.rs`); real checking targets native ELF binaries. https://github.com/webosbrew/dev-toolbox-cli
- `gen-manifest` args: `-p pkgfile -i icon-url -l source-url [-a appinfo] [-r root] [-o out]` (`packages/gen-manifest/src/main.rs`).
- CI recipe, copied from apps-repo `package-lint.yml`:
  ```yaml
  - uses: robinraju/release-downloader@v1.13
    with: {repository: webosbrew/dev-toolbox-cli, latest: true, fileName: 'webosbrew-toolbox-*_amd64.deb', out-file-path: temp}
  - run: sudo apt-get install ./temp/webosbrew-toolbox-*.deb && webosbrew-ipk-verify --format markdown --details *.ipk
  ```
  The apps-repo lint also checks id format, icon size, sourceUrl/licence for `pool: main`, screenshots.

## 8. Installing and debugging on the rooted TV over SSH

- SSH: enable sshd in Homebrew Channel, add the public key to `/home/root/.ssh/authorized_keys`; HBC README
  ("Remote access: SSH - public key authenticated (default `alpine` password until ...)", and "Configuring @webosose/ares-cli
  with rooted TV": `ares-setup-device -a webos -i "username=root" -i "privatekey=..." -i "host=TV_IP" -i "port=22"`).
  Non-root devmode TVs use user `prisoner`, port 9922, key from `http://TV_IP:9991/webos_rsa` (HBC README;
  cli `lib/base/novacom.js`). Devmode app has a 1000 h limit that removes dev-installed apps (https://webosbrew.org/devmode).
- Install without the Developer Mode app (HBC README, ATLAS `com.webos.appInstallService.md`):
  ```sh
  scp com.x.jutsu_0.1.0_all.ipk root@TV:/tmp/
  ssh root@TV "luna-send-pub -i 'luna://com.webos.appInstallService/dev/install' \
     '{\"id\":\"com.ares.defaultName\",\"ipkUrl\":\"/tmp/com.x.jutsu_0.1.0_all.ipk\",\"subscribe\":true}'"
  ```
  `ipkUrl` must be an absolute path; the reply stream ends with "installed"/"failed" (Ctrl+C otherwise); `id` is only a
  label (HBC itself uses `"testing"`, `services/service.ts installPackage`; statusValue 30 = done, `details.packageId`).
  Remove: `appInstallService/dev/remove` with the app id (ATLAS). Or ARES: `ares-install -d tv app.ipk` after
  `ares-setup-device` as root. HBC service alternative: `luna://org.webosbrew.hbchannel.service/install {ipkUrl, ipkHash, subscribe}`
  (downloads, sha256-checks, installs; HBC README).
  A service of the installed app then needs the HBC "elevate" step only if you want root; skip for jutsu-webos.
- Launch/close (webosbrew cheatsheet https://github.com/webosbrew/pages/blob/main/content/pages/cheatsheet.md ; ATLAS):
  ```sh
  luna-send -n 1 -f luna://com.webos.service.applicationManager/launch '{"id":"com.x.jutsu","params":{"target":"q=naruto"}}'
  luna-send -n 1 luna://com.webos.service.applicationManager/closeByAppId '{"id":"com.x.jutsu"}'
  ```
  `ares-launch -r` lists running apps, `ares-launch -c <id>` closes (LG cli-dev-guide). Launch params appear in
  `window.launchParams` (1.4). The user's CLAUDE.md says: "Never EXIT" in DLNA flows; unrelated, but launching an app
  while a DLNA/Chromecast session plays will stop it.
- Remote Web Inspector for the app: `ares-inspect -d <device> -a <id> -o` forwards TV port **9998** (default
  `defaultAppInsptPort = "9998"`, `/pagelist.json`) through SSH to a random local port and opens Chrome DevTools; for a JS
  service `-s <id>` forwards Node's debug port (8080 when platform node < 8, i.e. webOS <= 4.x, otherwise a found port)
  (`lib/inspect.js` in @webos-tools/cli 3.2.6 `[LOCAL]`). LG: use a Chromium matching the engine: Chrome 38 for webOS
  3.x/4.x Web Inspector and Node Inspector (https://webostv.developer.lge.com/develop/getting-started/app-debugging);
  modern Chrome DevTools frontends may refuse to attach to Chromium 53 (fallback: Chrome 38 / `chrome://inspect`)
  `[UNVERIFIED]`. Build with `ares-package --no-minify` for debugging. Manual forward: `ssh -L 9998:localhost:9998 root@TV`
  then `http://localhost:9998` `[UNVERIFIED that the port is open without ares-inspect launching the app in debug mode]`;
  whether an HBC-installed app (installed through `dev/install`) is inspectable is `[UNVERIFIED]` but it takes the same
  path as `ares-install`.
- Logs: `ares-log` reads either `/var/log/messages` (pm-log-daemon, `pmlogd`) or `journalctl` depending on the TV's
  logging daemon (`lib/log.js`, 3.2.6 `[LOCAL]`); on webOS 4.x expect `/var/log/messages`. Web app `console.log` is mirrored there
  only with dev logging enabled `[UNVERIFIED]`; the cheatsheet shows
  `luna-send -n 1 -f luna://com.webos.service.config/setConfigs '{"configs":{"system.collectDevLogs":true}}'`.
  Service stdout/stderr: `journalctl`/`messages` or run the service by hand over SSH
  (`node service.js`, needs the luna bus: not trivial `[UNVERIFIED]`).
- Enable inspector on a rooted TV: nothing extra beyond devmode being on; HBC references the devmode start script
  (`startDevmode` in HBC `services/service.ts`); that it prevents expiry is `[UNVERIFIED]`. Whether the E8 firmware needs the devmode flag for
  port 9998 `[UNVERIFIED]`.

## Claims I could not verify (summary)
- Voice: does the VKB/Magic Remote mic insert text into a focused `<input>` on webOS 4.4; Russian recognition; the mic key's keyCode.
- `voiceconductor` on 4.4; interactor payloads/intents (UseIME/SelectItem/Search/Scroll); manifest flag; homebrew eligibility.
- Global voice search routing to a non-partner app id; semantics of `inAppSearchParams` / `inAppVoiceIntent` / `supportQueryRouting` / `vendorExtension.userAgent` / `trustLevel`.
- Real Node version on 4.4.3 (LG says v0.12.2 for all 4.x); `Buffer.from`, TLS 1.2/SNI in Node 0.12; per-cert PEM handling.
- Writable persistent path inside the service jail on a dev/HBC-installed app; jail restrictions; service idle timeout value; whether a subscription alone keeps a service alive.
- Loopback HTTP server in a service playable by `<video>`; media pipeline UA and Range behaviour; custom headers/`mediaOption` for `<video>`.
- Which TV/webOS versions failed in the HBC certificate issues; whether jut.su / yandexwebcache chains validate with the stock store.
- Remote inspector usability on Chromium 53 with current DevTools; port 9998 open for HBC-installed apps; `cursorStateChange` payload shape; `webOSMouse`.
- Self-hosted HBC repository index format; whether jut.su fits the apps-repo content rules.
