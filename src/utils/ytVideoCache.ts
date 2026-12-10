import type {Track} from '../types/music';

const STORAGE_YT_CACHE_KEY = 'yt_video_cache';
const MAX_CACHE_ENTRIES = 500;

const memoryCache = new Map<string, string>();
const inflightRequests = new Map<string, Promise<YouTubeResolveResult>>();
let storageHydrated = false;

export interface YouTubeResolveResult {
  youtubeVideoId: string | null;
  duration?: number;
  quotaExceeded?: boolean;
}

function hydrateFromStorage() {
  if (storageHydrated) return;
  storageHydrated = true;
  try {
    const raw = localStorage.getItem(STORAGE_YT_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      for (const [trackId, videoId] of Object.entries(parsed)) {
        if (typeof videoId === 'string' && videoId.trim()) {
          memoryCache.set(trackId, videoId.trim());
        }
      }
    }
  } catch {
    // ignore storage errors
  }
}

function persistToStorage() {
  try {
    const entries = Array.from(memoryCache.entries());
    const trimmed =
      entries.length > MAX_CACHE_ENTRIES
        ? entries.slice(entries.length - MAX_CACHE_ENTRIES)
        : entries;
    const obj: Record<string, string> = {};
    for (const [k, v] of trimmed) {
      obj[k] = v;
    }
    localStorage.setItem(STORAGE_YT_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors
  }
}

export function getCachedYoutubeId(trackId: string): string | null {
  hydrateFromStorage();
  return memoryCache.get(trackId) || null;
}

export function setCachedYoutubeId(trackId: string, youtubeVideoId: string) {
  if (!trackId || !youtubeVideoId) return;
  hydrateFromStorage();
  memoryCache.set(trackId, youtubeVideoId);
  persistToStorage();
}

export function clearCachedYoutubeId(trackId: string) {
  if (!trackId) return;
  hydrateFromStorage();
  if (memoryCache.delete(trackId)) {
    persistToStorage();
  }
}

export async function resolveYouTubeVideoOnDemand(
  track: Pick<Track, 'id' | 'title' | 'artist' | 'youtubeVideoId'>,
  excludeVideoId?: string
): Promise<YouTubeResolveResult> {
  hydrateFromStorage();

  if (!excludeVideoId) {
    const directId = track.youtubeVideoId || getCachedYoutubeId(track.id);
    if (directId) {
      setCachedYoutubeId(track.id, directId);
      return {youtubeVideoId: directId};
    }
  }

  const inflightKey = `${track.id}::${excludeVideoId || ''}`;
  const existingPromise = inflightRequests.get(inflightKey);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = (async (): Promise<YouTubeResolveResult> => {
    try {
      const params = new URLSearchParams({
        trackId: track.id,
        title: track.title,
        artist: track.artist,
      });
      if (excludeVideoId) {
        params.set('excludeVideoId', excludeVideoId);
      }

      const res = await fetch(`/api/music/resolve-full?${params.toString()}`);
      const data = (await res.json().catch(() => ({}))) as {
        youtubeVideoId?: string;
        duration?: number;
        quotaExceeded?: boolean;
      };

      if (!res.ok || !data.youtubeVideoId) {
        return {
          youtubeVideoId: null,
          quotaExceeded: Boolean(data.quotaExceeded || res.status === 429),
        };
      }

      setCachedYoutubeId(track.id, data.youtubeVideoId);
      return {
        youtubeVideoId: data.youtubeVideoId,
        duration: data.duration,
      };
    } catch {
      return {youtubeVideoId: null};
    } finally {
      inflightRequests.delete(inflightKey);
    }
  })();

  inflightRequests.set(inflightKey, promise);
  return promise;
}
