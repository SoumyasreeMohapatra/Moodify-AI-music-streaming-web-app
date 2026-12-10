import express, {type Request, type Response} from 'express';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import {Readable} from 'stream';
import {createServer as createViteServer} from 'vite';
import viteConfig from './vite.config.ts';
import {setupJamServer} from './jamServer.ts';
import {connectMernDatabase, getMernEngineMode} from './server/db/connect.ts';
import {createMernRouter} from './server/routes/mernApi.ts';
import {registerArtistRoutes} from './server/routes/artistsApi.ts';
import {registerVibeDjRoutes} from './server/routes/vibeDjApi.ts';
import {searchItunesTracks} from './server/services/itunesCatalog.ts';
import 'dotenv/config';

export interface ServerTrack {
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
  releaseYear: string;
}

interface CsvEntry {
  id: string;
  title: string;
  artist: string;
  tags: string;
  genre: string;
  year: string;
  duration: number;
  searchKey: string;
}

interface ShareRecord {
  id: string;
  type: 'playlist' | 'track';
  title: string;
  description: string;
  creator: string;
  coverStyle: string;
  coverImage?: string;
  tracks: ServerTrack[];
  createdAt: string;
}

interface YtResolution {
  youtubeVideoId: string;
  duration: number;
  artwork: string;
  updatedAt: number;
}

interface YtSearchCacheEntry {
  tracks: ServerTrack[];
  updatedAt: number;
}

interface YtCacheFile {
  resolutions: Record<string, YtResolution>;
  searches: Record<string, YtSearchCacheEntry>;
}

const PORT = Number(process.env.PORT) || 3000;
const SHARES_FILE = path.join(os.tmpdir(), 'musicfy-shares.json');
const YT_CACHE_FILE = path.join(os.tmpdir(), 'musicfy-yt-cache.json');
const CSV_FILE_PATH = path.resolve(process.cwd(), 'public/assets/aistudio/Music_Info_d930430f.csv');

function loadJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
    }
  } catch {
    // ignore corrupt cache
  }
  return fallback;
}

function saveJsonFile(filePath: string, data: unknown) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data), 'utf-8');
  } catch {
    // ignore disk write error
  }
}

const sharesStore: Record<string, ShareRecord> = loadJsonFile(SHARES_FILE, {});
const ytCache: YtCacheFile = loadJsonFile(YT_CACHE_FILE, {resolutions: {}, searches: {}});

// Parse CSV line handling quoted values
function parseCsvLine(line: string): string[] {
  const cols: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cols.push(current);
  return cols;
}

function inferGenreFromTags(rawGenre: string, tags: string): string {
  const g = rawGenre.trim();
  if (g) return g;
  const lower = tags.toLowerCase();
  if (lower.includes('hip_hop') || lower.includes('rap')) return 'Hip-Hop';
  if (lower.includes('electronic') || lower.includes('house') || lower.includes('techno')) return 'Electronic';
  if (lower.includes('rnb') || lower.includes('soul')) return 'R&B';
  if (lower.includes('jazz')) return 'Jazz';
  if (lower.includes('classical')) return 'Classical';
  if (lower.includes('metal')) return 'Metal';
  if (lower.includes('indie')) return 'Indie';
  if (lower.includes('pop')) return 'Pop';
  if (lower.includes('rock')) return 'Rock';
  if (lower.includes('folk') || lower.includes('acoustic')) return 'Folk';
  return 'Music';
}

function normalizeSongKey(title: string, artist: string): string {
  const cleanT = title
    .toLowerCase()
    .replace(/\(official[^)]*\)|\[official[^\]]*\]|\(lyrics[^)]*\)|\(audio[^)]*\)|\(hd\)|\(hq\)/gi, '')
    .replace(/[^a-z0-9\u0900-\u097F\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF]+/g, ' ')
    .trim();
  const cleanA = artist
    .toLowerCase()
    .replace(/\s*-\s*topic$/i, '')
    .replace(/vevo$/i, '')
    .replace(/[^a-z0-9\u0900-\u097F\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF]+/g, ' ')
    .trim();
  return `${cleanT}::${cleanA}`;
}

// Load and deduplicate 50K CSV catalog once on startup
let csvCatalog: CsvEntry[] = [];

