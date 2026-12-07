# INDEXMOD ON AIR

A static 24-hour internet radio station based on [Radio Ogonek](https://github.com/indexmod/playlist). The public app is in `docs/`. The initial schedule is a copy of the 24 programs in Ogonek’s public feed on 7 December 2026. Program titles and credits are in English, with the original media URLs, start offsets and 30-second station ID.

## Publish and edit

GitHub Pages publishes the `main` branch from `/docs`. Edit [docs/schedule.json](docs/schedule.json) while signed in to GitHub with write access, or use the internal editor to prepare the file. The editor runs in the browser. The GitHub account controls access to publishing.

From the repository root, serve the files locally with a static file server:

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [the schedule editor](http://127.0.0.1:8080/tools/editor.html). Edit an hour, select **Save**, then **Download schedule.json**. Replace `docs/schedule.json` with that file and commit to `main`. **ON AIR** opens the local preview in a separate tab and leaves any existing public stream alone.

The list uses Europe/Moscow station time, independent of the listener’s display timezone. A slot marked **Booked** returns to **Free** on the next station date. Its last programmed content stays in rotation until replaced. The station ID occupies the final 30 seconds of each hour. The published page checks for updates once a minute while open, subject to GitHub Pages’ cache.

## Playback

The listener’s system clock determines the position into an hour. Direct MP3/M4A playback uses the browser media player. When autoplay is blocked, select the hemisphere. For a YouTube slot, select the hemisphere to open the visible embedded player. YouTube ads, unavailable embeds, buffering, and browsers without modern JavaScript or media support can affect playback and alignment.

During a short program the configured fallback can play until the next boundary. When a source is seekable, the site rejoins at the live position after the page becomes visible again. An HTTPS media URL that allows embedded playback and seeks gives the best results.

## Domain

The initial URL is [indexmod.github.io/onair](https://indexmod.github.io/onair/). When moving to `onair.indexmod.press`, set the custom domain in GitHub Pages and configure its DNS record. Site paths are relative and will work under either URL.

## Checks

```sh
node --test
```
