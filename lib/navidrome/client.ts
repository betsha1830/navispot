import {
  NavidromePlaylist,
  NavidromeNativeSong,
  NavidromeNativeArtist,
  SearchOptions,
  NavidromeSearchResponse,
} from '../../types/navidrome';
import { stripTitleSuffix } from '@/lib/matching/fuzzy';

type NativeQueryParams = Record<string, string | number | string[] | undefined>;

export const SONG_ID_VERIFICATION_BATCH_SIZE = 100;

/**
 * Navidrome 0.55+ keeps deleted or moved files in its library flagged as
 * missing; they must never be matched or written into playlists.
 */
const excludeMissingSongs = (songs: NavidromeNativeSong[]): NavidromeNativeSong[] =>
  songs.filter((song) => song.missing !== true);

export interface ExportMetadata {
  spotifyPlaylistId: string;
  navidromePlaylistId?: string;
  spotifySnapshotId: string;
  exportedAt: string;
  trackCount: number;
}

export function generateAuthHeader(username: string, password: string): string {
  const credentials = `${username}:${password}`;
  const encoded = Buffer.from(credentials).toString('base64');
  return `Basic ${encoded}`;
}

export function parseExportMetadata(comment: string | undefined): ExportMetadata | null {
  if (!comment || comment.trim() === '') {
    return null;
  }

  try {
    const parsed = JSON.parse(comment);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'spotifyPlaylistId' in parsed &&
      'spotifySnapshotId' in parsed &&
      'exportedAt' in parsed &&
      'trackCount' in parsed
    ) {
      return parsed as ExportMetadata;
    }
    return null;
  } catch {
    return null;
  }
}

export class NavidromeApiClient {
  private baseUrl: string;
  private authHeader: string;
  private username: string;
  private password: string;
  private _ndToken: string;
  private _ndClientId: string;
  private _totalCount: number;

  constructor(url: string, username: string, password: string, ndToken?: string, ndClientId?: string) {
    this.baseUrl = url.replace(/\/$/, '');
    this.authHeader = generateAuthHeader(username, password);
    this.username = username;
    this.password = password;
    this._ndToken = ndToken ?? '';
    this._ndClientId = ndClientId ?? '';
    this._totalCount = 0;
  }