function loadCsvCatalog() {
  if (!fs.existsSync(CSV_FILE_PATH)) {
    console.warn('CSV catalog not found at', CSV_FILE_PATH);
    return;
  }
  try {
    const raw = fs.readFileSync(CSV_FILE_PATH, 'utf-8');
    const lines = raw.split(/\r?\n/);
    const seen = new Set<string>();
    const entries: CsvEntry[] = [];

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const cols = parseCsvLine(line);
      if (cols.length < 9) continue;

      const trackId = cols[0]?.replace(/^\uFEFF/, '').trim();
      const title = (cols[1] || '').trim();
      const artist = (cols[2] || '').trim();
      const tags = (cols[5] || '').trim();
      const rawGenre = (cols[6] || '').trim();
      const year = (cols[7] || '2015').trim();
      const durationMs = Number(cols[8]) || 210000;

      if (!trackId || !title || !artist) continue;
      const dedupeKey = normalizeSongKey(title, artist);
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const genre = inferGenreFromTags(rawGenre, tags);
      entries.push({
        id: `csv-${trackId}`,
        title,
        artist,
        tags,
        genre,
        year,
        duration: Math.max(60, Math.round(durationMs / 1000)),
        searchKey: `${title} ${artist} ${genre} ${tags}`.toLowerCase(),
      });
    }

    csvCatalog = entries;
    console.log(`Loaded ${csvCatalog.length} unique full-track entries from Music_Info CSV`);
  } catch (err) {
    console.error('Failed to load CSV catalog:', err);
  }
}

loadCsvCatalog();

function csvEntryToTrack(entry: CsvEntry): ServerTrack {
  const cached = ytCache.resolutions[normalizeSongKey(entry.title, entry.artist)];
  return {
    id: entry.id,
    title: entry.title,
    artist: entry.artist,
    album: `${entry.genre} Catalog`,
    genre: entry.genre,
    language: 'Global',
    duration: cached?.duration || entry.duration,
    artwork: cached?.artwork || '',
    streamUrl: '',
    youtubeVideoId: cached?.youtubeVideoId,
    source: cached?.youtubeVideoId ? 'youtube' : 'csv',
    isFullTrack: true,
    bitrateLabel: cached?.youtubeVideoId ? 'Full Track · YouTube Audio' : 'Full Track · Resolve on Play',
    releaseYear: entry.year || '2020',
  };
}

