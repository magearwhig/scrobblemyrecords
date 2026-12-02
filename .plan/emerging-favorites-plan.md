# Emerging Favorites

Status: Idea, 2026-12-01. Not started. Open questions at the end.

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

## Open questions for the owner

1. Where it lives: Stats page section, its own What to Play tab, or a dashboard card.
2. Default window: 90 days?
3. Rising as well as New?
