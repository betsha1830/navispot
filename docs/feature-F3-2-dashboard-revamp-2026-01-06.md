# Feature F3.2 Dashboard UI Revamp Plan

**Date:** January 6, 2026
**Status:** ✅ Completed with UI Improvements
**Implementation Date:** January 11, 2026
**UI Improvements Date:** January 15, 2026
**Previous Implementation:** Grid-based card layout (feature-F3-2-dashboard.md)

---

## Overview

Revamp the dashboard UI from a grid-based card layout to a table-based layout with advanced filtering, sorting, and search capabilities. This revamp improves playlist management for bulk export operations while maintaining visual consistency with the login page design language.

✅ **COMPLETED:** The Dashboard component has been updated to use the table-based layout with all features implemented.

---

## UI Flow Stages

The dashboard export workflow is divided into three stages with a consistent layout:

| Stage | Description |
|-------|-------------|
| **Before Exporting** | Browse, filter, search, and select playlists in a data table |
| **During Exporting** | Track export progress with real-time status updates |
| **After Exporting** | View export results, statistics, and options to export again |

**Layout:** Consistent 50/50 vertical split across all stages:
- **Top Half (50%):** Two-column layout - Left (Selected Playlists) + Right (Songs/Unmatched)
- **Bottom Half (50%):** Main playlist table (scrollable)

Only dynamic UI elements change between stages (progress bars, status badges, button state).

---

## Stage 1: Before Exporting (Table View)

### Table Layout Requirements

| Column | Width | Content | Sortable | Filterable |
|--------|-------|---------|----------|------------|
| Select | 60px | Checkbox for individual + "Select All" header | No | No |
| Cover | 80px | Playlist cover image (Next.js Image) | No | No |
| Name | Auto | Playlist name (truncated with tooltip) | Yes | Yes |
| Tracks | 120px | Total track count | Yes | No |
| Owner | 200px | Owner display name | Yes | Yes |
| Status | 120px | Export status badge | No | **No** |

**Container:** `max-h-[70vh]` with inner scrollable content and sticky header
**Table Row Order:**
1. Header Row (sticky) - Column titles with sort indicators
2. Loved Songs Row - Liked Songs playlist as first playlist row
3. Playlist Rows - Remaining playlists scrollable

### Functional Requirements

**Sorting:** Click column headers to toggle ascending/descending (Name, Tracks, Owner)
**Filtering:** Filter dropdown per column + quick filter chips (All, Selected Only, Not Selected, Liked Songs, Exported, Not Exported)
**Searching:** Global search across Playlist name and Owner name (debounced 300ms)
**Selection:** Individual checkboxes + "Select All" header (selects filtered/visible only)
**Real-time Selected Playlists Table:** Selected playlists immediately appear in top-left panel when selected

### Export Button (Fixed Footer)

Position: Fixed at bottom-right of screen (like cookie banner)

| State | Button Text | Color | Behavior |
|-------|-------------|-------|----------|
| Before Export | "Export Selected (n)" | Blue | Shows confirmation popup |
| During Export | "Cancel Export" | Red | Stops export process |

**Confirmation Popup:** Lists selected playlists with track counts before export begins

```tsx
<div className="fixed bottom-6 right-6 z-50">
  <button
    onClick={isExporting ? onCancel : onShowConfirmation}
    disabled={!isExporting && selectedIds.size === 0}
    className="rounded-lg px-6 py-3 text-sm font-medium shadow-lg transition-all hover:shadow-xl disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:shadow-lg
      {isExporting 
        ? 'bg-red-500 hover:bg-red-600 text-white'
        : 'bg-blue-500 hover:bg-blue-600 text-white'}"
  >
    {isExporting ? 'Cancel Export' : `Export Selected (${selectedIds.size})`}
  </button>
</div>
```

### Visual Design (Login Page Theme)

**Statistics Display:** Inline badges in Selected Playlists panel header
| Badge | Icon | Color | Description |
|-------|------|-------|-------------|
| Total | ≡ | Gray `bg-zinc-100 text-zinc-700` | Total tracks across selected playlists |
| Matched | ✓ | Green `bg-green-100 text-green-800` | Successfully matched tracks |
| Unmatched | ✗ | Red `bg-red-100 text-red-800` | Unmatched tracks |

**Color Scheme:**
- Page background: `bg-zinc-50 dark:bg-black`
- Card/container: `rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900`
- Headings: `text-zinc-900 dark:text-zinc-100`
- Body text: `text-sm text-zinc-600 dark:text-zinc-400`
- Section borders: `border-b border-zinc-200 dark:border-zinc-800`

**Typography:** Geist Sans font, medium weight headers, regular body

**Component Styles:**
```tsx
{/* Table Container */}
<div className="w-full max-w-6xl mx-auto">
  <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
    {/* Table content */}
  </div>
</div>

{/* Header Row (Sticky) */}
<thead className="sticky top-0 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-sm z-10">

{/* Row Hover Effects */}
<tr className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer">

{/* Selected Row */}
<tr className="bg-zinc-100 dark:bg-zinc-800 border-l-4 border-l-green-500">

{/* Zebra Striping */}
<tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
  {/* Even: bg-white dark:bg-zinc-900 */}
  {/* Odd: bg-zinc-50 dark:bg-zinc-800/50 */}
</tbody>
```

---

## Stage 2: During Exporting (Progress View)

### Layout & Dynamic Elements

Layout remains identical to before/after export. Only these dynamic elements change:

**Selected Playlists Table (Left Column):**
- Progress bars appear for each playlist and update live from 0% → 100%
- Status badges update in real-time (Pending → Exporting → Exported)
- Statistics badges (Total, Matched, Unmatched) update live during both matching and exporting phases
- Currently exporting playlist highlighted

**Songs/Unmatched Panel (Right Column):**
- Shows tracks from current playlist being exported
- Updates as export progresses

**Bottom Table:**
- Remains visible and scrollable
- Interactions disabled (selection, sort, filter)

**Export Button:**
- Changes to "Cancel Export" (red)
- Stops export process with confirmation

**Progress Bar Implementation:**
```tsx
<div className="w-full">
  <div className="flex items-center justify-between mb-1">
    <span className="text-xs text-zinc-500 dark:text-zinc-400">
      {progress.current}/{progress.total} tracks
    </span>
    <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
      {progress.percent}%
    </span>
  </div>
  <div className="h-2 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
    <div 
      className="h-full bg-green-500 transition-all duration-300"
      style={{ width: `${progress.percent}%` }}
    />
  </div>
</div>
```

### Export Flow Sequence

**Before Export:**
1. User selects playlists in main table → appear in top-left panel
2. Click playlist row in Selected Playlists table → see tracks in top-right panel
3. Click "Export Selected" → confirmation popup
4. Confirm export

**During Export:**
1. Layout unchanged, button changes to "Cancel Export" (red)
2. Status badge changes to "Exporting" at start of each playlist
3. **Matching Phase:** Progress bars update from 0% → 100% as tracks are matched
4. **Matching Phase:** Statistics badges (Matched, Unmatched) update incrementally as each track is processed
5. **Export Phase:** Progress bars continue updating from 0% → 100% as tracks are exported to Navidrome
6. **Export Phase:** Exported count updates incrementally as tracks are written to Navidrome
7. Bottom table interactions disabled
8. User can click "Cancel Export" to abort

**After Export:**
1. Layout unchanged, button reverts to "Export Selected" (blue)
2. Status badges update to "Exported"
3. Bottom table interactions re-enabled

### Cancel Export Behavior

- Click "Cancel Export" → confirmation: "Cancel export? Progress will be lost."
- If confirmed → stop export, show "Export cancelled" status
- Previously exported playlists retain "Exported" status
- In-progress playlist remains with previous status
- Button reverts to "Export Selected" (blue)
- Bottom table interactions re-enabled

---

## Selected Playlists Table Features

**Real-time Population:** Playlists appear immediately when selected in main table
**Auto-Check by Default:** All playlists checked when added
**Playlist Checkboxes:** Select All header + individual checkboxes
**Row Click Selection:** Clicking row toggles checkbox
**Status Column:** Pending / Exporting (during both matching and exporting) / Exported / Failed
**Progress Bar:** Live updates 0% → 100% during BOTH matching and exporting phases
**Aggregate Statistics:** Live incremental updates (Total, Matched, Unmatched) during matching and export phases

### Real-time Update Implementation

**During Matching Phase:**
- Progress bar updates incrementally as each track is matched: `Math.round((current / total) * 100)`
- Matched count updates as tracks are successfully matched (status: 'matched' or 'ambiguous')
- Unmatched count updates as tracks fail to match (status: 'unmatched')
- Status badge shows "Exporting" (blue) during matching to indicate active processing

**During Export Phase:**
- Progress bar updates as each track is written to Navidrome: `exportProgress.percent`
- Matched and Unmatched counts remain constant from matching phase
- Exported count increments as each track is successfully exported to Navidrome
- Status badge remains "Exporting" (blue) during export

**Data Flow:**
```
BatchMatcher.matchTracks()
  → onProgress callback with { current, total, percent, matched, unmatched }
    → setSelectedPlaylistsStats() updates UI components
      → SelectedPlaylistsPanel recalculates badge totals from all playlists
```

**Implementation Details:**
- `selectedPlaylistsStats` state stores per-playlist progress and statistics
- Statistics badges calculated as aggregates: `reduce((sum, s) => sum + s.matched, 0)`
- Progress callbacks update the specific playlist by index in the array
- All state updates trigger re-renders ensuring UI stays synchronized

---

## Songs Detail Panel

**Location:** Right section (Before/During Export)
**Panel Name:** "Songs" (shows all tracks from checked playlists in left panel)