function searchCsvCatalog(query: string, genre: string, limit = 24): ServerTrack[] {
  if (csvCatalog.length === 0) return [];
  const qLower = query.toLowerCase().trim();
  const gLower = genre === 'All' ? '' : genre.toLowerCase();
  const tokens = qLower ? qLower.split(/\s+/).filter(Boolean) : [];

  const matches: ServerTrack[] = [];
  for (let i = 0; i < csvCatalog.length && matches.length < limit; i++) {
    const item = csvCatalog[i];
    if (gLower && !item.genre.toLowerCase().includes(gLower) && !item.tags.toLowerCase().includes(gLower)) {
      continue;
    }
    if (tokens.length > 0) {
      let ok = true;
      for (const tok of tokens) {
        if (!item.searchKey.includes(tok)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
    }
    matches.push(csvEntryToTrack(item));
  }
  return matches;
}

function searchCsvByArtist(artistName: string, limit = 20): ServerTrack[] {
  if (csvCatalog.length === 0 || !artistName.trim()) return [];
  const lower = artistName.trim().toLowerCase();
  const exact: ServerTrack[] = [];
  const partial: ServerTrack[] = [];

  for (let i = 0; i < csvCatalog.length && exact.length < limit; i++) {
    const item = csvCatalog[i];
    const itemArtist = item.artist.toLowerCase();
    if (itemArtist === lower) {
      exact.push(csvEntryToTrack(item));
    } else if (partial.length < limit && itemArtist.includes(lower)) {
      partial.push(csvEntryToTrack(item));
    }
  }
  return [...exact, ...partial].slice(0, limit);
}

// Audius discovery node cache
let cachedAudiusHost: string | null = null;
let audiusHostFetchedAt = 0;

async function getAudiusHost(): Promise<string> {
  const now = Date.now();
  if (cachedAudiusHost && now - audiusHostFetchedAt < 10 * 60 * 1000) {
    return cachedAudiusHost;
  }
  try {
    const res = await fetch('https://api.audius.co', {signal: AbortSignal.timeout(4000)});
    if (res.ok) {
      const json = (await res.json()) as {data?: string[]};
      if (json.data && json.data.length > 0) {
        cachedAudiusHost = json.data[0];
        audiusHostFetchedAt = now;
        return cachedAudiusHost;
      }
    }
  } catch {
    // fallback
  }
  return 'https://discoveryprovider.audius.co';
}

function proxyAudioUrl(rawUrl: string): string {
  return `/api/audio-proxy?url=${encodeURIComponent(rawUrl)}`;
}

async function fetchAudiusTracks(query: string, genre: string, limit = 18): Promise<ServerTrack[]> {
  try {
    const host = await getAudiusHost();
    const endpoint = query
      ? `${host}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=Musicfy&limit=${limit}`
      : `${host}/v1/tracks/trending?app_name=Musicfy&limit=${limit}${
          genre && genre !== 'All' ? `&genre=${encodeURIComponent(genre)}` : ''
        }`;
    const res = await fetch(endpoint, {signal: AbortSignal.timeout(5500)});
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        id: string;
        title?: string;
        genre?: string;
        mood?: string;
        duration?: number;
        release_date?: string;
        user?: {name?: string};
        artwork?: {'480x480'?: string; '1000x1000'?: string; '150x150'?: string};
        is_streamable?: boolean;
      }>;
    };
    const rows = json.data || [];
    return rows
      .filter((t) => t.id && t.title && t.is_streamable !== false && (t.duration || 180) >= 60)
      .map((t) => {
        const rawStream = `${host}/v1/tracks/${encodeURIComponent(t.id)}/stream?app_name=Musicfy`;
        const art = t.artwork?.['480x480'] || t.artwork?.['1000x1000'] || t.artwork?.['150x150'] || '';
        return {
          id: `audius-${t.id}`,
          title: t.title || 'Untitled',
          artist: t.user?.name || 'Independent Artist',
          album: t.mood ? `${t.mood} Sessions` : 'Audius Release',
          genre: t.genre || genre || 'Electronic',
          language: 'Global',
          duration: Math.max(60, Math.round(t.duration || 180)),
          artwork: art,
          rawStreamUrl: rawStream,
          streamUrl: proxyAudioUrl(rawStream),
          source: 'audius' as const,
          isFullTrack: true,
          bitrateLabel: 'Full Track · 320 kbps MP3',
          releaseYear: t.release_date ? t.release_date.slice(0, 4) : '2025',
        };
      });
  } catch {
    return [];
  }
}

// YouTube Data API v3 On-Demand Playback Resolver
function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function isDisallowedYtCandidate(videoTitle: string): boolean {
  return /\b(reaction|cover|karaoke|8d)\b/i.test(videoTitle);
}

interface ResolveResult {
  resolution: YtResolution | null;
  quotaExceeded?: boolean;
}

