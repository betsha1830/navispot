# Lidarr Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let self-hosters send songs NaviSpot could not match to their Lidarr. Lidarr picks the right release (found by ISRC through MusicBrainz) and fetches it.

**Architecture:** The server owns all outbound calls. Lidarr is configured by env vars and gated by an access code. MusicBrainz goes through one server-wide 1-request-per-second queue. Pure selection logic sits between the two clients and the route handlers. The browser only talks to `/api/lidarr/*`, keeps its preferences in `localStorage`, and shows a review dialog before anything is sent.

**Tech Stack:** Next.js 16 App Router route handlers, React 19, TypeScript, Tailwind, Vitest 4 (jsdom default, `@testing-library/react`).

**Spec:** `docs/superpowers/specs/2026-12-14-lidarr-integration-design.md`

## Global Constraints

- The feature is off unless `LIDARR_URL`, `LIDARR_API_KEY` and `LIDARR_ACCESS_CODE` are all set. When it is off, the UI is unchanged and every `/api/lidarr/*` route except `status` returns 404.
- The browser never supplies a URL or host. Lidarr's base URL comes from env, and MusicBrainz's from a constant (`https://musicbrainz.org/ws/2`).
- The API key never reaches the browser. It is not logged, and it does not appear in error messages (nor does `LIDARR_URL`).
- Every route except `status` needs the header `X-NaviSpot-Lidarr-Code`, compared with `crypto.timingSafeEqual` after a length check. Missing or wrong → 401.
- MusicBrainz: at most 1 request per second across the whole server. User-Agent `NaviSpot/0.1.0 ( https://github.com/betsha1830/navispot )`. On 503, wait for `Retry-After` and retry once.
- Every upstream call times out after 10,000 ms.
- Nothing is sent to Lidarr without the user confirming in the review dialog.
- No test may call a real Lidarr or MusicBrainz. Mock `fetch` with `vi.stubGlobal('fetch', vi.fn())`.
- Route-handler and server-client test files start with `// @vitest-environment node`.
- Tests sit next to the code they test (`foo.ts` + `foo.test.ts`), as the repo already does.
- Commit messages are conventional (`feat:`, `test:`, `docs:`) and carry no AI attribution.
- Run tests with `npx vitest run <path>`, then run the full `npm test` and `npm run lint` before each commit.

## Review Focus

1. **Songs with several artists** ("A, B", or "feat." in the title). Lookups and text matching use the primary artist (the first Spotify artist), never the joined display string. The test is in Task 4 (`buildTextTerm`).
2. **Songs without an ISRC** (local files, some imports). They skip MusicBrainz and go straight to Lidarr's text lookup, never erroring. The test is in Task 5.
3. **Several songs, possibly from different playlists, resolving to the same release.** They form one row, and that release is requested once. The test is in Task 8 (`groupResolvedSongs`).
4. **Large lists (200+ songs).** Lookups run in batches of 5 so progress keeps moving. Closing the dialog stops all further batches. The test is in Task 9.
5. **Access code with stray whitespace** (pasted). It is trimmed on save and on the server's comparison, so a correct code is accepted. Tests are in Task 1 and Task 7.

---

## File Structure

| File | Responsibility |
|---|---|
| `lib/lidarr/types.ts` | Shared types between server, routes and client |
| `lib/lidarr/config.ts` | Read env config; access-code check |
| `lib/lidarr/server-client.ts` | Typed Lidarr v1 HTTP calls, timeout, error mapping |
| `lib/musicbrainz/server-client.ts` | ISRC lookup, 1 req/s queue, User-Agent, 503 retry |
| `lib/lidarr/release-selection.ts` | Pure: normalise titles, choose a release group |
| `lib/lidarr/resolve.ts` | Song → release (MusicBrainz path, text fallback, library state) |
| `lib/lidarr/request.ts` | Add, monitor or search releases; per-release results |
| `app/api/lidarr/{status,options,resolve,request}/route.ts` | Thin route handlers |
| `lib/lidarr/client.ts` | Browser fetch wrappers for the four routes |
| `lib/settings/lidarr-settings.ts` | `localStorage` preferences (mirrors `export-settings.ts`) |
| `lib/lidarr/grouping.ts` | Pure: merge resolved songs by release group |
| `components/Dashboard/SettingsModal.tsx` | New "Lidarr" section |
| `components/LidarrRequest/LidarrRequestDialog.tsx` | Review dialog |
| `components/Dashboard/SongsPanel.tsx`, `Dashboard.tsx` | Song carries ISRC and primary artist; "Send to Lidarr" button |

