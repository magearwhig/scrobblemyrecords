# Emerging Favorites

Status: Built 2026-12-03 (branch `feat/emerging-favorites`). Owner's answers and what shipped at the end.

The opposite of Forgotten Favorites: artists, albums and tracks you've started playing a lot that you hadn't before.

## What the data shows (2026-12-01, last 90 days, read-only check)

- 8 artists whose every scrobble is in the last 90 days with 10+ plays (Thee Sacred Souls 26, The Murder City Devils 23, Czarface & Frankie Pulitzer 15, The Congos, John Holt, U2, Midnight Oil).
- 30 albums new in 90 days with 10+ plays, mostly records bought recently (Trouble Mountain, A Black Mile to the Surface, Doomed!); a few not owned (In Name and Blood, Good American).

Things the design has to handle:

1. **New to your scrobbles isn't always new to you.** U2 and Midnight Oil look brand new but were probably never scrobbled. Say "first scrobbled", not "first heard", and offer Hide (shared with Discovery's hidden artists, as Forgotten Artists does).
2. **A new album by an artist you already love is a different kind of new** (Trouble Mountain by Aesop Rock). Tag it "new from an artist you know", or keep it apart from new artists.
3. **Spelling splits undercount.** "The Murder City Devils" (23) and "Murder City Devils" (12) count as two artists; merged they'd rank first. Depends on the data quality work (see done/data-quality-plan.md).

## Shape

A section with an **Artists | Albums | Tracks** switch:

```
Emerging Favorites   [ Artists | Albums | Tracks ]   First scrobbled in [90 days ▾]   [New | Rising]

 [img] Thee Sacred Souls                       26 scrobbles · first scrobbled Sep 14
       On 9 days since · 6 of the last 8 weeks  ▁▃▅▇▆▇
       Start with: Got a Story to Tell             2 records on your shelf
```

- **New**: the first scrobble is inside the window.
- **Rising**: barely played before (a few stray scrobbles), a lot now.
- Per row: first scrobbled, plays since, weeks you came back (weekly sparkline), where to start.
- Not owned: Add to wishlist or Monitor. Owned: "bought 3 weeks ago" (Discogs date added).
- Counted by play identity (AGENTS.md), with a contract test entry. Reuse the Forgotten Artists pieces (peak/rank logic, Hide, row layout, exact back links).

## Owner's answers (2026-12-03)

1. Where: a Stats page section (after Rankings).
2. Window: 90 days by default.
3. Rising as well as New: yes.

## As built (2026-12-03)

- `services/emergingFavorites.ts` (`findEmergingFavorites`): one pass over the history, every play resolved by
  play identity, tallying artists, albums and tracks. Contract test entries in `playIdentity.contract.test.ts`.
  - **New**: first scrobble inside the window, with 10+ scrobbles in it (artists, albums) or 5+ (tracks).
  - **Rising**: first scrobble before the window, the same minimum in it, and at least 3x (`RISING_RATIO`) as many
    scrobbles in the window as in all the years before.
  - Per row: scrobbles in the window and before, first and last scrobble, listening days, scrobbles per week
    (oldest first, the last week ending now), where to start (artists: top album and track in the window; albums:
    top track), the record you own (most scrobbled, or any by the artist) and records owned (artists). Albums and
    tracks say whether the artist was scrobbled before the window (`knownArtist`).
- `StatsService.getEmergingFavorites`: 5-minute cache keyed by window, minimums, history (sync time, total, and the
  index object, so Unresolved rules count at once) and play identity rules. Artists hidden in Discovery are left
  out of every list, hidden albums from albums. Each list is cut to 100.
- `GET /api/v1/stats/emerging-favorites?windowDays=90` (7 to 3650 days).
- `EmergingFavoritesSection` on the Stats page: loads when scrolled into view; Artists | Albums | Tracks,
  New (n) | Rising (n), window (30 days, 90 days, 6 months, year); six rows, then Show all. Rows: picture, name,
  "From an artist you know" / "New artist", scrobbles and first scrobble (New) or scrobbles now and before
  (Rising), days and weeks you came back with a weekly sparkline, Spotify, Hide (artists; reloads so every
  spelling goes), Start with, and On your shelf with Open record and when you added it. An album you don't own
  shows On your wishlist, Monitoring, or Monitor (the local want list; Discogs wantlist writes are left to the
  Wishlist page).
- Real data (2026-12-03, 90 days): 7 new artists and 5 rising (The Murder City Devils first, at 35, now Data Quality
  counts both spellings as one), 26 new albums and 8 rising, 21 new tracks and 8 rising. About 6 s on a cold
  play identity resolver, about 0.1 s after.

## Follow-ups

- Forgotten Artists has the same cache key gap the peer review found here (Unresolved rules move plays without a
  sync); give it the index object too.
- "Bought 3 weeks ago" uses the Discogs date added, which is when it was catalogued, not always bought.
- Add to Discogs wantlist from a row (needs a release pick; Monitor covers it for now).
- A dashboard card with the top two or three, if the section proves useful.
