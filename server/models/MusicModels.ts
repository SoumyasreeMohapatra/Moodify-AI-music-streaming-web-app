import mongoose, {Schema} from 'mongoose';

const TrackSubSchema = new Schema(
  {
    id: {type: String, required: true, maxlength: 160},
    title: {type: String, required: true, maxlength: 200},
    artist: {type: String, required: true, maxlength: 160},
    album: {type: String, default: 'Single', maxlength: 160},
    genre: {type: String, default: 'Music', maxlength: 80},
    language: {type: String, default: 'Global', maxlength: 80},
    duration: {type: Number, default: 180, min: 0, max: 36000},
    artwork: {type: String, default: '', maxlength: 600},
    streamUrl: {type: String, default: '', maxlength: 600},
    rawStreamUrl: {type: String, maxlength: 600},
    youtubeVideoId: {type: String, maxlength: 64},
    source: {type: String, enum: ['youtube', 'audius', 'csv'], default: 'youtube'},
    isFullTrack: {type: Boolean, default: true},
    bitrateLabel: {type: String, default: 'Full Track', maxlength: 80},
    releaseYear: {type: String, maxlength: 16},
  },
  {_id: false}
);

const UserSchema = new Schema(
  {
    userId: {type: String, required: true, unique: true, index: true, maxlength: 80},
    displayName: {type: String, required: true, maxlength: 80},
    email: {type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 160},
    passwordHash: {type: String, required: true},
    salt: {type: String, required: true},
  },
  {timestamps: true}
);

const PlaylistSchema = new Schema(
  {
    playlistId: {type: String, required: true, index: true, maxlength: 120},
    ownerKey: {type: String, required: true, index: true, maxlength: 120},
    name: {type: String, required: true, maxlength: 120},
    description: {type: String, default: '', maxlength: 400},
    coverAccent: {
      type: String,
      enum: ['emerald', 'amber', 'slate', 'rose', 'indigo'],
      default: 'emerald',
    },
    coverImage: {type: String, maxlength: 600},
    tracks: {type: [TrackSubSchema], default: []},
    isFeatured: {type: Boolean, default: false},
    clientCreatedAt: {type: String, maxlength: 64},
    clientUpdatedAt: {type: String, maxlength: 64},
  },
  {timestamps: true}
);
PlaylistSchema.index({ownerKey: 1, playlistId: 1}, {unique: true});

const LikedLibrarySchema = new Schema(
  {
    ownerKey: {type: String, required: true, unique: true, index: true, maxlength: 120},
    tracks: {type: [TrackSubSchema], default: []},
  },
  {timestamps: true}
);

const HistoryEntrySchema = new Schema(
  {
    entryId: {type: String, required: true, index: true, maxlength: 120},
    ownerKey: {type: String, required: true, index: true, maxlength: 120},
    track: {type: TrackSubSchema, required: true},
    playedAt: {type: String, required: true, maxlength: 64},
  },
  {timestamps: true}
);

const CustomPresetSubSchema = new Schema(
  {
    id: {type: String, required: true, maxlength: 64},
    name: {type: String, required: true, maxlength: 32},
    gains: {type: [Number], default: [0, 0, 0, 0, 0]},
    isCustom: {type: Boolean, default: true},
  },
  {_id: false}
);

const StudioPrefsSchema = new Schema(
  {
    ownerKey: {type: String, required: true, unique: true, index: true, maxlength: 120},
    eqEnabled: {type: Boolean, default: true},
    activePresetId: {type: String, default: 'flat', maxlength: 64},
    gains: {type: [Number], default: [0, 0, 0, 0, 0]},
    customPresets: {type: [CustomPresetSubSchema], default: []},
    audioQuality: {type: String, enum: ['lossless', 'high', 'saver'], default: 'lossless'},
    crossfadeEnabled: {type: Boolean, default: false},
    autoPlayRadio: {type: Boolean, default: true},
    sleepTimerMode: {
      type: String,
      enum: ['off', '15', '30', '45', '60', 'track-end'],
      default: 'off',
    },
  },
  {timestamps: true}
);

