# Discogs to Last.fm Scrobbler

[![CI](https://github.com/magearwhig/scrobblemyrecords/actions/workflows/ci.yml/badge.svg)](https://github.com/magearwhig/scrobblemyrecords/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D22.12.0-brightgreen)](https://nodejs.org/)
[![Last Commit](https://img.shields.io/github/last-commit/magearwhig/scrobblemyrecords)](https://github.com/magearwhig/scrobblemyrecords/commits/main)
[![Code Coverage](https://img.shields.io/badge/coverage-8393%20tests-brightgreen)](https://github.com/magearwhig/scrobblemyrecords)

🎵 **Sync your Discogs vinyl collection to Last.fm automatically!**

A modern web application that bridges your Discogs collection with Last.fm scrobbling. Browse your vinyl collection, select albums or tracks, and automatically scrobble them to your Last.fm profile with customizable timestamps.

## ✨ What This Does

- **Browse Your Collection**: View your entire Discogs vinyl collection with search and filtering
- **Smart Scrobbling**: Select individual tracks or entire albums to scrobble
- **Batch Operations**: Scrobble multiple albums at once with progress tracking
- **Time Control**: Auto timing (as if you just finished listening) or set custom timestamps for your scrobbles
- **Local-first**: Runs on your machine (browser UI + local Node/Express API) - your data stays on your computer
- **Caching**: 24-hour cache keeps your collection loading fast

## 🚀 Quick Start

1. **Install**:
   ```bash
   git clone <repository-url>
   cd recordscrobbles
   npm install
   ```

2. **Configure `.env`**: Copy `.env.example` to `.env` and fill in the required values (see **Configuration** below).

3. **Run (dev)**:
   ```bash
   npm run dev:app
   ```

4. **Open Browser**: Navigate to `http://localhost:8080`

5. **Authenticate & Scrobble**: Use **Setup & Authentication** in the UI to connect Discogs + Last.fm, then start scrobbling.

## 📋 Prerequisites

- **Node.js 22.12+** and npm
- **Discogs account** with API access
- **Last.fm account** with API access

## 🔧 API Setup

### Discogs API (Required)
1. Go to [Discogs Settings → Developers](https://www.discogs.com/settings/developers)
2. Click "Create an Application"
3. Fill in:
   - **Name**: "Discogs to Last.fm Scrobbler"
   - **Description**: "Web app for scrobbling Discogs collection to Last.fm"
   - **Callback URL**: `http://localhost:3001/api/v1/auth/discogs/callback`
4. Save your **Consumer Key** and **Consumer Secret**

**Alternative (no app creation):** You can use a **Discogs Personal Access Token** instead. Generate one from the same Discogs developer settings page and enter it in the in-app **Setup & Authentication** page.

### Last.fm API (Required)
1. Visit [Last.fm API Account Creation](https://www.last.fm/api/account/create)
2. Fill in:
   - **Application Name**: "Discogs to Last.fm Scrobbler"
   - **Description**: "Web app for scrobbling Discogs collection"
   - **Callback URL**: `http://localhost:3001/api/v1/auth/lastfm/callback`
3. Save your **API Key** and **Shared Secret**

## ⚙️ Configuration (.env)

Create a `.env` file in the project root (it is ignored by git). You can start from `.env.example`.

### Required
- `ENCRYPTION_KEY`: used to encrypt stored credentials at rest (must be **32+ characters**). Generate one:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
- `LASTFM_API_KEY` and `LASTFM_SECRET`: from your Last.fm API app
- Discogs (choose one):
  - **OAuth (recommended)**: `DISCOGS_CLIENT_ID` + `DISCOGS_CLIENT_SECRET`
  - **Personal Access Token**: use the in-app Setup flow (no Discogs app required)

### Optional
- `BACKEND_PORT` (default `3001`)
- `FRONTEND_PORT` (default `8080`, dev server only)
- `HOST` (default `127.0.0.1`)
- `DISCOGS_CALLBACK_URL` / `LASTFM_CALLBACK_URL` (if you need custom callback URLs)
- `FRONTEND_URL` (additional allowed origins for CORS, comma-separated)
- `MUSICBRAINZ_CONTACT` (an email or URL so MusicBrainz can reach you). **It is sent to MusicBrainz with every request.** Leave it empty to send this project's GitHub page instead. Set it only in your own `.env`; never commit it

> If you change `BACKEND_PORT`, update the callback URLs in your Discogs/Last.fm apps accordingly.

## 🏃‍♂️ Running the App

### Development Mode (Recommended)
```bash
npm run dev:app
```
- Backend: `http://localhost:3001`
- Frontend: `http://localhost:8080`
- Auto-opens browser with hot reload

### Production Mode
```bash
npm run start:web
```

### Headless / Pi Deployment (optional)

The backend is fully separable from the React frontend, so you can run just the
Express server on a headless machine (e.g. a Raspberry Pi sitting next to a
turntable) and have your laptop browser point at it as the UI.

```bash
# On the headless machine
npm ci
npm run build:backend
HOST=0.0.0.0 \
API_TOKEN=$(openssl rand -hex 32) \
FRONTEND_URL=http://your-laptop.local:8080 \
ENCRYPTION_KEY=... \
DISCOGS_CLIENT_ID=... \
DISCOGS_CLIENT_SECRET=... \
LASTFM_API_KEY=... \
LASTFM_SECRET=... \
node dist/server.js
```

Notes:

- Set `HOST=0.0.0.0` so the backend listens on the LAN instead of just
  loopback.
- **`API_TOKEN` is required whenever `HOST` is not loopback** — the server
  refuses to start without it, because this app has no user accounts and
  anything that can reach the port would otherwise have full access. Clients
  send it as `Authorization: Bearer <token>`; in the web UI, paste it when
  prompted. Note the token travels in plaintext over HTTP, so put TLS or an
  authenticated reverse proxy in front of anything beyond a trusted LAN. See
  [SECURITY.md](SECURITY.md).
- If you load the React UI from a different origin (e.g. your laptop), set
  `FRONTEND_URL` so the CORS allowlist accepts it. List several
  origins separated by commas.
- **From a phone on the same Wi-Fi:** run the backend with `HOST=0.0.0.0`,
  an `API_TOKEN` and `FRONTEND_URL=http://<laptop-ip>:8080`, then open
  `http://<laptop-ip>:8080` on the phone and paste the token in Settings → API Token.
  The UI calls the backend on whichever host the page was loaded from, so
  nothing else needs configuring. Connect Discogs and Last.fm from the
  laptop, since their sign-in redirects to localhost. The token is remembered
  in that browser. Pages are laid out for phone screens: two-column collection
  grid, swipe between records in single view, and text boxes sized so iPhone
  Safari doesn't zoom in.
- The `data/` directory is the authoritative store. If you want to migrate
  state from a laptop install, `rsync` `data/` and copy the `ENCRYPTION_KEY`
  from your laptop `.env` so the encrypted tokens decrypt.
- For automated scrobbling pipelines (e.g. a vinyl audio recognizer), use the
  `POST /api/v1/scrobble/recognized` endpoint described below.

#### `POST /api/v1/scrobble/recognized`

Intended for external recognizers (like an audio-fingerprinting daemon) that
produce `{artist, title}` and want recordscrobbles to handle duration lookup
and scrobbling.

If the server was started with `API_TOKEN` set (required for any non-loopback
bind), the recognizer must send it:

```bash
curl -X POST http://your-pi.local:3001/api/v1/scrobble/recognized \
  -H "Authorization: Bearer $API_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"artist":"The Beatles","title":"Hey Jude","source":"vinyl-pi"}'
```

Request body:

```json
{
  "artist": "The Beatles",
  "title": "Hey Jude",
  "album": "Hey Jude",
  "timestamp": 1700000000,
  "source": "vinyl-pi"
}
```

- `artist`, `title` — required strings.
- `album` — optional, used to refine the duration lookup.
- `timestamp` — optional Unix seconds. Defaults to now.
- `source` — optional free-form tag for logging (e.g. `"vinyl-pi"`).

Response includes the resolved duration source so you can tell whether the
scrobble got an exact duration from Discogs, a fallback from Last.fm, or
none at all:

```json
{
  "success": true,
  "data": {
    "message": "Recognized track scrobbled",
    "track": { "artist": "...", "track": "...", "duration": 261, "timestamp": 1700000000 },
    "durationSource": "discogs_collection",
    "scrobbleResult": { "success": true, "accepted": 1, "ignored": 0 }
  }
}
```

A failed duration lookup is non-fatal — the scrobble still goes out, just
without a `duration` field.

## 🎯 Features

### Core Features
- **Home Dashboard**: Engaging dashboard with quick stats, quick actions, recent albums, and monthly highlights
- **Collection Browser**: Search and filter your Discogs collection; your search, filters and scroll position come back when you return from an album
- **Release Details**: Laid out like the album page (cover, actions, then tracks beside scrobble history and marketplace prices); side/disc track selection, and the selected count and Scrobble button stay in view at the bottom while you scroll the tracklist. "Listening stats" opens the album page, which leads back here
- **Refresh from Discogs**: Release Details says when its details (tracklist, sides, genres, label) were saved, and **Refresh** gets them again, e.g. after correcting the record on Discogs. The saved copy stays if Discogs can't be reached. Refreshing the collection only updates the list of records, not these details
- **Tracks with parts**: a track Discogs lists in parts ("Intro / Sweet Jane", "The Czar") is one track, with its parts shown underneath; **Split** scrobbles it as its parts instead, remembered per release
- **Track Selection**: Choose individual tracks or entire albums
- **Batch Scrobbling**: Scrobble multiple items with progress tracking
- **Smart Timing**: Auto timing (simulates just finishing listening) or custom timestamps
- **History View**: Dual-tab history showing app scrobble sessions and synced Last.fm listening history
- **Navigation**: Home, Stats, Collection, Marketplace and History stay at the top of the sidebar, with Settings at the bottom. Everything else is under **More**, which opens by itself on its own pages and otherwise stays how you left it. On a phone the main pages are a bar at the bottom of the screen
- **Stats**: Comprehensive listening statistics, listening patterns, genre analysis, and visualizations
- **Collection Analytics**: Format breakdown, label distribution, decade histogram, growth timeline, and progressive collection value estimation from Discogs marketplace data
- **Artist & Track Deep Dives**: Clickable artist/track names throughout the app link to rich detail pages
- **What to Play Hub**: Play Suggestions, Forgotten Favorites, and Dusty Corners in one place
- **Marketplace Hub**: Wishlist, New Releases, Local Sellers, Seller Matches, and Missing Albums
- **Memory Scrobble**: Retroactively scrobble tracks from offline listening sessions — pick tracks from saved collections, set a time window, and submit with accurate timestamps
- **Wrapped**: Spotify Wrapped-style period-in-review slideshow for any date range
- **Discard Pile**: Track records to sell, gift, or remove with marketplace integration
- **Cache Management**: Force reload collection data when needed
- **Cache Updates**: Check for new Discogs additions and update the cache incrementally
- **Discovery + Mapping**: Find "missing" albums/artists and map them to items in your collection
- **Keyboard Shortcuts**: Global shortcuts for quick navigation (press `?` to see all)
- **Setup Progress**: Guided setup banner shows remaining configuration steps
- **Sync Status Bar**: Real-time sync progress indicator in the header
- **Saved Filter Presets**: Save and recall collection filter configurations
- **Breadcrumbs**: Detail pages show navigation breadcrumbs for easy back-navigation
- **Dark Mode**: Toggle between light and dark themes
- **Local Timezone**: All times displayed in your local timezone
- **Sorting Options**: Sort collection by artist, title, year, date added, scrobble count, or runtime (records without a known length go last)
- **Artist Name Resolution**: Unified alias graph resolves Discogs/Last.fm name variants across stats, history, and Wrapped
- **Artist Name Mapping**: Map Discogs artist names to Last.fm names for consistent scrobbling
- **Disambiguation Warnings**: Alerts when scrobbling artists with Discogs disambiguation suffixes (e.g., "Ghost (32)")
- **Possible Mappings**: Automatically suggests artists in your collection that may need name mappings
- **Split Entry Detection**: Detects and merges duplicate history entries caused by artist name variants
- **Album Version Merging**: Count deluxe editions, remasters, live versions and spelling variants as one album everywhere, with suggested merges in Settings → Mappings
- **Unresolved Listening History**: Find plays Last.fm recorded without an album, recover missing history, and assign albums one track or a whole artist at a time
- **Excluded Artists**: Stop tracking podcasts and other non-music artists so they never count in stats

### 🏠 Home Dashboard
Your personalized dashboard showing key metrics and insights at a glance:

**Quick Stats** (each opens its details; **View stats** opens the Stats page):
- Current listening streak and monthly scrobble count
- New artists discovered this month
- Collection coverage percentage
- Total listening hours

**Quick Actions:**
- Seller matches from monitored local record shops
- Missing albums from your listening history
- Dusty corners (albums you haven't played recently)
- One-click navigation to relevant pages

**Recent Activity:**
- Albums you played lately: a row opens the album page, and the record button on ones you own opens your record
- Monthly top 5 artists and albums
- On This Day: what you were listening to on this date in previous years
- Calendar heatmap of listening activity
- Progress toward scrobble milestones

**Connection Status:**
- Server and API connection status
- Discogs and Last.fm authentication
- Auto-collapses when all services connected

### 📈 Stats
Comprehensive listening statistics and visualizations, most-used first:

- **Overview**: four cards (plays this month, collection coverage, new artists, listening streak) and one line under them with all-time and yearly plays, the next scrobble milestone, estimated listening time (plays times an average track length) and the share scrobbled through this app. Two cards per row on a phone
- **Rankings**: Top Genres, Albums, Labels, Artists and Tracks with one period control for all of them (week/month/year/30/90/365 days/all time/custom), cover art, "Owned" badges and Spotify play buttons. On a phone one list shows at a time, picked from a menu. **View all albums / labels / artists / tracks** opens that ranking's whole list, 50 a page, for the same period (custom ranges included); the address keeps the list, period, genre and page
  - **Top Genres**: every genre played in the period, with its plays and share of all plays. Click one to limit the other lists to it, and again to clear it
  - **By genre**: pick a genre, there or from the menu, to see the top albums, labels, artists and tracks within it (hip hop, say), for any period, in the boxes and the full lists. Genres are Discogs' own. A record you own counts by its Discogs genres; one tagged with several keeps those that at least a third of the artist's records share, so a James Blake record tagged Hip Hop too stays Electronic. Albums you don't own, and plays without an album, count as the artist's main genre, from your records by them or else their Last.fm tags (looked up in the background, most played first). A note says how many plays have no known genre. Wrong? **Change genre** on an album or artist page: an artist's covers everything by them except albums you set yourself, and both are in backups
  - **Top Labels** count like the label page: albums you own by your copies' labels, others by their looked-up label. Each opens its label page
  - **Rankings over time** (the animated race) sit behind a button and load only when opened. Track rankings count tracks the same way Top Tracks does: per album, after track mappings and merged album versions, with plays that have no album as their own rows. Two tracks with the same name show the album in their label
  - **Plays without album info**: a note links to the Unresolved tab to fix them
- **Emerging Favorites**: artists, albums or tracks you've started scrobbling a lot. **New**: first scrobbled in the last 30 days, 90 days (the default), 6 months or year, with 10+ scrobbles (5+ for tracks). **Rising**: scrobbled before, but at least three times as much in the window as ever before it. Each row says when you first scrobbled it, how many days and weeks you came back (with a weekly sparkline), where to start, and the record on your shelf with when you added it; an album you don't own can be monitored for vinyl. New albums and tracks say whether the artist is new to you. Hide (artists) shares Discovery's hidden list. Counted by play identity, so your Data Quality fixes count here too
- **Listening Timeline** and **Calendar Heatmap** (daily activity by year, click a day for its albums; on a narrow screen it opens on this week), beside **On This Day**: the two latest years with plays on this date, with "Show all" for the rest. Covers load after the text
- **Listening Patterns**: hourly polar chart and day-of-week bar chart with personalized insights ("You're an evening listener")
- **Taste**: genre share from your most played artists' Last.fm tags (Music DNA), or how it changed by quarter (Taste Drift)
- **Dusty Corners**: four records you haven't played in 6+ months, with the full list in What to Play
- **Album Listening Arc**: Monthly play count chart for any album, revealing honeymoon phases, plateaus, and rediscovery

### 📊 Collection Analytics
Insights into your vinyl collection powered by Discogs data -- no Last.fm sync required:

- **Collection Summary**: Total records, artists, labels, average release year, and rating stats
- **Format Breakdown**: Donut chart and detailed list showing LP, 7", 12", CD, cassette, and other format distribution with example releases
- **Label Distribution**: Horizontal bar chart and ranked list of your most-collected labels with variant name grouping. A label's bar or name, on this chart or the Overview's Top Labels, opens its label page
- **Decade Histogram**: Bar chart showing which musical eras dominate your shelves, with year-level drill-down
- **Growth Timeline**: Area chart tracking collection size over time with monthly or yearly granularity
- **Collection Value Estimation**: Progressive marketplace scan fetches median (VG+), low, and high prices for every release. Includes most/least valuable items, value by decade, and value by format
- **Scan Progress**: Background scanning with real-time progress bar, ETA, and current-item display. Resumable after interruption with 7-day cache per release
- **Collection ROI** (Value tab): plays per dollar of market value, best and worst over the whole collection. Records never played count (the dearest of them lead Worst Value), and every pressing of an album shares its plays. Reloads when a value scan finishes

### 🎤 Artist, Track & Label Deep Dives
Click any artist, track or label name throughout the app to navigate to a dedicated detail page:

**Artist Detail Page:**
- Play trend chart with period selector (weekly/monthly/yearly)
- Period stats: this week, this month, this year, all-time
- Top tracks by play count
- Albums list with "In Collection" badges and cover art (albums you don't own get their cover from Last.fm, as does the album page). Records you own but never played are listed too ("Not played yet"), after the played ones; **In collection** narrows the list to what you own, and an artist you own but never played still gets a page
- Merge action on each album row to fold one version of an album into another (e.g. a live or deluxe edition)
- First/last played dates, and the **first track** you listened to and the **most recent**, with album and date (counted like the page's plays: track mappings, merged album versions and split credits apply). The album, label and record pages show them too
- External links to Last.fm and Spotify

**Album Page:**
- Plays across every version of the album, listening arc, most played tracks (merge tracks by hand) and the mappings that shape it
- The album's label under the artist, linked to the label page: your records' labels for an album you own, the looked-up label otherwise
- **Your records**: every pressing you own of the album (year, format, label), each with **Scrobble this record** to open its Release Details; plays belong to the album, never to one copy. The header button scrobbles your only record, or with several, **Choose a record** takes you to the list
- Opens for a record you own but never played
- **Last.fm** and **Discogs** links: Discogs opens your record when you own one copy, and searches for the album otherwise

**Album and record links:**
- An album's name opens the album page everywhere; scrobble and manage actions (Owned badges, record buttons, collection cards, crates, suggestions, Dusty Corners) open your record
- The album and the record are in the URL (`#album?artist=…&album=…`, `#release-details?id=…`), so reloads, new tabs (Cmd/Ctrl-click an album name) and bookmarks open the same page
- Back buttons name the page you came from and return to it exactly (e.g. the album or the crate you opened a record from)
- A record opened from its URL still gets its crate and discard controls: the server says whether that exact release is in your collection

**Track Detail Page:**
- Play trend chart with period selector
- Total play count with first/last played dates
- "Appears On" album list with collection badges
- Clickable artist name linking back to artist detail
- External links to Last.fm and Spotify

**Label Detail Page:**
- Click a label name on Release Details, the album page, album cards, Collection Analytics (its label charts and list) or the Stats page's Top Labels
- Listening on that label: plays this week, month, year and all-time, play trend, top artists, top albums and top tracks
- "On the shelf, never played" lists owned records on the label with no plays
- Discogs' disambiguation numbers ("Dirty Looks (4)") are dropped, so they group with the plain name
- Plays of a record you own count to the label printed on your copy (a reissue counts to its reissue label); albums on two labels count on both; spellings like "Sub Pop" and "Sub Pop Records" are one label
- Albums you don't own count too, by their label looked up in the background: MusicBrainz first (exactly, when Last.fm sent the album's MusicBrainz ID), then Discogs, taking the label the album first came out on. About 1,700 albums with 3+ plays, 20 a minute from two minutes after the server starts. Switch "Include albums you don't own" off to see owned records only
- Each album shows where its label came from: Owned, MusicBrainz, Discogs or You set
- An album you don't own has a Label line on its page: confirm or reject a possible match, set the label yourself (a comma-separated list, or none), or go back to the looked-up one. Your labels are kept in backups

**Clickable Links Across the App:**
- Stats page top lists (artists, albums, tracks)
- Last.fm listening history
- Monthly highlights on the dashboard
- Release details page artist names
- Album cards throughout the collection

### 🎲 What to Play
A hub for deciding what to spin next, with four tabs: **Play Suggestions**, **Forgotten Favorites**, **Dusty Corners**, and **Crates**.

#### Play Suggestions
Intelligent album recommendations based on 9 weighted factors:

| Factor | Description |
|--------|-------------|
| **Recency Gap** | Prioritize albums you haven't played in a while |
| **Never Played** | Boost albums never scrobbled from any source |
| **Recent Addition** | Highlight newly added vinyl you may want to spin |
| **Artist Affinity** | Suggest artists you frequently listen to |
| **Era Preference** | Match decades you prefer based on listening history |
| **User Rating** | Prioritize albums you've rated highly |
| **Time of Day** | Context-aware suggestions based on listening patterns |
| **Diversity** | Avoid repetitive suggestions from same artist/era |
| **Completeness** | Favor albums you tend to listen to in full |

**Features:**
- Adjustable weight controls for each factor
- Refresh for new suggestions
- One-click navigation to collection
- "Why this suggestion?" breakdown

#### Forgotten Favorites
Surface tracks, or artists, with high all-time play counts that you haven't listened to recently:

- **Configurable Dormant Period**: Set how long "forgotten" means (3 months to 3 years)
- **Configurable Min Plays**: Filter by minimum play count (5 to 100+)
- **Sorting Options**: Sort by play count, artist name, track name, or dormancy
- **Copy to Clipboard**: Copy single track or all tracks for playlist creation
- **CSV Export**: Export your forgotten favorites for external use
- **Last.fm Links**: Quick access to track pages on Last.fm
- **Spotify Integration**: Play button for each track
- **Track Mapping Support**: Manual track mappings ensure accurate matching
- **Album versions count as one album**: a track played recently on any version joined by an album mapping (e.g. "Dog Problems (Bonus Track Version)") isn't forgotten
- **Artists**: switch to Artists for artists you scrobbled a lot but not lately (default: 50+ scrobbles, none in a year). Each shows scrobbles and the last one, listening days across years, peak years and rank that year ("top 10 in 2007"), where to start (most-played album and track), and the record to pull from your shelf with Open record and Add to crate. Filter to artists you own; sort by plays, longest forgotten, listening days or records owned. **Hide** shares Discovery's hidden artists (podcasts and the like; unhide in Settings → Filters). Counted by play identity, so aliases and collaborations count as the artist

#### Dusty Corners
Albums in your collection you haven't played in 6+ months:

- Sorted by how long since last played
- Spotify play buttons for quick rediscovery
- Configurable dormancy threshold

### 🧠 Memory Scrobble
Retroactively scrobble tracks from offline listening sessions — swimming, driving, or anywhere you can't scrobble live.

- **Saved Collections**: Named track lists (e.g., "OpenSwim Pro") with CSV import
- **Track Picker**: Select which tracks from a collection you actually listened to
- **CSV Import**: Format: `artist,track,album,duration` (album and duration optional, duration supports MM:SS or seconds)
- **History Validation**: Imported tracks are checked against your Last.fm history with fuzzy matching
- **Track Remapping**: Fix unmatched imports by searching your history for the correct track
- **Duration Lookup**: Automatic duration resolution via Discogs cache and Last.fm API
- **Session Time Window**: Set start/end times, timestamps auto-generate sequentially
- **Timeline Bar**: Visual progress showing total track duration vs session window
- **Batch Retry**: Failed scrobbles (e.g., Last.fm 502s) stay in the list for easy retry

### 📊 Scrobble History Sync
Sync your complete Last.fm history for smarter suggestions:

- **Progressive Sync**: Quick start with recent scrobbles, full history syncs in background
- **Auto-Sync**: Automatically updates on startup (configurable)
- **Storage Efficient**: ~5-10 MB for 50,000+ scrobbles
- **Source Agnostic**: Captures plays from Spotify, Apple Music, or any Last.fm source
- **Complete Count**: Plays without album info are kept too, and the stored total is checked against Last.fm's. If plays are missing, **Recover missing history** (History → Unresolved) refetches the full history and adds only what's missing, with a backup taken first

**Sync Controls** (Settings → Scrobble History):
- Manual "Sync Now" button
- Pause/Resume during background sync
- Clear index for full re-sync
- Toggle auto-sync on startup

### 📜 History Page
Three-tab view of your listening activity:

**App Scrobble Sessions Tab:**
- Sessions scrobbled from this app to Last.fm
- Status indicators (completed, failed, pending)
- Album cover thumbnails
- Resubmit failed sessions
- Delete pending/failed sessions
- Backfill album covers from Discogs

**Last.fm Listening History Tab:**
- Your complete synced listening history from all sources
- Search by artist or album name
- Sort by play count, last played, artist, or album
- Paginated view for large libraries
- Play count and last played date for each album
- **Spotify Integration**: Play button for each track to instantly search and play on Spotify
- Sync controls to update the history index
- Full all-time artists, albums and tracks lists (opened from the Stats page **View all-time** links), styled like the Stats top lists: rank when sorted by most played, cover art, "Owned" badges, last played and play count
- The Albums, Tracks and Artists lists count plays the same way as the Stats page: album versions joined by a mapping are one album, and a play a track mapping moves counts where it moved to
- "Owned" badges here, on the Stats rankings, Forgotten Favorites and the dashboard are decided on the server from your album mappings and collection, so an album Last.fm files under another name (e.g. "Lice" for Discogs' "Aesop Rock, Homeboy Sandman") still shows as owned, and every page agrees. "N owned" on an artist counts each record once, including ones linked to the artist by a mapping
- Artists without a photo show the cover of one of their records in your collection (Last.fm no longer provides artist photos)

**Unresolved Tab** (plays Last.fm recorded without an album):
- **Summary**: How many plays have no album, how the stored total compares with Last.fm's, and **Recover missing history** when they differ
- **Grouped by Artist**: Search, sort, page through, and hide tracks you don't care about (hiding only removes them from the list; the plays still count)
- **Fold an Artist**: Collapse an artist you can't resolve yet so you don't scroll past their tracks every time. Folding is remembered in your browser; a search still shows their matching tracks
- **Add Album**: Pick an album for one track, with a **Suggest from Last.fm** lookup. The choice is saved as a rule, so the plays count toward that album in stats and future plays of the same track are covered too
- **Add Albums for All Tracks**: Fills in every track by an artist at once, then lets you edit before saving:
  - First choice is the album the song was played on most in your history, then an owned Discogs release whose tracklist has it
  - **Look up missing on Last.fm** fills the rest, and checks each suggestion against the album's Last.fm tracklist so you can see whether the song is actually on it (with its track number and cover)
  - **Match from a Discogs album**: paste a Discogs master or release link (e.g. a live album) to match tracks against its tracklist. Exact, tag-only (e.g. "(Live)") and near matches are shown separately, live/studio mismatches are flagged, and each album you apply can be undone
- **Manage Rules**: Review and undo saved album assignments
- **Don't Track an Artist**: Exclude podcasts and other non-music artists. Their plays stay on disk but are left out of every stat, chart, suggestion and the Unresolved list. Podcast-like artists (many one-off episodes, mostly without albums) are suggested automatically. **Manage not tracked** brings an artist back

### 🔍 Discovery Page
Find albums and artists you listen to but don't own on vinyl:

**Missing Albums Tab:**
- **Missing Albums**: Albums in your scrobble history not in your collection
- **Play Count Sorting**: Prioritized by how often you listen
- **Map to Collection**: Mark a "missing" album as owned by mapping it to an item in your Discogs collection
- **Monitor for Vinyl**: Start monitoring albums you want on vinyl
- **Status Badges**: "In Wishlist" for Discogs wantlist items, "Monitoring" for locally monitored items
- **Hide Wishlisted & Monitored**: Toggle to filter out items already being tracked

**Missing Artists Tab:**
- **Missing Artists**: Artists you love but don't have on vinyl. Artist name mappings and album mappings count: an artist you own under another spelling, or as one of the artists on a collaboration, isn't listed
- **Records by several artists** (Settings → Mappings): a record credited to several artists ("Aesop Rock, Blockhead") counts for each of them in Top Artists, rankings, History, Forgotten Artists, Emerging Favorites, Wrapped and each artist's page, without changing what's scrobbled. Totals count each play once. A play that lands on a split record counts for the record's artists whatever name it was scrobbled under, and a split record you own shows on each artist's page even unplayed. Nothing is split for you: **Find collaborations** lists the credits in your collection (and in plays linked to records) to tick, with group names (Lice) and one artist under two names left unticked; **Don't split** remembers a credit under any spelling. Add or edit one by hand there, or with **Count for each artist** on the record's page
- **Another name of one artist** (Settings → Mappings, the same card, with one artist): a pseudonym such as Viktor Vaughn counts for MF Doom in Top Artists, rankings, History, playlists and MF Doom's page, and isn't listed as an artist of its own. Records still show and scrobble as credited; the credit links to MF Doom's page. A pseudonym inside a split credit ("Madvillain, Viktor Vaughn") counts for the artist behind it, once.
- **Linked plays**: linking plays to a record never changes what it scrobbles as unless you tick "Also scrobble records by … as …". When the names differ the link asks whether they're the same artist; untick it for another performer of a piece (the plays still count toward the record). Settings → Mappings → Plays linked to a record by another name changes the answer for existing links, and lists the scrobble names older versions made when plays were linked, to undo
- **Play Count Sorting**: Prioritized by how often you listen
- **Map to Collection**: Map artist to a release in your collection

### 🛒 Marketplace
A hub for all acquisition-related features, with tabs for Wishlist, New Releases, Local Sellers, Seller Matches, and Missing Albums.

#### ❤️ Wishlist
Sync and manage your Discogs wantlist with vinyl availability tracking:

**Discogs Wantlist Sync:**
- **Auto-Sync**: Sync your Discogs wantlist with one click
- **Vinyl Status**: See which albums have vinyl pressings available
- **CD-Only Tracking**: Identify albums only available on CD/digital
- **Progressive Checking**: Vinyl availability checked progressively to respect API limits
- **Refresh All**: Force re-check vinyl status for all items
- **Play Counts**: Each card shows the plays the record would have if you bought it, other editions and spellings included (monitored albums too), and its title opens the record page with the same count

**Lowest Listing & Price Alerts:**
- **Lowest Listing**: Each record shows its cheapest current vinyl listing across all pressings (e.g. "Lowest $11.83 · 1988 UK LP · 23 for sale"), linked to that pressing's Discogs marketplace page
- **Price Alerts**: Set an alert price right on the record. When any vinyl pressing is listed at or below it you get a notification, and the record is marked "Below your price". It alerts again only if the price drops further
- **Background Price Checks**: Prices are checked in the background a few at a time (records with an alert every 6 hours, others every 12 hours), so the first full pass takes a few hours. The page shows when prices were last checked, and each price shows its age
- Prices are Discogs asking prices before shipping, from sellers in any country (the Discogs API can't filter by seller location; use the linked page to filter by ships-from)

**Filtering & Sorting:**
- **Search**: Filter by artist or album (partial, case-insensitive); works with every tab except New Releases
- **Tabs**: All Items, Has Vinyl, CD Only, Affordable, Price Alerts, Monitoring, Priority, New Releases
- **Sort Options**: Date Added, Price, Artist, Album, Scrobbles (Most Played), Priority, Record Store Order
- **Record Store Order**: the same filing as the Pocket List PDF (hip hop first, then everything else, each with people by surname, "The" ignored, numbers spelled out, albums oldest first, Various Artists and Soundtracks at the end), so the page reads like the bins when you open it in a shop. Artists whose filing data hasn't been fetched yet file by their own name
- **Include Monitored Toggle**: Merge locally monitored albums into main wishlist view
- **Affordable Filter**: Show items under your price threshold

**Your Priorities (Priority tab):**
- **Rank your wishlist**: Drag records into order, click **Move to top**, or type a position, so a record near the bottom doesn't need a long drag. Only the records you rank get a number; the rest stay unranked
- **Everywhere on the Wishlist**: Ranked records show a "#3" badge on the other tabs, which can also sort by Priority
- Monitored wants can be ranked too, and your ranking is included in backups

**Buying Shortlist (top of the Priority tab):**
- **Enter a budget** to get up to 5 records. It goes down your ranking from #1 taking what fits the money left, then fills spare slots with the best unranked records by plays, alert price and time on your wishlist (at most 2 per artist)
- **Says why**: Each pick lists its reasons, and ranked records it passed over are listed with the reason (over budget, nothing for sale, no price, already owned)
- Each pick's title and price link to that pressing's Discogs marketplace page
- Uses saved data only, with the same prices as above: lowest asking price before shipping, any condition, from sellers in any country. Picks can be copies that ship from overseas, so check the listing before relying on the total

**Version Browser:**
- View all pressings for any master release
- Format details (LP, 12", 7", etc.)
- Country of origin
- Marketplace pricing (lowest, median, highest)
- Direct links to Discogs marketplace

**Local Monitored List:**
- Add albums from Discovery page to monitor for vinyl availability
- Check for vinyl availability on demand; a card also shows vinyl as soon as the app sees a vinyl pressing of the album any other way (a new-release check, a seller scan)
- **First vinyl**: when an album whose card said CD only gets a vinyl pressing, it goes to the notification bell ("Exhibit A is out on vinyl", linking to New Releases), however the pressing was found and even with new-release tracking off. The app asks the server when it opens, every 15 minutes and after a check; each album is announced once (Settings → Wishlist → Vinyl Notifications turns it off)
- **Add to Discogs wishlist** on a card with vinyl adds the album's newest vinyl pressing to your Discogs wantlist (or notes it's already there) and stops monitoring it; the wishlist then tracks its prices and pressings
- Independent from Discogs wantlist (monitor anything)

**Settings (Settings → Wishlist):**
- **Price Threshold**: Filter by maximum price
- **Currency**: USD, EUR, GBP, CAD, AUD, JPY
- **Auto-Sync Interval**: Manual, daily, weekly, etc.
- **Vinyl Notifications**: Get notified when watched items get vinyl

**Vinyl Watch List:**
- Watch CD-only albums for future vinyl releases
- Automatic notifications when vinyl becomes available
- Manage watch list from Settings page

**New Releases Tab:**
- Track new vinyl pressings for albums on your wishlist
- Automatic detection of new versions (pressings) for master releases
- Every Discogs pressing the app sees is kept in one catalogue (`data/discogs/pressings.json`), shared by the wishlist, new-release checks and seller matching. The first look at a record only learns its pressings; later, any vinyl pressing not in the catalogue, released last year or this year, is flagged (undated ones once every pressing of the record has been seen). Check Next Batch fetches every page of each record once a month so undated pressings are learned, and a record whose newest pressings show no vinyl is checked in full before it is called CD-only
- Any Discogs fetch of a record's pressings counts: wishlist syncs and seller cache refreshes flag new pressings too, and Check Next Batch skips records fetched in the last week
- Batch processing respects Discogs API rate limits
- **Check All Now** fetches the newest pressings of every wishlist and want-list record in one pass, even ones checked this week; the same Discogs pressings card shows what is stored
- Filter by source: Discogs Wishlist, Local Want List, or Vinyl Watch List
- Filter by detection timeframe: 7 days, 30 days, or 90 days
- Dismiss individual releases or bulk dismiss all. The first vinyl of a monitored album is marked **First vinyl**, listed first, and left by Dismiss All until you dismiss it on its own
- Quick links to Discogs marketplace listings

#### 🏪 Local Sellers
Track Discogs inventories of your favorite local record shops to find wishlist items available nearby:

**Seller Management:**
- Add local record stores by their Discogs seller username
- Custom display names for easy identification
- View inventory size and match counts at a glance
- Remove sellers when no longer needed

**Inventory Scanning:**
- **Full Scan**: Weekly comprehensive inventory scan
- **Quick Check**: Daily check for newest listings
- Progressive pagination handles large inventories (10,000+ items)
- Intelligent caching reduces API calls
- A **Discogs pressings** card shows what the shared catalogue holds: your wishlist and want-list records, their known pressings, when every page was last fetched (next full fetch due), newest-pressing checks this week, and the other albums kept from seller listings
- **Refresh Pressings** fetches every page for records not fetched in full in 30 days; it runs in the background with a progress bar, survives a page reload, and can't run at the same time as a scan

**Match Detection:**
- Automatically matches seller inventory against your Discogs wishlist and Monitoring list
- Vinyl-only filtering (LP, 12", 10", 7")
- Match by master release ID for accurate detection
- Track match lifecycle: active → seen → sold
- A find goes away once its album is off your wishlist and Monitoring list (bought it, or stopped wanting it), even while the store still lists it
- **Syncing the wishlist** fetches the pressings of newly added albums and then looks through every store's saved inventory for them, so a record a store already has shows up as a find without a scan (each listing is confirmed still for sale with Discogs first). Albums Discogs doesn't group under a master are matched by their exact release
- **Scan** also looks through every saved inventory when it finishes, and checks each store that's due: a **quick check** (a day after the last one) reads the store's newest listings and also looks through the inventory saved by the last full scan, so an album you've added to your wishlist is found even if the store has had it for months (each such listing is confirmed still for sale first); a **full scan** (a week after the last one) reads the whole inventory and notices what sold
- Seller Matches says when new listings and the full inventory were last checked and when a full scan is due again, and recommends a refresh only when one is overdue or a store hasn't been scanned

**Match Management:**
- View all matches across all sellers
- Filter by seller, sort by newest/price/artist
- "Mark as Seen" greys a find out; **Dismiss** hides it for good (a later scan won't bring it back)
- Direct links to Discogs marketplace listings
- Notifications when new matches are found

**Settings (Settings → Sellers):**
- Configure scan frequency
- Enable/disable notifications
- Quick-add sellers directly from settings

#### 🎵 New Releases
Track new and upcoming releases from artists in your collection using MusicBrainz data:

**Release Discovery:**
- **Automatic Detection**: Scans MusicBrainz for new releases from artists in your Discogs collection
- **Upcoming Releases**: See what's coming before release dates
- **Recent Releases**: Discover albums released in the past 3 months
- **Release Types**: Albums, EPs, singles, compilations - filter by type
- **Reissues**: Later represses of older albums are flagged as reissues (when "include reissues" is on); pressings released within about six months of the original count as the original, not a reissue

**Artist Disambiguation:**
- **Smart Matching**: Auto-matches artists with high confidence (score >= 95%)
- **Manual Resolution**: Disambiguation dialog for artists with multiple MusicBrainz matches
- **Persistent Mappings**: Once confirmed, artist mappings are stored permanently

**Vinyl Integration:**
- **Availability Check**: On-demand Discogs search for vinyl pressings
- **Price Range**: See marketplace pricing when vinyl is available
- **Wishlist Integration**: One-click add to your Discogs wishlist (adds the album's main release, as Discogs wantlists hold releases, not masters)
- **Status Badges**: Vinyl Available, CD Only, or Not Found

**Cover Art:**
- Album artwork from Cover Art Archive (MusicBrainz)
- Lazy loading with 30-day caching

**Filtering & Tabs:**
- Shows releases from the last 2 months plus upcoming ones; "Upcoming" is judged from today's date
- All Releases, Upcoming Only, Recent Only, Vinyl Available
- Filter by release type (album, EP, single, compilation)
- Hide releases already in wishlist

**Settings (Settings → Releases):**
- Enable/disable release notifications
- Include/exclude EPs and singles
- Configure check frequency

### 🤖 AI Suggestions (Optional)
Local AI-powered recommendations via [Ollama](https://ollama.ai). Runs entirely on your computer with no API fees.

#### Installation

<details>
<summary><strong>macOS</strong></summary>

**Option 1: Homebrew (Recommended)**
```bash
brew install ollama
```

**Option 2: Direct Download**
1. Download from [ollama.ai/download](https://ollama.ai/download)
2. Open the `.dmg` file and drag Ollama to Applications
3. Launch Ollama from Applications

**Start the Service:**
```bash
ollama serve
```
Or launch the Ollama app (it runs in the menu bar).

</details>

<details>
<summary><strong>Windows</strong></summary>

**Option 1: Installer (Recommended)**
1. Download the Windows installer from [ollama.ai/download](https://ollama.ai/download)
2. Run `OllamaSetup.exe`
3. Follow the installation wizard
4. Ollama starts automatically and runs in the system tray

**Option 2: winget**
```powershell
winget install Ollama.Ollama
```

**Verify Installation:**
```powershell
ollama --version
```

**Note:** On Windows, Ollama runs as a background service automatically after installation.

</details>

<details>
<summary><strong>Linux</strong></summary>

**One-line Install:**
```bash
curl -fsSL https://ollama.ai/install.sh | sh
```

**Start the Service:**
```bash
ollama serve
```

Or run as a systemd service:
```bash
sudo systemctl start ollama
sudo systemctl enable ollama  # Start on boot
```

</details>

#### Download Models

After installing Ollama, download the required models:

```bash
# Required for embedding-based recommendations
ollama pull nomic-embed-text

# Required for AI chat suggestions (pick one)
ollama pull mistral
```

**Embedding Model (Required for Recommendations):**

| Model | Command | Size | Best For |
|-------|---------|------|----------|
| **nomic-embed-text** | `ollama pull nomic-embed-text` | 274 MB | Embedding-based recommendations (768-dim vectors) |

**Chat Models (For AI Suggestions):**

| Model | Command | Size | RAM Required | Best For |
|-------|---------|------|--------------|----------|
| **Mistral 7B** | `ollama pull mistral` | 4.1 GB | 8 GB | Best overall quality/speed balance (recommended) |
| **Llama 3.2 3B** | `ollama pull llama3.2` | 2.0 GB | 4 GB | Fast responses, good reasoning |
| **Phi-3 Mini** | `ollama pull phi3` | 2.3 GB | 4-8 GB | Microsoft's efficient model |
| **Gemma 2B** | `ollama pull gemma:2b` | 1.4 GB | 4 GB | Ultra-lightweight, fastest |
| **Llama 3.1 8B** | `ollama pull llama3.1` | 4.7 GB | 8 GB | Latest Llama, excellent quality |

**Tips for Model Selection:**
- **8+ GB RAM**: Use Mistral 7B or Llama 3.1 for best results
- **4-8 GB RAM**: Llama 3.2 3B offers great balance
- **Limited RAM (<4 GB)**: Gemma 2B works but with reduced quality
- First model load takes 10-30 seconds; subsequent calls are faster

#### Enable AI Chat Suggestions

1. Go to **Settings → AI Recommendations**
2. Toggle "Enable AI suggestions"
3. Select your downloaded model from the dropdown
4. Click "Test Connection" to verify
5. AI suggestions will appear on the Suggestions page

#### Enable Embedding-Based Recommendations

1. Ensure `nomic-embed-text` is pulled: `ollama pull nomic-embed-text`
2. Go to **More → Recommendations**
3. Click "Rebuild All Embeddings" to index your collection
4. First-time indexing fetches Last.fm tags (rate-limited at 1 req/sec) — large collections (500+ records) take 15-30+ minutes
5. Subsequent rebuilds are incremental and much faster
6. Recommendations are based on your recent Last.fm listening history

#### Troubleshooting Ollama

**"Connection refused" error:**
- Ensure Ollama is running: `ollama serve` (or check system tray on Windows)
- Default URL is `http://localhost:11434`

**"Model not found" error:**
- Download the model first: `ollama pull mistral`
- List installed models: `ollama list`

**Slow first response:**
- Normal! First call loads model into memory (10-30s)
- Subsequent calls are much faster

**High memory usage:**
- Models stay in RAM for fast access
- Use `ollama stop` to unload, or choose a smaller model

#### Features
- Contextual awareness (time of day, recent listening patterns)
- Natural language reasoning explaining picks
- Confidence level indicator
- Works alongside algorithm-based suggestions
- **Cost: $0** - Runs 100% locally, no API fees, works offline

### 🎧 Spotify Integration
Instantly play tracks and albums on Spotify with one-click play buttons throughout the app:

**How It Works:**
- Click any play button (▶️) to search for and play the track/album on Spotify
- Automatically tries desktop app first via `spotify:` URI scheme
- Falls back to web player if desktop app isn't installed
- No Spotify API authentication required - uses simple deep linking

**Where You'll Find Play Buttons:**
- **Forgotten Favorites**: Play individual forgotten tracks
- **Last.fm History**: Play any track from your listening history
- **Top Tracks & Albums**: Play trending tracks and albums from Stats page
- **Release Details**: Play entire albums or individual tracks
- **Dusty Corners**: Rediscover albums you haven't played recently
- **All Track Listings**: Play buttons wherever tracks appear

**Requirements:**
- Spotify free or premium account
- Spotify desktop app (recommended) or web browser access
- No additional configuration needed

### 🎁 Wrapped (Period in Review)
A Spotify Wrapped-style interactive slideshow summarizing your listening activity over any time period:

**Presets & Custom Ranges:**
- Quick presets: This Year, Last Year, Last 6/3 Months, This/Last Month
- Custom date range picker for any period
- Works with Last.fm only -- Discogs connection is optional (collection slides appear automatically when available)

**Slideshow Slides:**
- Total scrobbles, listening hours, unique artists/albums
- Top artists, top albums, top tracks with play counts
- New artists discovered during the period
- Peak listening day and longest listening streak
- Collection growth (records added) -- when Discogs connected
- Most-played new addition -- when Discogs connected
- Vinyl vs digital listening breakdown -- when Discogs connected
- Listening activity heatmap

#### Crates
Crates you pin show here with **Pick one**, which chooses a random album from the crate and shows why it's there, with **Open release** and **Pick another**.

### 🗂️ Smart Crates
Library > Crates: saved groups of albums you own that keep themselves up to date. Rules decide what's in a crate, and you can include or exclude albums by hand.

- **Rules** (all must match): format, pressing year, added to Discogs, artist, genre/style, Discogs rating, runtime, discard pile, scrobble count (including top N%), scrobbles in a period, last recorded scrobble, scrobbles since added
- **Templates**: Most scrobbled with none this year, Recently added to Discogs with no scrobbles since, Jazz in 40 minutes, Dusty shelf
- **Why it's there**: every album shows a reason per rule; copy-level rules (format, year, runtime…) must all be met by one copy you own
- **Missing data is counted, not hidden**: albums without a runtime or genre on Discogs are left out by default and shown as "might match", per rule you can include them instead
- **Manual choices**: include or exclude any album; choices follow the records, not their names, and records you no longer own are listed so you can remove them
- **Suggested crates**: up to three crates a day mined from your own collection and scrobbles (quiet styles, artist shelves, quiet decades, top albums gone quiet, recently added, short records), with Add, Preview and Not interested
- **Elsewhere**: pin crates to What to Play, "Add to crate" on Release Details and Album Detail, "Save as crate" from Collection filters
- Listening rules use Last.fm scrobbles from any source, so crates talk about scrobbles recorded, never about records played. Crates and suggestion history are included in backups

### 🎵 Playlists
Library > Playlists: saved song playlists that keep themselves up to date, like crates but for tracks. Example: Aesop Rock songs played fewer than 5 times, including ones never played.

- **A song is one artist's track across every album it's on**: plays on the LP, the deluxe and a single add up. Plays are counted by play identity, so aliases, collaborations, split credits and track mappings count, and plays scrobbled without an album still count toward the song
- **Songs from**: records you own (Discogs tracklists, so unplayed songs are included), plus songs you've played (default), plus the artist's albums and EPs from MusicBrainz (fetched in the background, cached, with progress shown)
- **Rules** (all must match): artist, plays all time (at most / at least), plays in the last N days, last played, on a record you own (only / not)
- **Sort**: fewest plays, most plays, album order, least recently played, title
- **Leave out** songs you don't want (skits, alternate versions) and put them back later
- **Export**: copy "Artist - Title" lines, download TXT (Soundiiz and similar services import it) or CSV with listening data, or play any song on Spotify
- The page says how many owned records have a tracklist and how much of a discography has arrived, since a missing tracklist isn't zero plays

### 🔍 Check a Record
Holding a record in a shop? **Check a Record** (the search box in the header, or "Holding a record?" on Home) answers "do I have this?" in one search across your collection, your Discogs wantlist, your monitored wants and your discard pile.
- Search by artist and/or title (a few letters of each word is enough), or paste a Discogs release link or number
- Each result says whether you own **this pressing**, **another pressing**, have it on your wishlist, or **traded it in / sold it** (with the date)
- Pressings are grouped by Discogs master; guesses (a monitored want's search match, a same-name match) are shown as "possibly", never as certain
- Uses cached data only, so it's instant; when the collection isn't fully loaded it says a missing result is unconfirmed

### 📱 Pocket List (offline PDF)
A phone-sized PDF of your wishlist, your collection, or both, to read offline in a record shop. Click **Pocket List** on the Wishlist or Collection page, download, and move the file to your phone (AirDrop, email, a cloud drive).

- **Filed like a record store**: people by surname (Elliott Smith under S), bands by name, a leading "The", "A" or "An" ignored, numbers spelled out (10,000 Maniacs under T), albums oldest to newest, Various Artists and Soundtracks sections at the end. Letter sections have a tappable index on page 1 and PDF bookmarks; artist headings repeat when a block runs onto the next page
- **Hip Hop on its own shelf**: stores keep hip hop apart, so hip hop artists get their own A–Z first, then everything else gets its own. An artist goes on the Hip Hop shelf, every album with them, when their records (owned and wanted) are at least half Discogs "Hip Hop"; a record tagged with several genres counts as a share, so a rock band with one hip hop-tagged record stays with rock. Various records go by their own genres; soundtracks stay in Soundtracks. With both shelves, page 2 has an index for each and every letter heading names its shelf. Wishlist genres are saved at each wishlist sync, so sync once to shelve your wants
- **Filing data**: sort names come from MusicBrainz and original years from Discogs, fetched once with **Fetch filing data** (in the Pocket List dialog or Settings → Mappings → Record-Store Filing) and cached; artists not yet looked up file by their own name. Change where any artist goes with "File under" in that Settings card (overrides are included in backups)
- **Owned and wanted together**: pressings and copies of one album are grouped, so you can see "have the 1994 pressing, want the reissue" at a glance
- **Honest owned flags on wanted albums**: "OWNED: this pressing", "OWNED: another version", or "Possibly owned" when only the title matches
- **Uncluttered**: years sit in a right-hand column and badges only mark what differs: a collection-only list shows just copy counts (×2), a wishlist-only list leaves out WANTED
- **Options**: Discogs and/or monitored wants, format, pressing (year, label), wishlist notes
- The export itself is built from cached data only: no Discogs, MusicBrainz or Last.fm calls, nothing saved on the server. The cover shows when the wishlist and collection were last synced, so sync first for an up-to-date list
- Rendered with Chromium via `playwright-core`. If the browser is missing (e.g. a fresh headless install), run `npx playwright install chromium`

### 📦 Discard Pile
Track records you want to sell, gift, trade in, or remove from your collection:

- **Reasons**: Mark albums as selling, duplicate, damaged, upgrading, not listening, or giving away
- **Status Tracking**: Marked, listed, sold, gifted, traded in, or removed
- **Traded In**: Mark records traded at a store — data preserved locally as permanent history
- **Bulk Operations**: Multi-select with shift-click range selection, bulk "Trade In" with confirmation
- **Marketplace Integration**: Track listing URLs and sale prices
- **Orphaned Detection**: Find records no longer in your Discogs collection
- **Stats**: Total items, estimated value, actual sales — financial stats reflect current filter view
- **Tabs**: Active (default, hides completed items), Pending, Listed, History (sold/gifted/traded in/removed), Orphaned
- **Component Architecture**: Decomposed into DiscardItemCard, DiscardStatsBar, DiscardFilterBar, and selection hook

### 📀 Album Scrobble History
View detailed listening history for any album:

- **Last Played**: When you last scrobbled the album
- **Total Plays**: Track-level scrobble count
- **Play Timeline**: Chronological list of listening sessions
- **Spotify Integration**: Play buttons for album and individual tracks
- **Album Mapping**: Map Last.fm scrobble history to Discogs collection items when names differ
  - Search-and-click interface to find matching albums
  - Create multiple mappings for reissues, deluxe editions, etc.
  - Visual indicators show already-mapped albums
  - Prevents duplicate mappings
- **Track Mapping Support**: Manual track-level mappings for naming variants
- Visible on the Release Details page

**Album Version Merging:**
- An album mapping says "this Last.fm album counts as that album". Mapping to a collection item marks it owned; merging into another history album combines play counts without implying ownership
- Merged versions count as one album in top albums, rankings, track appearances, ROI, Wrapped, missing albums and collection features
- The album page shows totals across all versions, with a **Merged Versions** card to unmerge
- Mappings stay one hop deep: chains are flattened, and merging back reverses an earlier merge
- **Settings → Data Quality** lists albums that look like editions of each other ("Deluxe", "Remastered", "[Explicit]", "- EP") with their play counts; count them as one or ignore each one (see Data Quality below)

**Artist Spellings:**
- Artist names that differ only by punctuation, accents or spacing ("Bobby Bare, Jr." / "Bobby Bare Jr", "St. Vincent" / "St Vincent", "P.J. Harvey" / "PJ Harvey", "Rodríguez" / "Rodriguez", "Songs: Ohia" / "Songs:Ohia"), or by "&" and "and" ("Peter Bjorn & John" / "Peter Bjorn and John"), count as one artist everywhere, with no mapping needed; a new spelling joins its artist as soon as it's scrobbled. Names that differ by more stay apart: a missing space ("Xiu Xiu" / "XiuXiu"), "/" ("Pas/Cal"), "&" versus "," between artists, and names with no letters ("+/-")

**Track Spellings and Merging:**
- Within one album, track names that differ only by featured-artist credits ("feat. T-Pain" / "(with T-Pain)"), punctuation and spacing ("vs" / "vs.", "Woman(Intro)" / "Woman (Intro)"), "&" / "and", accents or "[Explicit]"-style tags count as one track, named by the most-played spelling
- For anything else (e.g. a typo on a record's tracklist), **Merge tracks** on the album page: tick the rows that are the same song and pick the name to keep; a **Merged Tracks** card unmerges
- Merges and Forgotten Favorites mappings apply on the album, artist and track pages, Release Details play counts, Top Tracks, Rankings, Wrapped and Forgotten Favorites; Settings → Mappings → Track Mappings lists them all
- Release Details per-track play counts cover every play of the album

**Data Quality (Settings → Data Quality):**
- Finds artists, albums and tracks the app still counts separately that look like one: an artist with and without "The" ("Ramones" / "The Ramones", "Rentals, The"), or spelled with different punctuation or spacing ("Xiu Xiu" / "Xiuxiu"); an album with and without edition tags ("(Deluxe Edition)", "- 2012 Remaster", "[Explicit]") or "- EP", "- Single", "[EP]"; a track with a file-name number in front ("01 Hollow Bedroom"); and part numbers written two ways ("Pt. 1" / "Part 1", "Pt. II" / "Pt. 2")
- **Your records**: a record you own that no play counts for, while an album by the same artist with the same title apart from edition tags or "EP" has plays ("Dilaudid" on your shelf, "Dilaudid - EP" played). Linking the album to the record counts its plays for it
- **Mappings**: an album mapping linked to a record that's no longer in your collection. The fix links it to the one other copy you own, or unlinks it (keeping the albums it merges together)
- Each row shows the change ("The Ramones 1 play → Ramones 111 plays"), why the names look the same ("Both have plays of …", "Your records credit …", "2 tracks in common", "Same title apart from "(Deluxe Edition)""), and **Count as one** (or **Link to your copy** / **Unlink**) and **Ignore**; **Change name** keeps another name
- Apply adds the same mappings you can make by hand (artist alias, album merge, track mapping); your scrobbles aren't changed. Every fix is listed under **Applied** with **Undo**, which puts back exactly the mappings it changed, in their place, and refuses if one was edited since. Ignored issues can be restored
- Checked on play identity, so anything already merged never shows up. Careful by default: two different records you own stay apart, an album linked to a record keeps its link, live, demo, remix and re-recorded versions ("(Taylor's Version)", "(Extended Mix)") aren't editions, and the same title under two different numbers (podcast episodes) is left alone
- **Possible matches**: typos and near names, each a pair with evidence beyond the names: an artist one letter off that shares an album or tracks ("Teh Format"), an album with a title like another that shares most of its tracks ("Prince Among Thieves" / "A Prince Among Thieves"), a track one letter off on the same album ("Skycrapers", "Sin Eather"). Names differing in a number, a plural, a recording ("Live", "Remixed"), a tag ("(AM mix)" / "(FM mix)"), compilations, generic titles and collaborations are left alone. Labelled "Possible match"; counted as one only one at a time
- **Ask Ollama** gives the local model's opinion on the open possible matches (same, different or not sure, with a one-line reason), in the background with progress and Cancel; it never applies anything. Uses the model in Settings → AI (qwen3.5:9b answered 39 of 44 reviewed cases right, about 2 seconds each), and asks again when the evidence or the model changes
- **Bulk actions**: tick rows (or a group's "Select all") to **Count as one**, **Ignore**, **Restore** or **Undo** many at once. Each fix keeps the name its row shows and can still be undone alone; a fix touching an artist another fix in the batch changed waits for the next run, and anything that changed since the page loaded is left with a note
- Replaces Suggested Album Merges (Settings → Mappings)
- The tab's badge counts open issues; ignored issues and applied fixes are backed up (Ollama's verdicts are a cache, not backed up)

### 💾 Backup & Restore
Protect your user-generated data with manual and automatic backups:

**What's Backed Up:**
- All settings (user, suggestions, AI, wishlist, sellers, releases, sync)
- Album mappings (Last.fm → Discogs collection, and merged album versions)
- Dismissed album merge suggestions (from before Data Quality)
- Data Quality: ignored issues and applied fixes (with what each changed, so Undo still works after a restore)
- Track mappings (track names counted as another track, including album page merges)
- Every page counts a play the same way, through one shared play identity service: lists of plays (Top Tracks, Albums and Artists, Forgotten Favorites, History, the artist and track pages, rankings over time, the dashboard) and a record's plays (the album page, Release Details, label pages, play counts on Collection, Wishlist and Seller Matches, coverage, Dusty Corners, Heavy Rotation, play suggestions, crates, Wrapped, Missing Albums). Rules apply in one order: track mappings (one saved on any version of an album applies to all of them, and can move a play to another album or artist), album mappings, artist aliases, then which record you own. Editions of a record ("(10th Anniversary Edition)", "(2011 - Remaster)", "- Disc 1") count as the record, and so does a collaboration's album scrobbled under one of its artists. Lists by artist credit every artist of a split credit or split record (`artistKeys`); totals count the play once. A contract test checks the pages agree, and a lint rule stops new code from applying mappings itself (see `AGENTS.md`)
- Compound-artist mappings
- Labels you set for albums you don't own (label pages)
- Unresolved history: album assignments for albumless plays, hidden tracks, and excluded artists
- Artist name mappings (scrobbling and discovery)
- Hidden albums and artists (Discovery page)
- Local want list and vinyl watch list
- Wishlist price alerts
- Monitored sellers list
- MusicBrainz artist mappings and excluded artists
- Discard pile items (full history with merge support)

**Manual Backup (Settings → Backup):**
- **Export Preview**: See exactly what will be backed up before exporting
- **Credential Protection**: Optionally include API credentials (encrypted with password)
- **Download as JSON**: Lightweight backup file (~15-20KB)

**Import Options:**
- **Preview Before Import**: See what will change before applying
- **Merge Mode**: Add new items, update existing (keeps local-only data)
- **Replace Mode**: Overwrite all data with backup contents
- **Checksum Verification**: Ensures backup integrity
- Restored mappings and stats take effect immediately, without a restart

**Auto-Backup (Optional):**
- Disabled by default for privacy
- Configurable frequency: daily, weekly, or monthly
- Retention: keeps last 5 backups (configurable)
- Never includes credentials (requires manual export)

**Security:**
- Credentials encrypted with PBKDF2 + AES-256-GCM
- Password required to export/import credentials
- Checksums prevent tampering

## 🛠️ Development

### Scripts
```bash
npm run dev:app      # Full development environment
npm run dev          # Backend only with hot reload
npm run dev:web      # Frontend only with hot reload
npm run build        # Build for production
npm run test         # Run test suite
npm run test:coverage # Run tests with coverage
```

### Project Structure
```
src/
├── server.ts                      # Express server entrypoint
├── backend/                       # Node.js API server
│   ├── routes/                    # API endpoints
│   │   ├── auth.ts                # Authentication (Discogs OAuth, Last.fm)
│   │   ├── collection.ts          # Discogs collection sync & browsing
│   │   ├── scrobble.ts            # Scrobbling to Last.fm
│   │   ├── stats.ts               # Stats dashboard & rankings
│   │   ├── unresolvedHistory.ts   # Plays without album info, exclusions
│   │   ├── images.ts              # Album/artist image fetching
│   │   ├── suggestions.ts         # Suggestions, discovery, AI
│   │   ├── artistMapping.ts       # Artist name mapping CRUD
│   │   ├── wishlist.ts            # Wishlist & vinyl tracking
│   │   ├── sellers.ts             # Local seller monitoring
│   │   ├── releases.ts            # New release tracking
│   │   ├── backup.ts              # Backup & restore
│   │   ├── discardPile.ts         # Discard pile management
│   │   ├── wrapped.ts             # Wrapped/period-in-review
│   │   ├── collectionAnalytics.ts # Collection analytics & value estimation
│   │   ├── embeddings.ts          # Embedding management endpoints
│   │   ├── recommendations.ts     # Embedding-based recommendations
│   │   └── memoryScrobble.ts      # Memory scrobble & saved collections
│   ├── services/                  # Business logic
│   │   ├── authService.ts         # Encrypted credential storage
│   │   ├── discogsService.ts      # Discogs API client (rate-limited)
│   │   ├── discogsPressingsService.ts # One catalogue of Discogs pressings (versions) for every feature
│   │   ├── lastfmService.ts       # Last.fm API client
│   │   ├── analyticsService.ts    # Listening analytics
│   │   ├── statsService.ts        # Stats calculations
│   │   ├── genreAnalysisService.ts # Genre distribution via Last.fm tags
│   │   ├── genres/                # What genre each play is (genre-filtered rankings)
│   │   ├── rankingsService.ts     # Rankings over time
│   │   ├── imageService.ts        # Album/artist images
│   │   ├── suggestionService.ts   # Recommendation algorithm
│   │   ├── scrobbleHistorySyncService.ts # Last.fm history sync
│   │   ├── scrobbleHistoryStorage.ts     # History index storage
│   │   ├── mappingService.ts      # Scrobble artist mappings
│   │   ├── trackMappingService.ts # Discogs↔Last.fm track mappings
│   │   ├── artistMappingService.ts # Artist name mappings
│   │   ├── artistNameResolver.ts  # Unified artist alias resolution (union-find)
│   │   ├── historyIndexMergeService.ts # Split history entry detection & merge
│   │   ├── hiddenItemService.ts   # User-hidden suggestions
│   │   ├── hiddenReleasesService.ts # User-hidden releases
│   │   ├── wishlistService.ts     # Wishlist & vinyl tracking
│   │   ├── sellerMonitoringService.ts # Local seller monitoring
│   │   ├── musicbrainzService.ts  # MusicBrainz API
│   │   ├── releaseTrackingService.ts  # New release tracking
│   │   ├── discardPileService.ts  # Discard pile logic
│   │   ├── wrappedService.ts     # Wrapped/period-in-review
│   │   ├── backupService.ts       # Backup & restore
│   │   ├── cleanupService.ts      # Cache cleanup
│   │   ├── migrationService.ts    # Data schema migrations
│   │   ├── ollamaService.ts       # AI integration (Ollama)
│   │   ├── aiPromptBuilder.ts     # AI prompt generation
│   │   ├── ollamaEmbedderService.ts    # Ollama embedding generation
│   │   ├── embeddingStorageService.ts  # Vector storage for embeddings
│   │   ├── profileBuilderService.ts    # Album profile construction for recommendations
│   │   ├── scoringEngineService.ts     # Cosine similarity scoring engine
│   │   ├── recommendationService.ts    # Embedding-based recommendation orchestration
│   │   ├── collectionAnalyticsService.ts # Collection analytics & value estimation
│   │   ├── collectionIndexerService.ts   # Collection index for batch lookups
│   │   ├── savedCollectionService.ts     # Saved collection CRUD & CSV import
│   │   └── durationLookupService.ts      # Track duration lookup chain
│   └── utils/                     # Utilities
│       ├── fileStorage.ts         # File-based JSON storage
│       ├── logger.ts              # Secure logger with redaction
│       ├── validation.ts          # Input validation & sanitization
│       ├── encryptionValidator.ts # Encryption key strength checks
│       └── timestamps.ts          # Timestamp utilities
├── renderer/                      # React frontend
│   ├── components/                # UI components
│   │   ├── ErrorBoundary.tsx      # Render error recovery
│   │   ├── Header.tsx             # App header
│   │   ├── Sidebar.tsx            # Navigation sidebar
│   │   ├── MainContent.tsx        # Page router
│   │   ├── AlbumCard.tsx          # Album grid card
│   │   ├── ArtistLink.tsx         # Clickable artist name navigation
│   │   ├── TrackLink.tsx          # Clickable track name navigation
│   │   ├── PlayTrendChart.tsx     # Reusable play trend area chart
│   │   ├── SearchBar.tsx          # Search input
│   │   ├── ui/                    # Reusable primitives (Button, Modal, Badge, etc.)
│   │   ├── dashboard/             # Dashboard widgets
│   │   ├── navigation/            # Menu items, phone bar and More sheet
│   │   ├── discard/              # Discard pile components (ItemCard, StatsBar, FilterBar, TradedInModal)
│   │   ├── discovery/             # Discovery tab components
│   │   ├── marketplace/           # Marketplace components
│   │   ├── settings/              # Settings page sections
│   │   ├── stats/                 # Stats visualizations
│   │   ├── collection-analytics/  # Collection analytics charts & sections
│   │   ├── whattoplay/            # What to Play components
│   │   ├── wishlist/              # Wishlist components
│   │   └── wrapped/               # Wrapped slideshow slides
│   ├── pages/                     # Application pages
│   │   ├── HomePage.tsx           # Dashboard
│   │   ├── CollectionPage.tsx     # Discogs collection browser
│   │   ├── ReleaseDetailsPage.tsx # Album detail & scrobble
│   │   ├── ScrobblePage.tsx       # Quick scrobble
│   │   ├── MemoryScrobblePage.tsx # Offline session scrobbling
│   │   ├── HistoryPage.tsx        # Scrobble history & Last.fm
│   │   ├── WhatToPlayPage.tsx     # What to Play hub (suggestions, forgotten, dusty)
│   │   ├── SuggestionsPage.tsx    # Play suggestions & AI
│   │   ├── DiscoveryPage.tsx      # Missing albums & artists
│   │   ├── StatsPage.tsx          # Listening statistics
│   │   ├── WrappedPage.tsx        # Period in review slideshow
│   │   ├── MarketplacePage.tsx    # Marketplace hub (wishlist, releases, sellers)
│   │   ├── ArtistDetailPage.tsx   # Artist deep dive
│   │   ├── TrackDetailPage.tsx    # Track deep dive
│   │   ├── DiscardPilePage.tsx    # Discard pile
│   │   ├── CollectionAnalyticsPage.tsx # Collection analytics
│   │   ├── RecommendationsPage.tsx # Embedding-based recommendations
│   │   └── SettingsPage.tsx       # Settings (tabs: Connections, Mappings, Data Quality, Filters, etc.)
│   ├── context/                   # React Context providers
│   │   ├── AppContext.tsx         # Global app state
│   │   ├── AuthContext.tsx        # Auth status
│   │   └── ThemeContext.tsx       # Dark/light theme
│   ├── hooks/                     # Custom hooks
│   ├── services/                  # API client (api.ts, statsApi.ts)
│   └── utils/                     # Frontend utilities (logger, dates)
└── shared/                        # Shared types & utilities
    ├── types.ts                   # TypeScript interfaces
    └── utils/
        └── trackNormalization.ts  # Track/artist name normalization
```

## 🔒 Security & Privacy

- **Local Storage**: App data (cache, history, settings) is stored locally under `./data/` (gitignored)
- **Encrypted Tokens**: API credentials are encrypted at rest (requires `ENCRYPTION_KEY`)
- **Automatic Backups**: `data/settings/user-settings.json` is backed up before changes (keeps 3 most recent)
- **No Cloud Dependencies**: Everything runs on your computer
- **CORS Protected**: Only allows localhost connections by default (with a strict allowlist)
- **Log Redaction**: Tokens, API keys and OAuth parameters are redacted from both server and browser logs

## 🐛 Troubleshooting

### Common Issues

**"Server won't start"**
- Check Node.js version: `node --version` (needs 22.12+)
- Kill existing processes: `lsof -ti:3001 | xargs kill -9`
- Reinstall dependencies: `rm -rf node_modules && npm install`

**"Authentication fails"**
- Verify API credentials are correct
- Check callback URLs match exactly
- Ensure applications are properly configured on Discogs/Last.fm

**"Collection not loading"**
- Check Discogs API credentials
- Try force reloading cache from the UI
- Verify your Discogs username is correct

### Getting Help
1. Check browser console for errors
2. Verify server is running: `curl http://localhost:3001/health`
3. Review API credentials in the setup wizard
4. Check the application logs in the terminal

## 📊 Testing

```bash
npm test              # Run all tests
npm run test:coverage # Run with coverage report
npm run test:watch    # Run in watch mode
```

**Coverage Thresholds**: Enforced in jest.config.js (incrementally raised as coverage improves)

## 🤝 Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for detailed guidance on architecture, coding standards, and development workflow.

Quick start:

1. Fork the repository
2. Create a feature branch
3. Make your changes following the [coding standards](CONTRIBUTING.md#coding-standards)
4. Run tests: `npm test` and `npm run test:coverage`
5. Submit a pull request

See also: [TEST_STYLE_GUIDE.md](TEST_STYLE_GUIDE.md) | [TESTING_GUIDE.md](TESTING_GUIDE.md) | [SECURITY.md](SECURITY.md)

## 📄 License

MIT License - See [LICENSE](LICENSE) file for details.

Third-party notices: the Pocket List PDF embeds Noto Sans (via `@fontsource/noto-sans`), © The Noto Project Authors, licensed under the SIL Open Font License 1.1 (see `node_modules/@fontsource/noto-sans/LICENSE`).

---

**Made with ❤️ for vinyl collectors and music lovers**