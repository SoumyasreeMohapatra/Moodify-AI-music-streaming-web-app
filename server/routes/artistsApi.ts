import express, {type Request, type Response} from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {ServerTrack} from '../../server.ts';

import {
  resolveArtistItunesDiscography,
  searchItunesArtists,
} from '../services/itunesCatalog.ts';

export const ARTIST_CATEGORIES = [
  'All',
  'Global Pop',
  'Bollywood & Hindi',
  'K-Pop & Korean',
  'Hip-Hop & R&B',
  'Electronic & Club',
  'Indie & Acoustic',
  'Latin & Afrobeats',
  'Rock & Alternative',
] as const;

export type ArtistCategoryName = (typeof ARTIST_CATEGORIES)[number];

export interface ArtistDirectoryEntry {
  slug: string;
  name: string;
  category: Exclude<ArtistCategoryName, 'All'>;
  genre: string;
  language: string;
  trackCount: number;
  artwork: string;
  accent: 'emerald' | 'amber' | 'slate' | 'rose' | 'indigo';
  bio: string;
  featured: boolean;
  itunesArtistId?: string;
}

interface CuratedArtistSeed {
  name: string;
  category: Exclude<ArtistCategoryName, 'All'>;
  genre: string;
  language: string;
  accent: 'emerald' | 'amber' | 'slate' | 'rose' | 'indigo';
  bio: string;
}

