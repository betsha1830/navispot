# Lidarr integration: request unmatched songs

Date: 2026-12-14
Status: Implemented; see [the feature doc](feature-F4-1-lidarr-integration.md) for current behaviour

## Intent

After an export, NaviSpot lists songs it could not match in the user's Navidrome
library. Today the user can only download that list as JSON and source the music
by hand. Many self-hosters already run Lidarr next to Navidrome. This feature lets
them send the missing songs to Lidarr from NaviSpot, so Lidarr fetches the
releases, Navidrome picks them up on its next scan, and a re-export (differential
export) adds them to the playlist.

It is written to be contributed upstream, so it must be invisible and inert for
anyone who has not configured it.

## Goals

- Send unmatched songs from the Unmatched Songs panel to Lidarr, after a review step.
- Per song, let the user choose **Full release** (the album the song is on in
  Spotify) or **Just this song** (the smallest release containing it, usually the
  single or EP).
- A default for that choice in NaviSpot settings, overridable per row in the review.
- Group songs that resolve to the same release so it is requested once.
- If "Just this song" finds no single or EP, fall back to the full album.
- Warn in the review on a single if Lidarr's chosen metadata profile excludes the
  Single release type, and on an EP if it excludes the EP type (Lidarr would never
  find them).

## Non-goals

- Downloading individual tracks. Lidarr only fetches whole releases.
- Choosing or configuring indexers or download clients; that is Lidarr's job.
- Tracking download progress or auto re-exporting once Lidarr finishes.
- Supporting more than one Lidarr per NaviSpot install, or per-user Lidarr.
- Working on the public hosted demo.

## Anti-goals (would make this a failure even if it works)

- Any change visible to users who have not set the Lidarr env vars.
- An SSRF vector: the browser must never supply a URL or host the server fetches.
- The Lidarr API key reaching the browser.
- Requesting releases without the user confirming them.

## Constraints

- Next.js 16 App Router, React, TypeScript, Tailwind; tests in Vitest
  (`npm test`), lint with `npm run lint`. Match existing patterns.
- `components/Dashboard/Dashboard.tsx` is ~2,000 lines. New UI goes in its own
  components, not inline.
- Lidarr is release-based (MusicBrainz release groups). Its API is v1
  (`/api/v1/...`) and authenticates with the `X-Api-Key` header.
- Verified against a real Lidarr (2026-12-14): Lidarr's own server (Kestrel)
  answers CORS preflights with `access-control-allow-origin: *`. Irrelevant to the
  chosen approach but recorded because it ruled the browser-direct option in.

## Approaches considered

1. **Browser talks to Lidarr directly** (like `lib/navidrome/client.ts`). Works on
   the hosted demo when Lidarr is HTTPS and reachable, but browsers block an HTTPS
   page from calling a plain-HTTP Lidarr (the common LAN setup), and Chrome's local
   network protection makes the demo case unreliable. Rejected.
2. **Server proxy, Lidarr URL and key entered in the browser.** Works for any
   self-hoster, but the server fetches a browser-supplied address: SSRF on any
   shared or public install, and the API key lives in browser storage. Rejected.
3. **Server proxy, Lidarr configured by server env vars. (Chosen.)** The server
   talks only to the configured Lidarr, on a fixed allowlist of operations. No SSRF,
   key stays server-side, opt-in by default. Trade-off: one Lidarr per install,
   which matches how NaviSpot already uses one Spotify app per install.

## Design

### Configuration (server)

- `LIDARR_URL` (e.g. `http://lidarr:8686`), `LIDARR_API_KEY` and
  `LIDARR_ACCESS_CODE`. All three required; any missing means the feature is off:
  no button, no settings section, and every `/api/lidarr/*` route except
  `status` returns 404.
- Add all three to `.env.example` with a comment, and a README section.

### Access control

NaviSpot has no server-side user identity, so without a check anyone who can
reach the install could add artists and trigger searches on the owner's Lidarr.

- The owner enters the access code once in NaviSpot's Lidarr settings; it is kept
  in that browser's `localStorage` and sent as an `X-NaviSpot-Lidarr-Code` header.
- Every route except `status` rejects a missing or wrong code with 401, compared
  with `crypto.timingSafeEqual` (after a length check).
