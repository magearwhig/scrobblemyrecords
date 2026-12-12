# Data Quality

Status: complete 2026-12-02. PR 1 and PR 2 merged (#40); PR 3 (near matches, Ollama judge) and bulk actions built
on feat/data-quality-3. Follow-ups are listed at the end. Design checked by the peer reviewer;
its changes are folded in.

A Settings → **Data Quality** tab that finds artists, albums and tracks counted separately that are the same thing,
and offers **Apply fix** or **Ignore** for each. Examples from real data: "The Murder City Devils" / "Murder City
Devils", "01 Hollow Bedroom" / "Hollow Bedroom", "Blue Pt. II" / "Blue, Pt. 2", "Dilaudid - EP" / "Dilaudid",
"Source Codes" / "Source Tags & Codes".

## Discovery counts (raw scrobble names, 2026-12-01)

Upper bounds, before mappings and play identity; many are already fixed or already counted as one:

| Problem | Raw count | Example |
|---|---|---|
| Artist with and without "The" | 23 | Arcade Fire / The Arcade Fire, Magnetic Fields / The Magnetic Fields |
| Same track spelled differently on one album | 72 | "Comin' Back" / "Comin Back" (trackMatchKey already merges many) |
| Album with and without "- EP" / "- Single" / "[EP]" | 4 | Dilaudid - EP / Dilaudid |
| Numbered track names with a clean twin | 8 | Cerulean Salt (already mapped) |

## Principles

1. **Detect on play identity, not raw names.** Run detectors on the shared read model (AGENTS.md), and only raise an
   issue when the names still resolve to different keys, so anything already fixed disappears. Extend the read model
   with artist and track groups, albumless plays, and *source-name provenance* (every original spelling in a group),
   because a fix has to cover every original spelling, not just the display name. Keep similarity normalization
   separate from identity grouping.
2. **Every fix is a mapping, with an operation journal.** Fixes use the existing mapping services (history artist
   alias, album mappings, track merge, track mapping). Undo is not "delete the mapping": `mergeTracks` re-points other
   mappings and `addAlbumMappings` flattens chains. Record each operation's before and after state of every mapping
   it touched; serialize mutations; revalidate before applying; refuse Undo when later edits conflict. The journal
   and the ignore list go into backups explicitly.
3. **Confidence is narrow.** Rule hits start as **likely**, not certain, until a reviewed real-data fixture shows a
   rule is safe. Guard: "The The", "The Band", real numeric titles ("99 Problems"), live / acoustic / remix / demo
   versions, collaborations, and two different owned releases. Roman numerals only in explicit part numbers
   ("Pt. II"). Shared tracks between two albums support a match but compilations and sparse listening weaken it.
   "Source Codes" style matches need metadata evidence. **Apply all** comes later, only for rules proven safe, and
   skips overlapping fixes.
4. **Canonical name, display name and ownership are separate.** Target: an existing user choice, then a verified
   matching release or tracklist (Discogs for owned records, MusicBrainz), then the most-played spelling with a fixed
   tie-break. The user can change the target. Keep an existing collection link; conflicting owned releases need
   review. `ArtistNameResolver` prefers the history artist and weights display names by plays, so mapping A → B
   doesn't guarantee B is shown: add an explicit preferred display name if the UI promises it. Crediting several
   artists (compound artists) is a different operation, not a duplicate fix.
5. **Issues have durable ids and a lifecycle.** Id: a versioned, order-independent hash of kind, scope and source
   names (not display names or union-find roots). Store the evidence revision (history, collection, mappings,
   detector version) separately. Apply takes issue id, revision and target, and the server rebuilds the fix.
   Views: Open / Ignored / Applied, with Restore and persistent Undo.
6. **Ollama advises, never applies.** Verdict schema `{ verdict: same | different | unsure, canonicalCandidateId,
   reason, evidenceIds }`, validated, with targets limited to the candidates. Cache by candidate + evidence + prompt
   version + model. Candidates are bounded by artist or release first; embeddings (nomic-embed-text) only retrieve
   candidates. Evidence: Discogs and MusicBrainz tracklists, cached and rate limited. Benchmark the installed models
   (qwen3.5:9b, mistral, llama3.2) on reviewed examples before picking a default. Runs as a background job with
   bounded concurrency, progress, cancel and restart; extend the job service for that.

## The tab

- Grouped by kind (Artists, Albums, Tracks, Ownership, Mappings) with counts and a badge on the Settings tab.
- Each card: the source names with play counts, where they appear (albums, owned records), the proposed fix in plain
  words ("Count 'Murder City Devils' as 'The Murder City Devils'"), confidence, evidence, the AI's reason when there is
  one, and **Apply**, **Ignore**, **Change target**.
- Ranked by confidence, then plays affected. Open / Ignored / Applied views, Undo on applied.
- Scan on demand, plus a background scan after a sync; "Ask Ollama about N unsure" with progress.

## Phases

1. **PR 1: framework and simple rules.** Operation journal with Undo, ignore store, issue ids and lifecycle, read
   model provenance, the tab. Detectors: leading "The", numbered track prefixes, EP/Single suffixes, part-number
   variants; all **likely**. Contract test entries: mapped-in plays, albumless plays, repeated collection items,
   apply → issue disappears, exact Undo, conflicting edits, backup round trip.
2. **PR 2: ownership and mappings.** Move Suggested Album Merges onto the shared read model as a detector (it groups
   raw totals with its own canonicalizer today), translating its dismissals so nothing ignored comes back. Ownership
   mismatch: an owned record whose plays (`recordPlays`, across copies) are zero while a similar history album has
   plays. Mapping health: broken targets, redundant mappings, mappings no history uses; repair or remove, never
   automatic.
3. **PR 3: fuzzy candidates and Ollama.** Typos and near names ("Teh Format"), album name variants with shared
   tracks, track variants across albums; Ollama judge as above.

Throughout: centralize alias rebuilding and stats invalidation for every mapping editor; bump `WARM_CACHE_VERSION`
when grouping changes.

## PR 1 as built (2026-12-01)

- `services/dataQuality/detectors.ts`: one pass over resolved plays; artist spellings (leading/trailing "The", plus
  punctuation and spacing the resolver doesn't fold: "Xiu Xiu" / "Xiuxiu"), album "- EP / - Single / [EP] / EP",
  file-name track numbers (only on an album with two or more numbered names, never joining two different numbers),
  part numbers. Issue ids hash kind + every source spelling, so a new spelling reopens an ignored issue.
- `fixes.ts` builds the mappings on the server from a fresh scan: one artist alias per other name, from a spelling
  with no alias yet (never replacing one, which could cut an artist off from its records); album mappings to the
  kept album's most played name or its record link, and when one name is an album you own only it can be kept;
  track mappings renaming each scrobbled spelling on its own album, or editing the mapping that already places it
  (`PlayIdentity.trackMapping`), so a rename never moves a play.
- `dataQualityService.ts`: scan cached by history (sync time, totals and the index's shape, which unresolved rules
  change) + rules key; changes serialized; journal (`data-quality/journal.json`) holds before/after of each mapping
  the fix saved, plus album mappings saving them re-pointed (one-hop flattening, reversed merges), but not other
  edits saved meanwhile. Undo refuses if any changed since, and re-flattens album mappings. Ignore list
  `data-quality/ignored.json`. Both are in backups.
- UI after the peer reviewer's design pass: one row per issue, the change as the headline ("The Ramones → Ramones"
  with plays), reasons beside it, **Count as one** / **Ignore**, and the name picker behind **Change name**.
- Real data (scratch copy): 37 issues (28 artists, 6 albums, 3 tracks) in about 7 s cold; Apply then Undo of an
  artist, album and track fix left all three mapping files byte-identical.
- Not done in PR 1: a preferred display name (the kept name is shown where the app already prefers it), background
  scan after a sync, "Apply all".

## PR 2 as built (2026-12-01)

- **Album editions** join the album rule: tags with edition words ("(Deluxe Edition)", "- 2012 Remaster",
  "[Explicit] [+Digital Booklet]", "(U.S. Version)", store exclusives) are stripped before comparing, kind
  `album-edition`; the plain title is kept over a more played edition. Not editions: live, demo, remix, mix,
  re-recorded and "(Taylor's Version)", "(Spanish Version)", bare "(Extended)" and "(New Version)". Two copies of one
  record count as one owner (`recordKey`).
- **Suggested Album Merges removed** (service, routes, Settings → Mappings card); `PLAY_IDENTITY_NOT_YET_MOVED` is
  empty. On real data it covers 84 of the card's 90 suggestions; the rest are recordings, not editions ("(Brie Larson
  Vocal Version)", "[The Chainsmokers Extended Mix]") or unclear ("(Extended)", "(New Version)"). Artist-spelling
  splits it used to suggest as album merges are artist issues now. Its dismissals weren't translated (there were
  none); the file stays in backups.
