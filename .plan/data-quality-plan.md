# Data Quality

Status: Planned, 2026-12-01. Not started. Design checked by the peer reviewer; its changes are folded in.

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

## Related

- emerging-favorites-plan.md: spelling splits undercount new artists (Murder City Devils).
- Earlier one-off fixes this replaces: Cerulean Salt numbered tracks, Trail of Dead album names, "- EP" duplicates,
  stale compound mappings, apostrophe capitalization (display only: needs a display-name override, not a merge).