---

### Task 1: Types, config and access-code gate

**Files:**
- Create: `lib/lidarr/types.ts`, `lib/lidarr/config.ts`
- Test: `lib/lidarr/config.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  - `type ReleaseMode = 'full-release' | 'single'`
  - `type ReleaseType = 'Album' | 'Single' | 'EP' | 'Other'`
  - `interface SongToResolve { key: string; isrc?: string; artist: string; album: string; title: string; mode: ReleaseMode }`. `key` is the dashboard song key, and `artist` is the primary artist.
  - `interface ResolvedRelease { foreignAlbumId: string; title: string; artistName: string; foreignArtistId: string; releaseType: ReleaseType; year?: number; lidarrAlbumId?: number; monitored?: boolean; artistMetadataProfileId?: number }`
  - `interface ResolveResult { key: string; release: ResolvedRelease | null; foundBy: 'isrc' | 'text' | null; fellBackToAlbum: boolean; error?: string }`
  - `interface LidarrOptions { rootFolders: { path: string }[]; qualityProfiles: { id: number; name: string }[]; metadataProfiles: { id: number; name: string; allowsSinglesAndEps: boolean }[] }`
  - `interface RequestTarget { foreignAlbumId: string; rootFolderPath: string; qualityProfileId: number; metadataProfileId: number }`
  - `interface RequestResult { foreignAlbumId: string; outcome: 'requested' | 'already-requested' | 'failed'; message?: string }`
  - `interface LidarrStatus { enabled: boolean; authorised: boolean; reachable?: boolean; version?: string }`
- Produces (`config.ts`):
  - `getLidarrConfig(): { url: string; apiKey: string; accessCode: string } | null`. Returns `null` if any variable is empty after trimming. Strips trailing slashes from `url`.
  - `isAccessCodeValid(request: Request, accessCode: string): boolean`. Reads `X-NaviSpot-Lidarr-Code`, trims it, checks the length, then uses `timingSafeEqual` on UTF-8 buffers.
  - `const ACCESS_CODE_HEADER = 'X-NaviSpot-Lidarr-Code'`

- [ ] **Step 1: Write failing tests** in `config.test.ts`. Use `vi.stubEnv` for each case.
  - `getLidarrConfig` returns `null` when any of the three variables is missing or blank.
  - It returns `{ url: 'http://lidarr:8686', ... }` from `'http://lidarr:8686/'`.
  - `isAccessCodeValid` is `true` for the exact code and for `'  code \n'`.
  - It is `false` for no header, a wrong code of the same length, and a code of a different length.
- [ ] **Step 2:** Run `npx vitest run lib/lidarr/config.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement both files as specified.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(lidarr): add config and access-code check`.

### Task 2: Lidarr server client

**Files:**
- Create: `lib/lidarr/server-client.ts`
- Test: `lib/lidarr/server-client.test.ts`

**Interfaces:**
- Consumes: the config shape from Task 1.
- Produces:
  - `class LidarrError extends Error { kind: 'unreachable' | 'unauthorised' | 'not-found' | 'bad-response'; status?: number }`. Its messages never contain the URL or the key.
  - `createLidarrClient(config: { url: string; apiKey: string }): LidarrClient`, with these methods:
    - `getSystemStatus(): Promise<{ version: string }>`: `GET /api/v1/system/status`
    - `getOptions(): Promise<LidarrOptions>`: parallel `GET /api/v1/rootfolder`, `/qualityprofile` and `/metadataprofile`. `allowsSinglesAndEps` is true when the profile's `primaryAlbumTypes` has `allowed: true` for `Single` or `EP`.
    - `lookupAlbums(term: string): Promise<LidarrAlbum[]>`: `GET /api/v1/album/lookup?term=<encoded>`. `LidarrAlbum` is the raw resource, typed to the fields used: `id?`, `title`, `foreignAlbumId`, `albumType`, `releaseDate?`, `monitored`, and `artist: { id?, artistName, foreignArtistId, metadataProfileId? }`.
    - `addAlbum(album: LidarrAlbum, target: RequestTarget): Promise<void>`: `POST /api/v1/album`
    - `setMonitored(albumIds: number[]): Promise<void>`: `PUT /api/v1/album/monitor` with `{ albumIds, monitored: true }`
    - `searchAlbums(albumIds: number[]): Promise<void>`: `POST /api/v1/command` with `{ name: 'AlbumSearch', albumIds }`
  - Every request sends the `X-Api-Key` header and uses `AbortSignal.timeout(10_000)`.
  - Error mapping: network or abort → `unreachable`; 401/403 → `unauthorised`; 404 → `not-found`; other non-2xx → `bad-response`.

- [ ] **Step 1: Write failing tests** with a stubbed `fetch`:
  - `lookupAlbums('a b')` calls `http://lidarr:8686/api/v1/album/lookup?term=a%20b` with the `X-Api-Key` header.
  - A 401 rejects with `kind: 'unauthorised'`, and the message contains neither the key nor the URL.
  - A `TypeError` from `fetch` → `unreachable`.
  - `getOptions` maps a metadata profile that only allows `Album` to `allowsSinglesAndEps: false`, and one that allows `Single` to `true`.
  - The `addAlbum` body has `monitored: true` and `addOptions.searchForNewAlbum: true`, and carries the target's three profile values on `artist`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Body for `addAlbum`:
  ```
  { ...album, monitored: true, anyReleaseOk: true,
    addOptions: { searchForNewAlbum: true },
    artist: { ...album.artist, qualityProfileId, metadataProfileId, rootFolderPath,
              monitored: true, monitorNewItems: 'none',
              addOptions: { monitor: 'none', searchForMissingAlbums: false } } }
  ```
  Check this body against Lidarr's OpenAPI (`/api/v1` on a live instance, or the `lidarr/Lidarr` repo's `src/Lidarr.Api.V1`). Adjust the field names if they differ, and note the source in the commit message.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(lidarr): add Lidarr API client`.

### Task 3: MusicBrainz client with rate queue

**Files:**
- Create: `lib/musicbrainz/server-client.ts`
- Test: `lib/musicbrainz/server-client.test.ts`

**Interfaces:**
- Produces:
  - `interface MbReleaseGroup { id: string; title: string; primaryType: 'Album' | 'Single' | 'EP' | 'Other' | null; firstReleaseDate?: string }`
  - `lookupReleaseGroupsByIsrc(isrc: string): Promise<MbReleaseGroup[]>`. Calls `GET https://musicbrainz.org/ws/2/isrc/<isrc>?inc=releases+release-groups&fmt=json`. Collects the unique release groups across every recording's releases. A 404 → `[]`.
  - `const MUSICBRAINZ_USER_AGENT = 'NaviSpot/0.1.0 ( https://github.com/betsha1830/navispot )'`
  - `createRateQueue(intervalMs: number): <T>(task: () => Promise<T>) => Promise<T>`. Calls run in order, at least `intervalMs` apart. One module-level instance at 1,000 ms is shared by every caller.
