# Feature F4.1: Lidarr Integration

## Overview

The Lidarr integration lets a self-hosted NaviSpot ask the user's own Lidarr to download songs that did not match in Navidrome. It is optional and off by default.

### Purpose and Functionality

- Resolve each unmatched song to a MusicBrainz release group, by ISRC first and by artist and title as a fallback; the text fallback only accepts releases by the song's artist
- Let the user choose per song between the full release and just the song (the single or EP)
- Show every resolved release in a review dialog before anything is sent
- Add the confirmed releases to Lidarr as monitored and start a search
- Report songs that are already requested as "already requested"

### Enabling

The feature is enabled only when all three server environment variables are set:

| Variable | Description |
|----------|-------------|
| `LIDARR_URL` | Address of Lidarr, reachable from the NaviSpot server |
| `LIDARR_API_KEY` | Lidarr API key; never sent to the browser, logged or included in errors |
| `LIDARR_ACCESS_CODE` | Shared secret the user enters in Settings → Lidarr; generate with `openssl rand -hex 16` |

When any is missing, every `/api/lidarr/*` route except `status` returns 404 and the UI stays hidden. The public demo does not support Lidarr.

## Implementation Details

### Routes

| Route | Method | Description |
|-------|--------|-------------|
| `/api/lidarr/status` | GET | Reports `enabled`, `authorised` and, for an authorised caller, `reachable` and Lidarr `version` |
| `/api/lidarr/options` | GET | Lidarr root folders, quality profiles and metadata profiles (with `allowsSingles` and `allowsEps`: whether each allows the Single and the EP primary type) |
| `/api/lidarr/resolve` | POST | Resolves 1 to 25 songs concurrently to the release each would be requested as, after one batched MusicBrainz ISRC lookup |
| `/api/lidarr/request` | POST | Sends 1 to 100 confirmed targets (release group id, root folder, quality profile, metadata profile) to Lidarr; the dialog sends larger selections in sequential batches of 100 |

Every route except `status` requires the `X-NaviSpot-Lidarr-Code` header. The code is trimmed, length-checked and compared with `crypto.timingSafeEqual`; a missing or wrong code returns 401. Lidarr failures map to fixed-message 502 responses and the browser never supplies a URL or host.

### Flow

1. `useLidarrStatus` calls `status`; the **Send to Lidarr** button (next to **Download**) appears only when the feature is enabled and the stored access code is accepted. Settings checks `status` again each time it opens, so a failed first check does not hide the Lidarr tab until reload.
2. The user opens the dialog. Songs are sent to `resolve` in batches of up to ten, two batches at a time. The server looks up every ISRC in the batch on MusicBrainz in one search of up to 25 ISRCs (`isrc:A OR isrc:B …`, paged by `offset` when needed; at most one request per second server-wide, `NaviSpot/0.1.0 ( https://github.com/betsha1830/navispot )` User-Agent, one retry after `Retry-After` on a 503; a `Retry-After` longer than 10 seconds is not waited for and the lookup falls back to text), then resolves the songs concurrently against Lidarr. At most six Lidarr album lookups run at once server-wide. ISRC results are cached in memory for 24 hours, and Lidarr lookups made while resolving for 5 minutes (cleared after every `request`, since they carry library state); both caches hold at most 2,000 entries and never cache failures. In Just this song mode without a matching single or EP, the server searches Lidarr again by artist and album, then album alone, and offers the full release instead, marked "fell back to album". The text lookup tries several terms in order (see the [design spec](feature-F4-1-lidarr-integration-design.md)), never searches the artist alone, and treats a term Lidarr fails to search (a 503) as having no results.
3. The user reviews the result per song, including the release's artist, can switch between Full release and Just this song, and sees a warning on a single when the artist's (or, for a new artist, the chosen) metadata profile excludes singles, and on an EP when it excludes EPs. Settings labels a profile "(albums only)", "(no EPs)" or "(no singles)" accordingly. Title comparison (for both MusicBrainz release groups and Lidarr albums) ignores featured-artist credits, bracketed or trailing (`Song ft. A & B` matches a release named `Song`), and bracketed or dash-separated qualifiers that do not change the recording: remaster/remastered (with any year), radio edit, single version, album version, original mix, explicit and clean (`Song - Radio Edit` and `Song (Remastered 2011)` match `Song`). Remix, mix (other than original mix), VIP, bootleg, rework, live and acoustic qualifiers are kept, in brackets, after a dash or in the bare title, so `Song (VIP Remix)` and `Song - VIP Remix` match each other but not `Song`. Every sendable row starts ticked, including rows that fell back to an album.
4. Nothing is sent to Lidarr until the user confirms. The dialog sends the checked releases to `request` in batches of at most 100, one batch after another, and shows each batch's outcomes as it completes; a batch whose call fails marks its rows failed (they stay sendable) without discarding earlier batches. `request` adds each release to Lidarr as monitored and triggers a search, returning `requested`, `already-requested` or `failed` per target. For a release already in Lidarr but unmonitored, it monitors the album and searches; if that search fails it unmonitors the album again (best effort; the target is reported `failed` either way), so a retry searches again rather than reporting `already-requested`. If unmonitoring fails too, the album stays monitored, so the server remembers it as awaiting a search and a later request for it submits the search instead of reporting `already-requested`; the entry is cleared once a search for it succeeds. This list is held in memory only (capped at 1,000 albums, oldest dropped first) and is cleared when the server restarts, after which such an album is reported `already-requested` again. A release that was monitored before the request is reported `already-requested` without a search. Requests for the same release are serialised within the server process (lookup, monitor, search and rollback for one album never interleave), so one request's rollback cannot unmonitor an album that a concurrent request has just requested successfully; requests for different releases are not held up by each other. The lock is per server process only, so it does not coordinate several NaviSpot instances sharing one Lidarr.