const CURATED_ARTISTS: CuratedArtistSeed[] = [
  // Global Pop
  {
    name: 'The Weeknd',
    category: 'Global Pop',
    genre: 'Synth-Pop / R&B',
    language: 'English',
    accent: 'rose',
    bio: 'Nocturnal synth-pop anthems, cinema-grade hooks, and chart-topping studio production.',
  },
  {
    name: 'Dua Lipa',
    category: 'Global Pop',
    genre: 'Disco-Pop',
    language: 'English',
    accent: 'indigo',
    bio: 'Nu-disco grooves, bassline precision, and high-energy dance-pop classics.',
  },
  {
    name: 'Billie Eilish',
    category: 'Global Pop',
    genre: 'Alt-Pop',
    language: 'English',
    accent: 'emerald',
    bio: 'Intimate vocal layering, minimalist sub-bass, and atmospheric dark pop.',
  },
  {
    name: 'Taylor Swift',
    category: 'Global Pop',
    genre: 'Pop / Folk',
    language: 'English',
    accent: 'amber',
    bio: 'Story-driven songwriting spanning acoustic storytelling to stadium synth-pop.',
  },
  {
    name: 'Ed Sheeran',
    category: 'Global Pop',
    genre: 'Acoustic Pop',
    language: 'English',
    accent: 'amber',
    bio: 'Loop-pedal acoustic grooves and warm melodic pop ballads.',
  },
  // Bollywood & Hindi
  {
    name: 'Arijit Singh',
    category: 'Bollywood & Hindi',
    genre: 'Bollywood / Soul',
    language: 'Hindi',
    accent: 'emerald',
    bio: 'Iconic modern Hindi playback voice known for soulful melodies and acoustic depth.',
  },
  {
    name: 'A.R. Rahman',
    category: 'Bollywood & Hindi',
    genre: 'Film Score / Fusion',
    language: 'Hindi / Tamil',
    accent: 'indigo',
    bio: 'Pioneering orchestral, Sufi, and electronic fusion soundscapes across Indian cinema.',
  },
  {
    name: 'Shreya Ghoshal',
    category: 'Bollywood & Hindi',
    genre: 'Bollywood / Classical',
    language: 'Hindi',
    accent: 'rose',
    bio: 'Classical precision and expressive contemporary Bollywood vocals.',
  },
  {
    name: 'Diljit Dosanjh',
    category: 'Bollywood & Hindi',
    genre: 'Punjabi Pop',
    language: 'Punjabi / Hindi',
    accent: 'amber',
    bio: 'Global Punjabi bhangra-pop crossover hits and bass-forward grooves.',
  },
  {
    name: 'Pritam',
    category: 'Bollywood & Hindi',
    genre: 'Bollywood',
    language: 'Hindi',
    accent: 'slate',
    bio: 'Celebrated composer of upbeat modern Hindi anthems and road-trip classics.',
  },
  // K-Pop & Korean
  {
    name: 'BTS',
    category: 'K-Pop & Korean',
    genre: 'K-Pop / Hip-Hop',
    language: 'Korean',
    accent: 'indigo',
    bio: 'Genre-spanning Korean pop, rap, and choreography-driven stadium productions.',
  },
  {
    name: 'NewJeans',
    category: 'K-Pop & Korean',
    genre: 'K-Pop / UK Garage',
    language: 'Korean',
    accent: 'emerald',
    bio: 'Breezy 2-step, Y2K R&B harmonies, and effortless nostalgic hooks.',
  },
  {
    name: 'BLACKPINK',
    category: 'K-Pop & Korean',
    genre: 'K-Pop / Dance',
    language: 'Korean',
    accent: 'rose',
    bio: 'High-impact bass drops, sharp rap verses, and global arena pop.',
  },
  {
    name: 'IU',
    category: 'K-Pop & Korean',
    genre: 'K-Ballad / Indie Pop',
    language: 'Korean',
    accent: 'amber',
    bio: 'Warm Korean acoustic storytelling, jazz-tinged pop, and expressive vocals.',
  },
  // Hip-Hop & R&B
  {
    name: 'Kendrick Lamar',
    category: 'Hip-Hop & R&B',
    genre: 'Hip-Hop',
    language: 'English',
    accent: 'slate',
    bio: 'Pulitzer-honored lyricism paired with jazz-inflected beats and sharp West Coast bounce.',
  },
  {
    name: 'SZA',
    category: 'Hip-Hop & R&B',
    genre: 'Alt-R&B',
    language: 'English',
    accent: 'emerald',
    bio: 'Velvet neo-soul vocals over dreamy analog chords and crisp 808 percussion.',
  },
  {
    name: 'Drake',
    category: 'Hip-Hop & R&B',
    genre: 'Hip-Hop / R&B',
    language: 'English',
    accent: 'indigo',
    bio: 'Late-night Toronto R&B melodies blended with crisp trap and boom-bap production.',
  },
  {
    name: 'Frank Ocean',
    category: 'Hip-Hop & R&B',
    genre: 'Neo-Soul / R&B',
    language: 'English',
    accent: 'amber',
    bio: 'Avant-garde R&B arrangements with lush chords and deeply personal storytelling.',
  },
  // Electronic & Club
  {
    name: 'Fred again..',
    category: 'Electronic & Club',
    genre: 'House / UK Garage',
    language: 'English',
    accent: 'emerald',
    bio: 'Euphoric live-sampled house rhythms and emotional late-night club textures.',
  },
  {
    name: 'Daft Punk',
    category: 'Electronic & Club',
    genre: 'French House / Synth',
    language: 'English / French',
    accent: 'amber',
    bio: 'Legendary vocoder hooks, analog drum machines, and timeless filter house.',
  },
  {
    name: 'ODESZA',
    category: 'Electronic & Club',
    genre: 'Electronic / Chillwave',
    language: 'English',
    accent: 'indigo',
    bio: 'Widescreen brass-driven electronic builds and euphoric synth atmospheres.',
  },
  {
    name: 'Kaytranada',
    category: 'Electronic & Club',
    genre: 'Electronic / Funk',
    language: 'English',
    accent: 'rose',
    bio: 'Syncopated basslines, jazzy chords, and unmistakable dancefloor bounce.',
  },
  // Indie & Acoustic
  {
    name: 'Tame Impala',
    category: 'Indie & Acoustic',
    genre: 'Psychedelic Indie',
    language: 'English',
    accent: 'rose',
    bio: 'Swirling phasers, punchy analog drums, and dreamy psychedelic synth grooves.',
  },
  {
    name: 'Arctic Monkeys',
    category: 'Indie & Acoustic',
    genre: 'Indie Rock',
    language: 'English',
    accent: 'slate',
    bio: 'Sharp guitar riffs, midnight lounge grooves, and razor-sharp British lyricism.',
  },
  {
    name: 'Cigarettes After Sex',
    category: 'Indie & Acoustic',
    genre: 'Dream Pop',
    language: 'English',
    accent: 'slate',
    bio: 'Slow-burn ambient dream pop drenched in reverb and warm bass.',
  },
  {
    name: 'Prateek Kuhad',
    category: 'Indie & Acoustic',
    genre: 'Indie Folk',
    language: 'Hindi / English',
    accent: 'amber',
    bio: 'Bilingual acoustic guitar songwriting with soft, intimate vocal delivery.',
  },
  // Latin & Afrobeats
  {
    name: 'Bad Bunny',
    category: 'Latin & Afrobeats',
    genre: 'Reggaeton / Latin Trap',
    language: 'Spanish',
    accent: 'amber',
    bio: 'Puerto Rican urbano pioneer blending reggaeton, dembow, and nostalgic Latin rhythms.',
  },
  {
    name: 'Burna Boy',
    category: 'Latin & Afrobeats',
    genre: 'Afrofusion',
    language: 'Afrobeats / English',
    accent: 'emerald',
    bio: 'Warm horn arrangements, Afrobeats percussion, and infectious global melodies.',
  },
  {
    name: 'Karol G',
    category: 'Latin & Afrobeats',
    genre: 'Latin Pop / Reggaeton',
    language: 'Spanish',
    accent: 'rose',
    bio: 'Sun-drenched Latin pop hooks and classic Colombian reggaeton energy.',
  },
  {
    name: 'Wizkid',
    category: 'Latin & Afrobeats',
    genre: 'Afrobeats',
    language: 'Afrobeats / English',
    accent: 'indigo',
    bio: 'Smooth Lagos Afrobeats grooves built for effortless late-night listening.',
  },
  // Rock & Alternative
  {
    name: 'Linkin Park',
    category: 'Rock & Alternative',
    genre: 'Alt-Rock / Electronic',
    language: 'English',
    accent: 'slate',
    bio: 'High-impact alt-rock guitars layered with atmospheric synths and driving percussion.',
  },
  {
    name: 'Coldplay',
    category: 'Rock & Alternative',
    genre: 'Arena Rock / Pop',
    language: 'English',
    accent: 'indigo',
    bio: 'Chime-heavy guitars, piano ballads, and uplifting stadium choruses.',
  },
  {
    name: 'Radiohead',
    category: 'Rock & Alternative',
    genre: 'Art Rock',
    language: 'English',
    accent: 'emerald',
    bio: 'Boundary-pushing guitar textures, modular electronics, and haunting arrangements.',
  },
  {
    name: 'Queen',
    category: 'Rock & Alternative',
    genre: 'Classic Rock',
    language: 'English',
    accent: 'amber',
    bio: 'Operatic multi-track harmonies and timeless arena rock anthems.',
  },
];