- Before fetching, the ISRC is checked against `/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/i`. An invalid ISRC returns `[]` without calling `fetch`.

- [ ] **Step 1: Write failing tests**, using `vi.useFakeTimers()` for the queue:
  - Three queued tasks start at t=0, 1000 and 2000 (record `Date.now()` in each).
  - The request has the exact User-Agent and URL.
  - A fixture with two recordings sharing one release group returns it once.
  - A 404 → `[]`.
  - A 503 with `Retry-After: 2` retries once after 2,000 ms, then succeeds.
  - A second 503 throws.
  - `lookupReleaseGroupsByIsrc('nope')` makes no `fetch` call.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Use the same 10,000 ms timeout as Task 2.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(musicbrainz): add rate-limited ISRC lookup`.

### Task 4: Release selection (pure)

**Files:**
- Create: `lib/lidarr/release-selection.ts`
- Test: `lib/lidarr/release-selection.test.ts`

**Interfaces:**
- Consumes: `MbReleaseGroup` (Task 3), `LidarrAlbum` (Task 2), and `ReleaseMode`/`SongToResolve` (Task 1).
- Produces:
  - `normaliseTitle(title: string): string`: lowercases, strips bracketed or dash-suffixed qualifiers (`deluxe`, `remaster(ed)`, `expanded`, `anniversary`, `edition`, a 4-digit year) and punctuation, and collapses whitespace. Compose the existing `normalizeAlbumName` and `stripTitleSuffix` from `lib/matching/fuzzy.ts` first, and add rules only where a test below fails.
  - `pickReleaseGroup(groups: MbReleaseGroup[], song: SongToResolve): { group: MbReleaseGroup; fellBackToAlbum: boolean } | null`
  - `pickLidarrAlbum(albums: LidarrAlbum[], song: SongToResolve): { album: LidarrAlbum; fellBackToAlbum: boolean } | null`
  - `buildTextTerm(song: SongToResolve, mode: ReleaseMode): string` → `"<artist> <album>"` for `full-release`, `"<artist> <title>"` for `single`.
- Selection rules (the same for both pickers; title similarity is `calculateSimilarity` from `lib/matching/fuzzy.ts` on normalised titles):
  - `full-release`: the Album-type release with the best similarity to `song.album`. If there are none, the best match of any type.
  - `single`: the Single- or EP-type release with the best similarity to `song.title`, ties broken by the earliest date. If there are none, apply the `full-release` rule and set `fellBackToAlbum: true`.
  - Best similarity below 0.6 → `null`.

- [ ] **Step 1: Write failing tests:**
  - `normaliseTitle('Abbey Road (Remastered 2019)') === normaliseTitle('Abbey Road')`
  - `'OK Computer - Deluxe Edition'` normalises like `'OK Computer'`
  - Full release picks the Album over a Single with the same name.
  - Single mode picks the earlier of two singles.
  - Single mode with only an Album → that album, with `fellBackToAlbum: true`.
  - Nothing similar → `null`.
  - `buildTextTerm` with `artist: 'Daft Punk'` and `title: 'One More Time'` in single mode → `'Daft Punk One More Time'`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement, reusing the fuzzy helper rather than adding a new similarity function.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(lidarr): add release selection rules`.

