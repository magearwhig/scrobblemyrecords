# Forgotten Artists

Status: Built 2026-12-01 (branch `feat/forgotten-artists`), not merged. Follow-up ideas below are open.

## What shipped

What to Play → Forgotten Favorites gains a **Tracks | Artists** switch (`?view=artists` in the address).
The Artists view lists artists with at least N scrobbles (default 50) and none in the dormant period
(default 1 year), counted by play identity (`StatsService.getForgottenArtists`,
`services/forgottenArtists.ts`, `GET /api/v1/stats/forgotten-artists`).

Each row:

- Scrobbles and last scrobble ("last scrobbled", not "last played": the history can't say when a record was played)
- Listening days across years, so a lasting favorite reads differently from a binge
- Peak years (the top year plus neighbouring years with at least half as many scrobbles) and rank among all artists that year
- **Start with**: most-played album and track
- **On your shelf**: the most-played record you own (or any you own), Open record, Add to crate, records owned
- Spotify, and **Hide**, which shares Discovery's hidden-artists list (already backed up; unhide in Settings → Filters)

Filters: not scrobbled in (6 months to 5 years), minimum plays (25 to 200), only artists I own.
Sorts: plays, longest forgotten, listening days, records owned, name.

On real data (1 year, 50+): 66 artists, 3 of them already hidden (podcasts), 24 with records on the shelf;
about 90 ms per request once the play identity resolver is warm.

ArtistLink and TrackLink now pass the page's own address (`returnTo`), so Back from an artist or track page
returns to the exact tab and view.

## Follow-up ideas (from the peer review, not built)

1. **Pick three for tonight**: sample three owned forgotten artists and save their records to a crate.
2. **Loved it, never owned it**: when the favorite album isn't owned, show wishlist or monitoring status and an add/monitor action.
3. **Snooze** separately from Hide ("try again next month"), with undo.
4. **Memory cue**: "you also played X heavily in 2007". Possibly noisy: shared years don't mean similar music.
5. **Fading artists**: still played, but far below their peak (e.g. top-10 artist now a few scrobbles a year).
6. Forgotten Favorites (tracks) has the same 5-minute cache as artists did before the fix: a sync doesn't refresh it until the cache expires. Add the history (`lastSyncTimestamp`, `totalScrobbles`) to its cache key too.
