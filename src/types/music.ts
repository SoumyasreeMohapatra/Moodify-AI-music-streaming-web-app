export type CatalogSource = 'all' | 'itunes' | 'youtube' | 'audius' | 'csv';

export type RepeatMode = 'off' | 'all' | 'one';

export type AudioQuality = 'lossless' | 'high' | 'saver';

export type AppView =
  | 'home'
  | 'artists'
  | 'explore'
  | 'jam'
  | 'library'
  | 'offline'
  | 'playlist'
  | 'shared';

export interface ArtistProfile {
  slug: string;
  name: string;
  category: string;
  genre: string;
  language: string;
  trackCount: number;
  artwork: string;
  accent: 'emerald' | 'amber' | 'slate' | 'rose' | 'indigo';
  bio: string;
  featured?: boolean;
  itunesArtistId?: string;
}

export interface MernUser {
  userId: string;
  displayName: string;
  email: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  language: string;
  duration: number;
  durationMs?: number;
  artwork: string;
  streamUrl: string;
  rawStreamUrl?: string;
  previewUrl?: string;
  youtubeVideoId?: string;
  itunesArtistId?: string;
  source: 'itunes' | 'youtube' | 'audius' | 'csv';
  isFullTrack: boolean;
  bitrateLabel: string;
  releaseYear?: string;
  linerNote?: string;
  energy?: number;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  coverImage?: string;
  coverAccent: 'emerald' | 'amber' | 'slate' | 'rose' | 'indigo';
  tracks: Track[];
  createdAt: string;
  updatedAt: string;
  isFeatured?: boolean;
}

export interface OfflineTrackRecord {
  id: string;
  track: Track;
  audioBlob: Blob;
  artworkBlob?: Blob;
  sizeBytes: number;
  savedAt: string;
}

export interface EQBand {
  frequency: number;
  label: string;
  shortName?: string;
  gain: number;
}

export interface EQPreset {
  id: string;
  name: string;
  gains: [number, number, number, number, number];
  isCustom?: boolean;
}

export interface StudioPreferences {
  eqEnabled: boolean;
  activePresetId: string;
  gains: [number, number, number, number, number];
  customPresets: EQPreset[];
  audioQuality: AudioQuality;
  crossfadeEnabled: boolean;
  autoPlayRadio: boolean;
  sleepTimerMode: SleepTimerMode;
}

export interface SharePayload {
  id: string;
  type: 'playlist' | 'track';
  title: string;
  description: string;
  creator: string;
  coverStyle: string;
  coverImage?: string;
  tracks: Track[];
  createdAt: string;
}

export interface JamParticipant {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  joinedAt: number;
}

export interface JamQueueItem {
  queueId: string;
  track: Track;
  addedBy: string;
  addedById: string;
  addedAt: number;
  upvoterIds?: string[];
}

export interface JamChatMessage {
  messageId: string;
  userId: string;
  userName: string;
  userColor: string;
  text: string;
  kind: 'chat' | 'reaction';
  createdAt: number;
}

export interface JamRoomState {
  code: string;
  name: string;
  hostId: string;
  hostName: string;
  isPublic: boolean;
  guestsCanControl: boolean;
  queue: JamQueueItem[];
  currentIndex: number;
  isPlaying: boolean;
  positionSec: number;
  updatedAt: number;
  participants: JamParticipant[];
  messages: JamChatMessage[];
  createdAt: number;
}

export interface JamRoomSummary {
  code: string;
  name: string;
  hostName: string;
  participantCount: number;
  currentTrack: Track | null;
  isPlaying: boolean;
  guestsCanControl: boolean;
  updatedAt: number;
}

export interface LyricLine {
  timeSec: number;
  text: string;
}

export interface LyricsData {
  trackId?: string;
  title: string;
  artist: string;
  syncedLines: LyricLine[];
  plainLyrics: string;
  source: 'lrclib' | 'none';
}

export interface HistoryEntry {
  id: string;
  track: Track;
  playedAt: string;
}

export type SleepTimerMode = 'off' | '15' | '30' | '45' | '60' | 'track-end';
