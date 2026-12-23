# Smart track playlists

Status: complete (2026-12-22, branch feat/compound-credits). Library > Playlists; first playlist (Aesop Rock, under 5 plays) built on real data: 152 songs, 87 never played, 24 of 24 owned records with a tracklist. Peer review findings fixed; MusicBrainz discography checked live: 21 Aesop Rock albums and EPs, 216 songs. MusicBrainz rejects a release browse with recordings above 25 per page and answers 503/500 when busy, and Node's 250 ms per-address connect window is too short for it from the US, so requests page by 25, retry 5xx, and use a 2 s connect window; an album that fails is skipped and asked again later.

Crates are rule-based lists of owned albums. Playlists are the same idea for
songs, with the Forgotten Favorites export. First playlist: Aesop Rock songs
played fewer than 5 times, including songs never played.

## Decisions

- **Own model, not a crate kind.** `data/collections/playlists.json`, its own
  rule union, evaluator and page. Crates are about physical copies (witness
  copies, pressings, overrides by release ID); none of that fits songs.
- **A song is one artist's track title across every album** it is on (LP,
  deluxe, single, compilation): `songKey(artistKey, title)` in
  `services/playIdentity`, using `trackMatchKey` (ignores case, punctuation,
  "feat.", "[Explicit]", "Remastered"). Plays are summed across albums, so 3
  plays on the LP and 2 on the deluxe are 5 plays. Different songs with the
  same title by one artist ("Intro") merge; track mappings fix those.
- **Plays come from play identity.** A play counts for an artist when its
  `artistKeys` include them (collaborations, split credits, aliases, track
  mappings, wrong-artist links). Plays scrobbled without an album still count
  toward the song: the question is how often you heard it, and the
  no-album rule in AGENTS.md is about albums, not songs.
- **Where songs come from is a playlist setting** (cumulative):
  - `owned`: tracklists of records you own (Discogs cache,
    `collections/release-<id>.json`), including songs never played;
  - `owned+played` (default): plus every song you have played;
  - `discography`: plus the artist's albums and EPs from MusicBrainz.
  The source decides which songs are eligible, never which plays count.
- **Discography from MusicBrainz**: release groups of type Album/EP (no
  compilation, live, remix, DJ-mix, demo...), one official release each
  (earliest), its recordings. Cached per artist MBID in
  `data/releases/discography/<mbid>.json`, fetched in the background at
  1 request/second; the page shows progress and how many albums are covered.
  The artist MBID comes from release tracking's artist map, else an exact-name
  MusicBrainz search.
- **Rules (ANDed)**: artist (any of), plays all time (at most / at least),
  plays in the last N days, last played (more / less than N days ago, never
  played counts as long ago), on a record I own (only / not).
- **Manual exclusions** by song key, for skits and versions you don't want.
- **Sort**: fewest plays, most plays, album order, least recently played,
  title. Ties fall back to album order.
- **Export**: copy "Artist - Track" lines, download TXT (Soundiiz and similar
  services import it as a playlist), CSV with listening data, and Spotify
  search per row. No Spotify sign-in.
- **Coverage**: the page says how many owned records had a tracklist and how
  much of the discography was fetched, since a missing tracklist is not
  evidence of zero plays.

## Not in v1

OR groups, duration limits, genre/style rules, pushing playlists to Spotify,
playlists in What to Play.