**Display Behavior:**
- Shows tracks from **checked playlists** in Selected Playlists table
- All playlists checked by default when added
- Tracks **grouped by playlist** with visual separators
- Row numbering resets to 1 for each playlist group
- Loading animation while fetching from Spotify
- Empty state when no playlists checked
- **Track export status** shown via row color coding (real-time updates)

**Columns:**
| Column | Width | Content |
|--------|-------|---------|
| # | 5% | Row number (resets per playlist group) |
| Title | 40% | Song title (truncated with tooltip) |
| Album | 25% | Album name (truncated with tooltip) |
| Artist | 20% | Artist name (truncated with tooltip) |
| Duration | 10% | Track duration (mm:ss) |

**Track Export Status Indicators (Row Colors):**
| Status | Row Color (Light Mode) | Row Color (Dark Mode) | Meaning |
|--------|------------------------|----------------------|---------|
| Waiting | Default (grayish/white) | Default (dark) | Track not yet processed |
| Exported | Green `bg-green-50` | Green `bg-green-900/20` | Track successfully matched during matching phase |
| Failed | Red `bg-red-50` | Red `bg-red-900/20` | Track failed to match (unmatched) |

**Real-Time Status Updates:**
- Status updates **live during matching phase** as each track is processed
- Tracks turn green when `status === 'matched'` or `status === 'ambiguous'`
- Tracks turn red when `status === 'unmatched'`
- Updates synchronized with Selected Playlists Panel statistics badges
- Color persists after export completes (no export-phase status updates)

**Visual Grouping:**
```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💿 Liked Songs (150 tracks)                    Fetching...
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# | Title          | Album        | Artist      | Duration
1  | [GREEN] Song A | Album X      | Artist 1    | 3:45
2  | [GREEN] Song B | Album Y      | Artist 2    | 4:20
3  | [RED]   Song C | Album Z      | Artist 3    | 2:55
```

**Track Fetching & Caching:**
- **Automatic:** Fetches when playlists checked
- **Caching:** Map<string, Song[]> prevents redundant API calls
- **Parallel Loading:** Promise.all() for multiple playlists
- **Per-Playlist Loading Indicator:** Spinning CD (💿) + "Fetching..."
- **API Calls:** `getAllSavedTracks()` for Liked Songs, `getAllPlaylistTracks()` for playlists
- **Data Conversion:** Spotify format → Song format with mm:ss duration
- **Error Handling:** Logged to console, empty array fallback

**Implementation:**
```typescript
const [playlistTracksCache, setPlaylistTracksCache] = useState<Map<string, Song[]>>(new Map());
const [loadingTracks, setLoadingTracks] = useState(false);

useEffect(() => {
  async function fetchTracks() {
    const uncachedIds = Array.from(checkedPlaylistIds).filter(id => !playlistTracksCache.has(id));
    if (uncachedIds.length === 0) return;
    
    setLoadingTracks(true);
    await Promise.all(uncachedIds.map(async (id) => {
      // Fetch from Spotify API, convert to Song format, update cache
    }));
    setLoadingTracks(false);
  }
  fetchTracks();
}, [checkedPlaylistIds, spotify.token]);

const playlistGroups = useMemo(() => {
  return selectedPlaylistsStats
    .filter(p => checkedPlaylistIds.has(p.id))
    .map(playlist => ({
      playlistId: playlist.id,
      playlistName: playlist.name,
      songs: playlistTracksCache.get(playlist.id) || [],
    }));
}, [selectedPlaylistsStats, checkedPlaylistIds, playlistTracksCache]);
```

**Loading States:**
- Empty (no playlists checked): ♫ Icon + "No Playlists Checked"
- Loading: ⟳ Spinner + "Loading Tracks..."
- Loaded: Grouped track list with section headers

---

## Stage 3: After Exporting (Results View)

### Results Report Components

Uses `ResultsReport` component with:
- **Summary Cards:** Total Tracks, Matched, Unmatched, Ambiguous, Exported, Failed
- **Action Buttons:** Export Again, Back to Dashboard
- **Match Details:** Expandable sections with match status breakdown

---

## Export Tracking & Sync Mechanism

### Overview

Export status tracked using Navidrome's `comment` field for cross-device sync and change detection.

### Comment Metadata Format

```json
{
  "spotifyPlaylistId": "abc123",
  "navidromePlaylistId": "nav123",
  "spotifySnapshotId": "xyz789",
  "exportedAt": "2026-01-06T10:30:00Z",
  "trackCount": 42
}
```

### Export Status States

| Status | Condition | Badge Style |
|--------|-----------|-------------|
| Not Exported | No matching Navidrome playlist | Gray `bg-zinc-100 text-zinc-600` |
| Exported | Navidrome exists with matching `snapshotId` | Green `bg-green-100 text-green-700` |
| Out of Sync | Navidrome exists but `snapshotId` differs | Orange `bg-orange-100 text-orange-700` |

### Sync Detection

1. On Dashboard Load: Fetch Navidrome playlists, parse `comment` field, match by `spotifyPlaylistId`
2. Status Determination:
   - No match → `not-exported`
   - Match + `snapshotId` matches → `exported`
   - Match + `snapshotId` differs → `out-of-sync`
3. Sync Actions:
   - `out-of-sync` shows warning icon
   - Re-export updates existing Navidrome playlist
   - New exports create new Navidrome playlists

### Liked Songs Tracking

- First export: Create Navidrome playlist "Liked Songs" with metadata in comment
- Subsequent exports: Compare saved tracks count with stored `trackCount`
- Out of Sync: Show status when count differs

---

## Data Models

```typescript
interface PlaylistTableItem {
  id: string;
  name: string;
  images: { url: string }[];
  owner: { display_name: string };
  items: { total: number };
  snapshot_id: string;
  isLikedSongs: boolean;
  selected: boolean;
  exportStatus: 'none' | 'exported' | 'out-of-sync';
  navidromePlaylistId?: string;
  lastExportedAt?: string;
}

export interface ExportMetadata {
  spotifyPlaylistId: string;
  navidromePlaylistId?: string;
  spotifySnapshotId: string;
  exportedAt: string;
  trackCount: number;
}

export interface TableState {
  sortColumn: 'name' | 'tracks' | 'owner';
  sortDirection: 'asc' | 'desc';
  searchQuery: string;
  filters: {
    status: 'all' | 'selected' | 'not-selected' | 'exported' | 'not-exported';
    source: 'all' | 'liked-songs' | 'playlists';
  };
  selectedIds: Set<string>;
}

export interface SongItem {
  id: string;
  title: string;
  album: string;
  artist: string;
  duration: string;
}

interface SelectedPlaylistItem {
  id: string;
  name: string;
  status: 'pending' | 'exporting' | 'exported' | 'failed';
  progress: {
    current: number;
    total: number;
    percent: number;
  };
  matchedCount: number;
  unmatchedCount: number;
}
```

---

## Component Implementation

### PlaylistTable Component

**File:** `components/Dashboard/PlaylistTable.tsx` (Created January 11, 2026)

**Features:**
- Container: `max-h-[calc(100vh-250px)]` with inner overflow-auto
- Sticky Header: `sticky top-0 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-sm z-10`
- Loved Songs Row: Fixed second row with pink heart icon
- Search: Real-time filtering with clear button
- Sorting: Click column headers for Name, Tracks, Owner
- Selection: Individual checkboxes + "Select All"
- Status Badges: Exported (green), Out of Sync (yellow), Not Exported (gray)
- Zebra Striping: Even/odd row backgrounds
- Hover Effects: Visual feedback on hover
- Selected State: Green left border + background highlight
- Export Mode: Disables interactions when `isExporting=true`

**Props Interface:**
```typescript
interface PlaylistTableProps {
  items: PlaylistTableItem[];
  likedSongsCount: number;
  selectedIds: Set<string>;
  onToggleSelection: (id: string) => void;
  onToggleSelectAll: () => void;
  sortColumn: 'name' | 'tracks' | 'owner' | null;
  sortDirection: 'asc' | 'desc' | null;
  onSort: (column: 'name' | 'tracks' | 'owner') => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  isExporting?: boolean;
  onRefresh?: () => void;  // Refresh callback
  isRefreshing?: boolean;  // Refresh loading state
  loading?: boolean;  // Initial loading state
}
```

**Internal Components:** SortIcon, StatusBadge, PlaylistRow, LovedSongsRow

---

## Playlist Refresh Button (January 30, 2026)

### Overview

Added a refresh button to the playlist table that allows users to refetch their Spotify playlists without refreshing the page. This is useful when users update their playlists on Spotify while the app is already running.

### Requirements

- Add a refresh button to the PlaylistTable component
- Position the button to the left of "showing x of x playlists" text
- Button should be blue colored
- Add animation to show when the playlists are being updated
- Refetch playlists without page refresh
- Button should be disabled during export and initial load

### UI Specification

```
[Refresh Button (Blue)] Showing x of x playlists
```

### Refresh Button Details

**Position:** Left of "showing x of x playlists" text in PlaylistTable stats footer

**Color:** Blue (`text-blue-500` normal, `hover:text-blue-700` hover)

**Animation:** Spin animation (`animate-spin`) when refreshing

**Disabled States:**
- During initial page load (`loading=true`)
- During refresh (`isRefreshing=true`)
- During export (`isExporting=true`)

**Icon:** Refresh/rotate icon (clockwise arrows)

### Implementation Details

#### components/Dashboard/PlaylistTable.tsx

**New Props (lines 24-26):**
```typescript
interface PlaylistTableProps {
  // ... existing props
  onRefresh?: () => void;
  isRefreshing?: boolean;
  loading?: boolean;
}
```