  async login(username: string, password: string, signal?: AbortSignal): Promise<{
    success: boolean;
    token?: string;
    clientId?: string;
    isAdmin?: boolean;
    error?: string;
  }> {
    try {
      const url = `${this.baseUrl}/auth/login`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username, password }),
        signal,
      });

      if (!response.ok) {
        return { success: false, error: `HTTP error: ${response.status} ${response.statusText}` };
      }

      const data = await response.json();
      
      this._ndToken = data.token;
      this._ndClientId = data.id || '';
      
      return {
        success: true,
        token: data.token,
        clientId: data.id,
        isAdmin: data.isAdmin,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  private async _ensureAuthenticated(): Promise<void> {
    const hasToken = this._ndToken != null && this._ndToken.length > 0;
    const hasClientId = this._ndClientId != null && this._ndClientId.length > 0;
    if (hasToken && hasClientId) {
      return;
    }
    const result = await this.login(this.username, this.password);
    if (!result.success) {
      throw new Error(`Authentication failed: ${result.error}`);
    }
  }

  private _buildNativeUrl(endpoint: string, params: NativeQueryParams = {}): string {
    const searchParams = new URLSearchParams();

    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined) return;
      if (Array.isArray(value)) {
        value.forEach((entry) => searchParams.append(key, entry));
        return;
      }
      searchParams.set(key, String(value));
    });

    const queryString = searchParams.toString();
    return queryString
      ? `${this.baseUrl}${endpoint}?${queryString}`
      : `${this.baseUrl}${endpoint}`;
  }

  private _generateHexPassword(password: string): string {
    return `enc:${Buffer.from(password, 'utf-8').toString('hex')}`;
  }

  private _buildSubsonicUrl(endpoint: string, params: Record<string, string | string[] | undefined> = {}): string {
    const searchParams = new URLSearchParams();
    searchParams.set('u', this.username);
    searchParams.set('p', this._generateHexPassword(this.password));
    searchParams.set('f', 'json');
    searchParams.set('v', '1.8.0');
    searchParams.set('c', 'navispot');

    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined) return;
      if (Array.isArray(value)) {
        for (const v of value) {
          searchParams.append(key, v);
        }
        return;
      }
      searchParams.set(key, value);
    });

    const queryString = searchParams.toString();
    return `${this.baseUrl}${endpoint}?${queryString}`;
  }

  private _getNativeHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-nd-authorization': `Bearer ${this._ndToken}`,
      'x-nd-client-unique-id': `${this._ndClientId}`,
    };
  }

  private async _reloginAndSave(): Promise<void> {
    const result = await this.login(this.username, this.password);
    if (!result.success) {
      throw new Error(`Authentication failed: ${result.error}`);
    }
    // Update stored credentials so subsequent client instances use the fresh token
    try {
      const stored = localStorage.getItem('navispot_navidrome_auth');
      if (stored) {
        const parsed = JSON.parse(stored);
        parsed.token = this._ndToken;
        parsed.clientId = this._ndClientId;
        localStorage.setItem('navispot_navidrome_auth', JSON.stringify(parsed));
      }
    } catch {
      // localStorage unavailable (SSR) — ignore
    }
  }

  private async _makeNativeRequest<T>(endpoint: string, params: NativeQueryParams = {}, signal?: AbortSignal): Promise<T> {
    await this._ensureAuthenticated();

    const url = this._buildNativeUrl(endpoint, params);

    let response = await fetch(url, {
      headers: this._getNativeHeaders(),
      signal,
    });

    // 401 means token expired — re-login and retry once
    if (response.status === 401) {
      this._ndToken = '';
      this._ndClientId = '';
      await this._reloginAndSave();

      response = await fetch(url, {
        headers: this._getNativeHeaders(),
        signal,
      });
    }

    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status} ${response.statusText}`);
    }

    const totalCount = response.headers.get('x-total-count');
    if (totalCount) {
      this._totalCount = parseInt(totalCount, 10);
    }

    return response.json();
  }

  async ping(): Promise<{
    success: boolean;
    serverVersion?: string;
    error?: string;
  }> {
    try {
      await this._ensureAuthenticated();
      if (this._ndToken && this._ndClientId) {
        return { success: true, serverVersion: 'Navidrome (native API)' };
      }
      return { success: false, error: 'No token available' };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  async getPlaylists(signal?: AbortSignal): Promise<NavidromePlaylist[]> {
    const allPlaylists: NavidromePlaylist[] = [];
    let start = 0;
    const limit = 50;

    while (true) {
      const params: Record<string, string | number | undefined> = {
        _start: start,
        _end: start + limit,
        _sort: 'name',
        _order: 'ASC',
      };

      const response = await this._makeNativeRequest<NavidromePlaylist[] | { items: NavidromePlaylist[] }>('/api/playlist', params, signal);

      let items: NavidromePlaylist[];
      if (Array.isArray(response)) {
        items = response;
      } else if (response.items) {
        items = response.items;
      } else {
        items = [];
      }

      if (items.length > 0) {
        allPlaylists.push(...items.map(this._mapPlaylist));
      }

      if (allPlaylists.length >= this._totalCount || items.length === 0) {
        break;
      }

      start += limit;
    }

    return allPlaylists;
  }

  async getPlaylist(playlistId: string, signal?: AbortSignal): Promise<{
    playlist: NavidromePlaylist;
    tracks: NavidromeNativeSong[];
  }> {
    const playlistResponse = await this._makeNativeRequest<NavidromePlaylist>(`/api/playlist/${playlistId}`, {}, signal);
    const playlist = this._mapPlaylist(playlistResponse);

    // Paginate fully — a fixed _end cap silently truncates large playlists
    // at that many tracks, and update-mode exports then compute removals
    // against a partial list (removing songs that actually exist beyond
    // the cap). Stop when a page comes back short.
    const tracks: NavidromeNativeSong[] = [];
    const limit = 500;
    // Belt-and-braces bound: a misbehaving server that ignores _start and
    // always returns a full first page would otherwise loop forever. No
    // real playlist needs anywhere near this many pages (100k tracks).
    const maxPages = 200;
    let start = 0;
    let pages = 0;

    while (pages < maxPages) {
      const page = await this._makeNativeRequest<NavidromeNativeSong[] | { items: NavidromeNativeSong[] }>(
        `/api/playlist/${playlistId}/tracks`,
        { _start: start, _end: start + limit },
        signal,
      );

      let items: NavidromeNativeSong[];
      if (Array.isArray(page)) {
        items = page;
      } else if (page.items) {
        items = page.items;
      } else {
        items = [];
      }

      if (items.length === 0) break;
      tracks.push(...items);
      if (items.length < limit) break;
      start += limit;
      pages++;
    }

    return {
      playlist,
      tracks,
    };
  }

  async createPlaylist(name: string, songIds: string[], isPublic: boolean = false, signal?: AbortSignal): Promise<{
    id: string;
    success: boolean;
    error?: string;
  }> {
    await this._ensureAuthenticated();
    try {
      const createResponse = await fetch(`${this.baseUrl}/api/playlist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-nd-authorization': `Bearer ${this._ndToken}`,
          'x-nd-client-unique-id': `${this._ndClientId}`,
        },
        body: JSON.stringify({ name, public: isPublic }),
        signal,
      });

      if (!createResponse.ok) {
        return { success: false, id: '', error: `Create failed: ${createResponse.status}` };
      }

      const createData = await createResponse.json() as { id: string };
      const playlistId = createData.id;

      if (songIds.length > 0) {
        const addResponse = await fetch(`${this.baseUrl}/api/playlist/${playlistId}/tracks`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-nd-authorization': `Bearer ${this._ndToken}`,
            'x-nd-client-unique-id': `${this._ndClientId}`,
          },
          body: JSON.stringify({ ids: songIds }),
          signal,
        });

        if (!addResponse.ok) {
          return { success: false, id: playlistId, error: `Track insert failed: ${addResponse.status}` };
        }
      }

      return { success: true, id: playlistId };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      return { success: false, id: '', error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async updatePlaylist(
    playlistId: string,
    songIdsToAdd: string[],
    songIdsToRemove?: number[],
    signal?: AbortSignal
  ): Promise<{ success: boolean; error?: string }> {
    await this._ensureAuthenticated();
    try {
      if (songIdsToAdd.length > 0) {
        const addResponse = await fetch(`${this.baseUrl}/api/playlist/${playlistId}/tracks`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-nd-authorization': `Bearer ${this._ndToken}`,
            'x-nd-client-unique-id': `${this._ndClientId}`,
          },
          body: JSON.stringify({ ids: songIdsToAdd }),
          signal,
        });

        if (!addResponse.ok) {
          return { success: false, error: `Add tracks failed: ${addResponse.status}` };
        }
      }

      if (songIdsToRemove && songIdsToRemove.length > 0) {
        const removeParams = songIdsToRemove.map((id) => `id=${id + 1}`).join('&');
        const removeResponse = await fetch(`${this.baseUrl}/api/playlist/${playlistId}/tracks?${removeParams}`, {
          method: 'DELETE',
          headers: {
            'x-nd-authorization': `Bearer ${this._ndToken}`,
            'x-nd-client-unique-id': `${this._ndClientId}`,
          },
          signal,
        });

        if (!removeResponse.ok) {
          return { success: false, error: `Remove tracks failed: ${removeResponse.status}` };
        }
      }

      return { success: true };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async replacePlaylistSongs(playlistId: string, newSongIds: string[], signal?: AbortSignal): Promise<{ success: boolean; error?: string }> {
    await this._ensureAuthenticated();
    try {
      const playlistData = await this.getPlaylist(playlistId, signal);
      const entryIdsToRemove = playlistData.tracks.map((_, index) => index);

      if (entryIdsToRemove.length > 0) {
        const removeParams = entryIdsToRemove.map((id) => `id=${id + 1}`).join('&');
        const removeResponse = await fetch(`${this.baseUrl}/api/playlist/${playlistId}/tracks?${removeParams}`, {
          method: 'DELETE',
          headers: {
            'x-nd-authorization': `Bearer ${this._ndToken}`,
            'x-nd-client-unique-id': `${this._ndClientId}`,
          },
          signal,
        });

        if (!removeResponse.ok) {
          return { success: false, error: `Remove failed: ${removeResponse.status}` };
        }
      }

      if (newSongIds.length > 0) {
        const addResponse = await fetch(`${this.baseUrl}/api/playlist/${playlistId}/tracks`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-nd-authorization': `Bearer ${this._ndToken}`,
            'x-nd-client-unique-id': `${this._ndClientId}`,
          },
          body: JSON.stringify({ ids: newSongIds }),
          signal,
        });

        if (!addResponse.ok) {
          return { success: false, error: `Add failed: ${addResponse.status}` };
        }
      }

      return { success: true };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async searchByQuery(query: string, options?: SearchOptions, signal?: AbortSignal): Promise<NavidromeNativeSong[]> {
    const allSongs: NavidromeNativeSong[] = [];
    let fetchedCount = 0;
    let start = options?._start || 0;
    const end = options?._end || 50;
    const limit = end - start;

    while (true) {
      const params: NativeQueryParams = {
        _start: start,
        _end: start + limit,
        missing: 'false',
      };

      if (options?.artistId) {
        params.artist_id = options.artistId;
      }
      if (options?.title) {
        params.title = options.title;
      }
      if (options?.albumId) {
        params.album_id = options.albumId;
      }
      if (options?._sort) {
        params._sort = options._sort;
      }
      if (options?._order) {
        params._order = options._order;
      }

      const response = await this._makeNativeRequest<NavidromeSearchResponse | NavidromeNativeSong[]>('/api/song', params, signal);
      
      let items: NavidromeNativeSong[] = [];
      if (Array.isArray(response)) {
        items = response;
      } else if ('items' in response) {
        items = response.items;
      }

      fetchedCount += items.length;
      allSongs.push(...excludeMissingSongs(items));

      if (fetchedCount >= this._totalCount || items.length === 0) {
        break;
      }

      start += limit;
    }

    return allSongs;
  }

  /**
   * Returns the subset of the given song IDs that still exist in Navidrome and
   * are not flagged as missing. IDs are checked in batches of
   * SONG_ID_VERIFICATION_BATCH_SIZE to keep request URLs short.
   *
   * @throws when any verification request fails, so callers can decide how to fall back
   */
  async getAvailableSongIds(songIds: string[], signal?: AbortSignal): Promise<Set<string>> {
    const uniqueSongIds = [...new Set(songIds)];
    const availableSongIds = new Set<string>();

    for (let offset = 0; offset < uniqueSongIds.length; offset += SONG_ID_VERIFICATION_BATCH_SIZE) {
      const batch = uniqueSongIds.slice(offset, offset + SONG_ID_VERIFICATION_BATCH_SIZE);
      const response = await this._makeNativeRequest<NavidromeSearchResponse | NavidromeNativeSong[]>(
        '/api/song',
        { id: batch, missing: 'false', _start: 0, _end: batch.length },
        signal,
      );
      const items = Array.isArray(response) ? response : response.items ?? [];
      excludeMissingSongs(items).forEach((song) => availableSongIds.add(song.id));
    }

    return availableSongIds;
  }

  async getAllSongsByArtist(artistId: string): Promise<NavidromeNativeSong[]> {
    return this.searchByQuery('', { artistId });
  }

  async searchByTitle(title: string, limit?: number, signal?: AbortSignal): Promise<NavidromeNativeSong[]> {
    const end = limit || 50;

    const strippedTitle = stripTitleSuffix(title);
    let songs = await this.searchByQuery('', { title: strippedTitle, _start: 0, _end: end }, signal);

    if (songs.length === 0 && title !== strippedTitle) {
      songs = await this.searchByQuery('', { title, _start: 0, _end: end }, signal);
    }

    if (songs.length === 0 && title.includes('/')) {
      const parts = title.split('/').map(p => p.trim()).filter(p => p.length > 0);
      for (const part of parts) {
        const partSongs = await this.searchByQuery('', { title: part, _start: 0, _end: end }, signal);
        if (partSongs.length > 0) {
          return partSongs;
        }
      }
    }

    return songs;
  }

  async searchByTitleAndArtist(title: string, artistName: string, limit?: number, signal?: AbortSignal): Promise<NavidromeNativeSong[]> {
    const end = limit || 50;
    const strippedTitle = stripTitleSuffix(title);

    const artist = await this.getArtistByName(artistName);
    if (!artist) return [];

    let songs = await this.searchByQuery('', { title: strippedTitle, artistId: artist.id, _start: 0, _end: end }, signal);

    if (songs.length === 0 && title !== strippedTitle) {
      songs = await this.searchByQuery('', { title, artistId: artist.id, _start: 0, _end: end }, signal);
    }

    return songs;
  }

  async getSongByTitle(title: string): Promise<NavidromeNativeSong | null> {
    try {
      const params: NativeQueryParams = {
        title: title,
        _start: 0,
        _end: 1,
        missing: 'false',
      };

      const response = await this._makeNativeRequest<NavidromeNativeSong[]>('/api/song', params);

      return Array.isArray(response) ? excludeMissingSongs(response)[0] ?? null : null;
    } catch {
      return null;
    }
  }

  async getArtistByName(artistName: string): Promise<NavidromeNativeArtist | null> {
    try {
      const params: Record<string, string | number | undefined> = {
        name: artistName,
        _start: 0,
        _end: 1,
      };

      const response = await this._makeNativeRequest<{
        items: NavidromeNativeArtist[];
      }>('/api/artist', params);

      if (response.items && response.items.length > 0) {
        return response.items[0];
      }

      return null;
    } catch {
      return null;
    }
  }

  async getArtist(artistId: string): Promise<NavidromeNativeArtist> {
    const response = await this._makeNativeRequest<NavidromeNativeArtist>(`/api/artist/${artistId}`);
    return response;
  }

  async getSong(songId: string): Promise<NavidromeNativeSong> {
    const response = await this._makeNativeRequest<NavidromeNativeSong>(`/api/song/${songId}`);
    return response;
  }

  /**
   * Stars (favorites) a single song in Navidrome.
   * Uses the Subsonic API GET endpoint to update the song's starred status.
   * 
   * @param songId - The ID of the song to star
   * @returns Promise resolving to an object with success status and optional error message
   */
  async starSong(songId: string, signal?: AbortSignal): Promise<{ success: boolean; error?: string }> {
    try {
      const url = this._buildSubsonicUrl('/rest/star', { id: songId });
      const response = await fetch(url, { signal });

      if (!response.ok) {
        return { success: false, error: `HTTP error: ${response.status} ${response.statusText}` };
      }

      const data = await response.json();
      if (data['subsonic-response']?.status === 'failed') {
        return { success: false, error: data['subsonic-response']?.error?.message || 'Star operation failed' };
      }

      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  /**
   * Stars (favorites) multiple songs in Navidrome in batches.
   * Uses the Subsonic API GET endpoint with repeated `id` query parameters.
   *
   * @param songIds - The IDs of the songs to star
   * @param onProgress - Optional callback invoked with the number of processed songs after each batch
   * @param signal - Optional AbortSignal to cancel the operation
   * @returns Promise resolving to an object with success status, processed count, and optional error message
   */
  async starSongs(
    songIds: string[],
    onProgress?: (processed: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<{ success: boolean; processed: number; error?: string }> {
    if (songIds.length === 0) {
      return { success: true, processed: 0 };
    }

    const BATCH_SIZE = 50;
    let processed = 0;

    try {
      for (let i = 0; i < songIds.length; i += BATCH_SIZE) {
        if (signal?.aborted) {
          throw new DOMException('Star operation was cancelled', 'AbortError');
        }

        const batch = songIds.slice(i, i + BATCH_SIZE);
        const url = this._buildSubsonicUrl('/rest/star', { id: batch });
        const response = await fetch(url, { signal });

        if (!response.ok) {
          return {
            success: false,
            processed,
            error: `HTTP error: ${response.status} ${response.statusText}`,
          };
        }

        const data = await response.json();
        if (data['subsonic-response']?.status === 'failed') {
          return {
            success: false,
            processed,
            error: data['subsonic-response']?.error?.message || 'Star operation failed',
          };
        }

        processed += batch.length;
        onProgress?.(processed, songIds.length);
      }

      return { success: true, processed };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      return {
        success: false,
        processed,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Unstars (removes from favorites) a single song in Navidrome.
   * Uses the Subsonic API GET endpoint to update the song's starred status.
   * 
   * @param songId - The ID of the song to unstar
   * @returns Promise resolving to an object with success status and optional error message
   */
  async unstarSong(songId: string): Promise<{ success: boolean; error?: string }> {
    try {
      const url = this._buildSubsonicUrl('/rest/unstar', { id: songId });
      const response = await fetch(url);

      if (!response.ok) {
        return { success: false, error: `HTTP error: ${response.status} ${response.statusText}` };
      }

      const data = await response.json();
      if (data['subsonic-response']?.status === 'failed') {
        return { success: false, error: data['subsonic-response']?.error?.message || 'Unstar operation failed' };
      }

      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  /**
   * Unstars (removes from favorites) multiple songs in Navidrome in batches.
   * Uses the Subsonic API GET endpoint with repeated `id` query parameters.
   *
   * @param songIds - The IDs of the songs to unstar
   * @param onProgress - Optional callback invoked with the number of processed songs after each batch
   * @param signal - Optional AbortSignal to cancel the operation
   * @returns Promise resolving to an object with success status, processed count, and optional error message
   */
  async unstarSongs(
    songIds: string[],
    onProgress?: (processed: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<{ success: boolean; processed: number; error?: string }> {
    if (songIds.length === 0) {
      return { success: true, processed: 0 };
    }

    const BATCH_SIZE = 50;
    let processed = 0;

    try {
      for (let i = 0; i < songIds.length; i += BATCH_SIZE) {
        if (signal?.aborted) {
          throw new DOMException('Unstar operation was cancelled', 'AbortError');
        }

        const batch = songIds.slice(i, i + BATCH_SIZE);
        const url = this._buildSubsonicUrl('/rest/unstar', { id: batch });
        const response = await fetch(url, { signal });

        if (!response.ok) {
          return {
            success: false,
            processed,
            error: `HTTP error: ${response.status} ${response.statusText}`,
          };
        }

        const data = await response.json();
        if (data['subsonic-response']?.status === 'failed') {
          return {
            success: false,
            processed,
            error: data['subsonic-response']?.error?.message || 'Unstar operation failed',
          };
        }

        processed += batch.length;
        onProgress?.(processed, songIds.length);
      }

      return { success: true, processed };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      return {
        success: false,
        processed,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Retrieves all starred (favorited) songs from Navidrome.
   * Uses the Navidrome native API with a starred filter parameter.
   * Results are sorted by starredAt date in descending order (most recently starred first).
   * 
   * @returns Promise resolving to an array of starred NavidromeNativeSong objects
   */
  async getStarredSongs(signal?: AbortSignal): Promise<NavidromeNativeSong[]> {
    const allStarredSongs: NavidromeNativeSong[] = [];
    let start = 0;
    const limit = 50;

    while (true) {
      const params: Record<string, string | number | undefined> = {
        _start: start,
        _end: start + limit,
        starred: 'true',
        _sort: 'starredAt',
        _order: 'DESC',
      };

      const response = await this._makeNativeRequest<NavidromeSearchResponse | NavidromeNativeSong[]>('/api/song', params, signal);
      
      let items: NavidromeNativeSong[] = [];
      if (Array.isArray(response)) {
        items = response;
      } else if ('items' in response) {
        items = response.items;
      }

      if (items.length > 0) {
        allStarredSongs.push(...items);
      }

      if (allStarredSongs.length >= this._totalCount || items.length === 0) {
        break;
      }

      start += limit;
    }

    return allStarredSongs;
  }

  async getPlaylistByComment(spotifyPlaylistId: string): Promise<NavidromePlaylist | null> {
    try {
      const playlists = await this.getPlaylists();

      for (const playlist of playlists) {
        const metadata = parseExportMetadata(playlist.comment);
        if (metadata && metadata.spotifyPlaylistId === spotifyPlaylistId) {
          return playlist;
        }
      }

      return null;
    } catch {
      return null;
    }
  }

  async updatePlaylistComment(playlistId: string, metadata: ExportMetadata, signal?: AbortSignal): Promise<void> {
    await this._ensureAuthenticated();

    const comment = JSON.stringify(metadata);
    const url = `${this.baseUrl}/api/playlist/${playlistId}`;
    const response = await fetch(url, {
      method: 'PUT',
      headers: this._getNativeHeaders(),
      body: JSON.stringify({ id: playlistId, comment }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`Failed to update playlist comment: ${response.status} ${response.statusText}`);
    }
  }

  async updatePlaylistVisibility(playlistId: string, isPublic: boolean, signal?: AbortSignal): Promise<{ success: boolean; error?: string }> {
    await this._ensureAuthenticated();
    try {
      const url = `${this.baseUrl}/api/playlist/${playlistId}`;
      const response = await fetch(url, {
        method: 'PUT',
        headers: this._getNativeHeaders(),
        body: JSON.stringify({ id: playlistId, public: isPublic }),
        signal,
      });

      if (!response.ok) {
        return { success: false, error: `HTTP error: ${response.status} ${response.statusText}` };
      }

      return { success: true };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async findOrCreateLikedSongsPlaylist(spotifyPlaylistId: string, trackCount: number): Promise<NavidromePlaylist> {
    const existingPlaylist = await this.getPlaylistByComment(spotifyPlaylistId);

    if (existingPlaylist) {
      const metadata = parseExportMetadata(existingPlaylist.comment);
      if (metadata && metadata.trackCount !== trackCount) {
      }
      return existingPlaylist;
    }

    const result = await this.createPlaylist('Liked Songs', []);

    if (!result.success || !result.id) {
      throw new Error('Failed to create Liked Songs playlist');
    }

    const metadata: ExportMetadata = {
      spotifyPlaylistId,
      navidromePlaylistId: result.id,
      spotifySnapshotId: '',
      exportedAt: new Date().toISOString(),
      trackCount,
    };

    await this.updatePlaylistComment(result.id, metadata);

    return {
      id: result.id,
      name: 'Liked Songs',
      comment: JSON.stringify(metadata),
      songCount: 0,
      duration: 0,
      createdAt: '',
      updatedAt: '',
    };
  }

  getToken(): string {
    return this._ndToken;
  }

  getClientId(): string {
    return this._ndClientId;
  }

  private _mapPlaylist(item: NavidromePlaylist): NavidromePlaylist {
    return {
      id: item.id,
      name: item.name,
      comment: item.comment,
      songCount: item.songCount,
      duration: item.duration,
      createdAt: item.createdAt || '',
      updatedAt: item.updatedAt || '',
      public: item.public,
    };
  }
}

export default NavidromeApiClient;