### Task 5: Resolver

**Files:**
- Create: `lib/lidarr/resolve.ts`
- Test: `lib/lidarr/resolve.test.ts`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces: `resolveSong(song: SongToResolve, deps: { lidarr: LidarrClient; lookupIsrc: typeof lookupReleaseGroupsByIsrc }): Promise<ResolveResult>`
- Flow:
  1. If `song.isrc` is set, call `lookupIsrc`, then `pickReleaseGroup`. If that finds a group, call `lidarr.lookupAlbums('lidarr:' + group.id)` and take the result whose `foreignAlbumId === group.id`. Set `foundBy: 'isrc'`.
  2. Otherwise, or if any step in 1 found nothing or threw, call `lidarr.lookupAlbums(buildTextTerm(song, song.mode))`, then `pickLidarrAlbum`. Set `foundBy: 'text'`.
  3. Map the chosen album to `ResolvedRelease`. `lidarrAlbumId`, `monitored` and `artistMetadataProfileId` are present only when the album or artist already has a Lidarr `id`.
  4. Nothing found → `release: null`, `foundBy: null`.
  5. A `LidarrError` → `release: null`, with `error` set to a user-facing message by kind.

- [ ] **Step 1: Write failing tests** with stubbed deps:
  - An ISRC hit that Lidarr confirms → `foundBy: 'isrc'`.
  - No ISRC → `lookupIsrc` not called and `foundBy: 'text'`.
  - `lookupIsrc` throws → falls back to text.
  - An album already in Lidarr carries `lidarrAlbumId` and `monitored`.
  - `lidarr.lookupAlbums` rejects with `unauthorised` → `error` mentions the API key and `release` is `null`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Before relying on the `lidarr:` search prefix, check it against Lidarr's search docs. If it isn't supported, use the release-group title plus the artist as the term and filter by `foreignAlbumId`.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(lidarr): resolve songs to releases`.

### Task 6: Request service and route handlers

**Files:**
- Create: `lib/lidarr/request.ts`, `app/api/lidarr/status/route.ts`, `app/api/lidarr/options/route.ts`, `app/api/lidarr/resolve/route.ts`, `app/api/lidarr/request/route.ts`
- Test: `lib/lidarr/request.test.ts`, `app/api/lidarr/routes.test.ts`

**Interfaces:**
- Produces:
  - `requestReleases(targets: RequestTarget[], lidarr: LidarrClient): Promise<RequestResult[]>`. For each target, re-run `lookupAlbums('lidarr:' + foreignAlbumId)`, then:
    - no Lidarr `id` → `addAlbum`, outcome `requested`;
    - has an `id`, not monitored → `setMonitored` and `searchAlbums`, outcome `requested`;
    - monitored → outcome `already-requested`.
    A failure on one target gives that target `failed` and the loop continues.
  - Routes (all `dynamic = 'force-dynamic'`):
    - `GET status` → `LidarrStatus`. `{ enabled: false, authorised: false }` when there's no config. `authorised` reflects the header. `reachable`/`version` come from `getSystemStatus`, and only when authorised.
    - `GET options` → `LidarrOptions`.
    - `POST resolve`: body `{ songs: SongToResolve[] }`, 1–5 items, each with non-empty `key`, `artist`, `title` and a valid `mode` (otherwise 400) → `{ results: ResolveResult[] }`, resolved one after another.
    - `POST request`: body `{ targets: RequestTarget[] }`, 1–100 items, validated (otherwise 400) → `{ results: RequestResult[] }`.
  - Shared guard order in every route except `status`: no config → 404; bad code → 401; bad body → 400. A `LidarrError` maps to 502 (`unreachable`/`bad-response`) or 502 with `code: 'lidarr_unauthorised'`. The response body is `{ error: { code, message } }`, following `app/api/spotify/public-playlist/route.ts`.

- [ ] **Step 1: Write failing tests.**
  - `request.test.ts`: one test for each of the three branches, plus a mixed list where the second target throws and the third still runs.
  - `routes.test.ts`: call the exported handlers with `new NextRequest(...)`, and stub env and `fetch`.
    - `status` with no env → `{ enabled: false }` at 200.
    - `options` with no env → 404.
    - `options` without the header → 401.
    - `resolve` with 6 songs → 400.
    - `resolve` with a valid body → 200 with `results`.
    - `request` with a valid body → 200.
    - A Lidarr 401 upstream → 502 with `code: 'lidarr_unauthorised'`.
    - No response body contains the API key.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement the service, then four thin handlers that share a small `withLidarr(request, handler)` helper kept in `lib/lidarr/route-guard.ts`.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(lidarr): add API routes`.

