# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Sharp posters and banners from AniList (Kitsu as a fallback for banners), matched to the jut.su anime: Home hero,
  poster tiles, the anime page. The site's thumbnail shows first and stays when there is no confident match. Images
  load through a loopback proxy on the TV when its browser does not trust the image host's certificate.

## [0.1.0] - 2026-11-30

First public release.

### Added

- Sign in with your own jut.su account: scan a QR code with the phone and enter the login there (served by the app on
  the TV over the home network), or type it with the on-screen Russian/Latin keyboard. Credentials stay on the TV.
- Home: «Продолжить», «На очереди», «Новые серии», «Рекомендации»; anonymous browsing without an account.
- Search with the Magic Remote microphone (the TV's own dictation) and the on-screen keyboard; catalogue with genre,
  type, year and sort filters.
- Anime page with seasons, arcs, films, fillers and watched marks.
- Player: resume, skip opening and ending (button or automatic), next episode with a countdown, quality choice,
  «Вы ещё смотрите?» after three autoplayed episodes, OLED-friendly auto-hiding controls.
- Progress written back to jut.su exactly like the site player (37 s saves, viewed mark, end mark).
- Video plays directly from the site's video servers with the TV's own User-Agent; an on-TV relay is the automatic
  fallback.
- Background service for webOS 4.x (Node 0.12) with a bundled CA store.
- Releases ship the `.ipk`, a webosbrew-style manifest and a Homebrew Channel repository index (`apps.json`).

[0.1.0]: https://github.com/kleinpimmel/jutsu-webos/releases/tag/v0.1.0
