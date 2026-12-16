import { describe, it, expect } from 'vitest';
import { isPlaylistStillUpToDate } from '@/lib/export/track-export-cache';

describe('isPlaylistStillUpToDate', () => {
  it('keeps an unchanged playlist up to date when no cached songs are stale', () => {
    expect(isPlaylistStillUpToDate(true, 0)).toBe(true);
  });

  it('marks an unchanged playlist as needing an update when cached songs are stale', () => {
    expect(isPlaylistStillUpToDate(true, 2)).toBe(false);
  });

  it('keeps a changed playlist as needing an update when no cached songs are stale', () => {
    expect(isPlaylistStillUpToDate(false, 0)).toBe(false);
  });
});