### Task 7: Browser client and settings storage

**Files:**
- Create: `lib/lidarr/client.ts`, `lib/settings/lidarr-settings.ts`
- Test: `lib/lidarr/client.test.ts`, `lib/settings/lidarr-settings.test.ts`

**Interfaces:**
- Produces:
  - `interface LidarrSettings { accessCode: string; defaultMode: ReleaseMode; rootFolderPath?: string; qualityProfileId?: number; metadataProfileId?: number }`
  - `loadLidarrSettings(): LidarrSettings` (default `{ accessCode: '', defaultMode: 'full-release' }`) and `saveLidarrSettings(settings: LidarrSettings): void`. Key `navispot-lidarr-settings`. JSON, with `accessCode` trimmed on save. Wrapped in try/catch and SSR-guarded, like `export-settings.ts`.
  - `fetchLidarrStatus(accessCode: string): Promise<LidarrStatus>`
  - `fetchLidarrOptions(accessCode: string): Promise<LidarrOptions>`
  - `resolveSongs(songs: SongToResolve[], accessCode: string, signal?: AbortSignal): Promise<ResolveResult[]>`
  - `requestReleases(targets: RequestTarget[], accessCode: string): Promise<RequestResult[]>`
  - Each call sends `ACCESS_CODE_HEADER`. A non-2xx response throws `Error` with the server's `error.message`.

