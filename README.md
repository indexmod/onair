# Indexmod on air

A 24-hour internet radio station based on [Radio Ogonek](https://github.com/indexmod/playlist). The public app is in `docs/`. The test rotation fills 48 half-hour slots using 20 episodes of [NHK World-Japan’s Design × Stories](https://www3.nhk.or.jp/nhkworld/en/shows/design_stories/). Each episode airs two or three times, at least eight hours apart. Availability follows NHK’s on-demand archive.

## Publish and edit

GitHub Pages publishes the `main` branch from `/docs`. Click the top-right corner of the station to open the [schedule editor](https://onair.indexmod.press/admin/).

1. In [GitHub’s token settings](https://github.com/settings/personal-access-tokens/new), create a fine-grained token for the `indexmod` owner. Select only `onair` and grant **Contents: Read and write**.
2. Enter the token in the editor and select **Connect GitHub**. The editor keeps the token in memory for the current tab and sends it only to GitHub.
3. Use **Save** or **Clear slot** to update [docs/schedule.json](docs/schedule.json) immediately. To publish an imported JSON file, use **Open schedule.json**, then **Publish draft**. Use **Download schedule.json** to keep a copy.

The [editor](https://raw.githubusercontent.com/indexmod/onair/main/docs/admin/index.html) can also open a downloaded schedule offline.

The public clock, guide and schedule editor use one shared UTC schedule, independent of any listener’s device timezone. The former Moscow schedule was shifted by six half-hour slots so that every broadcast retained its actual start instant. Existing hourly schedules load as two half-hour slots per hour, with the second starting 30 minutes into the original source. Open public pages check the current JSON on GitHub every 20 seconds. A save also sends an immediate refresh signal to other radio tabs in the same browser.

## Playback

Click the public screen to start audio. Programs start on the hour and half-hour. At :28 and :58, the radio plays the four 30-second files listed in `jingles` in [docs/schedule.json](docs/schedule.json). For this test, two Indexmod on air jingles alternate in order A, B, A, B.

Set **Source link** to a YouTube video or a direct media file. For an NHK episode, put its public page in **Source link** and the HLS playlist in **Direct media link**. The direct media link takes precedence. When a slot has no source, the station plays the reserve mix. For a program based on an encyclopedia article, set **Indexmod article** to its link. Program titles link only to that article.

## Domain

The station is published by GitHub Pages at [onair.indexmod.press](https://onair.indexmod.press/). Cloudflare manages the subdomain record.

## Checks

```sh
node --test
```

## Listener countries and say hello

Active listeners are grouped by country below the program guide. Playback sends a heartbeat every 30 seconds; multiple tabs in one browser count as one listener. Sessions expire after 90 seconds. Country comes from Cloudflare; IP addresses are not stored in the application database.

The borderless **say hello** field holds one shared phrase. Anyone can replace it with up to 7 words (140 characters) and press Enter, or submit an empty field to clear it. Escape discards a draft. The last phrase is stored in D1 and refreshed every 5 seconds without interrupting an edit.

The public API runs at `onair-api.indexmod.press`. Its D1 binding is `LISTENERS`, database `onair-listeners`. Both SQL migrations in `worker/migrations` are required. The server editor is separate from these public features; its credentials must be configured before using `/admin/`.