**Refresh Button UI (lines 426-445):**
```tsx
<div className="flex items-center gap-3 text-sm text-zinc-500 dark:text-zinc-400">
  <button
    onClick={onRefresh}
    disabled={loading || isRefreshing || isExporting}
    className="flex-shrink-0 disabled:cursor-not-allowed disabled:opacity-50"
  >
    <svg
      className={`w-5 h-5 text-blue-500 hover:text-blue-700 ${isRefreshing ? "animate-spin" : ""}`}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
      />
    </svg>
  </button>
  <span>
    Showing {filteredItems.length} of {allItems.length} playlists
    {selectedIds.size > 0 && !isExporting && (
      <span className="ml-2 text-green-600 dark:text-green-400 font-medium">
        ({selectedIds.size} selected)
      </span>
    )}
  </span>
</div>
```

#### components/Dashboard/Dashboard.tsx

**New State (line 93):**
```typescript
const [refreshing, setRefreshing] = useState(false)
```

**handleRefreshPlaylists Function (lines 195-241):**
```typescript
const handleRefreshPlaylists = async () => {
  if (!spotify.isAuthenticated || !spotify.token) return
  if (isExporting || loading) return

  setRefreshing(true)
  try {
    spotifyClient.setToken(spotify.token)

    // Refetch playlists from Spotify with cache-busting
    const fetchedPlaylists = await spotifyClient.getAllPlaylists(undefined, true)
    setPlaylists(fetchedPlaylists)

    // Update liked songs count with cache-busting
    try {
      const count = await spotifyClient.getSavedTracksCount(undefined, true)
      setLikedSongsCount(count)
    } catch {
      setLikedSongsCount(0)
    }

    // Refresh Navidrome playlists if connected
    if (navidrome.isConnected && navidrome.credentials && navidrome.token && navidrome.clientId) {
      const navidromeClient = new NavidromeApiClient(
        navidrome.credentials.url,
        navidrome.credentials.username,
        navidrome.credentials.password,
        navidrome.token,
        navidrome.clientId
      )
      try {
        const navPlaylists = await navidromeClient.getPlaylists()
        setNavidromePlaylists(navPlaylists)
      } catch (navErr) {
        console.warn("Failed to fetch Navidrome playlists:", navErr)
      }
    }
  } catch (err) {
    setError(err instanceof Error ? err.message : "Failed to refresh playlists")
  } finally {
    setRefreshing(false)
  }
}

    // Refresh Navidrome playlists if connected
    if (navidrome.isConnected && navidrome.credentials && navidrome.token && navidrome.clientId) {
      const navidromeClient = new NavidromeApiClient(
        navidrome.credentials.url,
        navidrome.credentials.username,
        navidrome.credentials.password,
        navidrome.token,
        navidrome.clientId
      )
      try {
        const navPlaylists = await navidromeClient.getPlaylists()
        setNavidromePlaylists(navPlaylists)
      } catch (navErr) {
        console.warn("Failed to refresh Navidrome playlists:", navErr)
      }
    }
  } catch (err) {
    setError(err instanceof Error ? err.message : "Failed to refresh playlists")
  } finally {
    setRefreshing(false)
  }
}
```

**PlaylistTable Props (lines 1353-1357):**
```tsx
<PlaylistTable
  // ... existing props
  onRefresh={handleRefreshPlaylists}
  isRefreshing={refreshing}
  loading={loading}
/>
```

### Testing Checklist

- [x] Refresh button appears to the left of "showing x of x playlists" text
- [x] Button is blue colored
- [x] Button spins when clicked
- [x] Playlists are refetched from Spotify when clicked
- [x] Button is disabled during export
- [x] Button is disabled during initial load
- [x] No page refresh occurs

### Bug Fixes During Testing

**Issue 1:** The refresh button was not being disabled during initial load.

**Fix:** Added `loading` prop to PlaylistTable and updated the button's disabled condition to: `disabled={loading || isRefreshing || isExporting}`

**Issue 2:** Browser was using cached responses when refreshing playlists, preventing users from seeing updated playlist data.

**Fix:** Added cache-busting to prevent browser caching:
- Modified `lib/spotify/client.ts` to accept `bypassCache` parameter
- Added timestamp query parameter (`_t=${Date.now()}`) to request URLs
- Updated `handleRefreshPlaylists` in Dashboard to pass `bypassCache: true` to Spotify API calls
- This makes each request URL unique, forcing the browser to fetch fresh data

