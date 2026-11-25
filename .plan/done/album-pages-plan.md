# Album and record pages: one overview, one scrobble screen

Status: complete 2026-11-25. Step 1 merged (#37); steps 2 and 3 on
`feat/album-your-records`.

## Problem

The artist page listed albums only from plays, so a record you own but never
scrobbled didn't appear, and an artist you only own had an empty page. More
broadly the app has two album pages that each tell half the story:

- **Album page** (`#album`): the music, by artist and album name. Works for
  albums you don't own, merges every version you've played. Linked from every
  stats and history list.
- **Release Details** (`#release-details`): one Discogs pressing, by release
  id. Tracklist, sides, timing and scrobbling, plus marketplace, crates and
  discard pile, which all belong to a pressing. Also opened for records you
  don't own (Check Record, Recommendations).

Merging them into one page would mean choosing a copy before scrobbling when
you own two pressings, and an unowned album has no tracklist to scrobble from.

## Decision

One album overview, one per-record scrobble screen, one artist page that
covers both collection and listening (peer reviewer agreed).

Rule: plays belong to the album, never to a copy. Scrobbles don't say which
copy was played, so copy-level play counts are never added up.

## Steps

1. **Artist page covers collection and listening.** `getArtistDetail` lists
   owned records with no plays (via `identity.ownedByArtist`, one row per
   record by `recordKey`) after the played albums, with `playCount: 0` and
   `lastPlayed: null`; works without a history index. The page shows "Not
   played yet", hides the listening arc for them, and has an All / In
   collection filter. The album page opens for an owned record with no plays
   (it used to answer "not found", which the new rows exposed). Done
   2026-11-25.
2. **Album page lists your records.** "In Your Collection" becomes "Your
   records": every owned copy (from the server, via play identity), each with
   a "Scrobble this record" action that opens Release Details for that
   release. Release Details links back to the album overview. Unowned albums
   unchanged.
   Done 2026-11-25: `identity.ownedCopies(artist, album)` (the owner first,
   then records named as the album or linked to it by a mapping, then other
   copies of the owner); `AlbumDetailResponse.records`. Release Details
   already linked back ("Listening stats", "Back to Album").
3. **Consistent links.** Album titles always open the overview; scrobble and
   manage actions open the record. Album and release go in the URL (keeping
   the localStorage fallback) so reloads, back links and new tabs work.
   Done 2026-11-25 (design agreed with the peer reviewer):
   `utils/detailLinks.ts` builds `#album?artist=&album=` and
   `#release-details?id=` links with `from` (the page's route) and `returnTo`
   (its own address, one level deep, validated against known routes), and
   every entry point uses `openAlbum` / `openRecord`. Both pages follow the
   URL (storage only for older links) and reload on hashchange. `AlbumLink`
   is a real link (new tabs). Dashboard rows open the album, with a record
   button for owned ones; Dusty Corners titles link to the album. Release
   Details asks `GET /collection/release/:id/owned`, so a record opened from
   its URL keeps its crate and discard controls. The collection's view
   snapshot survives the record's album page.

## Step 1 notes

Real data (copy): 65 artists gain records they own but never played (e.g.
Andrew Bird's *Hark!* and *Inside Problems*), 14 artists you only own now list
their records. Spot-checked ten: none were in the scrobble history under any
spelling, so they are real gaps, not matching misses.

## Step 2 notes

`CollectionItem.id` is the Discogs release id, so two copies of the same
pressing are one row (Release Details is per pressing anyway). Real data
(copy): all 1,194 owned releases list themselves on their album page; 17
albums show two pressings (e.g. Pinkerton 2013 MoFi and 2016). Doolittle and
Doolittle 25 show together because an album mapping merges them.

## Step 3 notes

- Left as before: artist, track and label pages still go back by route
  only (`from`), so returning to Release Details from them relies on the
  stored release (kept in step with the page).
- Seen while checking, also on main: returning to the collection after
  scrolling the grid by script landed at the top. Not investigated; may be
  an artefact of scripted scrolling.