- **Your records** (`ownership`): a record no play resolves to (by `recordKey`, like `recordPlays`), and unowned
  albums by the same artist (`ownedByArtist`) whose title matches apart from edition tags or "EP". Skipped when two
  such records could claim the album or a source is already linked. The fix links the albums to the record; album
  issues inside it are suppressed. Real data: 3 (Ready to Die, Kind of Blue, An Argument With Myself).
- **Mappings** (`mapping-record-gone`): a linked album mapping whose record isn't in the collection. Fix: link to
  the one other copy with that artist and title, else unlink (keeping the merge), or remove it when it only linked
  an album to its own name. Skipped with no collection, or when more than max(5, 10%) of links look broken (a
  partly loaded cache). Real data: 1.
- One mappings issue per missing record, repairing every mapping linked to it at once (removals saved first): one
  left linked would pull an unlinked one merged into it back to the record. An album issue where no name can be kept
  (a link to a missing record) waits until that link is repaired.
- Undo keeps a mapping it puts back in its place (`replace*Mappings`), since the first mapping into an album names
  it and decides its record.
- Dropped after the peer reviewer's design check: "unused" mappings (an album mapping can matter only as the route
  for a track mapping) and "redundant" self-mappings (a self track mapping blocks fallbacks; an album one can set the
  display name). Both need a with/without resolver comparison first.