All upstream calls time out after 10 seconds.

### Re-exporting after a download

A re-export normally reuses each track's cached match status, so a song cached as unmatched would stay unmatched after Lidarr downloads it. To avoid that, the dialog records the songs of every row whose release `request` reports as `requested` or `already-requested` (all songs in a grouped row, recorded after each batch completes), and of every row whose looked-up release Lidarr already monitors ("Already in Lidarr"), which also covers a request Lidarr accepted whose response never reached the browser, keyed by the same track key the matcher and export cache use (`trackKey` from `lib/spotify/track-identity.ts`, carried as `spotifyTrackId` by `songIdentity`). They are stored in the browser under `navispot-lidarr-sent-songs` (`lib/lidarr/sent-songs.ts`) with the time sent; entries older than 90 days are dropped, and missing or corrupt storage reads as empty.

On export the Dashboard passes these keys to `matchTracksDifferential` as `recheckUnmatchedKeys`. A track cached as `unmatched` whose key is in the set is matched against Navidrome again; every other cached track is reused as before. When a sent song now matches, the playlist is no longer treated as unchanged (so it is updated even if its Spotify snapshot is the same). Songs stay in the set until they expire after 90 days, because the same song can be in several playlists; a key only causes a recheck where a playlist's cache still says unmatched.

### Settings

Stored in the browser under `navispot-lidarr-settings` (`lib/settings/lidarr-settings.ts`): access code, default mode (`full-release` or `single`), root folder path, quality profile id and metadata profile id. They are edited in Settings → Lidarr.

### Files Added

| File | Description |
|------|-------------|
| `app/api/lidarr/status/route.ts` | Status route |
| `app/api/lidarr/options/route.ts` | Options route |
| `app/api/lidarr/resolve/route.ts` | Resolve route |
| `app/api/lidarr/request/route.ts` | Request route |
| `lib/lidarr/config.ts` | Reads the environment and checks the access code |
| `lib/lidarr/route-guard.ts` | Shared 404, 401 and error mapping with redaction |
| `lib/lidarr/server-client.ts` | Server-side Lidarr API client |
| `lib/lidarr/client.ts` | Browser client for the NaviSpot routes |
| `lib/lidarr/resolve.ts` | Resolves a song to a release |
| `lib/lidarr/release-selection.ts` | Chooses the release group for a song |
| `lib/lidarr/grouping.ts` | Groups songs by release |
| `lib/lidarr/request.ts` | Sends targets to Lidarr |
| `lib/lidarr/types.ts` | Shared types and the access code header name |
| `lib/musicbrainz/server-client.ts` | Rate-limited, batched and cached MusicBrainz ISRC lookup |
| `lib/lidarr/lookup-cache.ts` | Five-minute cache of Lidarr album lookups used while resolving |
| `lib/support/ttl-cache.ts`, `lib/support/concurrency-limit.ts` | Bounded expiring cache and concurrency limiter |
| `lib/settings/lidarr-settings.ts` | Browser-stored Lidarr settings |
| `lib/lidarr/sent-songs.ts` | Browser-stored track keys of songs sent to Lidarr, rechecked on re-export |
| `lib/dashboard/song-identity.ts` | Extracts the track key, ISRC (normalised) and primary artist from a Spotify track |
| `components/LidarrRequest/LidarrRequestDialog.tsx` | Review dialog |
| `components/LidarrRequest/LidarrRequestRow.tsx` | One song in the dialog |
| `components/LidarrRequest/request-helpers.ts` | Dialog helpers |
| `components/LidarrRequest/useLidarrStatus.ts` | Status hook |
| `components/Dashboard/LidarrSettingsSection.tsx` | Settings section |
| `components/Dashboard/unmatched-songs.ts` | Unmatched song selection |

Modified: `components/Dashboard/SongsPanel.tsx` (Send to Lidarr button and dialog, and the optional `isrc` and `primaryArtist` fields on `Song`), `components/Dashboard/SettingsModal.tsx` (Lidarr section) and `components/Dashboard/Dashboard.tsx` (fills those fields from each Spotify track, and rechecks songs sent to Lidarr on export) and `lib/matching/batch-matcher.ts` (the optional `recheckUnmatchedKeys` option). The Spotify and matching types are unchanged.

## Testing

Vitest tests sit next to each file as `*.test.ts(x)`. Route handler and server client tests stub `fetch`; no real Lidarr or MusicBrainz is called.

- `app/api/lidarr/routes.test.ts`: 404 when off, 401 on a bad code, validation, error mapping
- `lib/lidarr/*.test.ts`, `lib/musicbrainz/server-client.test.ts`: config, clients, resolving, selection, grouping, requesting, rate limiting
- `lib/settings/lidarr-settings.test.ts`, `lib/dashboard/song-identity.test.ts`
- `lib/lidarr/sent-songs.test.ts`, `lib/matching/batch-matcher.test.ts`, `components/LidarrRequest/sent-songs-recognition.test.tsx`: storing sent songs, rechecking them on re-export, and that a song sent from the dialog is recognised by the matcher
- `components/LidarrRequest/*.test.ts(x)`, `components/Dashboard/SettingsModal.lidarr.test.tsx`, `SongsPanel.test.tsx`, `unmatched-songs.test.ts`: dialog, settings and button behaviour

Run with `npm test`.

## Date and Status

**Date Implemented:** December 14, 2026

**Status:** Implemented; manual verification against a real Lidarr pending