export const UserModel = mongoose.models.User || mongoose.model('User', UserSchema);
export const PlaylistModel = mongoose.models.Playlist || mongoose.model('Playlist', PlaylistSchema);
export const LikedLibraryModel =
  mongoose.models.LikedLibrary || mongoose.model('LikedLibrary', LikedLibrarySchema);
export const HistoryEntryModel =
  mongoose.models.HistoryEntry || mongoose.model('HistoryEntry', HistoryEntrySchema);
export const StudioPrefsModel =
  mongoose.models.StudioPrefs || mongoose.model('StudioPrefs', StudioPrefsSchema);

// Strict input sanitization helpers against NoSQL operator injection and oversized fields
export function sanitizeOwnerKey(raw: unknown): string {
  if (typeof raw !== 'string') return 'guest-default';
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return cleaned || 'guest-default';
}

export function sanitizeIdString(raw: unknown, maxLen = 120): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
}

export function hasDisallowedOperatorKey(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  if (Array.isArray(val)) return val.some(hasDisallowedOperatorKey);
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (k.startsWith('$') || k.includes('.')) return true;
    if (hasDisallowedOperatorKey(v)) return true;
  }
  return false;
}

export interface CleanTrackPayload {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  language: string;
  duration: number;
  artwork: string;
  streamUrl: string;
  rawStreamUrl?: string;
  youtubeVideoId?: string;
  source: 'youtube' | 'audius' | 'csv';
  isFullTrack: boolean;
  bitrateLabel: string;
  releaseYear?: string;
}

export function sanitizeTrackPayload(raw: unknown): CleanTrackPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 160) : '';
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, 200) : '';
  const artist = typeof r.artist === 'string' ? r.artist.trim().slice(0, 160) : '';
  if (!id || !title) return null;

  const source: 'youtube' | 'audius' | 'csv' =
    r.source === 'audius' || r.source === 'csv' ? r.source : 'youtube';

  return {
    id,
    title,
    artist: artist || 'Artist',
    album: typeof r.album === 'string' ? r.album.slice(0, 160) : 'Single',
    genre: typeof r.genre === 'string' ? r.genre.slice(0, 80) : 'Music',
    language: typeof r.language === 'string' ? r.language.slice(0, 80) : 'Global',
    duration: Math.max(0, Math.min(36000, Math.round(Number(r.duration) || 180))),
    artwork: typeof r.artwork === 'string' ? r.artwork.slice(0, 600) : '',
    streamUrl: typeof r.streamUrl === 'string' ? r.streamUrl.slice(0, 600) : '',
    ...(typeof r.rawStreamUrl === 'string' ? {rawStreamUrl: r.rawStreamUrl.slice(0, 600)} : {}),
    ...(typeof r.youtubeVideoId === 'string'
      ? {youtubeVideoId: r.youtubeVideoId.slice(0, 64)}
      : {}),
    source,
    isFullTrack: Boolean(r.isFullTrack ?? true),
    bitrateLabel:
      typeof r.bitrateLabel === 'string' ? r.bitrateLabel.slice(0, 80) : 'Full Track',
    ...(typeof r.releaseYear === 'string' ? {releaseYear: r.releaseYear.slice(0, 16)} : {}),
  };
}

export interface CleanPlaylistPayload {
  id: string;
  name: string;
  description: string;
  coverAccent: 'emerald' | 'amber' | 'slate' | 'rose' | 'indigo';
  coverImage?: string;
  tracks: CleanTrackPayload[];
  createdAt: string;
  updatedAt: string;
  isFeatured?: boolean;
}

