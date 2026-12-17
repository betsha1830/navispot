import { SpotifyTrack } from './spotify';
import { NavidromeSong } from './navidrome';

export type MatchStrategy = 'isrc' | 'fuzzy' | 'strict' | 'none';
export type MatchStatus = 'matched' | 'ambiguous' | 'unmatched';

export interface TrackMatch {
  spotifyTrack: SpotifyTrack;
  navidromeSong?: NavidromeSong;
  matchScore: number;
  matchStrategy: MatchStrategy;
  status: MatchStatus;
  candidates?: NavidromeSong[];
  trackKey: string;
  entryKey?: string;
  /**
   * Set when matching could not complete for this track (for example, a
   * Navidrome search failed). Distinguishes a failed match from a confirmed
   * no-match, so the track is neither removed from playlists nor cached.
   */
  matchError?: string;
}