async function resolveSingleFullTrack(
  title: string,
  artist: string,
  excludeVideoId?: string,
  trackId?: string
): Promise<ResolveResult> {
  const songKey = normalizeSongKey(title, artist);
  const byIdKey = trackId ? `id::${trackId}` : '';
  const existing = (byIdKey && ytCache.resolutions[byIdKey]) || ytCache.resolutions[songKey];
  if (existing && existing.youtubeVideoId && existing.youtubeVideoId !== excludeVideoId) {
    return {resolution: existing};
  }

  const apiKey = (process.env.YOUTUBE_API_KEY || '').trim();
  if (!apiKey) {
    return {resolution: null, quotaExceeded: false};
  }

  try {
    const query = `${title} ${artist} official audio`.trim();
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&videoEmbeddable=true&maxResults=3&q=${encodeURIComponent(
      query
    )}&key=${encodeURIComponent(apiKey)}`;

    const searchRes = await fetch(searchUrl, {signal: AbortSignal.timeout(6500)});
    if (!searchRes.ok) {
      let quotaExceeded = searchRes.status === 403 || searchRes.status === 429;
      try {
        const errBody = (await searchRes.json()) as {
          error?: {errors?: Array<{reason?: string}>};
        };
        const reasons = (errBody.error?.errors || []).map((e) => e.reason || '');
        if (
          reasons.some(
            (r) =>
              r.includes('quota') ||
              r.includes('rateLimit') ||
              r.includes('dailyLimit')
          )
        ) {
          quotaExceeded = true;
        }
      } catch {
        // ignore parse failure
      }
      return {resolution: null, quotaExceeded};
    }

    const searchData = (await searchRes.json()) as {
      items?: Array<{
        id?: {videoId?: string};
        snippet?: {title?: string; channelTitle?: string};
      }>;
    };

    const candidates = (searchData.items || [])
      .map((item) => ({
        id: item.id?.videoId || '',
        title: decodeHtmlEntities(item.snippet?.title || ''),
        channelTitle: decodeHtmlEntities(item.snippet?.channelTitle || ''),
      }))
      .filter((c) => Boolean(c.id) && c.id !== excludeVideoId);

    if (candidates.length === 0) {
      return {resolution: null};
    }

    // Prefer results whose title does NOT contain "reaction", "cover", "karaoke", or "8D",
    // then prefer "- Topic" or official audio uploads.
    candidates.sort((a, b) => {
      const aBad = isDisallowedYtCandidate(a.title) ? 1 : 0;
      const bBad = isDisallowedYtCandidate(b.title) ? 1 : 0;
      if (aBad !== bBad) return aBad - bBad;

      const aTopic = a.channelTitle.endsWith('- Topic') ? 1 : 0;
      const bTopic = b.channelTitle.endsWith('- Topic') ? 1 : 0;
      if (aTopic !== bTopic) return bTopic - aTopic;

      const aOfficial = /\bofficial\s*audio\b/i.test(a.title) ? 1 : 0;
      const bOfficial = /\bofficial\s*audio\b/i.test(b.title) ? 1 : 0;
      return bOfficial - aOfficial;
    });

    const chosen = candidates[0];
    const resolved: YtResolution = {
      youtubeVideoId: chosen.id,
      duration: 0,
      artwork: '',
      updatedAt: Date.now(),
    };

    ytCache.resolutions[songKey] = resolved;
    if (byIdKey) {
      ytCache.resolutions[byIdKey] = resolved;
    }
    saveJsonFile(YT_CACHE_FILE, ytCache);
    return {resolution: resolved};
  } catch {
    return {resolution: null};
  }
}

function deduplicateTracks(tracks: ServerTrack[]): ServerTrack[] {
  const seen = new Set<string>();
  const out: ServerTrack[] = [];
  for (const track of tracks) {
    const key = normalizeSongKey(track.title, track.artist);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(track);
    }
  }
  return out;
}

function isDisallowedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number);
    if (
      parts[0] === 10 ||
      parts[0] === 127 ||
      parts[0] === 0 ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 169 && parts[1] === 254)
    ) {
      return true;
    }
  }
  if (ipVersion === 6) {
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80') || lower === '::1') {
      return true;
    }
  }
  return false;
}

async function startServer() {
  await connectMernDatabase();

  const app = express();
  app.use(express.json({limit: '6mb'}));

  app.use('/api/mern', createMernRouter());
  registerArtistRoutes(app, {
    getCsvCatalog: () => csvCatalog,
    searchCsvByArtist,
    fetchAudiusTracks,
    deduplicateTracks,
  });
  registerVibeDjRoutes(app, {
    searchItunesTracks,
    fetchAudiusTracks,
    searchCsvCatalog,
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      stack: 'MERN',
      mernEngine: getMernEngineMode(),
      csvCount: csvCatalog.length,
      youtubeConfigured: Boolean(process.env.YOUTUBE_API_KEY),
    });
  });

  // On-demand YouTube Video ID resolver (invoked strictly when Play/Queue-Next triggers)
  app.get('/api/music/resolve-full', async (req: Request, res: Response) => {
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 160) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 160) : '';
    const trackId = typeof req.query.trackId === 'string' ? req.query.trackId.trim().slice(0, 120) : undefined;
    const excludeVideoId =
      typeof req.query.excludeVideoId === 'string'
        ? req.query.excludeVideoId.trim().slice(0, 64)
        : undefined;

    if (!title || !artist) {
      res.status(400).json({error: 'title and artist are required'});
      return;
    }

    const result = await resolveSingleFullTrack(title, artist, excludeVideoId, trackId);
    if (!result.resolution) {
      res.status(result.quotaExceeded ? 429 : 404).json({
        error: result.quotaExceeded
          ? 'YouTube stream quota exceeded. Falling back to preview.'
          : 'Could not resolve a YouTube video for this track.',
        quotaExceeded: Boolean(result.quotaExceeded),
      });
      return;
    }

    res.json({
      youtubeVideoId: result.resolution.youtubeVideoId,
      duration: result.resolution.duration,
    });
  });

  // Decoupled Metadata Search & Catalog Endpoint (iTunes Search API Primary + Audius + CSV)
  app.get('/api/music/search', async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 160) : '';
      const genre = typeof req.query.genre === 'string' ? req.query.genre.trim().slice(0, 60) : 'All';
      const language =
        typeof req.query.language === 'string' ? req.query.language.trim().slice(0, 60) : 'All';
      const source = typeof req.query.source === 'string' ? req.query.source.trim() : 'all';

      const batches: ServerTrack[][] = [];

      if (source === 'itunes' || source === 'youtube') {
        batches.push(await searchItunesTracks(q, {language, genre, limit: 25}));
      } else if (source === 'audius') {
        const audiusQuery =
          q || (language !== 'All' ? `${language} ${genre === 'All' ? '' : genre}`.trim() : '');
        batches.push(await fetchAudiusTracks(audiusQuery, genre, 20));
      } else if (source === 'csv') {
        batches.push(searchCsvCatalog(q, genre, 30));
      } else {
        const [itunesTracks, audiusTracks] = await Promise.all([
          searchItunesTracks(q, {language, genre, limit: 25}),
          fetchAudiusTracks(
            q || (language !== 'All' ? `${language} ${genre === 'All' ? '' : genre}`.trim() : ''),
            genre,
            10
          ),
        ]);
        batches.push(itunesTracks, audiusTracks);
        if (language === 'All' || language === 'English') {
          batches.push(searchCsvCatalog(q, genre, 12));
        }
      }

      const combined: ServerTrack[] = [];
      const maxLen = Math.max(...batches.map((b) => b.length), 0);
      for (let i = 0; i < maxLen; i++) {
        for (const batch of batches) {
          if (batch[i]) combined.push(batch[i]);
        }
      }

      const tracks = deduplicateTracks(combined);
      res.json({tracks, query: q, genre, language, source, csvTotal: csvCatalog.length});
    } catch (error) {
      console.error('Music search error:', error);
      res.status(500).json({error: 'Unable to fetch catalog right now.', tracks: []});
    }
  });

  // Curated Home Feed Endpoint powered by Apple iTunes Search API + Audius (0 YouTube calls)
  app.get('/api/music/home', async (_req: Request, res: Response) => {
    try {
      const [fullLength, englishHits, hindiHits, kpopHits, latinHits] = await Promise.all([
        fetchAudiusTracks('', 'Electronic', 12),
        searchItunesTracks('the weeknd', {language: 'English', limit: 12}),
        searchItunesTracks('arijit singh', {language: 'Hindi', limit: 10}),
        searchItunesTracks('bts', {language: 'Korean', limit: 10}),
        searchItunesTracks('bad bunny', {language: 'Spanish', limit: 10}),
      ]);

      res.json({
        fullLength: deduplicateTracks(fullLength),
        englishHits: deduplicateTracks(englishHits),
        hindiHits: deduplicateTracks(hindiHits),
        kpopHits: deduplicateTracks(kpopHits),
        latinHits: deduplicateTracks(latinHits),
        csvCount: csvCatalog.length,
      });
    } catch (error) {
      console.error('Home feed error:', error);
      res.status(500).json({error: 'Failed to load home feed.'});
    }
  });

  // Synced Lyrics Endpoint (open LRCLIB API with LRC timestamp parsing)
  interface CachedLyrics {
    title: string;
    artist: string;
    syncedLines: Array<{timeSec: number; text: string}>;
    plainLyrics: string;
    source: 'lrclib' | 'none';
  }
  const lyricsCache = new Map<string, CachedLyrics>();

  function parseLrcText(lrc: string): Array<{timeSec: number; text: string}> {
    const lines: Array<{timeSec: number; text: string}> = [];
    const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    for (const rawLine of lrc.split(/\r?\n/)) {
      const matches = [...rawLine.matchAll(regex)];
      if (matches.length === 0) continue;
      const text = rawLine.replace(regex, '').trim();
      if (!text) continue;
      for (const m of matches) {
        const mins = Number(m[1] || 0);
        const secs = Number(m[2] || 0);
        const msStr = (m[3] || '0').padEnd(3, '0').slice(0, 3);
        const ms = Number(msStr) / 1000;
        lines.push({timeSec: Number((mins * 60 + secs + ms).toFixed(2)), text});
      }
    }
    return lines.sort((a, b) => a.timeSec - b.timeSec);
  }

  function cleanTrackQuery(str: string): string {
    return str
      .replace(/\((?:official|lyric|audio|video|hd|4k|visualizer|remastered|live)[^)]*\)/gi, '')
      .replace(/\[(?:official|lyric|audio|video|hd|4k)[^\]]*\]/gi, '')
      .replace(/\b(?:feat\.?|ft\.?)\s+[^,-]+/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  app.get('/api/music/lyrics', async (req: Request, res: Response) => {
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const duration = Number(req.query.duration) || 0;

    if (!rawTitle) {
      res.status(400).json({error: 'title is required'});
      return;
    }

    const cleanTitle = cleanTrackQuery(rawTitle) || rawTitle;
    const cleanArtist = cleanTrackQuery(rawArtist) || rawArtist;
    const cacheKey = `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;

    const cached = lyricsCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const headers = {'User-Agent': 'Musicfy/1.0 (https://musicfy.app)'};
      let record: {syncedLyrics?: string; plainLyrics?: string} | null = null;

      if (cleanArtist) {
        const getUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(
          cleanTitle
        )}&artist_name=${encodeURIComponent(cleanArtist)}${
          duration > 0 ? `&duration=${Math.round(duration)}` : ''
        }`;
        const r = await fetch(getUrl, {headers, signal: AbortSignal.timeout(5000)});
        if (r.ok) {
          record = (await r.json()) as {syncedLyrics?: string; plainLyrics?: string};
        }
      }

      if (!record || (!record.syncedLyrics && !record.plainLyrics)) {
        const q = [cleanTitle, cleanArtist].filter(Boolean).join(' ');
        const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`;
        const sr = await fetch(searchUrl, {headers, signal: AbortSignal.timeout(5000)});
        if (sr.ok) {
          const arr = (await sr.json()) as Array<{syncedLyrics?: string; plainLyrics?: string}>;
          if (Array.isArray(arr) && arr.length > 0) {
            record = arr.find((x) => Boolean(x.syncedLyrics)) || arr.find((x) => Boolean(x.plainLyrics)) || null;
          }
        }
      }

      const syncedLines = record?.syncedLyrics ? parseLrcText(record.syncedLyrics) : [];
      const plainLyrics = record?.plainLyrics || syncedLines.map((l) => l.text).join('\n');
      const result: CachedLyrics = {
        title: cleanTitle,
        artist: cleanArtist,
        syncedLines,
        plainLyrics: plainLyrics || '',
        source: syncedLines.length > 0 || plainLyrics ? 'lrclib' : 'none',
      };

      lyricsCache.set(cacheKey, result);
      res.json(result);
    } catch {
      res.json({
        title: cleanTitle,
        artist: cleanArtist,
        syncedLines: [],
        plainLyrics: '',
        source: 'none',
      });
    }
  });

  // Smart Auto-Play Radio Endpoint (iTunes + Audius + CSV, 0 YouTube calls)
  app.get('/api/music/radio', async (req: Request, res: Response) => {
    try {
      const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
      const genre = typeof req.query.genre === 'string' ? req.query.genre.trim().slice(0, 60) : 'All';
      const language =
        typeof req.query.language === 'string' ? req.query.language.trim().slice(0, 60) : 'All';
      const excludeRaw = typeof req.query.excludeIds === 'string' ? req.query.excludeIds : '';
      const excludeSet = new Set(
        excludeRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );

      const queryStr = [artist, genre !== 'All' && genre !== 'Music' ? genre : '']
        .filter(Boolean)
        .join(' ')
        .trim();

      const [itunesTracks, audiusTracks] = await Promise.all([
        searchItunesTracks(queryStr || '', {language, genre, limit: 14}),
        fetchAudiusTracks(queryStr, genre, 6),
      ]);

      const csvFallback =
        language === 'All' || language === 'English' ? searchCsvCatalog('', genre, 8) : [];

      const candidates = deduplicateTracks([...itunesTracks, ...audiusTracks, ...csvFallback]).filter(
        (t) => !excludeSet.has(t.id)
      );

      res.json({tracks: candidates.slice(0, 8)});
    } catch {
      res.json({tracks: []});
    }
  });

  // CORS-safe & Range-aware Audio Stream Proxy (Audius Full Tracks + Offline Caching)
  app.get('/api/audio-proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl) {
      res.status(400).json({error: 'Missing url parameter'});
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({error: 'Invalid audio URL'});
      return;
    }

    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || isDisallowedHost(parsed.hostname)) {
      res.status(403).json({error: 'URL host not permitted'});
      return;
    }

    try {
      const headers: Record<string, string> = {
        'User-Agent': 'Musicfy/1.0',
      };
      if (req.headers.range) {
        headers.Range = req.headers.range;
      }

      const upstream = await fetch(parsed.toString(), {
        headers,
        redirect: 'follow',
        signal: AbortSignal.timeout(20000),
      });

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).json({error: `Upstream audio returned ${upstream.status}`});
        return;
      }

      res.status(upstream.status);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=86400');

      const forwardHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
      for (const h of forwardHeaders) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (!upstream.headers.get('content-type')) {
        res.setHeader('Content-Type', 'audio/mpeg');
      }
      if (!upstream.headers.get('accept-ranges')) {
        res.setHeader('Accept-Ranges', 'bytes');
      }

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      nodeStream.pipe(res);
    } catch (error) {
      console.error('Audio proxy error:', error);
      if (!res.headersSent) {
        res.status(502).json({error: 'Failed to stream upstream audio'});
      }
    }
  });

  // Social Share Endpoints
  app.post('/api/shares', (req: Request, res: Response) => {
    const body = req.body as Partial<ShareRecord>;
    if (!body || !body.title || !Array.isArray(body.tracks) || body.tracks.length === 0) {
      res.status(400).json({error: 'Valid title and tracks are required to share.'});
      return;
    }

    const id = Math.random().toString(36).slice(2, 10);
    const record: ShareRecord = {
      id,
      type: body.type === 'track' ? 'track' : 'playlist',
      title: String(body.title).slice(0, 120),
      description: String(body.description || '').slice(0, 300),
      creator: String(body.creator || 'Musicfy Listener').slice(0, 60),
      coverStyle: String(body.coverStyle || 'emerald'),
      coverImage: typeof body.coverImage === 'string' ? body.coverImage : undefined,
      tracks: body.tracks.slice(0, 100),
      createdAt: new Date().toISOString(),
    };

    sharesStore[id] = record;
    saveJsonFile(SHARES_FILE, sharesStore);
    res.status(201).json({shareId: id, share: record});
  });

  app.get('/api/shares/:id', (req: Request, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const record = sharesStore[id];
    if (!record) {
      res.status(404).json({error: 'Shared playlist or track was not found.'});
      return;
    }
    res.json({share: record});
  });

  const httpServer = http.createServer(app);
  setupJamServer(app, httpServer);

  if (process.env.NODE_ENV !== 'production') {
    const resolvedConfig =
      typeof viteConfig === 'function'
        ? await viteConfig({mode: 'development', command: 'serve'})
        : viteConfig;
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      ...resolvedConfig,
      configFile: false,
      server: {
        ...resolvedConfig.server,
        middlewareMode: true,
        ws: hmrDisabled ? false : {server: httpServer},
        hmr: hmrDisabled ? false : {server: httpServer},
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'application/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Musicfy server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Musicfy server:', err);
  process.exit(1);
});
