# Compound artist credits

Status: Complete -- built 2026-12-18 on branch feat/compound-credits, shipped 2026-12-22 in one PR with Playlists; follow-ups on the branch: split records link to each artist's page, and a link can credit plays scrobbled under the wrong artist to the record's artist on that album only (RTJ4 as El-P). All six parts, see "As built". Decisions taken 2026-12-18; none open.

## Why

The owner added *And We Are Here* by "M Slago, Homeboy Sandman" and wanted it to appear under Homeboy Sandman. Three different settings were confused along the way:

| Setting | What it does | Where |
|---|---|---|
| Artist mapping | Changes the name **sent to Last.fm** (Discogs name → Last.fm name). As a side effect, the record joins that artist on their page. | Settings → Mappings → Artist Name Mappings |
| File under | Changes only where an artist files in the **Pocket List PDF**. | Settings → Filing |
| Compound artist mapping | Splits a credit into its artists **for stats**: plays count toward each artist, and nothing about scrobbling changes. | Settings → Mappings → Compound Artist Mappings |

What the owner wanted is the third. It already exists (see `.plan/done/mapping-resolution-plan.md`), but:

- **Auto-detect only scans album mappings**, so a collaboration with no album mapping is never split. That includes this record, and most of the collection's collaborations.
- **Settings can't add one by hand.** The route exists (`POST /api/v1/compound-artist-mappings`); the page only has Auto-Detect and Delete.
- **Artist mappings have been doing compound mappings' job.** For a collaboration, the owner has had to change the scrobbled name just to see the record under an artist.

The owner's main worry is **double counting**: a play credited to two artists must never count twice in a total.

## Where things stand (checked 2026-12-18, real data, read only)

- The collection has 1,206 records; 41 are credited to several artists (Discogs joins them with ", ").
- 1 has a compound mapping: "M Slago, Homeboy Sandman", added by hand through the API on 2026-12-18. It shows on both artists' pages with its 13 plays and still scrobbles under the full credit.
- 15 use an artist mapping instead, so they scrobble under one name:

| Discogs credit | Scrobbles as |
|---|---|
| Aesop Rock, Blockhead | aesop rock |
| Aesop Rock, Homeboy Sandman | lice |
| Aesop Rock, Homeboy Sandman, Lice (9) | lice |
| Aesop Rock, Tobacco (3), Malibu Ken | malibu ken |
| Billy Woods, Kenny Segal | billy woods |
| David Bazan, Sean Lane (3) | David Bazan, Sean Lane |
| Gustav Holst, Sir Malcolm Sargent, London Symphony Orchestra, London Symphony Chorus | john williams/boston pops (Gustav Holst since 2026-12-18) |
| Homeboy Sandman, Edan | homeboy sandman |
| Homeboy Sandman, Jack Splash | homeboy sandman |
| Homeboy Sandman, SonnyJim | homeboy sandman |
| Jens Lekman, Annika Norlin | jens lekman |
| MC Breed, DFC (2) | MC Breed |
| Open Mike Eagle, Kenny Segal | open mike eagle |
| Screaming Females, Swearin', Upset (5), Waxahatchee | Screaming Females |
| Teenage Fanclub, Jad Fair | teenage fanclub & jad fair |

- The other 25 have neither, so they count only under the full credit.
- 21 compound mappings exist in all, mostly auto-detected from album mappings (Dr. Dre, Ice Cube; Snoop Dogg, Tray Dee; …).

**Where compound credits are split today.** Each place calls `ArtistNameResolver.resolveArtistMulti` or `StatsService.isArtistMatch` directly, outside play identity:

| Where | Function | How a split credit counts |
|---|---|---|
| Top Artists | `StatsService.getTopArtists` | A play for each artist (by design) |
| New Artists details | `getNewArtistsDetails` | Each artist |
| History → Artists | `getHistoryArtists` | Each artist |
| Artist page | `getArtistDetail` | The artist's plays and albums include the credit |
| Label page | `getLabelDetail` | Each artist credited; the label total counts a play once (tested) |
| Track page | `getTrackDetail` | Artist match |
| Rankings over time | `RankingsService.getRankingsOverTime` | Each artist |
| Missing Artists (Discovery) | `AnalyticsService.getMissingArtists` | Owned-artist check |
| Artists list and unique artists | `ScrobbleHistoryStorage.getArtistsPaginated`, `getUniqueArtists` | Each artist |

