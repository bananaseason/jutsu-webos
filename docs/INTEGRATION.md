# Starting Jutsu from Home Assistant (or anything that can launch a webOS app)

The app accepts webOS launch parameters, on a cold start (`PalmSystem.launchParams`) and while it is running
(`webOSRelaunch`, `handlesRelaunch: true` in `appinfo.json`). App id: `com.github.kleinpimmel.jutsu`.

| params | what the app does |
| --- | --- |
| `{"action": "play", "path": "horimiya/season-2/episode-8.html", "slug": "horimiya", "title": "Хоримия"}` | plays that episode on the TV (resume from the site's saved position, progress written back to jut.su as usual); `slug` and `title` are optional, `path` may also be a full `https://jut.su/…` URL |
| `{"action": "play", "path": "…/episode-6.html", "fromStart": true}` | the same, but from 0:00, ignoring the site's saved position (since 0.3.1); progress is saved as usual from there |
| `{"action": "anime", "slug": "horimiya"}` | opens the anime page |
| `{"action": "home"}` | Home |

The same object may be nested under a `jutsu` key. Anything else just brings the app to the front. A `play` that arrives
while the TV has no signed-in account opens the sign-in screen and starts the episode right after the sign-in. A new
`play` while an episode is playing ends that one the normal way (final progress save) and starts the new one.

## What is playing: `GET http://<TV>:47801/status`

While the app plays, its background service answers on the home network (read-only, no credentials):

```json
{"app": "jutsu-webos", "version": "0.3.0", "state": "playing",
 "path": "horimiya/season-2/episode-8.html", "slug": "horimiya", "animeTitle": "Хоримия", "title": "Ночёвка",
 "season": 2, "episode": 8, "positionS": 612, "durationS": 1420, "quality": 1080, "updatedAt": 1796012345678}
```

`state` is `playing`, `paused`, `buffering` or `idle` (nothing plays, the app left the player, or no report for 45 s:
the app was closed or the TV went off). The app reports every change at once and the position every 10 s; the
endpoint extrapolates the position in between. No answer at all = the app's service is not running (app closed).

## Home Assistant

The [Jutsu TV](https://github.com/kleinpimmel/jutsu-ha) integration (HACS) uses this out of the box since its 0.2.0:
for an LG target with the app installed (≥ 0.1.1) it starts episodes in the app instead of DLNA (option «lg_app», on
by default) and leaves progress to the app.

### By hand (LG webOS TV integration)

```yaml
action: webostv.command
target:
  entity_id: media_player.living_room_tv
data:
  command: system.launcher/launch
  payload:
    id: com.github.kleinpimmel.jutsu
    params:
      action: play
      path: horimiya/season-2/episode-8.html
```

The TV has to be on (turn it on first: `media_player.turn_on`, Wake-on-LAN). Detect that the app is installed with
`webostv.command` → `com.webos.applicationManager/listLaunchPoints` (look for the app id) or the media player's source
list, which shows «Jutsu».

## Root shell on the TV

```bash
luna-send -n 1 luna://com.webos.service.applicationmanager/launch '{"id":"com.github.kleinpimmel.jutsu","params":{"action":"anime","slug":"horimiya"}}'
```
