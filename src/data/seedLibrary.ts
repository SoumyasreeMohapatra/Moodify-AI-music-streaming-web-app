import type {EQBand, EQPreset, Playlist} from '../types/music';

export const HERO_STUDIO_IMAGE = '/src/assets/images/hero_studio_listening_1796490910498.jpg';
export const HERO_POSTER_IMAGE = '/assets/aistudio/01cf3d20-5671-4abb-a15f-6eb3e19ec61e_5892f314.webp';

export const ARTIST_CATEGORY_TABS = [
  'Global Pop',
  'Bollywood & Hindi',
  'K-Pop & Korean',
  'Hip-Hop & R&B',
  'Electronic & Club',
  'Indie & Acoustic',
  'Latin & Afrobeats',
  'Rock & Alternative',
] as const;

export const COVER_IMAGES = {
  midnightDrive: '/src/assets/images/cover_midnight_drive_1796490909404.jpg',
  acousticSessions: '/src/assets/images/cover_acoustic_sessions_1796490909234.jpg',
  globalRhythms: '/src/assets/images/cover_global_rhythms_1796490909921.jpg',
  electronicPulse: '/src/assets/images/cover_electronic_pulse_1796490910483.jpg',
} as const;

export const GLOBAL_LANGUAGES = [
  'All',
  'English',
  'Hindi',
  'Korean',
  'Spanish',
  'Japanese',
  'Arabic',
  'French',
  'Punjabi',
  'Tamil',
  'Portuguese',
  'Afrobeats',
  'Turkish',
  'German',
] as const;

export const GLOBAL_GENRES = [
  'All',
  'Pop',
  'Hip-Hop',
  'R&B',
  'Electronic',
  'Rock',
  'Lo-Fi',
  'Jazz',
  'Classical',
  'Latin',
  'Indie',
  'Bollywood',
  'K-Pop',
  'Afrobeats',
  'Ambient',
] as const;

export const DEFAULT_EQ_BANDS: EQBand[] = [
  {frequency: 60, label: '60 Hz', shortName: 'Sub-Bass', gain: 0},
  {frequency: 230, label: '230 Hz', shortName: 'Bass', gain: 0},
  {frequency: 910, label: '910 Hz', shortName: 'Midrange', gain: 0},
  {frequency: 3600, label: '3.6 kHz', shortName: 'Presence', gain: 0},
  {frequency: 14000, label: '14 kHz', shortName: 'Brilliance', gain: 0},
];

export const EQ_PRESETS: EQPreset[] = [
  {id: 'flat', name: 'Flat Reference', gains: [0, 0, 0, 0, 0]},
  {id: 'bass', name: 'Deep Bass', gains: [6, 4, 0, 1, 2]},
  {id: 'vocal', name: 'Studio Vocal', gains: [-2, -1, 4, 5, 2]},
  {id: 'acoustic', name: 'Acoustic Warmth', gains: [3, 2, 1, 3, 2]},
  {id: 'electronic', name: 'Electronic Club', gains: [5, 2, -1, 3, 5]},
  {id: 'latenight', name: 'Late Night', gains: [2, 1, 0, -2, -3]},
];

export const PLAYLIST_ACCENTS: Array<{
  id: Playlist['coverAccent'];
  label: string;
  gradient: string;
}> = [
  {id: 'emerald', label: 'Emerald', gradient: 'from-emerald-950 via-zinc-900 to-zinc-950'},
  {id: 'amber', label: 'Amber', gradient: 'from-amber-950 via-zinc-900 to-zinc-950'},
  {id: 'slate', label: 'Obsidian', gradient: 'from-slate-800 via-zinc-900 to-zinc-950'},
  {id: 'rose', label: 'Crimson', gradient: 'from-rose-950 via-zinc-900 to-zinc-950'},
  {id: 'indigo', label: 'Cobalt', gradient: 'from-indigo-950 via-zinc-900 to-zinc-950'},
];

export const INITIAL_PLAYLISTS: Playlist[] = [
  {
    id: 'pl-midnight-drive',
    name: 'Midnight Drive',
    description: 'Nocturnal synth, moody R&B, and late-night electronics across borders.',
    coverImage: COVER_IMAGES.midnightDrive,
    coverAccent: 'emerald',
    tracks: [],
    createdAt: '2026-01-15T10:00:00.000Z',
    updatedAt: '2026-01-15T10:00:00.000Z',
    isFeatured: true,
  },
  {
    id: 'pl-acoustic-sessions',
    name: 'Acoustic Sessions',
    description: 'Unplugged guitars, intimate vocals, and warm studio recordings.',
    coverImage: COVER_IMAGES.acousticSessions,
    coverAccent: 'amber',
    tracks: [],
    createdAt: '2026-01-16T10:00:00.000Z',
    updatedAt: '2026-01-16T10:00:00.000Z',
    isFeatured: true,
  },
  {
    id: 'pl-global-rhythms',
    name: 'Global Rhythms',
    description: 'Hindi, Korean, Spanish, Afrobeats, Japanese, and French essentials.',
    coverImage: COVER_IMAGES.globalRhythms,
    coverAccent: 'rose',
    tracks: [],
    createdAt: '2026-01-17T10:00:00.000Z',
    updatedAt: '2026-01-17T10:00:00.000Z',
    isFeatured: true,
  },
  {
    id: 'pl-electronic-pulse',
    name: 'Electronic Pulse',
    description: 'Modular textures, melodic techno, and full-length independent club cuts.',
    coverImage: COVER_IMAGES.electronicPulse,
    coverAccent: 'indigo',
    tracks: [],
    createdAt: '2026-01-18T10:00:00.000Z',
    updatedAt: '2026-01-18T10:00:00.000Z',
    isFeatured: true,
  },
];

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
