import { describe, it, expect, afterEach, vi } from 'vitest';
import { NavidromeApiClient, SONG_ID_VERIFICATION_BATCH_SIZE } from '@/lib/navidrome/client';
import type { NavidromeNativeSong } from '@/types/navidrome';

const makeSong = (id: string, missing?: boolean): NavidromeNativeSong =>
  ({ id, title: id, artist: 'Artist', artistId: 'artist-1', album: 'Album', albumId: 'album-1', duration: 200, missing });

const jsonResponse = (body: unknown, totalCount?: number): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: totalCount === undefined ? {} : { 'x-total-count': String(totalCount) },
  });

const makeClient = (): NavidromeApiClient =>
  new NavidromeApiClient('http://navidrome.test', 'user', 'pass', 'test-token', 'test-client-id');

const stubSongEndpoint = (songs: NavidromeNativeSong[]): URL[] => {
  const requestedUrls: URL[] = [];
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const url = new URL(String(input));
    requestedUrls.push(url);
    if (url.pathname === '/api/artist') {
      return Promise.resolve(jsonResponse({ items: [{ id: 'artist-1', name: 'Artist' }] }));
    }
    return Promise.resolve(jsonResponse(songs, songs.length));
  }));
  return requestedUrls;
};

const songRequests = (requestedUrls: URL[]): URL[] =>
  requestedUrls.filter((url) => url.pathname === '/api/song');

describe('NavidromeApiClient missing song handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends missing=false when searching by query', async () => {
    const requestedUrls = stubSongEndpoint([makeSong('song-1')]);

    await makeClient().searchByQuery('', { title: 'Concubine' });

    expect(songRequests(requestedUrls).map((url) => url.searchParams.get('missing'))).toEqual(['false']);
  });

  it('sends missing=false when searching by title', async () => {
    const requestedUrls = stubSongEndpoint([makeSong('song-1')]);

    await makeClient().searchByTitle('With Paper Wings');

    expect(songRequests(requestedUrls).map((url) => url.searchParams.get('missing'))).toEqual(['false']);
  });

  it('sends missing=false when searching by title and artist', async () => {
    const requestedUrls = stubSongEndpoint([makeSong('song-1')]);

    await makeClient().searchByTitleAndArtist('Concubine', 'Artist');

    expect(songRequests(requestedUrls).map((url) => url.searchParams.get('missing'))).toEqual(['false']);
  });

  it('sends missing=false when fetching all songs by an artist', async () => {
    const requestedUrls = stubSongEndpoint([makeSong('song-1')]);

    await makeClient().getAllSongsByArtist('artist-1');

    expect(songRequests(requestedUrls).map((url) => url.searchParams.get('missing'))).toEqual(['false']);
  });

  it('sends missing=false when fetching a song by title', async () => {
    const requestedUrls = stubSongEndpoint([makeSong('song-1')]);

    await makeClient().getSongByTitle('Concubine');

    expect(songRequests(requestedUrls).map((url) => url.searchParams.get('missing'))).toEqual(['false']);
  });

  it('drops songs flagged as missing from search results', async () => {
    stubSongEndpoint([makeSong('live-song'), makeSong('missing-song', true)]);

    const songs = await makeClient().searchByQuery('', { title: 'Concubine' });

    expect(songs.map((song) => song.id)).toEqual(['live-song']);
  });

  it('returns null from a title lookup when the only result is missing', async () => {
    stubSongEndpoint([makeSong('missing-song', true)]);

    const song = await makeClient().getSongByTitle('Concubine');

    expect(song).toBeNull();
  });

  it('verifies song ids in batches of the configured size', async () => {
    const songIds = Array.from({ length: SONG_ID_VERIFICATION_BATCH_SIZE * 2 + 50 }, (_, index) => `song-${index}`);
    const requestedUrls = stubSongEndpoint([]);

    await makeClient().getAvailableSongIds(songIds);

    expect(songRequests(requestedUrls).map((url) => url.searchParams.getAll('id').length))
      .toEqual([SONG_ID_VERIFICATION_BATCH_SIZE, SONG_ID_VERIFICATION_BATCH_SIZE, 50]);
  });

  it('sends missing=false and a page size covering the batch when verifying song ids', async () => {
    const requestedUrls = stubSongEndpoint([]);

    await makeClient().getAvailableSongIds(['song-a', 'song-b']);

    expect(songRequests(requestedUrls).map((url) => ({
      ids: url.searchParams.getAll('id'),
      missing: url.searchParams.get('missing'),
      end: url.searchParams.get('_end'),
    }))).toEqual([{ ids: ['song-a', 'song-b'], missing: 'false', end: '2' }]);
  });

  it('requests each duplicated song id only once', async () => {
    const requestedUrls = stubSongEndpoint([]);

    await makeClient().getAvailableSongIds(['song-a', 'song-a', 'song-b']);

    expect(songRequests(requestedUrls)[0].searchParams.getAll('id')).toEqual(['song-a', 'song-b']);
  });

  it('returns only the song ids that exist and are not missing', async () => {
    stubSongEndpoint([makeSong('song-live'), makeSong('song-missing', true)]);

    const availableSongIds = await makeClient().getAvailableSongIds(['song-live', 'song-missing', 'song-deleted']);

    expect([...availableSongIds]).toEqual(['song-live']);
  });

  it('rejects when a verification request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('error', { status: 500 }))));

    await expect(makeClient().getAvailableSongIds(['song-a'])).rejects.toThrow('HTTP error: 500');
  });
});