- Real data (scratch copy): 114 issues (28 artists, 79 albums, 3 tracks, 3 records, 1 mapping) in about 7 s cold;
  Apply then Undo of an edition, ownership and unlink fix left all three mapping files byte-identical.

## PR 3 and bulk actions as built (2026-12-02)

- **Near matches**, confidence `possible`, each a pair (A like B and B like C never makes A like C), with evidence
  beyond the names. Pairs one edit apart are found through one-deletion variants, not all pairs.
  - `artist-near`: names one edit apart (keys of 6+ letters) that share a non-generic album title or 2+ tracks;
    collaborations ("A & B", "feat.") left out.
  - `album-near`: same artist, titles one or two edits apart or sharing half their words, 3+ shared tracks that are
    half the smaller album's; not compilations, not different numbers, recordings ("Live", "Remixed") or tags.
  - `track-near`: same album, one edit apart; not different numbers, plurals ("Mother"/"Mothers") or tags
    ("(AM mix)"/"(FM mix)").
  - Not done: track variants across albums (play identity counts a track per album; merging across albums is an
    album merge); Discogs/MusicBrainz tracklists as evidence (rate limits; history only).
  - Real data: 34 (3 albums, 31 tracks), almost all typos ("Skycrapers", "Sin Eather", "Zerø").
- **Ollama judge** (`judge.ts`), advice only: the candidates with plays, a labelled sample of what was played, and
  numbered evidence lines; reply `{verdict, keep, reason, evidence}` validated (keep must be a keepable candidate and
  only with "same"; evidence limited to the issue's lines; malformed replies aren't cached and are asked again).
  `think: false` (qwen answers in ~2 s instead of ~60 s). Background job outside the change queue, one at a time,
  Cancel after the current question, progress in the report, a `jobStatusService` entry. Verdicts in
  `data-quality/ai-verdicts.json`, shown only for the same prompt (evidence), asked again for another model digest;
  not backed up (a cache). Model: Settings → AI. Benchmark on 44 reviewed cases (the real near matches plus hard
  negatives): qwen3.5:9b 39 right / 5 wrong, llama3.2 36/8, mistral 35/7 + 2 unsure. Its misses are borderline
  ("Carparts"/"Carports", "Heroin"/"Heroine"), so it stays advice.
- **Bulk actions**: Count as one, Ignore, Restore, Undo on ticked rows or a group's "Select all". `applyMany` scans
  once and journals each fix (each undoable alone); skips, with a reason, an issue no longer found or changed since
  shown (`revision`), a possible match (one at a time), one sharing a name with an earlier fix, and one touching an
  artist an earlier fix changed (an alias changes how that artist's albums and records match; run again). A failed
  save stops the batch. `undoMany` goes newest first by journal position, each with its own conflict check. One
  refresh per batch. Rows keep the name picked with Change name. Real data: 74 of 84 fixed in 4.5 s (10 waited),
  all undone in 4.4 s, mapping files byte-identical.
- Single Apply also sends the revision, so a fix the user didn't see is refused.
- Peer review of the code: a batch whose first fix failed part way didn't refresh aliases and stats; two quick
  clicks on Ask Ollama started two runs; changing the model in Settings → AI mid-run saved the new model's answers
  under the old one. Fixed with tests: refresh after any attempt, claim the run before awaiting, ask the run's model.

## Follow-ups

- A preferred display name (the kept name shows only where the app already prefers it).
- A background scan after each sync.
- Discogs/MusicBrainz tracklists as judge evidence, cached and rate limited.
- "Unused" and "redundant" mapping checks, after a with/without resolver comparison.
- One shared refresh (alias rebuild + stats invalidation) for every mapping editor in Settings → Mappings.

## Related

- done/emerging-favorites-plan.md: spelling splits undercount new artists (Murder City Devils).
- Earlier one-off fixes this replaces: Cerulean Salt numbered tracks, Trail of Dead album names, "- EP" duplicates,
  stale compound mappings, apostrophe capitalization (display only: needs a display-name override, not a merge).
