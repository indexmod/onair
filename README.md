# INDEXMOD ON AIR

A static 24-hour internet radio station based on [Radio Ogonek](https://github.com/indexmod/playlist). The public app is in `docs/`. The initial schedule is a copy of the 24 programs in Ogonek’s public feed on 7 December 2026. Program titles and credits are in English, with the original media URLs, start offsets and 30-second station ID.

## Publish and edit

GitHub Pages publishes the `main` branch from `/docs`. Click the top-right corner of the station to open the [schedule editor](https://indexmod.github.io/onair/admin/). It loads 48 half-hour slots. After editing a slot, save it and download the schedule. Replace [docs/schedule.json](docs/schedule.json) while signed in to GitHub with write access. **Edit on GitHub** opens the same file in GitHub’s editor.

The [editor](https://raw.githubusercontent.com/indexmod/onair/main/docs/admin/index.html) can also open a downloaded schedule offline.

The list uses Europe/Moscow station time, independent of the listener’s display timezone. Existing hourly schedules load as two half-hour slots per hour, with the second starting 30 minutes into the original source. The published page checks for updates once a minute while open, subject to GitHub Pages’ cache.

## Playback

Click the public screen to start audio. Programs start on the hour and half-hour. At :28 and :58, the radio plays the four 30-second files listed in `jingles` in [docs/schedule.json](docs/schedule.json). For this test, two Index Mod On Air jingles alternate in order A, B, A, B.

Use **Source URL** for a direct MP3/M4A link or a program page such as YouTube or NHK. The guide links to program pages. Add a direct audio URL for in-station playback of a program represented by a page link. Slots with only a page link use the configured reserve mix for the station audio. The current test schedule has 48 programs on fashion and design. Their titles open the original YouTube pages.

## Domain

The initial URL is [indexmod.github.io/onair](https://indexmod.github.io/onair/). When moving to `onair.indexmod.press`, set the custom domain in GitHub Pages and configure its DNS record. Site paths are relative and will work under either URL.

## Checks

```sh
node --test
```