- [ ] **Step 1: Write failing tests.**
  - Settings round-trip.
  - Corrupt JSON → defaults.
  - `'  abc '` is saved as `'abc'`.
  - The client sends the header to the right path.
  - A 401 response throws with the server's message.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(lidarr): add browser client and settings`.

### Task 8: Song identity data and grouping

**Files:**
- Create: `lib/lidarr/grouping.ts`, `lib/dashboard/song-identity.ts`
- Modify: `components/Dashboard/SongsPanel.tsx`: add `isrc?: string` and `primaryArtist?: string` to `Song`. Modify `components/Dashboard/Dashboard.tsx`, the seven `spotifyTrackId:` construction sites (lines ~698, 1037, 1319, 1354, 1509, 1645, 1838), to spread `songIdentity(track)`.
- Test: `lib/lidarr/grouping.test.ts`, `lib/dashboard/song-identity.test.ts`

**Interfaces:**
- Produces:
  - `songIdentity(track: SpotifyTrack): { isrc?: string; primaryArtist?: string }`: `track.external_ids?.isrc` and `track.artists?.[0]?.name`.
  - `interface ReviewRow { foreignAlbumId: string | null; release: ResolvedRelease | null; songs: { key: string; title: string }[]; mode: ReleaseMode; foundBy: 'isrc' | 'text' | null; fellBackToAlbum: boolean; error?: string }`
  - `groupResolvedSongs(results: ResolveResult[], songs: SongToResolve[]): ReviewRow[]`. Rows with the same `release.foreignAlbumId` are merged, keeping the order of first appearance. Rows with no release are never merged.

- [ ] **Step 1: Write failing tests.**
  - `songIdentity` with two artists → the first; with no `external_ids` → `isrc` undefined.
  - Three songs where two share a release → 2 rows, and the merged row lists both songs.
  - Two unresolved songs → 2 rows.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement, then wire `songIdentity` into the seven sites. Run `npx tsc --noEmit` and expect no errors.
- [ ] **Step 4:** Run the tests, then `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(lidarr): carry ISRC and primary artist on songs`.

### Task 9: Review dialog and "Send to Lidarr" button

**Files:**
- Create: `components/LidarrRequest/LidarrRequestDialog.tsx`, `components/LidarrRequest/useLidarrStatus.ts`
- Modify: `components/Dashboard/SongsPanel.tsx`: add a "Send to Lidarr" button next to the Download button at ~line 219.
- Test: `components/LidarrRequest/LidarrRequestDialog.test.tsx`

**Interfaces:**
- Consumes: Tasks 7 and 8, and `useToast` from `components/Toast.tsx`.
- Produces:
  - `useLidarrStatus(): { status: LidarrStatus | null; settings: LidarrSettings; refresh(): void }`
  - `<LidarrRequestDialog songs={Song[]} open onClose />`. `songs` is the failed songs across all playlists, as `handleDownloadUnmatched` already collects them; extract that collection into a shared function so the dialog and the download use the same one.