- `status` reports `{ enabled, authorised }` so the UI can prompt for the code.
- Approaches rejected: trusting anyone who can reach NaviSpot (unsafe once
  exposed, e.g. through the README's Cloudflare Tunnel setup); requiring a
  Spotify session (anyone can get one, and it excludes the skip-Spotify path).

### Server routes (`app/api/lidarr/`)

Purpose-built routes, not a generic pass-through. Each builds its Lidarr URL from
`LIDARR_URL` plus a fixed path; request bodies are validated and only the needed
fields are forwarded.

- `GET /api/lidarr/status`: `{ enabled: boolean }` plus, when enabled, Lidarr
  reachability and version. The client calls this to decide whether to show the
  feature. Returns `{ enabled: false }` (200) rather than 404 so the client check is
  simple.
- `GET /api/lidarr/options`: root folders, quality profiles, metadata profiles
  (with their allowed primary album types), for the settings dropdowns.
- `POST /api/lidarr/resolve`: input is one or a small batch of songs
  (`isrc` when present, primary `artist`, `album`, `title`, `mode`); output is,
  per song, the chosen release group, its type, how it was found (ISRC or text),
  whether it is already in Lidarr (and that artist's metadata profile), and
  whether a fallback to the album happened. The client calls it in small batches
  and shows progress, because MusicBrainz lookups are rate-limited.
- `POST /api/lidarr/request`: input is the confirmed list of Lidarr release-group
  IDs plus root folder and profile IDs; adds missing artists and albums as
  monitored and triggers a search. Returns a per-release result.

A shared server module `lib/lidarr/server-client.ts` owns the Lidarr HTTP calls,
timeouts and error mapping, so routes stay thin. Upstream errors map to clear
NaviSpot errors (unreachable, unauthorised, not found) without leaking the key or
the internal URL.

### Lidarr API usage (builder to verify against Lidarr's API docs or a live instance)

- Lookup: `GET /api/v1/album/lookup?term=<artist> <album or title>`; results carry
  the release-group ID (`foreignAlbumId`), `albumType` (Album, Single, EP), the
  artist, and an `id` when already in the library.
- Add: `POST /api/v1/album` with the lookup result, `monitored: true`, the
  artist's `qualityProfileId`, `metadataProfileId`, `rootFolderPath`, and
  `addOptions.searchForNewAlbum: true`. New artists are added with only this album
  monitored.
- Already in Lidarr but unmonitored: `PUT /api/v1/album/monitor`, then the
  `AlbumSearch` command (`POST /api/v1/command`). If the search fails, unmonitor
  the album again (best effort) so a retry searches instead of reporting
  "already requested".
- Already monitored: report "already requested"; do not search again.
- Lidarr applies an existing artist's own metadata and quality profiles, not the
  ones chosen in NaviSpot. NaviSpot's choices apply only to newly added artists.
- Profiles: `GET /api/v1/rootfolder`, `/qualityprofile`, `/metadataprofile`.

### Resolving songs to releases

- Carry richer data for unmatched songs: today `Dashboard.tsx` flattens them to
  strings with artists joined by ", ". Keep the song's **ISRC** and **first
  (primary) artist** separately, alongside the existing display fields.

**Primary path: MusicBrainz by ISRC** (`lib/musicbrainz/server-client.ts`)

- `GET https://musicbrainz.org/ws/2/recording?query=isrc:<isrc>&fmt=json` (a
  recording search) returns the recording(s) and every release containing it, each
  with its date and release group (the MBID Lidarr calls `foreignAlbumId`) and
  primary type. A release group's first release date is the earliest release date
  seen for it. (The `/isrc/<isrc>` resource rejects `inc=release-groups` with a
  400, and with `inc=releases` alone returns no release groups.)
- **Full release:** pick the release group of type Album whose title best matches
  the Spotify album name; if none is type Album, the best title match of any type.
- **Just this song:** pick a release group of type Single or EP; if several, the
  one whose title best matches the song title, then the earliest. None found →
  fall back to Full release and mark the row "fell back to album".
- Then fetch the Lidarr view of that release group (builder to verify how: album
  lookup with the `lidarr:<mbid>` term, or equivalent).
- MusicBrainz rules: one request per second per IP, enforced by a single
  server-wide queue; a descriptive User-Agent naming the application and the
  project repo URL, never anything about the user; honour 503 / `Retry-After`.
  The base URL is a constant; the browser never supplies it.

**Fallback path: Lidarr text lookup** (no ISRC, or no MusicBrainz match)

- Terms are tried in order, without duplicates, stopping at the first that gives a
  qualifying match. Full release: `<artist> <album>`, `<album>`,
  `<artist> <clean title>`. Just this song: `<artist> <title>`,
  `<artist> <clean title>`, `<clean title>`, preferring Single/EP, else falling back
  to the album with `<artist> <album>`, `<album>`. A term whose title or album part
  is empty is skipped, so the artist is never searched alone (Lidarr's metadata
  search fails on some artist-only terms). The clean title drops featured artists
  and remix, edit, VIP and remaster suffixes. Pick by normalised title similarity,
  reusing helpers in `lib/matching/` where they fit.
- Lidarr answers 503 instantly and deterministically when its metadata search fails
  for a term; that term counts as having no results. A song errors only when every
  term searched failed. Lookups are retried once after 1 s on 502 and 504 only.
- Normalise "Deluxe", "Remastered", year suffixes and similar before comparing.
- The review shows which path found each row, so a weaker text match is visible.

Rows that resolve to the same release group are merged; the merged row lists all
songs it covers.

### Client

- `lib/lidarr/client.ts`: thin fetch wrappers for the four routes.
- `lib/settings/lidarr-settings.ts`, following `export-settings.ts`: default mode
  (`full-release` | `single`, default `full-release`), chosen root folder, quality
  profile and metadata profile IDs, in `localStorage`.
- Settings UI: a "Lidarr" section shown only when `/api/lidarr/status` says
  enabled; the access code field, the three dropdowns from `/api/lidarr/options`, the default-mode
  choice, and help text: "Requires self-hosting NaviSpot with LIDARR_URL and
  LIDARR_API_KEY and LIDARR_ACCESS_CODE set; NaviSpot's server must be able to
  reach Lidarr."
- Unmatched Songs panel: a "Send to Lidarr" button, shown only when enabled and
  there are unmatched songs. Disabled with a hint until profiles are chosen.
- Review dialog (new component, e.g. `components/LidarrRequest/`):

  ```
  Send to Lidarr                                         [x]
  Looking up 12 of 40 songs on MusicBrainz…  ███████░░░░░░░ (while resolving)
  ⚠ = this row's artist's metadata profile excludes its type (Single or EP)
  ┌───┬──────────────────────────┬───────────────┬──────────────────────┐
  │ ☑ │ Song(s)                  │ Mode          │ Lidarr release       │
  ├───┼──────────────────────────┼───────────────┼──────────────────────┤
  │ ☑ │ Song A, Song B           │ Full release ▾│ Album X (2019) Album │
  │ ☑ │ Song C                   │ Just song   ▾ │ Song C (2021) Single⚠│
  │ ☐ │ Song D                   │ Just song   ▾ │ Album Y — fell back  │
  │ – │ Song E                   │ Full release  │ No match found       │
  │ – │ Song F                   │ Full release  │ Already in Lidarr    │
  └───┴──────────────────────────┴───────────────┴──────────────────────┘
                                   [Cancel]  [Send 3 releases]
  ```

  Changing a row's mode re-resolves that row. After sending, each row shows its
  result (requested, already requested, failed with reason) and a toast summarises.

### Error handling

- MusicBrainz unavailable or rate-limited past retries: fall back to the Lidarr
  text lookup for the affected rows; never fail the whole review.
- Lidarr unreachable or key rejected: the button stays, the dialog shows a clear
  message; status route reports it so settings can show it too.
- Partial failures in `request`: per-row results; never all-or-nothing.
- Timeouts on every upstream call (~10s) so a hung Lidarr does not hang the route.

### Testing

- Vitest unit tests for: release resolution and fallback, title normalisation,
  grouping, settings storage, server-client error mapping (mocked `fetch`), and
  each route handler (enabled and disabled, missing or wrong access code,
  validation, upstream errors), MusicBrainz release-group selection from fixture
  responses, and the rate-limit queue (fake timers). No test may call a real
  Lidarr or MusicBrainz.
- A component test for the review dialog, following `components/Toast.test.tsx`.
- Manual check against a real Lidarr before opening the PR.

### Documentation

- README: feature bullet, a "Lidarr (optional)" setup section with the env vars
  and the self-hosting requirement.
- `.env.example`: the two vars, commented out.
- A feature doc in `docs/` following the existing `feature-*.md` naming.

## Decided with the user

- The whole feature is opt-in.
- Per-song choice of Full release or Just this song, with a default in settings
  and a per-row override.
- "Just this song" falls back to the full album when no single or EP exists.
- Server proxy, configured by env vars (approach 3).
- Access code required for every Lidarr route (`LIDARR_ACCESS_CODE`).
- Use MusicBrainz, ISRC first, with Lidarr text lookup as the fallback.
- Review before anything is sent.
- Open an issue on the upstream repo to check interest before the PR.

## Calls made without the user (check these)

- The Singles/EP warning is per row, based on the matched artist's own metadata
  profile when the artist already exists in Lidarr, otherwise on the profile
  chosen in settings.
- Build in parallel with the upstream interest issue; the feature stays on the
  fork regardless. Posting the issue needs the user's go-ahead.
- Access code travels in a custom header, stored in `localStorage` (same trust
  level as the Navidrome password NaviSpot already stores there).

## Left to the builder

- Exact component and file names within the structure above.
- Exact matching thresholds, tuned with tests.
- Whether settings live in an existing settings surface or a new one, following
  where `export-settings` is surfaced today.
