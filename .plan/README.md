# Plans

Active plans and feature specs. Completed plans are in `done/`. Cancelled plans are in `cancelled/`.

| Plan | Status |
|------|--------|
| done/compound-artist-credits-plan.md | Complete -- 2026-12-22 (branch feat/compound-credits, one PR with Playlists): a record credited to several artists counts for each of them in every list by artist (play identity `artistKeys`, record-based credit, owned unplayed records on each page), totals once (checked against real data: unchanged); linking plays never changes the scrobble name (no more automatic artist mappings) and can say the names are different artists; collaborations are suggested to tick, never split silently; Settings cards and a record-page line; peer review findings fixed; plus the wrong-artist link (RTJ4 scrobbled as El-P) |
| done/track-playlists-plan.md | Complete -- 2026-12-22 (branch feat/compound-credits); Library > Playlists: rule-based song playlists (artist, plays, plays in a period, last played, owned), songs from owned tracklists, plays and optionally MusicBrainz discographies; leave songs out; copy, TXT, CSV and Spotify per song |
| done/data-quality-plan.md | Complete -- 2026-12-02; Settings Data Quality tab: names counted separately, album editions (replacing Suggested Album Merges), records with no plays, broken record links, near matches with an Ollama opinion, bulk Count as one / Ignore / Restore / Undo; PRs 1-2 merged (#40), PR 3 merged (#41); follow-ups listed in the plan |
| done/collection-analytics-plan.md | Complete -- Feature 13, all 5 phases implemented |
| done/listening-pattern-visualizations-plan.md | Complete -- Feature 14, all 6 capabilities implemented |
| done/button-system-consolidation.md | Complete -- all 4 phases, 54 files migrated, legacy .btn CSS removed |
| done/mapping-resolution-plan.md | Complete -- Feature 16, all 6 phases implemented |
| done/ui-audit-report.md | Complete -- All 3 phases (design tokens, visual polish, cleanup) implemented March 2026 |
| discogs-pressings-catalogue-plan.md | In progress -- 2026-11-14; one Discogs pressings catalogue replacing the versions cache, seller release-matching cache and known-pressings baseline; PR 1 (catalogue, single fetch path, migration) and PR 2 (wishlist reads from it, full fetch when no vinyl or monthly) implemented, uncommitted |
| play-identity-plan.md | Complete -- 2026-11-25; one shared play identity service: what a play counts as, whether it's owned, and a record's plays, used by every page; PRs 1-4 merged (#33, #34), PR 5 (record-to-plays) merged (#35); lint allowlist empty since Data Quality PR 2 |
| done/album-pages-plan.md | Complete -- 2026-11-25; one album overview, one per-record scrobble screen, one artist page for collection and listening; step 1 (owned unplayed records on the artist page) merged (#37), step 2 (album page lists your records) and step 3 (album and record links in the URL, exact back links, server-side ownership by release) in the next PR |
| done/forgotten-artists-plan.md | Complete -- 2026-12-01, merged (#39); Forgotten Favorites Artists view; 6 follow-up ideas open |
| done/emerging-favorites-plan.md | Complete -- 2026-12-03 (branch feat/emerging-favorites); Stats section: new and rising artists, albums and tracks, 90 days by default; follow-ups listed in the plan |
| tech-debt.md | Active -- 19 open (0 P1, 6 P2, 13 P3), 48 completed; P1 quick wins, M31 and backup mapping files fixed 2026-10-11; all `npm audit` findings cleared 2026-12-31 |
| done/wishlist-enhancements-plan.md | Complete -- all 4 enhancements implemented, tested, verified |
| cancelled/spotify-integration-plan.md | Cancelled -- Spotify genre enrichment for embeddings |
| cancelled/smart-scrobble-scheduling-plan.md | Cancelled -- superseded by memory-scrobble-plan |
| done/memory-scrobble-plan.md | Complete -- all 4 phases implemented: saved collections with CSV import, track remap, duration lookup, batch scrobble with retry |
| done/consolidation-plan.md | Complete -- Marketplace hub + What to Play page |
| done/cross-feature-data-enrichment-plan.md | Complete -- Feature 12, all 7 phases implemented |
| done/wrapped-plan.md | Complete -- all 6 phases implemented |
| done/discard-pile-plan.md | Complete -- Feature 7 |
| done/wishlist-new-release-tracking-plan.md | Complete -- Feature 5.5 |
| done/artist-track-deep-dives-plan.md | Complete -- Feature 15, all 4 phases implemented |
| done/album-detail-page-plan.md | Complete -- shipped 2026-05-09, Feature 17 backend endpoint, AlbumDetailPage, AlbumLink integrations across Stats/History/Collection |
| done/album-name-aliasing-plan.md | Complete -- via album mappings (merge into history album or collection item) plus Suggested Album Merges in Settings; history-index rewrite intentionally skipped |
| done/traded-in-archive-plan.md | Complete -- Feature 7 extension, all 3 phases implemented |
| done/unresolved-listening-history-plan.md | Complete -- 2026-10-11; albumless scrobbles kept and counted in listening stats, backfill (index now matches Last.fm), resolution rules, Unresolved tab, artist exclusion, bulk album fill with Last.fm and Discogs tracklist checks |
| context-tags-plan.md | Backlog -- Effort F (#18); revised 2026-10-11, nothing implemented; stable tag IDs, multiple tags per session |
| done/wishlist-price-alerts-plan.md | Complete -- merged 2026-10-14 (PR #13); lowest vinyl listing and price alert on each wishlist record, rolling background price checks, toast + Price alerts tab |
| cancelled/marketplace-upgrade-plan.md | Cancelled 2026-10-14 -- #19 superseded by wishlist-price-alerts-plan; seller-monitoring parts and #20 dropped by the user; verified Discogs API facts kept |
| reissue-label-discovery-plan.md | Mostly shipped (`6be3c73`); reissue dedupe and settings defaults fixed 2026-10-11 -- remaining: label/website auto-scan, new-item notifications (must build its own scheduler now that the marketplace plan is cancelled) |
| backlog-shark-tank-2026-03-08.md | Reference -- 24 tracked items, 20 done, 1 dropped (#20), 3 remaining (#5, #9, #18), each linked to a plan |
| done/smart-crates-plan.md | Complete -- merged 2026-10-19 (PR #15); all phases 1-3 incl. suggested crates; known limitation on mixed collection snapshots in section 14 |
| done/pocket-list-export-plan.md | Complete -- 2026-10-21 (branch feat/pocket-list); offline 4x8 in PDF of wishlist/collection from the Wishlist and Collection pages; phone checks left to the user |
| done/record-store-filing-plan.md | Complete -- 2026-10-22 (branch feat/pocket-list); Pocket List filed like a record store: MusicBrainz sort names, "file under" overrides in Settings, original-year album order, spelled numbers, Various Artists and Soundtracks sections; 107 of 590 artists change bins on real data |
| data-export-plan.md | In progress -- #9; Phase 1 (shared export row layer, `GET /api/v1/export/meta`) done 2026-10-21 with the Pocket List; Phases 2-4 (CSV/JSON files, Settings card, plays/mappings, cache fidelity) not started |
| listening-notes-plan.md | Backlog -- #5; album-level notes MVP; not started |
| done/embedding-rec-system-plan.md | Complete -- embedding recommendation system implemented |
| done/backlog_ideas.md | Reference -- consolidation proposals implemented |
| site-review-2026-10-23.md | In progress -- external product/usability review; all 10 bugs (B1-B10), 9 quick wins and feature 1 (Check a Record) done 2026-10-23, merged 2026-10-24 (PR #20); buying shortlist (feature 3) merged 2026-11-01 (PR #23); next: mapping-impact preview or discard audition; layout improvements and 15 smaller feature ideas open |
| done/wishlist-priorities-plan.md | Complete -- merged 2026-11-01 (PR #23); own priority order on the wishlist: drag and drop tab, Move to top, position field, Priority sort |
| done/buying-shortlist-plan.md | Complete -- merged 2026-11-01 (PR #23); site review 1 feature 3: up to 5 wishlist records within a budget, walks the owner's ranking then fills spare slots by score; prices stay worldwide lowest before shipping (no ships-from data in the Discogs API); optional Phase 3 not built |
| navigation-plan.md | Stages 1-3 shipped 2027-01-01: main pages first, More, phone bottom bar -- remaining: merging overlapping pages, ask the owner first |
| shelf-census-plan.md | Planned -- 2026-10-25; site review 2 idea 2: confirm copies are on the shelf in filing order, report missing/misfiled, last seen; also checks each copy is the right pressing in Discogs (needs cat#, country, format details, barcode, runout cached); needs Discogs instance_id in the cache first; not started |
| site-review-2026-10-24.md | In progress -- round 2 review; R1-R7, 3 quick wins, 3 improvements and Browse Collection runtime sort merged 2026-10-25 (PR #21); R8 (LAN/phone API origin) shipped 2026-11-09 (PR #28); shelf census planned; fits-in-40-minutes picker and compilation overlap warning open |
| label-detail-page-plan.md | Planned -- 2026-11-13; site review 1 idea N7, shaped by the owner: label stats page like the artist page (top artists, albums, tracks); all phases done 2026-11-13: owned copies (61.5% of album plays) plus labels looked up for albums you don't own; original-label mode for owned albums not built |
| [stats-page-review-2026-11-13.md](stats-page-review-2026-11-13.md) | In progress -- Codex review (11 layout findings, 14 stats ideas, ranked top five); layout fixes and new page order (steps 1 and 2, from both reviews) built 2026-11-13, see its Status; new stats ideas still open |
| [stats-page-review-2026-11-13-codex.md](stats-page-review-2026-11-13-codex.md) | Archive -- unchanged original Codex review recovered from this chat; 11 findings and 14 ideas; individual screenshot links refer to deleted files, so use the canonical review above for working evidence links |
| [stats-page-review-2026-11-13-concurrent.md](stats-page-review-2026-11-13-concurrent.md) | Reference -- concurrent review preserved separately when restoring the Codex review at the requested canonical path |
## Conventions

**Detail page link convention.** ArtistLink, TrackLink, AlbumLink share a pattern: default-exported components that write `selectedXyz` to localStorage as JSON (or a string for the artist-only case), then navigate with `currentPage()` from `utils/detailLinks` (`from` plus `returnTo`, the page's own address with its tab), and the detail page's Back uses `backLink()`, so it returns to the exact tab. LabelLink still passes only `from`; future detail-page links should follow the `currentPage()` pattern.