- Behaviour:
  - The button renders only when `status.enabled && status.authorised` and at least one song failed. It is disabled with the tooltip "Choose Lidarr profiles in Settings first" until all three profile settings are set.
  - On open, the dialog builds a `SongToResolve` per song (mode = `settings.defaultMode`). Songs without `primaryArtist` use the first segment of `artist` split on `", "`.
  - It calls `resolveSongs` in batches of 5, showing "Looking up N of M songs…" and a progress bar. Its `AbortController` aborts on close, and no batch starts after an abort.
  - Rows come from `groupResolvedSongs`. Columns: checkbox, songs, mode select, release (title, year, type, "via ISRC/text", "fell back to album"), and status.
  - The checkbox is disabled for rows that have no release or are already monitored.
  - A ⚠ on rows of type Single/EP whose artist profile (or, for new artists, the chosen settings profile) has `allowsSinglesAndEps: false`.
  - Changing a row's mode re-resolves just that row's songs.
  - Send → `requestReleases` with the checked rows' targets. Each row then shows its outcome, followed by one summary toast ("Requested N releases, M already requested, K failed").

- [ ] **Step 1: Write failing tests** with a stubbed `fetch` that serves `/api/lidarr/resolve` and `/api/lidarr/request`:
  - 7 songs → 2 resolve calls (5 + 2).
  - Closing after the first batch → exactly 1 resolve call.
  - An already-monitored row's checkbox is disabled.
  - Clicking Send posts only the checked rows.
  - The ⚠ shows for a Single row when the profile disallows singles.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Follow the existing modal styling in `SettingsModal.tsx` (zinc palette, dark variants).
- [ ] **Step 4:** Run the tests, then `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(lidarr): add review dialog and send button`.

### Task 10: Settings section

**Files:**
- Modify: `components/Dashboard/SettingsModal.tsx`: extend `SettingsSection` with `'lidarr'`, and add a tab and a section that render only when `status.enabled`.
- Test: `components/Dashboard/SettingsModal.lidarr.test.tsx`

**Behaviour:**
- An access code input; Save stores it and calls `refresh()`.
- If the code isn't authorised: "Access code not accepted".
- If authorised: dropdowns from `fetchLidarrOptions` for root folder, quality profile and metadata profile, plus a default-mode radio ("Full release" / "Just this song").
- Help text, verbatim: "Requires self-hosting NaviSpot with LIDARR_URL, LIDARR_API_KEY and LIDARR_ACCESS_CODE set; NaviSpot's server must be able to reach Lidarr."

- [ ] **Step 1: Write failing tests:**
  - The tab is absent when status is `{ enabled: false }`.
  - It is present when enabled.
  - Saving the code persists it trimmed.
  - The dropdowns are populated from the options response.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests, then `npm test` and `npm run lint`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(lidarr): add Lidarr settings`.

### Task 11: Documentation and manual check

**Files:**
- Modify: `README.md` (a feature bullet, plus a "Lidarr (optional)" section after Setup), `.env.example` (the three variables, commented out, with one line each)
- Create: `docs/feature-F4-1-lidarr-integration.md`, following an existing `feature-*.md`

- [ ] **Step 1:** Write the docs. The README section covers:
  - the three env variables;
  - generating an access code (`openssl rand -hex 16`);
  - the self-hosting requirement;
  - that Lidarr's metadata profile needs Single and EP for "Just this song";
  - that the public demo doesn't support Lidarr.
- [ ] **Step 2:** Run `npm test`, `npm run lint` and `npm run build`. Expected: all pass.
- [ ] **Step 3:** Manual check against a real Lidarr. This needs the user's env values, so ask the user before running it:
  - Feature hidden with no env.
  - Wrong code is rejected.
  - One full-release request and one single request appear in Lidarr as monitored and searching.
  - Sending the same request again → "already requested".
- [ ] **Step 4:** Commit: `docs: document Lidarr integration`.