**Implementation Details:**
- `getPlaylists()`, `getSavedTracks()`, and `getSavedTracksCount()` now accept `bypassCache` parameter
- When `bypassCache=true`, a unique timestamp is appended to the URL
- Browser treats each unique URL as a separate request, bypassing its cache
- No custom headers are added to avoid CORS issues (Spotify API doesn't support Cache-Control header in requests)

**Issue 3:** Song tracks were being refetched even when playlists hadn't changed, causing unnecessary API calls.

**Fix:** Added smart refresh using snapshot ID comparison:
- Before updating playlists, capture current `snapshot_id` values for all playlists
- After refreshing playlists, compare old and new `snapshot_id` values
- Remove changed playlists from `playlistTracksCache` to trigger automatic refetch
- Only tracks for playlists with changed content are re-fetched from Spotify
- Playlists with identical `snapshot_id` keep their cached tracks

**Why Snapshot ID?**
Spotify guarantees that `snapshot_id` changes whenever playlist content changes:
- Tracks added → `snapshot_id` changes
- Tracks removed → `snapshot_id` changes
- Track order changed → `snapshot_id` changes
- Metadata changed (playlist name, description) → `snapshot_id` does NOT change

This is the most reliable method to detect actual content changes without making unnecessary API calls.

**Issue 4:** Table updates were inconsistent - sometimes the playlist list would update but other times it wouldn't, causing the table to show stale data.

**Fix:** Combined two separate `useEffect` hooks into one to prevent race condition:
- **Before:** Two effects independently updated `tableItems`
  - Effect 1: Updated all playlist items based on `playlists`, `navidromePlaylists`, `selectedIds`, `trackExportCache`
  - Effect 2: Updated only Liked Songs item based on `likedSongsCount`, `selectedIds`
  - When `handleRefreshPlaylists` was called, it updated both `playlists` and `likedSongsCount`
  - Both effects triggered simultaneously, causing race conditions
  - Effect 2's `setTableItems((prev) => ...)` assumed it had current data, but Effect 1 might not have finished
- **After:** Single effect computes all items (playlists + Liked Songs) and sets them atomically
  - Combines both update logic into one effect
  - Dependencies include all relevant state: `playlists`, `navidromePlaylists`, `selectedIds`, `trackExportCache`, `likedSongsCount`
  - Guarantees consistent table state regardless of update order

**Issue 5:** Spotify API server takes time to update data, causing stale responses even with cache-busting.

**Fix:** Added dual-layer change detection using both snapshot ID and track count:
- **Snapshot ID:** Detects tracks reordered, metadata changed
- **Track Count:** Detects tracks added/removed
- **Combined:** Playlist marked as changed if EITHER snapshot_id OR track count differs
- **Redundant but safe:** Checking both ensures all content changes are caught, even if Spotify server is slow to update one

**Why Track Count + Snapshot ID?**
Spotify server may take time to update snapshot_id after content changes:
- User adds/removes tracks → track count changes immediately
- Snapshot ID might lag behind by several seconds
- Only checking snapshot ID would miss immediate track count changes
- Only checking track count would miss metadata changes that update snapshot ID
- Checking BOTH ensures immediate detection of all changes regardless of server delay

**Implementation:**
```typescript
// Capture both old track counts AND snapshot IDs
const oldTrackCounts = new Map(playlists.map(p => [p.id, p.items.total]))
const oldSnapshots = new Map(playlists.map(p => [p.id, p.snapshot_id]))

// Compare both - playlist changed if EITHER is different
const changedPlaylistIds = fetchedPlaylists
  .filter(p => oldSnapshots.has(p.id))
  .filter(p => {
    const trackCountChanged = oldTrackCounts.get(p.id) !== p.items.total
    const snapshotChanged = oldSnapshots.get(p.id) !== p.snapshot_id
    return trackCountChanged || snapshotChanged
  })
  .map(p => p.id)

// Invalidate cache for changed playlists
if (changedPlaylistIds.length > 0) {
  setPlaylistTracksCache(prev => {
    const newCache = new Map(prev)
    changedPlaylistIds.forEach(id => newCache.delete(id))
    return newCache
  })
}
```

**Issue 1:** The refresh button was not being disabled during initial load.

**Fix:** Added `loading` prop to PlaylistTable and updated the button's disabled condition to: `disabled={loading || isRefreshing || isExporting}`

**Issue 2:** Browser was using cached responses when refreshing playlists, preventing users from seeing updated playlist data.

**Fix:** Added cache-busting to prevent browser caching:
- Modified `lib/spotify/client.ts` to accept `bypassCache` parameter
- Added timestamp query parameter (`_t=${Date.now()}`) to request URLs
- Updated `handleRefreshPlaylists` in Dashboard to pass `bypassCache: true` to Spotify API calls
- This makes each request URL unique, forcing the browser to fetch fresh data

**Implementation Details:**
- `getPlaylists()`, `getSavedTracks()`, and `getSavedTracksCount()` now accept `bypassCache` parameter
- When `bypassCache=true`, a unique timestamp is appended to the URL
- Browser treats each unique URL as a separate request, bypassing its cache
- No custom headers are added to avoid CORS issues (Spotify API doesn't support Cache-Control header in requests)

**Issue 3:** Song tracks were being refetched even when playlists hadn't changed, causing unnecessary API calls.

**Fix:** Added smart refresh using snapshot ID comparison:
- Before updating playlists, capture current `snapshot_id` values for all playlists
- After refreshing playlists, compare old and new `snapshot_id` values
- Remove changed playlists from `playlistTracksCache` to trigger automatic refetch
- Only tracks for playlists with changed content are re-fetched from Spotify
- Playlists with identical `snapshot_id` keep their cached tracks

**Why Snapshot ID?**
Spotify guarantees that `snapshot_id` changes whenever playlist content changes:
- Tracks added → `snapshot_id` changes
- Tracks removed → `snapshot_id` changes
- Track order changed → `snapshot_id` changes
- Metadata changed (playlist name, description) → `snapshot_id` does NOT change

This is the most reliable method to detect actual content changes without making unnecessary API calls.

### Benefits

✅ **User Experience**
- No need to refresh the entire page to get updated playlist data
- Instant feedback with spinning animation
- Consistent with modern app patterns

✅ **Performance**
- Only fetches updated data, doesn't reload entire application
- Preserves current selection and state
- No full page re-render

✅ **Reliability**
- Disabled during critical operations (export, initial load)
- Clear visual feedback when refreshing
- Error handling with user-friendly messages

---

## Dashboard Component Updates

**File:** `components/Dashboard/Dashboard.tsx` (Updated January 11, 2026)

**Changes Implemented:**
1. Import new components: PlaylistTable, ExportLayoutManager, ConfirmationPopup, SelectedPlaylistsPanel, SongsPanel, ProgressTracker, ResultsReport
2. Add new state: isExporting, showConfirmation, currentUnmatchedPlaylistId, unmatchedSongs, selectedPlaylistsStats, sortColumn, sortDirection, searchQuery, checkedPlaylistIds, playlistTracksCache, loadingTracks
3. Update data fetching: Fetch Navidrome playlists, match with Spotify using comment field, set exportStatus, handle Liked Songs
4. Update export flow: Use ConfirmationPopup, show progress during export, handle cancel export
5. Update render: Use ExportLayoutManager, render PlaylistTable, fixed export button, two-column layout
6. Sync detection: Compare Spotify snapshot_id with stored snapshotId
7. Real-time selected playlists: useEffect watches selectedIds changes
8. Track fetching: useEffect watches checkedPlaylistIds changes
9. **Live progress updates (January 26, 2026):**
    - Set status to 'exporting' at start of each playlist processing
    - Matching phase: Update progress bar (0% → 100%) and statistics badges (matched/unmatched) via batchProgress callback
    - Export phase (favorites): Update progress bar and exported count via onProgress callback
    - Export phase (playlists): Update progress bar and exported count via onProgress callback
    - Statistics badges calculated as aggregates from selectedPlaylistsStats
10. **Playlist refresh button (January 30, 2026):**
    - Added `refreshing` state to track when refresh is in progress
    - Added `handleRefreshPlaylists` function that refetches playlists from Spotify
    - Updated likedSongsCount during refresh
    - Pass `onRefresh` and `isRefreshing` props to PlaylistTable

---

## UI Improvements (January 15, 2026)

### Bottom Table Height Fix

**Fixed Viewport Overflow Issues:**
- PlaylistTable: Changed to `flex flex-col h-full overflow-hidden` for proper height containment
- Scrollable Table Container: Replaced fixed `max-h-[calc(100vh-250px)]` with `overflow-auto h-full`
- Search Bar: Added `flex-shrink-0` to maintain visibility
- Stats Footer: Added `flex-shrink-0` to keep visible at bottom
- Layout: Now uses flex-based layout that respects parent container's 50% height

**Benefits:**
- Table content properly constrains to allocated viewport space
- Independent scrolling without affecting other sections
- Search bar and stats footer remain accessible
- No content overflow beyond viewport
- Consistent scrolling across all dashboard sections

---

## Live Progress Update Implementation (January 26, 2026)

### Problem
Progress bars and statistics badges in the Selected Playlists Panel were not updating live during export. They only showed updates after each playlist completed processing.

### Root Cause
1. **Matching phase**: Progress updates were sent to `progressState` (unused) but not to `selectedPlaylistsStats`
2. **Statistics badges**: Matched/unmatched counts were only set after matching completed, not incrementally
3. **Export phase**: Only progress and exported counts were updated, not matched/unmatched

### Solution

#### lib/matching/batch-matcher.ts
- Extended `BatchMatcherProgress` interface to include `matched` and `unmatched` fields
- Updated `matchTracks` to calculate and include partial statistics in progress callback
- Both sequential and concurrent processing now update statistics incrementally

```typescript
interface BatchMatcherProgress {
  current: number;
  total: number;
  currentTrack?: SpotifyTrack;
  percent: number;
  matched?: number;
  unmatched?: number;
}
```

#### components/Dashboard/Dashboard.tsx
**Matching Phase (lines 468-519):**
- Set status to 'exporting' at start of each playlist
- Update `progress` field with `batchProgress.percent` 
- Update `matched` and `unmatched` fields from `batchProgress`

**Export Phase - Favorites (lines 574-583):**
- Update `progress` and `exported` from `exportProgress`
- Maintain `matched` and `unmatched` from matching phase

**Export Phase - Playlists (lines 624-632):**
- Update `progress` and `exported` from `exportProgress`
- Maintain `matched` and `unmatched` from matching phase

### Result
- Progress bars now update live 0% → 100% during BOTH matching AND exporting
- Statistics badges (Total, Matched, Unmatched) update incrementally during matching
- Status badges show "Exporting" during both phases
- All UI elements stay synchronized throughout the export process

---

## Track Export Status Display Bug Fix (January 26, 2026)

### Problem
Track export status (green for exported, red for failed) was not displaying after page reload. The Songs Panel showed all tracks with default colors regardless of actual export status stored in localStorage.

### Root Cause
1. **Key Type Mismatch**: The `songExportStatus` Map was using track indices (numbers) as keys during matching/initialization
2. **Lookup Mismatch**: When displaying tracks, the code attempted to look up status by `spotifyTrackId` (string) from a Map indexed by numbers
3. **Cache Load Logic**: The cache loading logic at line 345 used complex iteration with incorrect track ID matching that didn't properly associate cached status with songs

### Solution

#### components/Dashboard/Dashboard.tsx
**Type Definition Fix (line 85):**
- Changed `songExportStatus` Map type from `Map<string, Map<number, ...>>` to `Map<string, Map<string, ...>>`
- Now consistently uses Spotify track IDs (strings) as keys throughout

**Cache Loading Logic (lines 342-373):**
```typescript
// Before: Used index numbers and complex Object.keys().find()
songs.forEach((song, index) => {
  const spotifyTrackId = Object.keys(cachedData.tracks).find(trackId => {
    const cachedTrack = cachedData.tracks[trackId];
    return cachedTrack.spotifyTrackId === trackId;
  });
  if (spotifyTrackId) {
    const cachedStatus = cachedData.tracks[spotifyTrackId];
    playlistStatus.set(index, cachedStatus.status === 'matched' ? 'exported' : 'failed');
  } else {
    playlistStatus.set(index, 'waiting');
  }
});

// After: Direct lookup by spotifyTrackId
songs.forEach((song) => {
  const trackId = song.spotifyTrackId;
  if (cachedData.tracks[trackId]) {
    const cachedStatus = cachedData.tracks[trackId];
    playlistStatus.set(trackId, cachedStatus.status === 'matched' ? 'exported' : 'failed');
  } else {
    playlistStatus.set(trackId, 'waiting');
  }
});
```

**Status Initialization (lines 534-543):**
```typescript
// Before: Used index numbers
songs.forEach((_, idx) => {
  playlistStatus.set(idx, 'waiting');
});

// After: Uses spotifyTrackId
songs.forEach((song) => {
  playlistStatus.set(song.spotifyTrackId, 'waiting');
});
```

**Matching Progress Callbacks (lines 618-625, 668-675):**
```typescript
// Before: Used track index
const trackIndex = batchProgress.current - 1;
if (match.status === 'matched' || match.status === 'ambiguous') {
  playlistStatus.set(trackIndex, 'exported');
} else {
  playlistStatus.set(trackIndex, 'failed');
}

// After: Uses spotifyTrack.id
if (match.status === 'matched' || match.status === 'ambiguous') {
  playlistStatus.set(match.spotifyTrack.id, 'exported');
} else {
  playlistStatus.set(match.spotifyTrack.id, 'failed');
}
```

**Cache Update Logic (lines 904-970):**
Fixed bug where code was iterating over empty `tracksData` object and referencing undefined variables `match` and `track`. Updated to:
- Iterate over `matches` array instead of empty `tracksData`
- Properly handle both cached and newly matched tracks
- Correctly count statistics for each track

### Result
- Track colors (green/red) now correctly display after page reload
- Export status persists correctly across page refreshes
- All status lookups use consistent key type (spotifyTrackId strings)
- Cache loading is more efficient with direct Map lookups
- No more key type mismatches causing undefined status display

---

## Track Export Persistence & Differential Exports

### Overview

Track export status is persisted in browser localStorage to enable:
1. **Instant visual feedback** - Colors loaded immediately on dashboard mount
2. **Differential exports** - Only match/export new tracks, not entire playlist
3. **Recovery from changes** - Survive playlist reordering and additions
4. **Efficient updates** - Update existing Navidrome playlists instead of replacing

### Storage Architecture

#### localStorage Key Structure
```
Key: navispot-playlist-export-{spotifyPlaylistId}
Value: JSON string of PlaylistExportData
```

#### Data Models

```typescript
interface TrackExportStatus {
  spotifyTrackId: string;           // Primary key from Spotify
  navidromeSongId?: string;        // Matched song ID (if exported)
  status: 'matched' | 'ambiguous' | 'unmatched';
  matchStrategy: 'isrc' | 'fuzzy' | 'strict' | 'none';
  matchScore: number;              // 0-1 confidence score
  matchedAt: string;               // ISO timestamp
}

interface PlaylistExportData {
  spotifyPlaylistId: string;       // Playlist identifier
  spotifySnapshotId: string;       // Detects playlist changes
  playlistName: string;            // Display name
  navidromePlaylistId?: string;    // Created playlist in Navidrome
  exportedAt: string;              // Last export timestamp
  trackCount: number;              // Number of tracks
  tracks: Record<string, TrackExportStatus>;  // spotifyTrackId -> status
  statistics: {
    total: number;
    matched: number;
    unmatched: number;
    ambiguous: number;
  };
}
```

### Cache Management

#### Cache Invalidation Conditions
1. **Playlist snapshot_id changes** → Invalidate cache, re-match all tracks
2. **User manually clears cache** → Delete from localStorage
3. **Navidrome playlist not found** → Recreate, update cache

#### Cache Operations
```typescript
// Save playlist export data to localStorage
savePlaylistExportData(playlistId: string, data: PlaylistExportData): void

// Load playlist export data from localStorage
loadPlaylistExportData(playlistId: string): PlaylistExportData | null

// Delete playlist export data from localStorage
deletePlaylistExportData(playlistId: string): void

// Get all saved export data
getAllExportData(): Map<string, PlaylistExportData>

// Check if playlist is up-to-date (snapshot matches)
isPlaylistUpToDate(data: PlaylistExportData, currentSnapshotId: string): boolean
```

### Differential Export Algorithm

#### Diff Calculation
```typescript
function calculateDiff(
  currentTracks: SpotifyTrack[],
  cachedData: PlaylistExportData
): {
  newTracks: SpotifyTrack[];              // Not in cache
  unchangedTracks: {                      // Already exported, keep them
    spotifyTrack: SpotifyTrack;
    cachedStatus: TrackExportStatus;
  }[];
  removedTracks: string[];                // Spotify IDs no longer in playlist
}
```

**Process:**
1. Compare current Spotify tracks with cached tracks by `spotifyTrackId`
2. Identify new tracks (not in cache) → Need matching
3. Identify unchanged tracks (in cache) → Skip matching, use cached data
4. Identify removed tracks (no longer in playlist) → Mark for removal

### Export Mode Decision Tree

```
Has cached export data?
├─ No
│  └─ Use mode='create' (new export)
└─ Yes
   ├─ Snapshot matches?
   │  ├─ Yes
   │  │  ├─ Navidrome playlist exists?
   │  │  │  ├─ Yes → Use mode='update' (differential export)
   │  │  │  │        • Match only new tracks
   │  │  │  │        • Add new tracks to Navidrome playlist
   │  │  │  │        • Remove deleted tracks from Navidrome playlist
   │  │  │  │        • Update localStorage
   │  │  │  └─ No → Use mode='create' (playlist lost, recreate)
   │  └─ No → Use mode='create' (playlist changed, invalidate cache, re-export)
   └─ Snapshot mismatch → Invalidate cache, re-match all tracks
```

### Export Mode Updates

#### Updated Export Mode
```typescript
export type ExportMode = 'create' | 'append' | 'overwrite' | 'update';
```

#### New Option
```typescript
interface PlaylistExporterOptions {
  mode?: ExportMode;
  existingPlaylistId?: string;
  skipUnmatched?: boolean;
  onProgress?: ProgressCallback;
  cachedData?: PlaylistExportData;  // NEW: For differential export
}
```

### Implementation Components

#### File: `lib/export/track-export-cache.ts`

**Responsibilities:**
- Manage localStorage CRUD operations for `PlaylistExportData`
- Cache validation and expiry checks
- Diff calculation for differential exports
- Cache cleanup and maintenance

**Key Functions:**
```typescript
export function savePlaylistExportData(playlistId: string, data: PlaylistExportData): void
export function loadPlaylistExportData(playlistId: string): PlaylistExportData | null
export function deletePlaylistExportData(playlistId: string): void
export function getAllExportData(): Map<string, PlaylistExportData>
export function isPlaylistUpToDate(data: PlaylistExportData, currentSnapshotId: string): boolean
export function calculateDiff(currentTracks: SpotifyTrack[], cachedData: PlaylistExportData): DiffResult
export function clearExpiredCache(): void
```

#### File: `lib/matching/batch-matcher.ts`

**New Method:**
```typescript
async matchTracksDifferential(
  tracks: SpotifyTrack[],
  cachedTracks: Record<string, TrackExportStatus>,
  options: BatchMatcherOptions,
  onProgress?: ProgressCallback
): Promise<{
  matches: TrackMatch[];
  statistics: Statistics;
  newTracks: SpotifyTrack[];      // Tracks that needed matching
  cachedMatches: TrackMatch[];     // Tracks with cached status
  staleCachedTrackCount: number;   // Cached matches whose song is gone or missing
}>
```

**Behavior:**
- Only match `tracks` not found in `cachedTracks`
- For cached tracks, create `TrackMatch` objects from cached status
- Combine both sets for return
- Update progress callback with combined statistics

**Missing songs (Navidrome 0.55+):** Navidrome keeps deleted or moved files in its library flagged `missing`, and its native `/api/song` endpoint returns them unless asked not to. Every NaviSpot `/api/song` search therefore sends `missing=false` and also drops any result with `missing: true`. Before reusing cached `matched`/`ambiguous` tracks, `matchTracksDifferential` verifies their `navidromeSongId`s via `NavidromeApiClient.getAvailableSongIds` (`/api/song?id=…&id=…&missing=false`, 100 IDs per request). Tracks whose song is no longer available are matched again and their cache entries rewritten, and a non-zero `staleCachedTrackCount` makes the Dashboard update the Navidrome playlist even when the Spotify snapshot is unchanged. If the verification request fails, a warning is logged and the cached matches are reused as before.

#### File: `lib/export/playlist-exporter.ts`

**Updated `exportPlaylist` Method:**

```typescript
async exportPlaylist(
  playlistName: string,
  matches: TrackMatch[],
  options: PlaylistExporterOptions = {}
): Promise<ExportResult> {
  const mode = options.mode ?? 'create';
  const cachedData = options.cachedData;

  // Differential export mode
  if (mode === 'update' && cachedData) {
    const { newTracks, removedTracks } = calculateDiff(matches, cachedData);

    // Add new tracks to Navidrome playlist
    if (newTracks.length > 0) {
      const newSongIds = newTracks
        .filter(m => m.navidromeSong)
        .map(m => m.navidromeSong!.id);
      await this.navidromeClient.updatePlaylist(
        cachedData.navidromePlaylistId!,
        newSongIds
      );
    }

    // Remove deleted tracks from Navidrome playlist
    if (removedTracks.length > 0) {
      const entryIdsToRemove = cachedData.tracks[removedTrackId].entryId;
      await this.navidromeClient.updatePlaylist(
        cachedData.navidromePlaylistId!,
        [],
        entryIdsToRemove
      );
    }

    // Update cached data with new tracks
    const updatedData = { ...cachedData, /* updated tracks */ };
    await savePlaylistExportData(playlistName, updatedData);

    return { success: true, /* statistics */ };
  }

  // Existing create/append/overwrite logic...
}
```

#### File: `components/Dashboard/Dashboard.tsx`

**New State:**
```typescript
const [trackExportCache, setTrackExportCache] = useState<Map<string, PlaylistExportData>>(new Map());
```

**Load Cache on Mount:**
```typescript
useEffect(() => {
  const allData = getAllExportData();
  setTrackExportCache(allData);
}, []);
```

**Update Export Flow:**

1. **Before matching:**
```typescript
const cachedData = loadPlaylistExportData(item.id);
const isUpToDate = cachedData && isPlaylistUpToDate(cachedData, item.snapshot_id);
```

2. **During matching:**
```typescript
if (isUpToDate) {
  // Use differential matching
  const result = await batchMatcher.matchTracksDifferential(
    tracks,
    cachedData.tracks,
    matcherOptions,
    onProgress
  );
} else {
  // Standard matching
  const result = await batchMatcher.matchTracks(tracks, matcherOptions, onProgress);
}
```

3. **After matching:**
```typescript
// Save track status to localStorage
const playlistData: PlaylistExportData = {
  spotifyPlaylistId: item.id,
  spotifySnapshotId: item.snapshot_id,
  playlistName: item.name,
  navidromePlaylistId: existingPlaylistId,
  exportedAt: new Date().toISOString(),
  trackCount: tracks.length,
  tracks: trackStatusMap,
  statistics: { /* calculated from matches */ },
};
savePlaylistExportData(item.id, playlistData);
```

4. **During export:**
```typescript
const exporterOptions: PlaylistExporterOptions = {
  mode: isUpToDate && existingPlaylistId ? 'update' : 'create',
  existingPlaylistId: existingPlaylistId,
  cachedData: isUpToDate ? cachedData : undefined,
  skipUnmatched: false,
  onProgress,
};
```

### Visual Enhancements

#### Songs Panel
- **Row colors**: Already implemented (green = exported, red = failed, default = waiting)
- **Status persistence**: Colors loaded from localStorage on mount
- **Instant feedback**: No need to re-export to see status

#### Selected Playlists Panel
- **Existing status**: Exported badge matches cached data
- **Progress**: Reuses cached match results for speed
- **Statistics**: Aggregates from all cached playlists

### Benefits

✅ **Performance**
- Only match new tracks, not entire playlist
- Faster exports for existing playlists
- Reduced Navidrome API calls

✅ **Speed**
- Update existing playlist instead of replacing
- Batch operations for adding/removing tracks
- Instant visual feedback from cache

✅ **Reliability**
- Survives playlist reordering (uses Spotify IDs)
- Survives track additions and deletions
- Recovers from partial exports

✅ **User Experience**
- Instant track status display on dashboard mount
- Clear visual indicators for export status
- Persistent across page refreshes

✅ **Storage**
- No server-side changes required
- Pure localStorage implementation
- Works offline (cache persists)

✅ **Scalability**
- Works for playlists of any size
- Handles large playlists (>1000 tracks) with pagination
- Efficient memory usage with Map data structures

### Edge Cases

1. **Navidrome playlist deleted**
   - Detect: `getPlaylist` fails for cached `navidromePlaylistId`
   - Action: Recreate with `mode='create'`, update cache

2. **Playlist reordered in Spotify**
   - Detect: Snapshot matches, track order changed
   - Action: Differential export preserves Spotify order in Navidrome

3. **Playlist name changed in Spotify**
   - Detect: Name in cache differs from current
   - Action: Update cached name, no re-export needed

4. **Tracks removed from Spotify playlist**
   - Detect: Track in cache not in current Spotify playlist
   - Action: Remove from Navidrome playlist, update cache

5. **Tracks added to Spotify playlist**
   - Detect: Track in current Spotify playlist not in cache
   - Action: Match new tracks, add to Navidrome playlist, update cache

6. **Concurrent exports**
   - Detect: Updated timestamp in cache changes during export
   - Action: Use latest data, handle race conditions gracefully

7. **Large playlists (>1000 tracks)**
   - Action: Batch matching operations, paginated API calls
   - Navidrome: Use `_start`/`_end` parameters for pagination

8. **Failed matches persist**
   - Action: Keep failed tracks in cache
   - Benefit: Re-match on next export with updated Navidrome library

### Storage Management

#### Cache Expiry Strategy
- **Recommended**: 90-day expiry
- **Implementation**: Add `expiresAt` field to `PlaylistExportData`
- **Cleanup**: Run `clearExpiredCache()` on dashboard mount

#### Storage Size Estimation
- Per track: ~200 bytes (Spotify ID + Navidrome ID + status + metadata)
- 1000 tracks: ~200 KB
- 100 playlists: ~20 MB total
- Within typical localStorage limits (5-10 MB per domain)

#### Cleanup Strategy
```typescript
// On dashboard mount
clearExpiredCache();  // Remove expired entries

// After successful export
savePlaylistExportData(id, data);  // Update with fresh data

// On user action (optional)
deletePlaylistExportData(id);  // Manual cache clear per playlist
localStorage.clear();  // Reset all data
```

### Testing Scenarios

1. **First export**: No cache exists → Create new export, save cache
2. **Second export (same playlist)**: Cache exists, snapshot matches → Differential export
3. **Second export (changed playlist)**: Cache exists, snapshot mismatch → Invalidate, re-export
4. **Export after refresh**: Cache loaded from localStorage → Instant colors, optional differential
5. **Export deleted playlist**: Navidrome playlist missing → Recreate, update cache
6. **Large playlist export**: 1000+ tracks → Batch operations, pagination
7. **Failed track retry**: Track failed in cache → Re-match on next export
8. **Concurrent exports**: Multiple playlists at once → Race condition handling

---

## Merged Features from Community Contribution (February 6, 2026)

**Contributor:** WB2024  
**Source:** Fork integration via manual cherry-pick  
**Integration Date:** February 8, 2026  
**Commits Merged:**
- `bd8452e` - feat: add additional filter options for owner, visibility, and date range in usePlaylistTable
- `531b0b5` - feat: add filtering options for playlists by owner, visibility, and creation date

### Overview

Integrated advanced filtering capabilities and playlist metadata display features contributed by WB2024. These enhancements significantly improve playlist management by allowing users to filter by owner, visibility status, and creation date, while also displaying additional metadata columns in the playlist table.

### Features Added

#### 1. Enhanced Filtering System

**Filter Types:**

| Filter | Type | Options | Description |
|--------|------|---------|-------------|
| **Owner** | Dropdown | Dynamic list | Filter playlists by owner display name |
| **Visibility** | Segmented | All / Public / Private | Show only public or private playlists |
| **Created After** | Date picker | Date input | Show playlists created on or after date |
| **Created Before** | Date picker | Date input | Show playlists created on or before date |

**Implementation Details:**

**`hooks/usePlaylistTable.ts`** (Added filter state management)
```typescript
// Filter state added to usePlaylistTable hook
const [ownerFilter, setOwnerFilter] = useState<string>("");
const [visibilityFilter, setVisibilityFilter] = useState<"all" | "public" | "private">("all");
const [dateAfterFilter, setDateAfterFilter] = useState<string>("");
const [dateBeforeFilter, setDateBeforeFilter] = useState<string>("");
```

**`components/Dashboard/Dashboard.tsx`** (Filter integration)
- Added filter state management
- Computed `uniqueOwners` array from playlist data
- Implemented `hasActiveFilters` boolean check
- Added `clearAllFilters` reset function
- Passed filter props to PlaylistTable component

**Filter Logic:**
```typescript
// Owner filter
if (ownerFilter && item.owner.display_name !== ownerFilter) return false;

// Visibility filter  
if (visibilityFilter !== "all") {
  if (visibilityFilter === "public" && item.public !== true) return false;
  if (visibilityFilter === "private" && item.public !== false) return false;
}

// Date range filter
if (dateAfterFilter) {
  const createdDate = playlistCreatedDates.get(item.id);
  if (!createdDate || new Date(createdDate) < new Date(dateAfterFilter)) return false;
}

if (dateBeforeFilter) {
  const createdDate = playlistCreatedDates.get(item.id);
  if (!createdDate || new Date(createdDate) > new Date(dateBeforeFilter)) return false;
}
```

#### 2. Playlist Created Date Caching

**Problem:** Spotify API doesn't return playlist creation date directly. The creation date must be inferred from the earliest `added_at` timestamp of tracks in the playlist.

**Solution:** Progressive background fetching with localStorage caching

**Implementation:**

**`lib/spotify/client.ts`** (Added date fetching method)
```typescript
async getPlaylistCreatedDate(playlistId: string): Promise<string | null> {
  // Fetches tracks and returns earliest added_at date
  const tracks = await this.getAllPlaylistTracks(playlistId);
  if (tracks.length === 0) return null;
  
  const dates = tracks
    .map(t => t.added_at)
    .filter(Boolean)
    .sort();
  
  return dates[0] || null;
}
```

**Caching Strategy:**
```typescript
const CACHE_KEY = 'navispot-playlist-created-dates';

// Load from localStorage on mount
function loadCachedDates(): Map<string, string> {
  const cached = localStorage.getItem(CACHE_KEY);
  if (cached) {
    return new Map(Object.entries(JSON.parse(cached)));
  }
  return new Map();
}

// Progressive fetching
for (const playlistId of missingIds) {
  const createdDate = await spotifyClient.getPlaylistCreatedDate(playlistId);
  if (createdDate) {
    setPlaylistCreatedDates(prev => {
      const next = new Map(prev);
      next.set(playlistId, createdDate);
      return next;
    });
  }
}
```

**Benefits:**
- ✅ Avoids re-fetching dates on every page load
- ✅ Progressive loading doesn't block UI
- ✅ Updates state incrementally for immediate feedback
- ✅ Saves to localStorage every 10 playlists

#### 3. New Table Columns

**Visibility Column:**
- **Width:** 120px (hidden on mobile)
- **Values:** Public / Private / Unknown
- **Styling:** 
  - Public: Green badge (`bg-emerald-50 text-emerald-600`)
  - Private: Gray badge (`bg-zinc-100 text-zinc-600`)
  - Unknown: Muted badge (`bg-zinc-100 text-zinc-500`)

**Created Date Column:**
- **Width:** 120px (hidden on mobile < 1024px)
- **Format:** "Jan 15, 2024" (localized)
- **Source:** Cached `playlistCreatedDates` Map
- **Loading State:** Shows "—" while fetching

**Table Structure Update:**
```
Before: [Select] [Art] [Name] [Tracks] [Owner] [Status]
After:  [Select] [Art] [Name] [Tracks] [Owner] [Visibility] [Created] [Status]
```

### UI Components

#### Active Filter Pills

When filters are active, visual pills appear below the search bar:

```
Active: [Owner: username ✕] [Private only ✕] [Jan 1 - Dec 31 ✕] [Clear all]
```

**Color Coding:**
- Owner filter: Blue pill
- Visibility filter: Purple pill  
- Date filters: Emerald pill

#### Filter Button Badge

The filter button shows an active filter count:
```
[Filters] [3]  ← Shows number of active filters
```

### Integration Notes

**From Original Contribution:**
- Core filtering logic and state management
- Date fetching implementation
- Visibility/Date column addition
- Filter UI components

**Enhancements Made During Integration:**
- Converted inline filter panel to popover (see Filter Popover Enhancement section)
- Improved UX with visual filter pills
- Enhanced styling consistency
- Removed Select All button (kept checkbox functionality)
- Added zebra striping to match other tables
- Centered popover positioning

### Testing

**Filter Functionality:**
- [x] Owner filter dropdown populates correctly
- [x] Visibility filter toggles work
- [x] Date range filters apply correctly
- [x] Multiple filters combine with AND logic
- [x] Clear all button resets all filters
- [x] Active filter pills display and are clickable to remove

**Date Caching:**
- [x] Dates load progressively on dashboard mount
- [x] Loading indicator shows progress
- [x] Dates persist in localStorage
- [x] Cache loads on subsequent visits
- [x] Individual playlist dates fetch correctly

**Table Columns:**
- [x] Visibility column displays correct status
- [x] Created date column shows formatted dates
- [x] Columns responsive (hidden on smaller screens)
- [x] Badges styled correctly for each status

### Performance Impact

**Date Fetching:**
- Initial load: ~1-2 seconds for 50 playlists (sequential)
- Subsequent loads: Instant (from cache)
- Memory: ~50KB for 1000 playlist dates

**Filtering:**
- Client-side only, no API calls
- Instant response for < 1000 playlists
- Uses useMemo for optimization

### Future Enhancements

- **Multi-select owner filter:** Allow selecting multiple owners
- **Relative date filters:** "Last 7 days", "This month", etc.
- **Date histogram:** Visual representation of playlist creation dates
- **Export date range:** Filter by export date, not creation date

---

## Filter Popover Enhancement (February 8, 2026)

### Overview

Redesigned the playlist filtering interface from an inline expanding panel to a compact, centered popover that doesn't consume screen space. This enhancement improves UX by keeping the playlist table visible while filtering and provides better positioning across all screen sizes.

### Changes Made

#### Before (Inline Panel)
- Filter panel expanded inline below the filter button
- Took up significant vertical space when open
- Pushed table content down
- Fixed position relative to button (always below)

#### After (Popover Portal)
- Compact popover rendered via React Portal to document.body
- No impact on table layout or positioning
- Smart positioning (above or below based on viewport space)
- Centered horizontally under filter button
- Click-outside-to-close functionality

### Implementation Details

#### Files Modified

**`components/Dashboard/PlaylistTable.tsx`**
- Added `createPortal` import from react-dom
- Added `popoverPosition` state ('above' | 'below')
- Added `popoverStyle` state with calculated coordinates
- Implemented viewport space detection algorithm
- Added resize handler to reposition on window resize
- Wrapped popover content in Portal rendering to document.body
- Changed positioning from `absolute` to `fixed`

**`app/globals.css`**
- Added `@keyframes` animations for popover entrance
- `slideInFromTop`: -8px to 0 with fade
- `slideInFromBottom`: +8px to 0 with fade
- Animation classes: `.popover-enter`, `.popover-enter-below`, `.popover-enter-above`

### Smart Positioning Algorithm

```typescript
useEffect(() => {
  if (showFilters && filterButtonRef.current) {
    const buttonRect = filterButtonRef.current.getBoundingClientRect()
    const spaceBelow = window.innerHeight - buttonRect.bottom
    const spaceAbove = buttonRect.top
    const popoverHeight = Math.min(400, window.innerHeight * 0.7)

    // Choose position based on available space
    let position: "above" | "below" = "below"
    if (spaceBelow < popoverHeight && spaceAbove > spaceBelow) {
      position = "above"
      setPopoverPosition("above")
    } else {
      setPopoverPosition("below")
    }

    // Calculate centered position
    const buttonCenter = buttonRect.left + (buttonRect.width / 2)
    let left = buttonCenter - (popoverWidth / 2)
    let top = position === "below"
      ? buttonRect.bottom + 8
      : buttonRect.top - popoverHeight - 8

    // Edge detection to prevent off-screen positioning
    if (left < 8) left = 8
    if (left + popoverWidth > window.innerWidth - 8) {
      left = window.innerWidth - popoverWidth - 8
    }
    if (top < 8) top = 8

    setPopoverStyle({ top, left, isReady: true })
  }
}, [showFilters])
```

### Popover Features

**Layout:**
- Fixed header with title and close button
- Scrollable content area (max 70vh)
- Fixed footer with results count and action buttons
- Consistent border styling (`zinc-200` light, `zinc-800` dark)

**Filter Controls:**
- Owner dropdown with custom styling
- Visibility segmented control (All/Public/Private)
- Date range picker (From/To side-by-side)
- Clear buttons on individual date inputs
- Loading indicator for date fetching

**Visual Design:**
- Active filter count badge on button
- Color-coded filter pills showing active filters
- Blue "Done" button to close popover
- "Clear all" button when filters active
- Results count showing "X of Y playlists"

**Accessibility:**
- Click outside to close
- Escape key support (via click-outside handler)
- Focus trap not implemented (intentional for simple filters)
- Keyboard navigation works within popover

### Responsive Behavior

| Screen Size | Width | Positioning |
|-------------|-------|-------------|
| Mobile (<640px) | 320px (w-80) | Centered, may use full width on very small screens |
| Desktop (≥640px) | 384px (w-96) | Centered under button |

**Viewport Adaptations:**
- Automatically positions above if insufficient space below
- Repositions on window resize
- Prevents overflow off left/right edges with minimum 8px margin
- Scrollable content prevents vertical overflow

### Benefits

✅ **Space Efficiency**
- Doesn't push table content
- Compact 70vh max height
- Collapsible when not in use

✅ **Better UX**
- Table remains visible while filtering
- Immediate visual feedback
- No layout shifts during filter changes

✅ **Responsive**
- Works on all screen sizes
- Smart positioning prevents clipping
- Touch-friendly on mobile

✅ **Performance**
- Portal rendering avoids z-index issues
- Minimal re-renders
- Smooth animations

### Testing Checklist

- [x] Popover centers horizontally under filter button
- [x] Positions above button when insufficient space below
- [x] Repositions correctly on window resize
- [x] Click outside closes popover
- [x] Doesn't overflow viewport edges
- [x] Smooth animation on open
- [x] Scrollable content when filters exceed viewport
- [x] All filter controls functional
- [x] Active filter pills display correctly
- [x] Results count updates in real-time
- [x] Works in both light and dark modes

### Future Enhancements

- **Sync to Navidrome comment**: Optional cross-device sync for small playlists
- **Export history**: Track multiple export snapshots per playlist
- **Manual cache management**: UI for clearing/expiring cached data
- **Export statistics dashboard**: Visualize export history and trends
- **Batch cache operations**: Clear multiple playlists at once
- **Import/Export cache**: Backup and restore cache data

---

## UI Polish and Improvements (February 8, 2026)

### Overview

Implemented several UI polish improvements including a portal-based DatePicker, enhanced calendar styling, filter pills repositioning, and table cell tooltips for better user experience.

---

### Portal-Based DatePicker with Viewport Positioning

**Problem:** The calendar dropdown in the date filter was being clipped by the popover's overflow-hidden container and positioned incorrectly when there was limited viewport space.

**Solution:** Rewrote the DatePicker component to use React Portal rendering with smart viewport boundary detection.

#### Implementation Details

**`components/Dashboard/PlaylistTable.tsx`** - DatePicker Component

```typescript
// Portal-based calendar with viewport positioning
const [calendarPosition, setCalendarPosition] = useState({ top: 0, left: 0, ready: false })

useEffect(() => {
  if (isOpen && buttonRef.current) {
    const rect = buttonRef.current.getBoundingClientRect()
    const calendarWidth = 280
    const calendarHeight = 280
    const margin = 4
    
    // Center horizontally relative to button
    const buttonCenter = rect.left + rect.width / 2
    let left = buttonCenter - calendarWidth / 2
    left = Math.max(margin, Math.min(left, window.innerWidth - calendarWidth - margin))
    
    // Check available space and position accordingly
    const spaceAbove = rect.top
    const spaceBelow = window.innerHeight - rect.bottom
    
    let top
    if (spaceAbove >= calendarHeight + margin) {
      top = rect.top - calendarHeight - margin  // Show above
    } else {
      top = rect.bottom + margin  // Show below
    }
    
    setCalendarPosition({ top, left, ready: true })
  }
}, [isOpen])
```

**Key Features:**
- ✅ Renders via `createPortal()` to document.body to avoid clipping
- ✅ Calculates position based on button's bounding rect
- ✅ Smart viewport detection: shows above button when space is limited below
- ✅ Respects viewport boundaries with minimum margins
- ✅ Uses `ready` flag to prevent initial render at 0,0 coordinates
- ✅ Memoized with `useMemo` to prevent flickering during data fetching

**Portal Rendering:**
```tsx
{isOpen && calendarPosition.ready && createPortal(
  <div 
    data-calendar-portal
    className="fixed z-[99999] bg-white dark:bg-zinc-900 rounded-lg border p-2"
    style={{
      top: `${calendarPosition.top}px`,
      left: `${calendarPosition.left}px`,
      willChange: 'transform'
    }}
  >
    <Calendar mode="single" selected={date} onSelect={handleSelect} />
  </div>,
  document.body
)}
```

---

### Calendar Styling Updates

Updated the shadcn Calendar component to use the project's gray color scheme and primary blue color.

#### Changes Made

**`components/ui/calendar.tsx`**

```typescript
// Calendar container background
className={cn(
  "bg-zinc-800 group/calendar p-3",  // Changed from bg-background
  ...
)}

// Day button hover styling
className={cn(
  "data-[selected-single=true]:bg-zinc-600 data-[selected-single=true]:text-white",
  "hover:!bg-primary hover:!text-primary-foreground",  // Blue hover
  ...
)}
```

**`app/globals.css`** - Updated primary color
```css
:root {
  --primary: #3B82F6;  /* Tailwind blue-500 */
}

.light {
  --primary: #3B82F6;
}
```

**Visual Changes:**
- Calendar background: Changed from very dark `bg-background` to `bg-zinc-800`
- Selected dates: `bg-zinc-600` with white text
- Hover state: Primary blue (`#3B82F6`) background
- Better contrast and matches project color scheme

---

### Filter Popover Width Stability

**Problem:** The filter popover width was shrinking when selecting filters (e.g., "All" option had less content), creating an unsettling visual experience.

**Solution:** Added fixed width classes to the popover container.

**`components/Dashboard/PlaylistTable.tsx`**
```tsx
<div className="flex flex-col max-h-[70vh] w-80 sm:w-96 rounded-xl ...">
```

- Mobile: `w-80` (320px)
- Desktop: `w-96` (384px)

This ensures consistent width regardless of filter content.

---

### Active Filter Pills Repositioning

**Changes:**
1. Moved filter pills from inline (between search and filter button) to the rightmost side
2. Removed duplicate filter pills section that was below the header
3. Made pills more compact with smaller padding and text truncation
4. Added appropriate icons to each filter type

**Layout Flow:**
```
[Search Box] [Filter Button] [Refresh Button] [Active Filter Pills]
```

**Filter Pills Styling:**
- Owner filter: Blue theme with user icon
- Visibility filter: Emerald theme with eye icon  
- Date filter: Purple theme with calendar icon
- Each pill shows filter value with X button to remove
- Hidden on mobile screens (`hidden md:flex`)
- Text truncated with max-width to prevent overflow

---

### Table Cell Hover Tooltips

**Problem:** Long text in table cells (playlist name, owner, date) was being truncated, making it impossible to see the full content.

**Solution:** Added `title` attributes to truncated cells for native browser tooltips.

**`components/Dashboard/PlaylistTable.tsx`** - Table Row Cells

```tsx
{/* Playlist Name */}
<td className="px-2 py-2">
  <div className="font-medium text-sm truncate" title={item.name}>
    {item.name}
  </div>
</td>

{/* Owner Name */}
<td className="px-2 py-2">
  <div className="text-sm truncate" title={item.owner.display_name}>
    {item.owner.display_name}
  </div>
</td>

{/* Created Date */}
<td className="px-2 py-2">
  <div className="text-sm" title={item.createdAt ? formatDate(item.createdAt) : undefined}>
    {item.createdAt ? formatDate(item.createdAt) : "—"}
  </div>
</td>
```

**Benefits:**
- ✅ Native browser tooltip on hover
- ✅ No additional JavaScript or CSS needed
- ✅ Works on all truncated text cells
- ✅ Improves accessibility

---

### Click-Outside Handling

**Problem:** Clicking on the calendar was closing both the calendar and the filter popover.

**Solution:** Updated click-outside handlers to ignore clicks on the calendar portal.

```typescript
// In filter popover click-outside handler
function handleClickOutside(event: MouseEvent) {
  if (
    filterPanelRef.current &&
    !filterPanelRef.current.contains(event.target as Node) &&
    filterButtonRef.current &&
    !filterButtonRef.current.contains(event.target as Node) &&
    !(event.target as Element).closest('[data-calendar-portal]')  // Ignore calendar clicks
  ) {
    setShowFilters(false)
  }
}
```

---

### Summary of Files Modified

1. **`components/Dashboard/PlaylistTable.tsx`**
   - Complete DatePicker rewrite with portal rendering
   - Viewport positioning algorithm
   - Filter popover fixed width
   - Active filter pills repositioned to right side
   - Table cell title attributes added

2. **`components/ui/calendar.tsx`**
   - Updated background color to `bg-zinc-800`
   - Changed selected/hover colors to match project scheme
   - Added `!important` to hover classes for override

3. **`app/globals.css`**
   - Changed primary color to `#3B82F6` (blue-500)

---

### Testing Checklist

**DatePicker:**
- [x] Calendar renders outside popover (no clipping)
- [x] Positions at top-center of button by default
- [x] Shows at bottom-center when insufficient space above
- [x] Stays within viewport boundaries
- [x] No flickering during playlist date fetching
- [x] Clicking calendar doesn't close filter popover
- [x] Clicking outside closes calendar

**Calendar Styling:**
- [x] Background is zinc-800 (not pitch black)
- [x] Selected dates show gray background
- [x] Hover shows blue background
- [x] Colors match project theme

**Filter Pills:**
- [x] Pills appear at rightmost side of header
- [x] No duplicate pills below header
- [x] Each pill has appropriate icon
- [x] Colors swapped (visibility=emerald, date=purple)
- [x] Hidden on mobile
- [x] Clicking X removes filter

**Table Tooltips:**
- [x] Playlist name shows tooltip on hover
- [x] Owner name shows tooltip on hover
- [x] Date shows tooltip on hover
- [x] Tooltips appear for truncated text

---

## Calendar Dropdown Navigation (March 20, 2026)

### Problem

The calendar DatePicker only supported month-by-month navigation via left/right arrow buttons. Users who needed to select a date in a different month or year had to click the arrows repeatedly (e.g., 12 clicks to go back one year), creating a poor user experience.

### Solution

Enabled react-day-picker's built-in `captionLayout="dropdown"` mode on the DatePicker's Calendar component. This replaces the static month/year text label with two interactive dropdown selectors — one for month and one for year — allowing users to jump directly to any month and year in a single click.

### Changes Made

**`components/Dashboard/PlaylistTable.tsx`**

1. **Added `captionLayout="dropdown"` to Calendar** (line 114):
```tsx
<Calendar
  mode="single"
  selected={date}
  onSelect={handleSelect}
  captionLayout="dropdown"  // NEW
  className="rounded-md"
/>
```

2. **Increased calendar height estimate** (line 36):
```typescript
// Before
const calendarHeight = 280

// After
const calendarHeight = 320
```

The height was increased from 280px to 320px to account for the slightly taller dropdown header compared to the previous text label.

### How It Works

The `captionLayout="dropdown"` prop tells react-day-picker v9 to render the calendar header as two `<select>` dropdowns instead of static text:

- **Month dropdown**: Shows abbreviated month names (Jan, Feb, Mar, ...) — formatted via the existing `formatMonthDropdown` formatter
- **Year dropdown**: Shows year numbers — automatically populated by react-day-picker based on the current year

Both dropdowns are styled by the existing dropdown CSS classes already defined in `components/ui/calendar.tsx` (lines 72-83):

| Class | Purpose |
|-------|---------|
| `dropdowns` | Container for the month and year dropdowns |
| `dropdown_root` | Wrapper with border, focus ring, and rounded corners |
| `dropdown` | Hidden overlay select element |

No additional styling changes were needed — the existing classes already support dropdown mode.

### Testing Checklist

- [ ] Month dropdown shows abbreviated month names
- [ ] Year dropdown shows relevant year range
- [ ] Selecting a month jumps the calendar to that month
- [ ] Selecting a year jumps the calendar to that year
- [ ] Calendar header no longer clips in the portal
- [ ] Dropdowns work in both light and dark modes
- [ ] Left/right arrow buttons still function for single-month navigation

### Bug Fix: Date Selection Off-by-One in Negative UTC Timezones

**Problem:** Selecting Jan 1, 2000 would store Dec 31, 1999 for users in negative UTC offset timezones (e.g., UTC-5).

**Root Cause:** The `handleSelect` callback used `selectedDate.toISOString().split("T")[0]` to format the date. `.toISOString()` converts to UTC, so midnight on Jan 1 in a UTC-5 timezone becomes 7:00 PM on Dec 31 UTC, producing `"1999-12-31"`.

**Fix:** Replaced `.toISOString()` with local date component extraction:

```typescript
// Before (buggy — converts to UTC)
onChange(selectedDate.toISOString().split("T")[0])

// After (uses local time)
const year = selectedDate.getFullYear()
const month = String(selectedDate.getMonth() + 1).padStart(2, '0')
const day = String(selectedDate.getDate()).padStart(2, '0')
onChange(`${year}-${month}-${day}`)
```

`getFullYear()`, `getMonth()`, and `getDate()` all operate in local time, so no timezone shift occurs.

---

## Date Filter Progress & Count Fixes (March 20, 2026)

### Problem

Two issues with the date filter in the playlist table:

1. **Progress indicator stuck at "0/N":** The spinner and "X/Y" counter next to "Date Range" in the filter popover always showed `0/N`, never updating as dates loaded.
2. **Filter count not updating:** The "X of Y playlists" count in the filter popover footer didn't update when playlist created dates loaded progressively in the background while a date filter was active.

### Root Causes

#### Issue 1: `datesLoadedCount` Never Passed

**`components/Dashboard/PlaylistTable.tsx`** defined `datesLoadedCount` as an optional prop (line 185) defaulting to `0` (line 289), but **`components/Dashboard/Dashboard.tsx`** never passed it. The spinner always showed `0/{totalCount - 1}`.

#### Issue 2: `filteredItems` Missing Dependency

The `filteredItems` useMemo in Dashboard didn't include `playlistCreatedDates` in its dependency array. When dates loaded progressively:

1. `playlistCreatedDates` updated → `tableItems` updated (it depends on `playlistCreatedDates`)
2. But `filteredItems` didn't explicitly depend on `playlistCreatedDates`
3. Items with newly loaded dates that matched the filter weren't reflected in the count

### Changes Made

**`components/Dashboard/Dashboard.tsx`**

1. **Added `datesLoadedCount` state** (line 137):
```typescript
const [datesLoadedCount, setDatesLoadedCount] = useState(0)
```

2. **Set count from cached dates** (line 406):
```typescript
if (cachedDates.size > 0) {
  setPlaylistCreatedDates(cachedDates)
  setDatesLoadedCount(cachedDates.size)
}
```

3. **Increment count after each API batch** (line 439):
```typescript
const newDatesInBatch = results.filter(r => r.createdDate).length
setDatesLoadedCount(prev => prev + newDatesInBatch)
```

4. **Pass to PlaylistTable** (line 1560):
```typescript
datesLoadedCount={datesLoadedCount}
```

5. **Added `playlistCreatedDates` to `filteredItems` dependency array** (line 708):
```typescript
}, [tableItems, searchQuery, sortColumn, sortDirection, ownerFilter, visibilityFilter, dateAfterFilter, dateBeforeFilter, playlistCreatedDates])
```

### Result

- Progress indicator now shows actual loaded count (e.g., "15/50") as dates fetch progressively
- Spinner stops when all dates are loaded
- Filter count ("X of Y playlists") updates correctly when dates load while a date filter is active