**Why artist mappings ended up doing this job.** When an album mapping links plays under one name to a record credited differently, `ArtistNameResolver.detectMissingScrobbleMappings` creates an artist mapping on the next server start (`server.ts`, "Auto-detect and create missing artist mappings from album mappings"). Three suggestion routes (`suggestions.ts` ~1528, ~1608, ~1661) do the same. From then on the record **scrobbles under the old plays' name**.
- 17 artist mappings were created within seconds of their album mapping, including all three Homeboy Sandman collaborations, Aesop Rock/Blockhead, Open Mike Eagle/Kenny Segal and Jens Lekman/Annika Norlin.
- Removing such an artist mapping in Settings doesn't stick: the next start creates it again.
- Example: Holst's *The Planets* (LSO, Sargent) has an album mapping from 44 plays of "John Williams/Boston Pops – The Planets" (2009–2014, a different recording). The artist mapping that came with it (2026-02-14) scrobbles the record as John Williams/Boston Pops.

Play identity (`services/playIdentity/`) doesn't know about compound credits: `p.artistKey` is the whole credit. `identity.ownedByArtist` keys records by the whole credit. So by reading the code, **a record you own but have never played doesn't show on a component artist's page**. Not yet tested.

## Measured impact (2026-12-18)

Measured on a copy of the real data with all 40 unsplit collaborations split, through the running app's own endpoints:
- **Totals don't change.** Scrobbles: all-time 67,068 and this year 9,000, before and after.
- **All-time Top Artists (top 150) doesn't change.**
- **This year's Top Artists:** Czarface #72 → #45 (+15 plays, *Czarface Meets Frankie Pulitzer*), and Kenny Segal enters at #55 (39 plays). Everyone below moves down one, and Snoop Dogg drops off the bottom of the top 150. The sum of the list grows by 37, which is expected for a list by artist and is not a total.
- **History's artist count:** 2,751 → 2,753.
- Only about 120 past plays were scrobbled under a full collaboration credit:

| Credit | Plays under the full credit |
|---|---|
| Homeboy Sandman, SonnyJim | 35 |
| Billy Woods, Kenny Segal | 24 |
| Czarface, Frankie Pulitzer | 15 |
| Open Mike Eagle, Kenny Segal | 15 |
| M Slago, Homeboy Sandman | 13 |
| Max Romeo, The Upsetters | 9 |
| Teenage Fanclub, Jad Fair | 6 |
| Homeboy Sandman, Edan | 3 |

  The rest of each collaboration's plays sit under one artist's name (artist mappings, or the name Last.fm got). The visible effect of splitting is mostly that each record shows on every credited artist's page.

## Decisions (owner, 2026-12-18)

1. **Collaborators count in every list by artist**: Top Artists, rankings, History's Artists and artist pages, not only on artist pages.
2. **Unique artist counts follow the rule** ("A, B" adds A and B, not the credit). The measured effect is +2, so this isn't a question any more.
3. **The 15 collaborations with artist mappings default to "Both"**: they keep their scrobble name, and this app credits every artist on the record.
   - Group names keep their artist mapping only: Lice (both Lice credits), Malibu Ken, Teenage Fanclub & Jad Fair.
   - "Both" needs Part 1's record-based credit: plays that land on a split record (through an album mapping or the record's own name) count for the record's artists, whatever name they were scrobbled under.
4. **Credits that aren't collaborations aren't split.** Auto-detect leaves them unticked:
   - same person, two names: The Genius / GZA, RZA / Bobby Digital, Terence Trent D'Arby / Sananda Maitreya;
   - an artist with their band, or a group with its members: Prince / The New Power Generation, Max Romeo / The Upsetters, Mos Def / Talib Kweli / Black Star.
   
   Same-person pairs should be artist aliases, so a play never counts twice for one person.