const ARTIST_ART_CACHE_FILE = path.join(os.tmpdir(), 'musicfy-artist-art.json');
let artistArtCache: Record<string, {artwork: string; updatedAt: number}> = {};
try {
  if (fs.existsSync(ARTIST_ART_CACHE_FILE)) {
    artistArtCache = JSON.parse(fs.readFileSync(ARTIST_ART_CACHE_FILE, 'utf-8'));
  }
} catch {
  artistArtCache = {};
}

function saveArtistArtCache() {
  try {
    fs.writeFileSync(ARTIST_ART_CACHE_FILE, JSON.stringify(artistArtCache), 'utf-8');
  } catch {
    // ignore disk errors
  }
}

async function fetchDeezerArtistPicture(artistName: string): Promise<string> {
  const key = artistName.toLowerCase().trim();
  const cached = artistArtCache[key];
  if (cached && Date.now() - cached.updatedAt < 7 * 24 * 60 * 60 * 1000) {
    return cached.artwork;
  }
  try {
    const res = await fetch(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(artistName)}&limit=1`,
      {signal: AbortSignal.timeout(2200)}
    );
    if (res.ok) {
      const data = (await res.json()) as {
        data?: Array<{picture_medium?: string; picture_big?: string; picture?: string}>;
      };
      const pic =
        data.data?.[0]?.picture_big ||
        data.data?.[0]?.picture_medium ||
        data.data?.[0]?.picture ||
        '';
      if (pic) {
        artistArtCache[key] = {artwork: pic, updatedAt: Date.now()};
        saveArtistArtCache();
        return pic;
      }
    }
  } catch {
    // fallback gracefully
  }
  return '';
}

function slugifyArtist(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F\uAC00-\uD7AF]+/g, '-')
    .replace(/^-|-$/g, '');
}

function mapCsvGenreToCategory(genre: string): Exclude<ArtistCategoryName, 'All'> {
  const g = genre.toLowerCase();
  if (g.includes('hip') || g.includes('rap') || g.includes('r&b') || g.includes('soul')) {
    return 'Hip-Hop & R&B';
  }
  if (g.includes('electronic') || g.includes('house') || g.includes('techno') || g.includes('ambient')) {
    return 'Electronic & Club';
  }
  if (g.includes('latin') || g.includes('reggae') || g.includes('afro')) {
    return 'Latin & Afrobeats';
  }
  if (g.includes('rock') || g.includes('metal') || g.includes('punk')) {
    return 'Rock & Alternative';
  }
  if (g.includes('indie') || g.includes('folk') || g.includes('acoustic') || g.includes('jazz')) {
    return 'Indie & Acoustic';
  }
  return 'Global Pop';
}

const ACCENTS: Array<ArtistDirectoryEntry['accent']> = ['emerald', 'amber', 'indigo', 'rose', 'slate'];

export interface ArtistsApiDeps {
  getCsvCatalog: () => Array<{
    id: string;
    title: string;
    artist: string;
    tags: string;
    genre: string;
    year: string;
    duration: number;
  }>;
  searchCsvByArtist: (artistName: string, limit?: number) => ServerTrack[];
  fetchAudiusTracks: (query: string, genre: string, limit?: number) => Promise<ServerTrack[]>;
  deduplicateTracks: (tracks: ServerTrack[]) => ServerTrack[];
}

export function registerArtistRoutes(app: express.Express, deps: ArtistsApiDeps) {
  let cachedCsvTopArtists: ArtistDirectoryEntry[] | null = null;
  let csvCountsByLower = new Map<string, number>();

  function ensureCsvArtistIndex() {
    if (cachedCsvTopArtists) return;
    const catalog = deps.getCsvCatalog();
    const map = new Map<string, {name: string; count: number; genres: Map<string, number>}>();
    csvCountsByLower = new Map();

    for (const item of catalog) {
      const cleanName = item.artist.trim();
      if (!cleanName) continue;
      const lower = cleanName.toLowerCase();
      csvCountsByLower.set(lower, (csvCountsByLower.get(lower) || 0) + 1);
      const existing = map.get(lower);
      if (existing) {
        existing.count += 1;
        existing.genres.set(item.genre, (existing.genres.get(item.genre) || 0) + 1);
      } else {
        const gm = new Map<string, number>();
        gm.set(item.genre, 1);
        map.set(lower, {name: cleanName, count: 1, genres: gm});
      }
    }

    const curatedSet = new Set(CURATED_ARTISTS.map((a) => a.name.toLowerCase()));
    const sorted = Array.from(map.values())
      .filter((a) => !curatedSet.has(a.name.toLowerCase()) && a.count >= 6)
      .sort((a, b) => b.count - a.count)
      .slice(0, 60);

    cachedCsvTopArtists = sorted.map((item, idx) => {
      const topGenre =
        Array.from(item.genres.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Music';
      const category = mapCsvGenreToCategory(topGenre);
      return {
        slug: slugifyArtist(item.name),
        name: item.name,
        category,
        genre: topGenre,
        language: 'English / Global',
        trackCount: item.count,
        artwork: artistArtCache[item.name.toLowerCase()]?.artwork || '',
        accent: ACCENTS[idx % ACCENTS.length],
        bio: `${item.count} catalog releases in ${topGenre} ready for instant full-track streaming.`,
        featured: false,
      };
    });
  }

  // GET /api/music/artists?category=...&q=...
  app.get('/api/music/artists', async (req: Request, res: Response) => {
    try {
      ensureCsvArtistIndex();
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : 'All';
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

      const curatedEntries: ArtistDirectoryEntry[] = CURATED_ARTISTS.map((seed) => {
        const csvCount = csvCountsByLower.get(seed.name.toLowerCase()) || 0;
        return {
          slug: slugifyArtist(seed.name),
          name: seed.name,
          category: seed.category,
          genre: seed.genre,
          language: seed.language,
          trackCount: Math.max(12, csvCount + 12),
          artwork: artistArtCache[seed.name.toLowerCase()]?.artwork || '',
          accent: seed.accent,
          bio: seed.bio,
          featured: true,
        };
      });

      let allArtists = [...curatedEntries, ...(cachedCsvTopArtists || [])];

      // When user searches an artist name, also query Apple iTunes musicArtist API
      if (q) {
        const existingNames = new Set(allArtists.map((a) => a.name.toLowerCase()));
        const itunesArtists = await searchItunesArtists(q, 10);
        const itunesEntries: ArtistDirectoryEntry[] = itunesArtists
          .filter((ia) => !existingNames.has(ia.artistName.toLowerCase()))
          .map((ia, idx) => {
            existingNames.add(ia.artistName.toLowerCase());
            return {
              slug: slugifyArtist(ia.artistName),
              name: ia.artistName,
              category: mapCsvGenreToCategory(ia.primaryGenreName),
              genre: ia.primaryGenreName,
              language: 'Global',
              trackCount: 15,
              artwork: artistArtCache[ia.artistName.toLowerCase()]?.artwork || '',
              accent: ACCENTS[idx % ACCENTS.length],
              bio: `${ia.primaryGenreName} artist discography and top songs.`,
              featured: false,
              itunesArtistId: ia.artistId,
            };
          });
        allArtists = [...allArtists, ...itunesEntries];

        const catalog = deps.getCsvCatalog();
        const extraMap = new Map<string, {name: string; genre: string; count: number}>();
        for (const item of catalog) {
          const lower = item.artist.toLowerCase();
          if (existingNames.has(lower) || !lower.includes(q)) continue;
          const prev = extraMap.get(lower);
          if (prev) {
            prev.count += 1;
          } else {
            extraMap.set(lower, {name: item.artist, genre: item.genre, count: 1});
          }
          if (extraMap.size >= 12) break;
        }
        const extras: ArtistDirectoryEntry[] = Array.from(extraMap.values()).map((ex, idx) => ({
          slug: slugifyArtist(ex.name),
          name: ex.name,
          category: mapCsvGenreToCategory(ex.genre),
          genre: ex.genre,
          language: 'Global',
          trackCount: ex.count,
          artwork: artistArtCache[ex.name.toLowerCase()]?.artwork || '',
          accent: ACCENTS[idx % ACCENTS.length],
          bio: `${ex.count} catalog releases available.`,
          featured: false,
        }));
        allArtists = [...allArtists, ...extras];
      }

      const filtered = allArtists.filter((artist) => {
        if (category && category !== 'All' && artist.category !== category) {
          return false;
        }
        if (q) {
          const hay = `${artist.name} ${artist.genre} ${artist.language} ${artist.category}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const visibleSlice = filtered.slice(0, 36);

      // Enrich missing artist portraits for top 16 visible entries concurrently (fast timeout)
      const missingIndices = visibleSlice
        .map((a, idx) => ({a, idx}))
        .filter(({a}) => !a.artwork)
        .slice(0, 16);

      if (missingIndices.length > 0) {
        await Promise.all(
          missingIndices.map(async ({a, idx}) => {
            const pic = await fetchDeezerArtistPicture(a.name);
            if (pic) {
              visibleSlice[idx] = {...a, artwork: pic};
            }
          })
        );
      }

      res.json({
        categories: ARTIST_CATEGORIES,
        artists: visibleSlice,
        totalCount: filtered.length,
      });
    } catch (err) {
      console.error('Artists directory error:', err);
      res.status(500).json({categories: ARTIST_CATEGORIES, artists: [], totalCount: 0});
    }
  });

  // GET /api/music/artists/tracks?artist=...&artistId=...&language=...&genre=...
  app.get('/api/music/artists/tracks', async (req: Request, res: Response) => {
    try {
      const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
      const artistId = typeof req.query.artistId === 'string' ? req.query.artistId.trim() : undefined;
      const language = typeof req.query.language === 'string' ? req.query.language.trim() : 'All';
      const genre = typeof req.query.genre === 'string' ? req.query.genre.trim() : 'All';

      if (!artist) {
        res.status(400).json({error: 'artist parameter is required', tracks: []});
        return;
      }

      const cleanLang = language.split('/')[0]?.trim() || 'All';
      const cleanGenre = genre.split('/')[0]?.trim() || 'All';

      const [itunesDiscog, audiusTracks, portrait] = await Promise.all([
        resolveArtistItunesDiscography(artist, {
          artistId,
          language: cleanLang,
          limit: 15,
        }),
        deps.fetchAudiusTracks(artist, cleanGenre, 6),
        fetchDeezerArtistPicture(artist),
      ]);

      const csvTracks = deps.searchCsvByArtist(artist, 10);
      const tracks = deps.deduplicateTracks([...itunesDiscog.tracks, ...audiusTracks, ...csvTracks]);

      res.json({
        artist,
        itunesArtistId: itunesDiscog.itunesArtistId,
        artwork: portrait || itunesDiscog.artwork || tracks.find((t) => t.artwork)?.artwork || '',
        tracks,
      });
    } catch (err) {
      console.error('Artist tracks error:', err);
      res.status(500).json({artist: '', artwork: '', tracks: []});
    }
  });
}
