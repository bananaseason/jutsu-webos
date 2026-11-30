# Spikes on the real TV

Reference TV: LG OLED65E8, webOS 4.4.3 (`core_os_release 4.4.3-22`, `webos_api_version 4.1.0`), rooted, Homebrew
Channel, wired LAN. Spike app: a throwaway web app + JS service (`com.github.kleinpimmel.jutsuspike`), installed with
`luna-send … appInstallService/dev/install`, logging to a small HTTP server on a laptop.

## S-NODE — the service runtime (2026-11-30)

`node -v` on the TV: **v0.12.2**; `webos-service` is in `/usr/lib/node_modules`. LG's table is right for 4.x. The service
bundle must be ES5 (Babel, core-js) and must not use `Buffer.from`, the `URL` class, etc. (ARCHITECTURE §2).

Install and launch from a root shell: `luna-send` prints nothing without a terminal on this TV, so run it under
`script -q -c "luna-send -n 1 luna://… '{…}'" /dev/null`. The application manager is
`com.webos.service.applicationmanager` (the old `com.webos.applicationmanager` name does not exist here).

## S-V — who fetches the video, with which User-Agent (2026-11-30)

- The web app's `navigator.userAgent`: `Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko)
  Chrome/53.0.2785.34 Safari/537.36 WebAppManager`.
- A `<video src>` request reaches the server with **that same UA** (`Range: bytes=0-`), for direct URLs and for the
  loopback proxy alike.
- **Direct works**: an episode page fetched (elsewhere) with exactly this UA gave a signed 360p URL; `<video src>` on the TV
  played it (duration 1500 s), a seek to 600 s landed (`seeked`, playback went on, buffer ahead grew ~5 s per 5 s).
- **Proxy works too**: the JS service (Node 0.12) listening on `127.0.0.1:<random port>`, streaming the upstream with the
  same UA, fed `<video>`; it played continuously. With the `https://` upstream Node 0.12 failed with `unable to get local
  issuer certificate` (old CA store, as PLATFORM §4 predicted); the `http://` form of the same signed URL worked.
- **Only one `<video>` decodes at a time**: with two elements playing, the first stalled as soon as the second started.
  The player must use one element (no preloading of the next episode in a second element).
- Decision: **Direct** (episode page fetched with `navigator.userAgent`) is the default; **Proxy** (`http://` upstream)
  is the automatic fallback on a media error before the first frame and a Settings option.

## Side observations

- Closing the app with `applicationmanager/closeByAppId` brought an HDMI input to the front (HDMI 3 that time). Leaving
  the app must go through `webOS.platformBack()` / the launcher, never a bare close, so webOS does not pick an input on
  its own (and wake a console or receiver over HDMI-CEC).

## S-VOICE — dictation into a native input (open)

Needs a person with the Magic Remote: focus the spike's `<input type="search">`, press the mic, say «наруто»; the log
should show `input value=…`. To do during the end-to-end test.

## S-E2E — the app on the TV (2026-11-30)

Driven through the web inspector (TV port 9998 is firewalled from the LAN; reach it over an SSH tunnel). CDP
`Input.dispatchKeyEvent` reaches Chromium 53 with `keyCode` 0, so test keys are synthetic `keydown` events with a
defined `keyCode` dispatched on `document.activeElement`. The video plane is a hardware layer: inspector screenshots show
the UI over black.

- Phone sign-in (QR → phone page served by the TV → TV signs in, session and credentials stored): passed, done by a
  person with a real phone and account.
- Home with the real account (hero «Продолжить» = the in-progress queue item, «На очереди» row): passed.
- Resume: the episode at 62 % (`episode_logged_start` 878 s) started at 880 s, 1080p, played directly from the video
  host with the app's User-Agent.
- Progress: saves every 37 s of playback answered `ok` (positions 1017, 1055, …); the final save on «Следующая серия»
  wrote the position back; the next episode opened in 1080p.
- OSD: opening/ending marks from the page's timecodes, −10 s seek, quality label.
- Back from the player → the anime page. Found here: started-but-unfinished episodes carry a progress bar inside their
  button and were dropped by the episode-list parser (fixed: `progressPct`, «Продолжить · серия 6»).
- Search with the on-screen keyboard: «хори» → «Хоримия» and three more.
- Reinstalling the app while it runs closes it, and webOS brings an HDMI input to the front; close it yourself and
  relaunch after an install.
- Not done on the TV: voice dictation (needs a person with the Magic Remote), the end of an episode (end mark, autoplay
  countdown) — both covered by unit tests; the end mark would change a real account's history.