5. **Holst, and classical in general:** for classical the owner cares which piece it is, not the performance. So plays of any recording of a piece should count toward the record.
   - **Kept:** the album mapping that counts the 44 John Williams/Boston Pops plays of *The Planets* (2009–2014) as the LSO record.
   - **Changed 2026-12-18 (real data, with the owner's OK):** the record's artist mapping, from "john williams/boston pops" to **Gustav Holst**. Plays already sent (14) stay as they were.
   - **Side effect, until Part 6:** the artist mapping and the album mapping both make their names the same artist as the record's credit. So Gustav Holst, John Williams/Boston Pops and the credit are now one artist, named "john williams/boston pops" (the spelling with the most plays). Part 6's "not the same artist" fixes the name.
   - **Later, after Part 6:** link the 19 "Gustav Holst – Holst: The Planets" plays (2025–2026) and the 38 "London Symphony Orchestra – The Planets" plays (2010–2011) to the record, without merging the artists. The record goes from 58 to 115 plays. The owner chose to wait so the LSO isn't merged with Holst.

## The rule

- **Lists by artist** credit every artist a play names: Top Artists, History's Artists, artist pages, rankings. In these, a play of "A, B" counts once for A and once for B. That's the point.
- **Anything that adds plays up** counts each play once: total scrobbles, a label's total, a period's total, Wrapped totals, an album's or a record's plays, and the top-artist percentage of a total. Summing a by-artist list must never stand in for a total.
- **Counting artists** (unique artists, new artists): A and B each count as an artist, and the full credit doesn't count as a third.
- **Scrobbling** never changes. Only an artist mapping changes the name sent to Last.fm.

## Plan

### Part 1: compound credits in play identity

AGENTS.md says counting and ownership go through play identity, and that the resolver should be extended when it can't answer something. Compound splitting is the exception today.

- Add the play's credited artists to a resolved play: `p.creditedArtists`, each with its key and display name. A play that isn't split has one. `p.artistKey` stays the whole credit, so albums and tracks group as they do now.
- **Record-based credit:** a play that resolves to an owned record whose credit is split counts for the record's artists. This applies whether the play was scrobbled under the full credit, under one artist (an artist mapping), or under another name linked by an album mapping. That's what makes "Both" (Decision 3) work.
- A credit whose parts are aliases of one artist credits that artist once.
- `identity.ownedByArtist(name)` also returns records whose credit is split into that artist (fixes the unplayed record).
- Move the places in the table above to read from it. Remove `StatsService.isArtistMatch`'s own compound branch and the direct `resolveArtistMulti` calls.
- Add a compound record to the contract test fixture (`tests/backend/playIdentity.contract.test.ts`). Every page must count it by the rule above.
- Bump `WARM_CACHE_VERSION`: cached stats group plays differently.

### Part 2: double-counting audit

- For every place in the table, plus Wrapped, the stats overview, the Home page, Collection play counts, Forgotten Favorites and Emerging Favorites, write down which side of the rule it's on.
- Add a test for each total: a fixture with one play of "A, B" adds 1 to every total and 1 to each of A and B.
- Report any place that double counts today before changing it.

### Part 3: find collaborations in the collection

- Auto-detect also reads the collection's credits, splitting on ", " only, the way Discogs joins artists. Discogs "(N)" suffixes come off each part; "Bobby Bare, Jr." isn't split (`NAME_SUFFIX`).
- Credits from scrobble history aren't auto-detected: Last.fm names are free text.
- **Nothing is applied without you:** auto-detect lists what it found, and you tick what to split. A credit you removed before stays dismissed.
- A credit that already has an artist mapping is shown with a note saying how it scrobbles, and isn't changed (see Part 5).

### Part 4: add and edit by hand

- **Settings → Mappings → Compound Artist Mappings:**
  - an **Add** form: the credit (with a collection/history typeahead) and its artists, pre-filled by splitting on ", ";
  - an **Edit** for the artist list.
- The help text explains the three settings in one line each and links between them.
- **The record's page:** for a split credit, it shows "Counts for A and B" next to "scrobbles as …", with a link to the setting. For a credit not yet split, it offers "Count for each artist".

### Part 5: your existing collaboration artist mappings

Per Decision 3, the default for the 15 is **Both**. That means adding a compound mapping and keeping the artist mapping. The exceptions are the groups (Lice ×2, Malibu Ken, Teenage Fanclub & Jad Fair), which are left as they are.

A one-time list in Settings shows the 15 with these defaults ticked, so you can change any before applying. It covers:
- **Keep:** the scrobble name only.
- **Split:** remove the artist mapping, so it scrobbles under the full credit, and add a compound mapping.
- **Both.**

Past scrobbles keep the name they were sent under.

### Part 6: stop creating artist mappings without asking

The root cause of the confusion. Linking old plays to a record must not change how the record scrobbles.
- **On server start:** remove the step that creates artist mappings from album mappings (`detectMissingScrobbleMappings` in `server.ts`).
- **Suggestion routes:** the three in `suggestions.ts` stop creating one too.
- **When an album mapping links a different artist name**, the album mapping dialog asks: "Also scrobble this record as X?" The answer is no unless you tick it.
- **Removing an artist mapping in Settings sticks.**
- **Linking plays to a record mustn't make the artists one artist unless you say so.** Today a linked album mapping unions the plays' artist with the record's credit everywhere (`ArtistNameResolver.rebuild`, step 3).
  - That's right for spellings ("the arcade fire") and wrong for different performers of one classical piece (John Williams/Boston Pops vs the LSO).
  - The album mapping dialog asks "Are these the same artist?" when the names differ.
  - Existing links are listed with the answer the app assumed ("yes"), so you can change it.
  - The play still counts toward the record either way.
- **Classical works:** count a piece, whoever plays it. Linking any recording's plays to the record must not merge performers; see Decision 5.
- **Other automatic mappings:** Part 5's list also shows the other artist mappings created automatically from album mappings for records that aren't collaborations. You choose there whether to keep each. Examples:
  - Holst → John Williams/Boston Pops (already changed to Gustav Holst);
  - Arcade Fire → "the arcade fire";
  - Notorious B.I.G. → "the notorious b.i.g.".
  - The album mapping that counts the old John Williams/Boston Pops plays as your LSO record stays (Decision 5).
  - Nothing changes until you decide.
- Tests: a restart doesn't recreate a removed artist mapping; creating an album mapping doesn't create an artist mapping unless asked.

## Tests

- Play identity:
  - `creditedArtists` for a split credit, an unsplit credit, a credit with an alias, and a Discogs "(N)" suffix;
  - `ownedByArtist` returns an unplayed split record.
- Contract test: one play of "A, B" on every page; totals +1, A +1, B +1.
- Auto-detect:
  - reads the collection;
  - doesn't split "Bobby Bare, Jr.";
  - doesn't split on "&";
  - respects dismissed credits;
  - doesn't touch credits with an artist mapping.
- Page tests for the Add/Edit form and the record page line.

## Open questions for the owner

None. All decided 2026-12-18 (see "Decisions").

## Not in scope

- Changing what's scrobbled, or rewriting past scrobbles.
- Featured artists in track titles ("feat. X").

## As built (2026-12-18, branch feat/compound-credits)

**Play identity** (`services/playIdentity/index.ts`)
- `PlayIdentity.artistKeys` and `AlbumIdentity.artistKeys`: a split credit's artists (`ArtistNameResolver.splitCredit`, by the credit as given or without Discogs numbers, never through an alias, so a play scrobbled as Lice stays Lice's), else `[artistKey]`. A play that resolves to an owned record whose credit is split takes the record's artists instead of the scrobbled one. `artistKey` is unchanged, so albums and tracks group as before.
- `ownedByArtist` lists a split record under each of its artists, played or not. New: `mayCredit(key)` (a quick filter for pages that skip other artists' albums, including track mappings that move plays onto a split record) and `artistKeysOf(artist)` for plays with no album. `ResolvedPlay.artistKeys` carries them to the read model.

**Lists by artist** use `artistKeys`: Top Artists (and its warm cache), new artists, History's Artists, the artist page, the track page, label pages, Forgotten Artists, Emerging Favorites, rankings (now through the shared `PlayIdentityService`), Wrapped (totals once, each artist once in the artist count and new artists), and the suggestions analytics and Missing Artists counts (`AnalyticsService.artistStats`). `ScrobbleHistoryStorage.getUniqueArtists` and `getArtistsPaginated` (name-level, outside play identity) are gone. Removed `StatsService.resolveArtistNames`; `isArtistMatch` splits only by `splitCredit`.
- The collection decides whose a split record's plays are: `StatsService.setCollectionLoader` feeds Top Artists, new artists and the track page; the warm cache stores a `collectionFingerprint` ('' with no collection). `WARM_CACHE_VERSION` 11.
- The track page opened from a collaborator's page ("Blockhead", "Garbology") matches the same owned record or an album of that name among the artist's credited plays.
- Forgotten Artists and Emerging Favorites name a credited artist by their own name when a play is split (the credit can also be another name for one of them).

**Linked plays** (Part 6)
- Album mappings no longer create artist mappings (server start and the three suggestion routes; `detectMissingScrobbleMappings` deleted). `POST /suggestions/mappings/albums` takes `scrobbleAs` (an artist mapping from the record's credit to the plays' name, only for the same artist) and `sameArtist`.
- `AlbumMapping.sameArtist: false`: the link counts plays toward the record but `ArtistNameResolver.rebuild` doesn't join the names. Kept when an album version is merged into the link or the same link is saved again (artist page merges). `PUT /suggestions/mappings/albums/same-artist` changes it. Both are in the warm cache and play identity fingerprints.
- The link dialog (`useLinkArtistsModal`, used by the album history, Missing Albums and Discovery) asks when the names differ (case, a leading "The", punctuation and Discogs numbers don't count): same artist (ticked), also scrobble (unticked, off for different artists).
- Settings → Mappings → **Plays linked to a record by another name** (`LinkedPlaysCard`): a Same artist checkbox per link (compilations and spelling-only differences left out), and the scrobble names older versions made when plays were linked, with "Scrobble as <credit>" to undo (spelling fixes left out).
- Mapping changes clear the history index kept without excluded artists (`historyStorage.invalidateCache`), in the suggestion routes and through the compound router's `onChange`.

**Records by several artists** (Parts 3 to 5): compound auto-detect no longer applies at server start. `GET /compound-artist-mappings/candidates` lists credits from the collection, then from album mappings' history artists, with their records, scrobble name and whether the parts are one artist; `POST /dismiss` never splits a credit (under any spelling). Settings card `CompoundArtistsCard` (replaces the old Auto-Detect section): splits with Edit and Stop splitting, Add by hand (artists filled in from the credit), Find collaborations with ticks (ticked when it scrobbles under its own name or its first artist, unticked for another name such as Lice or Malibu Ken and for one artist under two names) and "Scrobble as the full credit". The record page shows "counts for A and B" or **Count for each artist**.

**Artist links** (2026-12-18): a split credit links to each artist's page, not the credit's (the credit's page is the first artist's, so Blockhead couldn't be reached from *Garbology*). `ArtistCreditLinks` (one shared load of the splits, `utils/artistCredits.ts`; the API's split changes tell it through `compoundMappingsChanged`) is used where a name is a record's credit or a scrobbled album or track artist: the record and album pages, track page, collection, wishlist, crates, discard pile, value pages, History's albums and tracks, Stats and Wrapped album and track rows, label albums, seller matches. Lists of single artists (Top Artists, Forgotten, Missing and new artists, a label's artists) keep `ArtistLink`. Only a split you made splits a credit; a comma alone never does.

**Checked on a copy of the real data** (branch server against the running app): totals identical (67,068 all time, 9,000 this year, 8 new artists this month); this year's Top Artists identical; all-time Top Artists changed only through old band-name splits (below). Splitting *Garbology* on the copy gave Blockhead 397 plays (Garbology 303). Find collaborations listed 40 credits; Linked plays 38 links.

**Found in the data, for the owner**
- Old auto-detected splits of band names joined by "&"/"and" (the rule now forbids them): ted leo and the pharmacists, ted leo & the pharmacists, peter bjorn and john, margot & the nuclear so and so's, teenage fanclub & jad fair. With record-based credit, Margot & The Nuclear So And So's now splits into two artists in all-time Top Artists. Fix: Stop splitting each.
- An artist mapping "Various" → "tha dogg pound", made when Tha Dogg Pound plays were linked to a compilation: every Various record scrobbles as Tha Dogg Pound. Undo in Linked plays.
- Jens Lekman and Annika Norlin are one artist because both names' plays are linked to *Correspondence*; untick Same artist on those links.
- Decision 4's credits (The Genius / GZA, RZA / Bobby Digital, Terence Trent D'Arby / Sananda Maitreya, Prince / The New Power Generation, Max Romeo / The Upsetters, Mos Def / Talib Kweli / Black Star) can't be told apart from collaborations by name, so Find collaborations ticks them: use Don't split.

**Peer reviewer**
- Design: agreed; explicit collection rather than a loader inside play identity, rankings through the shared service, a split record replaces the scrobbled artist, an explicit split lookup, no per-name caches.
- Code review, 8 findings, fixed with tests: scrobble-as undid "different artists"; album merges dropped the flag; a collaborator's top-track link found no plays; Forgotten/Emerging named an artist by the credit; analytics counted unique artists by name; a stale history cache after mapping changes; Lice ticked by default; a dismissed credit came back without its Discogs number. Not done: artist-with-band credits ticked by default (no way to tell from names).

**Owner's decisions applied to the real data (2026-12-18, through the app's API; the three mapping files were copied first)**
- Removed the artist mapping Various → tha dogg pound.
- Stopped splitting the five band names (ted leo and the pharmacists ×2, peter bjorn and john, margot & the nuclear so and so's, teenage fanclub & jad fair).
- Marked the jens lekman and annika norlin links to *Correspondence* as different artists.
- Split, keeping the artist mapping ("Both"): Aesop Rock / Blockhead, Billy Woods / Kenny Segal, Open Mike Eagle / Kenny Segal, Homeboy Sandman / Edan, / Jack Splash, / SonnyJim, MC Breed / DFC, Screaming Females / Swearin' / Upset / Waxahatchee, David Bazan / Sean Lane, Jens Lekman / Annika Norlin.
- Don't split: The Genius / GZA, RZA / Bobby Digital, Terence Trent D'Arby / Sananda Maitreya, Prince / The New Power Generation, Max Romeo / The Upsetters, Mos Def / Talib Kweli / Black Star.
- 24 suggested collaborations left for the owner to tick.
- Holst, after Part 6 (owner's OK, 2026-12-18): the John Williams/Boston Pops link marked different artists, and the "Gustav Holst – Holst: The Planets" (19) and "London Symphony Orchestra – The Planets" (38) plays linked to the LSO record as different artists. The record has 115 plays; Gustav Holst, John Williams/Boston Pops and the LSO are separate artists again. The one play of a Planets / Close Encounters disc was left out.
- Result: totals unchanged; Blockhead 399 plays (#24 all time), Kenny Segal 201 (#77); Margot one artist (138); Jens Lekman 524 and Annika Norlin 58; solo Ted Leo 0 (the band's plays count as the band).

**Verification workflow (7 agents, 2026-12-18)**: a double-counting audit, a UI review, a second code review (each finding checked by a skeptic) and a dry run of the decisions on a data copy (totals identical, 67,092; unique artists 2,752 → 2,750, no credit as a third artist). Confirmed and fixed with tests (by two agents in parallel, backend and frontend):
- one owned split record scrobbled under each band's name listed as several albums on artist pages and in History's album counts (now grouped by record);
- the track page from a Top Tracks row found 0 plays for a play scrobbled outside a split record's credit (the track page also counts by scrobbled artist; artist pages still count by credit);
- merging album versions could drop "different artists" (a new link inherits it from another link by the same history artist to the record);
- default ticks: a later part starting with "The " or a part with " & " is left unticked (one artist's name like "Tyler, The Creator", or an artist with their band);
- "Don't split" during a split, a failed scrobble-name removal stopping the loop, empty-state text after a failed load, a stale success message, the "Settings → Filing" wording, and stacked dialogs (`Modal` now has its own title id and a shared scroll lock).
Rejected by the skeptics as intended or not caused by this change: about a dozen, including the otherRecords listing on a page whose total excludes the record's plays (Various, Malibu Ken; unchanged from main).

