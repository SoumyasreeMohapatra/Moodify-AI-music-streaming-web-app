import type {ServerTrack} from '../../server.ts';

interface ItunesSongRaw {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  artistId?: number;
  artistName?: string;
  trackName?: string;
  collectionName?: string;
  primaryGenreName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackTimeMillis?: number;
  previewUrl?: string;
  releaseDate?: string;
  country?: string;
}

export interface ItunesArtistMatch {
  artistId: string;
  artistName: string;
  primaryGenreName: string;
  artistLinkUrl?: string;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const songSearchCache = new Map<string, CacheEntry<ServerTrack[]>>();
const artistSearchCache = new Map<string, CacheEntry<ItunesArtistMatch[]>>();
const artistLookupCache = new Map<
  string,
  CacheEntry<{artistName?: string; primaryGenre?: string; artwork: string; tracks: ServerTrack[]}>
>();

const CACHE_TTL_MS = 30 * 60 * 1000;

export const LANGUAGE_ITUNES_CONFIG: Record<
  string,
  {term: string; country: string; defaultLanguage: string}
> = {
  All: {term: 'the weeknd', country: 'US', defaultLanguage: 'Global'},
  English: {term: 'the weeknd', country: 'US', defaultLanguage: 'English'},
  Hindi: {term: 'arijit singh', country: 'IN', defaultLanguage: 'Hindi'},
  Korean: {term: 'bts', country: 'US', defaultLanguage: 'Korean'},
  Spanish: {term: 'bad bunny', country: 'MX', defaultLanguage: 'Spanish'},
  Japanese: {term: 'yoasobi', country: 'JP', defaultLanguage: 'Japanese'},
  Arabic: {term: 'amr diab', country: 'EG', defaultLanguage: 'Arabic'},
  French: {term: 'stromae', country: 'FR', defaultLanguage: 'French'},
  Punjabi: {term: 'diljit dosanjh', country: 'IN', defaultLanguage: 'Punjabi'},
  Tamil: {term: 'anirudh ravichander', country: 'IN', defaultLanguage: 'Tamil'},
  Portuguese: {term: 'anitta', country: 'BR', defaultLanguage: 'Portuguese'},
  Afrobeats: {term: 'burna boy', country: 'NG', defaultLanguage: 'Afrobeats'},
  Turkish: {term: 'tarkan', country: 'TR', defaultLanguage: 'Turkish'},
  German: {term: 'cro', country: 'DE', defaultLanguage: 'German'},
};

export function cleanItunesTitle(rawTitle: string): string {
  return rawTitle
    .replace(
      /\((?:Official\s*(?:Music\s*)?Video|Official\s*Audio|Lyric\s*Video|Lyrics|Audio|HD|4K|Visualizer)\)/gi,
      ''
    )
    .replace(
      /\[(?:Official\s*(?:Music\s*)?Video|Official\s*Audio|Lyric\s*Video|Lyrics|Audio|HD|4K)\]/gi,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function buildItunesDedupeKey(trackName: string, artistName: string): string {
  return `${trackName.toLowerCase().trim()}::${artistName.toLowerCase().trim()}`;
}

export function upgradeItunesArtwork(url?: string): string {
  if (!url) return '';
  return url
    .replace('100x100bb', '600x600bb')
    .replace('60x60bb', '600x600bb');
}

export function normalizeItunesSong(
  item: ItunesSongRaw,
  hints?: {language?: string}
): ServerTrack | null {
  if (!item.trackId || !item.trackName || !item.artistName) return null;
  if (item.kind && item.kind !== 'song') return null;

  const cleanTitle = cleanItunesTitle(item.trackName) || item.trackName.trim();
  const cleanArtist = item.artistName.trim();
  const durationMs = Number(item.trackTimeMillis) || 210000;
  const durationSec = Math.max(30, Math.round(durationMs / 1000));
  const artwork = upgradeItunesArtwork(item.artworkUrl100 || item.artworkUrl60);

  return {
    id: String(item.trackId),
    title: cleanTitle,
    artist: cleanArtist,
    album: (item.collectionName || 'Single').trim(),
    genre: (item.primaryGenreName || 'Pop').trim(),
    language: hints?.language && hints.language !== 'All' ? hints.language : 'Global',
    duration: durationSec,
    durationMs,
    artwork,
    streamUrl: '',
    previewUrl: item.previewUrl || '',
    itunesArtistId: item.artistId ? String(item.artistId) : undefined,
    source: 'itunes',
    isFullTrack: true,
    bitrateLabel: 'Studio Metadata · Stream Ready',
    releaseYear: item.releaseDate ? item.releaseDate.slice(0, 4) : '2025',
  };
}

export function deduplicateItunesTracks(tracks: ServerTrack[]): ServerTrack[] {
  const seen = new Set<string>();
  const out: ServerTrack[] = [];
  for (const t of tracks) {
    const key = buildItunesDedupeKey(t.title, t.artist);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(t);
    }
  }
  return out;
}

export async function searchItunesTracks(
  term: string,
  options?: {
    limit?: number;
    language?: string;
    genre?: string;
    country?: string;
  }
): Promise<ServerTrack[]> {
  const limit = Math.min(25, Math.max(1, options?.limit ?? 25));
  const language = options?.language || 'All';
  const genre = options?.genre || 'All';
  const langCfg = LANGUAGE_ITUNES_CONFIG[language];
  const country = options?.country || langCfg?.country || 'US';

  const effectiveTerm = [
    term.trim(),
    !term.trim() && langCfg ? langCfg.term : '',
    genre !== 'All' ? genre : '',
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  if (!effectiveTerm) return [];

  const cacheKey = `${effectiveTerm.toLowerCase()}::${country}::${genre.toLowerCase()}::${limit}`;
  const cached = songSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const fetchRaw = async (targetCountry: string) => {
      const url = `https://itunes.apple.com/search?media=music&entity=song&country=${encodeURIComponent(
        targetCountry
      )}&limit=25&term=${encodeURIComponent(effectiveTerm)}`;
      const res = await fetch(url, {signal: AbortSignal.timeout(6000)});
      if (!res.ok) return [] as ItunesSongRaw[];
      const json = (await res.json()) as {results?: ItunesSongRaw[]};
      return Array.isArray(json.results) ? json.results : [];
    };

    let rawItems = await fetchRaw(country);
    if (rawItems.length === 0 && country !== 'US') {
      rawItems = await fetchRaw('US');
    }

    const normalized = rawItems
      .map((item) => normalizeItunesSong(item, {language}))
      .filter((t): t is ServerTrack => Boolean(t));

    const deduped = deduplicateItunesTracks(normalized);

    let result = deduped;
    if (genre && genre !== 'All') {
      const gLower = genre.toLowerCase();
      const genreMatched = deduped.filter((t) => t.genre.toLowerCase().includes(gLower));
      if (genreMatched.length >= 3) {
        result = genreMatched;
      }
    }

    const sliced = result.slice(0, limit);
    if (sliced.length > 0) {
      songSearchCache.set(cacheKey, {value: sliced, expiresAt: Date.now() + CACHE_TTL_MS});
    }
    return sliced;
  } catch (err) {
    console.warn('iTunes search error:', err);
    return [];
  }
}

export async function searchItunesArtists(
  term: string,
  limit = 10
): Promise<ItunesArtistMatch[]> {
  const cleanTerm = term.trim();
  if (!cleanTerm) return [];

  const cacheKey = `${cleanTerm.toLowerCase()}::${limit}`;
  const cached = artistSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const url = `https://itunes.apple.com/search?media=music&entity=musicArtist&limit=${Math.min(
      20,
      limit
    )}&term=${encodeURIComponent(cleanTerm)}`;
    const res = await fetch(url, {signal: AbortSignal.timeout(5000)});
    if (!res.ok) return [];

    const json = (await res.json()) as {
      results?: Array<{
        wrapperType?: string;
        artistId?: number;
        artistName?: string;
        primaryGenreName?: string;
        artistLinkUrl?: string;
      }>;
    };

    const matches: ItunesArtistMatch[] = (json.results || [])
      .filter((r) => r.artistId && r.artistName)
      .map((r) => ({
        artistId: String(r.artistId),
        artistName: r.artistName!.trim(),
        primaryGenreName: (r.primaryGenreName || 'Music').trim(),
        artistLinkUrl: r.artistLinkUrl,
      }));

    if (matches.length > 0) {
      artistSearchCache.set(cacheKey, {value: matches, expiresAt: Date.now() + CACHE_TTL_MS});
    }
    return matches;
  } catch (err) {
    console.warn('iTunes artist search error:', err);
    return [];
  }
}

export async function lookupItunesArtistDiscography(
  artistId: string,
  options?: {limit?: number; language?: string}
): Promise<{
  artistName?: string;
  primaryGenre?: string;
  artwork: string;
  tracks: ServerTrack[];
}> {
  const cleanId = artistId.trim();
  if (!/^\d+$/.test(cleanId)) {
    return {artwork: '', tracks: []};
  }
  const limit = Math.min(25, Math.max(1, options?.limit ?? 15));
  const cacheKey = `${cleanId}::${limit}::${options?.language || 'All'}`;
  const cached = artistLookupCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(
      cleanId
    )}&entity=song&limit=${limit}`;
    const res = await fetch(url, {signal: AbortSignal.timeout(6000)});
    if (!res.ok) return {artwork: '', tracks: []};

    const json = (await res.json()) as {results?: ItunesSongRaw[]};
    const items = Array.isArray(json.results) ? json.results : [];

    const artistHeader = items.find((i) => i.wrapperType === 'artist');
    const rawTracks = items
      .filter((i) => i.wrapperType === 'track' || Boolean(i.trackId))
      .map((i) => normalizeItunesSong(i, {language: options?.language}))
      .filter((t): t is ServerTrack => Boolean(t));

    const tracks = deduplicateItunesTracks(rawTracks);
    const artwork = tracks.find((t) => t.artwork)?.artwork || '';

    const result = {
      artistName: artistHeader?.artistName,
      primaryGenre: artistHeader?.primaryGenreName,
      artwork,
      tracks,
    };

    if (tracks.length > 0) {
      artistLookupCache.set(cacheKey, {value: result, expiresAt: Date.now() + CACHE_TTL_MS});
    }
    return result;
  } catch (err) {
    console.warn('iTunes artist lookup error:', err);
    return {artwork: '', tracks: []};
  }
}

export async function resolveArtistItunesDiscography(
  artistName: string,
  options?: {artistId?: string; language?: string; limit?: number}
): Promise<{
  itunesArtistId?: string;
  artwork: string;
  tracks: ServerTrack[];
}> {
  if (options?.artistId && /^\d+$/.test(options.artistId)) {
    const looked = await lookupItunesArtistDiscography(options.artistId, {
      limit: options.limit ?? 15,
      language: options.language,
    });
    if (looked.tracks.length > 0) {
      return {
        itunesArtistId: options.artistId,
        artwork: looked.artwork,
        tracks: looked.tracks,
      };
    }
  }

  const artistMatches = await searchItunesArtists(artistName, 10);
  const lower = artistName.trim().toLowerCase();
  const bestMatch =
    artistMatches.find((m) => m.artistName.toLowerCase() === lower) || artistMatches[0];

  if (bestMatch) {
    const looked = await lookupItunesArtistDiscography(bestMatch.artistId, {
      limit: options?.limit ?? 15,
      language: options?.language,
    });
    if (looked.tracks.length > 0) {
      return {
        itunesArtistId: bestMatch.artistId,
        artwork: looked.artwork,
        tracks: looked.tracks,
      };
    }
  }

  const fallbackTracks = await searchItunesTracks(artistName, {
    limit: options?.limit ?? 15,
    language: options?.language,
  });
  return {
    itunesArtistId: bestMatch?.artistId,
    artwork: fallbackTracks.find((t) => t.artwork)?.artwork || '',
    tracks: fallbackTracks,
  };
}