export function sanitizePlaylistPayload(raw: unknown): CleanPlaylistPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = sanitizeIdString(r.id, 120) || `pl-${Date.now().toString(36)}`;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 120) : '';
  if (!name) return null;

  const accent =
    r.coverAccent === 'amber' ||
    r.coverAccent === 'slate' ||
    r.coverAccent === 'rose' ||
    r.coverAccent === 'indigo'
      ? r.coverAccent
      : 'emerald';

  const rawTracks = Array.isArray(r.tracks) ? r.tracks.slice(0, 150) : [];
  const tracks = rawTracks
    .map(sanitizeTrackPayload)
    .filter((t): t is CleanTrackPayload => Boolean(t));

  return {
    id,
    name,
    description: typeof r.description === 'string' ? r.description.slice(0, 400) : '',
    coverAccent: accent,
    ...(typeof r.coverImage === 'string' && r.coverImage.length <= 600
      ? {coverImage: r.coverImage}
      : {}),
    tracks,
    createdAt:
      typeof r.createdAt === 'string' ? r.createdAt.slice(0, 64) : new Date().toISOString(),
    updatedAt:
      typeof r.updatedAt === 'string' ? r.updatedAt.slice(0, 64) : new Date().toISOString(),
    isFeatured: Boolean(r.isFeatured),
  };
}

export interface CleanStudioPrefsPayload {
  eqEnabled: boolean;
  activePresetId: string;
  gains: [number, number, number, number, number];
  customPresets: Array<{
    id: string;
    name: string;
    gains: [number, number, number, number, number];
    isCustom: boolean;
  }>;
  audioQuality: 'lossless' | 'high' | 'saver';
  crossfadeEnabled: boolean;
  autoPlayRadio: boolean;
  sleepTimerMode: 'off' | '15' | '30' | '45' | '60' | 'track-end';
}

export function sanitizeStudioPrefsPayload(raw: unknown): CleanStudioPrefsPayload {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const clampGain = (v: unknown) => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? Math.max(-12, Math.min(12, Math.round(n))) : 0;
  };
  const rawGains = Array.isArray(r.gains) ? r.gains : [0, 0, 0, 0, 0];
  const rawPresets = Array.isArray(r.customPresets) ? r.customPresets.slice(0, 20) : [];

  const audioQuality =
    r.audioQuality === 'high' || r.audioQuality === 'saver' ? r.audioQuality : 'lossless';

  const sleepTimerMode =
    r.sleepTimerMode === '15' ||
    r.sleepTimerMode === '30' ||
    r.sleepTimerMode === '45' ||
    r.sleepTimerMode === '60' ||
    r.sleepTimerMode === 'track-end'
      ? r.sleepTimerMode
      : 'off';

  return {
    eqEnabled: r.eqEnabled !== undefined ? Boolean(r.eqEnabled) : true,
    activePresetId:
      typeof r.activePresetId === 'string' && r.activePresetId.trim()
        ? r.activePresetId.trim().slice(0, 64)
        : 'flat',
    gains: [
      clampGain(rawGains[0]),
      clampGain(rawGains[1]),
      clampGain(rawGains[2]),
      clampGain(rawGains[3]),
      clampGain(rawGains[4]),
    ],
    customPresets: rawPresets
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object' && !Array.isArray(p)))
      .map((p) => {
        const pg = Array.isArray(p.gains) ? p.gains : [0, 0, 0, 0, 0];
        return {
          id: sanitizeIdString(p.id, 64) || `custom-${Date.now().toString(36)}`,
          name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 32) : 'Custom EQ',
          gains: [
            clampGain(pg[0]),
            clampGain(pg[1]),
            clampGain(pg[2]),
            clampGain(pg[3]),
            clampGain(pg[4]),
          ],
          isCustom: true,
        };
      }),
    audioQuality,
    crossfadeEnabled: Boolean(r.crossfadeEnabled),
    autoPlayRadio: r.autoPlayRadio !== undefined ? Boolean(r.autoPlayRadio) : true,
    sleepTimerMode,
  };
}
