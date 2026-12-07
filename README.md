# Indexmod on air

A 24-hour internet radio station based on [Radio Ogonek](https://github.com/indexmod/playlist). The public app is in `docs/`. The test rotation fills 48 half-hour slots using 20 episodes of [NHK World-Japan’s Design × Stories](https://www3.nhk.or.jp/nhkworld/en/shows/design_stories/). Each episode airs two or three times, at least eight hours apart. Availability follows NHK’s on-demand archive.

## Publish and edit

GitHub Pages publishes the `main` branch from `/docs`. Click the top-right corner of the station to open the [schedule editor](https://onair.indexmod.press/admin/). Cloudflare Access handles sign-in. While the Access session is valid, the editor opens directly.

Use **Save** or **Clear slot** to update [docs/schedule.json](docs/schedule.json). Under **Schedule file**, open and publish a JSON file or download a copy. Cloudflare’s Worker writes the JSON with a GitHub token held as a server secret.

The schedule uses Europe/Moscow time. Existing hourly schedules load as two half-hour slots per hour, with the second starting 30 minutes into the original source. Open public pages check the current JSON on GitHub every 20 seconds.

## Playback

Click the public screen to start audio. Programs start on the hour and half-hour. At :28 and :58, the radio plays the four 30-second files listed in `jingles` in [docs/schedule.json](docs/schedule.json). For this test, two Indexmod on air jingles alternate in order A, B, A, B.

Set **Source link** to a YouTube video or a direct media file. For an NHK episode, put its public page in **Source link** and the HLS playlist in **Direct media link**. The direct media link takes precedence. When a slot has no source, the station plays the reserve mix. For a program based on an encyclopedia article, set **Indexmod article** to its link. Program titles link only to that article.

## Domain

The station is published by GitHub Pages at [onair.indexmod.press](https://onair.indexmod.press/). A Cloudflare Worker at `onair-api.indexmod.press` serves the editor and listener counts. The listener line groups active playback sessions by Cloudflare’s country code. Multiple tabs in one browser share an anonymous identifier that rotates daily. Stale sessions drop out of the count after 90 seconds.

## Worker setup

1. Deploy with `wrangler deploy`. The configuration provisions the custom domain and D1 binding.
2. Apply the database migration with `wrangler d1 migrations apply LISTENERS --remote`.
3. Configure one Cloudflare Access application for `onair-api.indexmod.press/admin/` and `onair-api.indexmod.press/api/editor`. Allow your editor account. Set `ACCESS_TEAM_URL` to the Access team’s HTTPS URL and `ACCESS_AUD` to the application’s audience tag. Leave `/api/listeners` public.
4. Set `GITHUB_TOKEN` with `wrangler secret put GITHUB_TOKEN` or the Worker’s **Variables and Secrets** settings. Use a fine-grained GitHub token with **Contents → Read and write** for `indexmod/onair` only.

## Checks

```sh
node --test
```
