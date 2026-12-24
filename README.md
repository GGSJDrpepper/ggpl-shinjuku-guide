# GoodGame Poker Live Shinjuku International Visitor Guide

This repository contains a static multilingual visitor guide for GoodGame Poker Live Shinjuku.

The working site is in `outputs/site`.

The GitHub Pages publish copy is in `docs`, because GitHub Pages can publish from the repository root or `/docs` without a custom GitHub Actions workflow.

## Privacy note

The site includes `noindex,nofollow` and `robots.txt` so search engines are asked not to index it. Anyone who has the URL can still open the site.

## Language selection and reception mode

The globe button opens a searchable list of 30 language and regional options. On personal devices the first supported browser language is selected, falling back to English. You can change it at any time.

- [Reception link](https://ggsjdrpepper.github.io/ggpl-shinjuku-guide/?kiosk=1): starts in English on any device. After three minutes without interaction the guide closes dialogs, clears the search, collapses registration steps and returns to the top with today's tournament schedule in English.
- [Personal link](https://ggsjdrpepper.github.io/ggpl-shinjuku-guide/?kiosk=0): uses browser language preferences without the idle reset, including on a personal iPad.

Without an override, iPads use reception mode. The settings do not change the PokerGuild refresh schedule.

## Main files

- `outputs/site/index.html`: page structure and content
- `outputs/site/styles.css`: visual design
- `outputs/site/app.js`: language switching, tournament display, amusement cash game price/rate display, Game ID guide
- `outputs/site/events.json`: PokerGuild tournament data and fixed amusement cash game data
- `outputs/site/tools/`: optional scripts for rebuilding imported data before manual review
- `.github/workflows/update-pokerguild-events.yml`: scheduled and manual PokerGuild tournament updater
- `docs/`: GitHub Pages publish copy

When updating the site, copy `outputs/site` into `docs` before pushing to GitHub.

## Tournament Updates

The public guide reads the latest published `docs/events.json` file. GitHub Actions refreshes the tournament data from PokerGuild four times per day: 00:00, 06:00, 12:00, and 18:00 in Japan time.

The update script reads the next 14 days (plus today, Japan time) from the [PokerGuild Shinjuku club page](https://pokerguild.jp/en/clubs/goodgame-poker-live-shinjuku-ehd6s3). It uses individual tournament pages for re-entry and ranked prize details where published. Failed or empty imports leave the last published data intact. After the import the workflow requests a Pages build.

The amusement cash game section is fixed store-rule data. It is not updated from the live ring-game table sheet.

For urgent updates, run the workflow manually: `Actions` → `Update PokerGuild tournament data` → `Run workflow`. GitHub Pages usually reflects the new JSON within a few minutes.

While visible, the guide checks the published schedule every five minutes, at midnight in Tokyo and when the page resumes or reconnects. Opening `index.html` directly uses the public GitHub Pages feed, so it also needs an internet connection. The displayed time is the last successful PokerGuild import (JST), not the browser check. Failed refreshes keep the previous schedule and timestamp.
