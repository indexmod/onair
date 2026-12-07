# INDEXMOD ON AIR

A static 24-hour internet radio station based on [Radio Ogonek](https://github.com/indexmod/playlist). The public app is in `docs/`. The initial schedule is a copy of the 24 programs in Ogonek’s public feed on 7 December 2026. Program titles and credits are in English, with the original media URLs, start offsets and 30-second station ID.

## Publish and edit

GitHub Pages publishes the `main` branch from `/docs`. Click the top-right corner of the station to open the [schedule editor](https://indexmod.github.io/onair/admin/). It loads the current 24-hour schedule. After editing a slot, save it and download the schedule. Replace [docs/schedule.json](docs/schedule.json) while signed in to GitHub with write access. **Edit on GitHub** opens the same file in GitHub’s editor.

The [editor](https://raw.githubusercontent.com/indexmod/onair/main/docs/admin/index.html) can also open a downloaded schedule offline.

The list uses Europe/Moscow station time, independent of the listener’s display timezone. A slot marked **Booked** returns to **Free** on the next station date. Its last programmed content stays in rotation until replaced. The published page checks for updates once a minute while open, subject to GitHub Pages’ cache.

## Playback

Click anywhere on the public screen to start audio. The listener’s system clock determines the position into an hour. Direct MP3 and M4A links play through the browser. The guide rotates through all 24 slots, showing **NOW** for the current audio, **SOON** for the next hour and **LATER** for subsequent hours.

For a program with a legacy YouTube URL, add a direct HTTPS audio link in the editor. The original URL stays in the schedule as a reference. During slots without audio, the station plays the configured archive mix, and the main title reflects that audio once it starts. The station ID occupies the final 30 seconds of each hour.

## Domain

The initial URL is [indexmod.github.io/onair](https://indexmod.github.io/onair/). When moving to `onair.indexmod.press`, set the custom domain in GitHub Pages and configure its DNS record. Site paths are relative and will work under either URL.

## Checks

```sh
node --test
```
