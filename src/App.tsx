import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BarChart3,
  ChevronDown,
  Clock,
  Cloud,
  Compass,
  Disc3,
  Download,
  Edit3,
  Globe,
  HardDrive,
  Heart,
  Home,
  Library,
  LogOut,
  Mic2,
  Play,
  Plus,
  Radio,
  Search,
  Share2,
  Sliders,
  SlidersHorizontal,
  Trash2,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {ArtistsView} from './components/ArtistsView';
import {ArtworkImage} from './components/ArtworkImage';
import {AudioStudioDrawer} from './components/AudioStudioDrawer';
import {JamRoomView} from './components/JamRoomView';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PlayerBar} from './components/PlayerBar';
import {AddToPlaylistModal, CreatePlaylistModal} from './components/PlaylistModal';
import {PWAInstallButton} from './components/PWAInstallButton';
import {
  buildShareTargetFromPlaylist,
  buildShareTargetFromTrack,
  ShareModal,
} from './components/ShareModal';
import {TrackCard} from './components/TrackCard';
import {TrackRow} from './components/TrackRow';
import {VibeDjBar} from './components/VibeDjBar';
import {
  ARTIST_CATEGORY_TABS,
  formatDuration,
  GLOBAL_GENRES,
  GLOBAL_LANGUAGES,
  HERO_POSTER_IMAGE,
  INITIAL_PLAYLISTS,
  PLAYLIST_ACCENTS,
} from './data/seedLibrary';
import {useAudioEngine} from './hooks/useAudioEngine';
import {useCloudSync} from './hooks/useCloudSync';
import {useJamRoom} from './hooks/useJamRoom';
import {useMernSync} from './hooks/useMernSync';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import type {
  AppView,
  ArtistProfile,
  CatalogSource,
  HistoryEntry,
  OfflineTrackRecord,
  Playlist,
  SharePayload,
  Track,
} from './types/music';
import {
  clearAllOfflineTracks,
  formatBytes,
  getAllOfflineTracks,
  removeOfflineTrack,
  saveTrackOffline,
} from './utils/offlineDb';

const STORAGE_PLAYLISTS_KEY = 'musicfy_playlists_v1';
const STORAGE_LIKED_KEY = 'musicfy_liked_v1';
const STORAGE_HISTORY_KEY = 'musicfy_history_v1';

interface HomeFeedResponse {
  fullLength: Track[];
  englishHits: Track[];
  hindiHits: Track[];
  kpopHits: Track[];
  latinHits: Track[];
}

export default function App() {
  const {isOnline, manualOfflineMode, setManualOfflineMode} = useOnlineStatus();

  const [view, setView] = useState<AppView>('home');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 3500);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  const syncFromJamRef = useRef<
    | ((params: {
        track: Track | null;
        queue: Track[];
        currentIndex: number;
        isPlaying: boolean;
        targetTimeSec: number;
      }) => Promise<void>)
    | null
  >(null);
  const jamNextRef = useRef<((fromIndex?: number, autoAdvance?: boolean) => void) | null>(null);
  const jamAddBatchRef = useRef<((tracks: Track[]) => void) | null>(null);
  const jamMetaRef = useRef<{
    inRoom: boolean;
    isHost: boolean;
    queueLen: number;
    excludeIds: string;
  }>({inRoom: false, isHost: false, queueLen: 0, excludeIds: ''});
  const autoPlayRadioRef = useRef<boolean>(true);
  const jamRadioBusyRef = useRef<boolean>(false);

  const jam = useJamRoom({
    onStateSync: (nextRoom, targetTimeSec, actionLabel) => {
      const curTrack =
        nextRoom.currentIndex >= 0 ? nextRoom.queue[nextRoom.currentIndex]?.track || null : null;
      void syncFromJamRef.current?.({
        track: curTrack,
        queue: nextRoom.queue.map((q) => q.track),
        currentIndex: nextRoom.currentIndex,
        isPlaying: nextRoom.isPlaying,
        targetTimeSec,
      });
      if (actionLabel) showToast(actionLabel);
    },
    onNotice: showToast,
  });

  const audio = useAudioEngine({
    isOnline,
    onError: showToast,
    onTrackEnded: (endedTrack, endedIndex) => {
      if (jamMetaRef.current.inRoom) {
        if (jamMetaRef.current.isHost) {
          const atQueueEnd = endedIndex >= jamMetaRef.current.queueLen - 1;
          if (
            atQueueEnd &&
            autoPlayRadioRef.current &&
            isOnline &&
            endedTrack &&
            !jamRadioBusyRef.current
          ) {
            jamRadioBusyRef.current = true;
            const params = new URLSearchParams({
              title: endedTrack.title,
              artist: endedTrack.artist,
              genre: endedTrack.genre || 'All',
              language: endedTrack.language || 'All',
              excludeIds: jamMetaRef.current.excludeIds,
            });
            fetch(`/api/music/radio?${params.toString()}`)
              .then((r) => r.json())
              .then((data: {tracks?: Track[]}) => {
                const fresh = data.tracks || [];
                if (fresh.length > 0) {
                  jamAddBatchRef.current?.(fresh);
                  window.setTimeout(() => jamNextRef.current?.(endedIndex, true), 180);
                } else {
                  jamNextRef.current?.(endedIndex, true);
                }
              })
              .catch(() => {
                jamNextRef.current?.(endedIndex, true);
              })
              .finally(() => {
                jamRadioBusyRef.current = false;
              });
            return true;
          }
          jamNextRef.current?.(endedIndex, true);
        }
        return true;
      }
      return false;
    },
  });

  syncFromJamRef.current = audio.syncFromJam;
  jamNextRef.current = jam.next;
  jamAddBatchRef.current = jam.addBatchToJamQueue;
  autoPlayRadioRef.current = audio.autoPlayRadio;
  jamMetaRef.current = {
    inRoom: Boolean(jam.room),
    isHost: jam.isHost,
    queueLen: jam.room?.queue.length || 0,
    excludeIds: (jam.room?.queue || []).map((q) => q.track.id).join(','),
  };

  // Gentle periodic drift correction during live Jam playback
  useEffect(() => {
    if (!jam.room || !jam.room.isPlaying) return;
    const interval = window.setInterval(() => {
      if (!jam.room || !jam.room.isPlaying || audio.isBuffering) return;
      const roomTrack =
        jam.room.currentIndex >= 0 ? jam.room.queue[jam.room.currentIndex]?.track : null;
      if (!roomTrack || audio.currentTrack?.id !== roomTrack.id) return;
      const expected = jam.getEffectivePosition(jam.room);
      if (Math.abs(audio.currentTime - expected) > 2.6) {
        audio.seek(expected);
      }
    }, 4000);
    return () => window.clearInterval(interval);
  }, [audio, jam]);

  // Persisted Playlists, Liked Songs & Listening History
  const [playlists, setPlaylists] = useState<Playlist[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PLAYLISTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Playlist[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return INITIAL_PLAYLISTS;
  });

  const [likedTracks, setLikedTracks] = useState<Track[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_LIKED_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Track[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [history, setHistory] = useState<HistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as HistoryEntry[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PLAYLISTS_KEY, JSON.stringify(playlists));
    } catch {
      // ignore quota error
    }
  }, [playlists]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LIKED_KEY, JSON.stringify(likedTracks));
    } catch {
      // ignore
    }
  }, [likedTracks]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(history));
    } catch {
      // ignore
    }
  }, [history]);

  const handleApplyCloudPlaylists = useCallback((cloudPls: Playlist[]) => {
    setPlaylists((prev) => {
      const cloudIds = new Set(cloudPls.map((p) => p.id));
      const preservedFeatured = prev.filter((p) => p.isFeatured && !cloudIds.has(p.id));
      return [...cloudPls, ...preservedFeatured];
    });
  }, []);

  const cloud = useCloudSync({
    playlists,
    likedTracks,
    history,
    studioPrefs: audio.studioPreferences,
    onApplyCloudPlaylists: handleApplyCloudPlaylists,
    onApplyCloudLiked: setLikedTracks,
    onApplyCloudHistory: setHistory,
    onApplyCloudStudioPrefs: audio.applyStudioPreferences,
    onNotice: showToast,
  });

  const mern = useMernSync({
    playlists,
    likedTracks,
    studioPrefs: audio.studioPreferences,
    onApplyMernPlaylists: handleApplyCloudPlaylists,
    onApplyMernLiked: setLikedTracks,
    onApplyMernHistory: setHistory,
    onApplyMernStudioPrefs: audio.applyStudioPreferences,
  });

  const lastLoggedTrackIdRef = useRef<string>('');
  const {recordPlayInCloud} = cloud;
  const {recordHistoryInMern} = mern;
  useEffect(() => {
    const tr = audio.currentTrack;
    if (!tr) {
      lastLoggedTrackIdRef.current = '';
      return;
    }
    if (!audio.isPlaying) return;
    if (lastLoggedTrackIdRef.current === tr.id) return;
    lastLoggedTrackIdRef.current = tr.id;
    const now = Date.now();
    const entry: HistoryEntry = {
      id: `h-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      track: tr,
      playedAt: new Date(now).toISOString(),
    };
    setHistory((prev) => [entry, ...prev].slice(0, 200));
    void recordPlayInCloud(tr);
    void recordHistoryInMern(entry);
  }, [audio.currentTrack, audio.isPlaying, recordHistoryInMern, recordPlayInCloud]);

  // Offline Vault state (IndexedDB)
  const [offlineRecords, setOfflineRecords] = useState<OfflineTrackRecord[]>([]);
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(new Set());

  const refreshOfflineVault = useCallback(async () => {
    const items = await getAllOfflineTracks();
    setOfflineRecords(items);
  }, []);

  useEffect(() => {
    void refreshOfflineVault();
  }, [refreshOfflineVault]);

  const offlineTrackIds = useMemo(
    () => new Set(offlineRecords.map((r) => r.id)),
    [offlineRecords]
  );

  const totalOfflineBytes = useMemo(
    () => offlineRecords.reduce((acc, r) => acc + r.sizeBytes, 0),
    [offlineRecords]
  );

  const likedIds = useMemo(() => new Set(likedTracks.map((t) => t.id)), [likedTracks]);

  const recentUniqueTracks = useMemo(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const entry of history) {
      if (!entry.track?.id || seen.has(entry.track.id)) continue;
      seen.add(entry.track.id);
      out.push(entry.track);
      if (out.length >= 6) break;
    }
    return out;
  }, [history]);

  const listeningStats = useMemo(() => {
    let totalSec = 0;
    const artistCounts = new Map<string, number>();
    const genreCounts = new Map<string, number>();
    const languageCounts = new Map<string, number>();

    for (const entry of history) {
      const tr = entry.track;
      if (!tr) continue;
      totalSec += tr.duration || 0;
      if (tr.artist) artistCounts.set(tr.artist, (artistCounts.get(tr.artist) || 0) + 1);
      if (tr.genre && tr.genre !== 'All') {
        genreCounts.set(tr.genre, (genreCounts.get(tr.genre) || 0) + 1);
      }
      if (tr.language && tr.language !== 'All') {
        languageCounts.set(tr.language, (languageCounts.get(tr.language) || 0) + 1);
      }
    }

    const sortTop = (m: Map<string, number>) =>
      Array.from(m.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);

    const topArtists = sortTop(artistCounts);
    const topGenres = sortTop(genreCounts);
    const topLanguages = sortTop(languageCounts);

    return {
      totalPlays: history.length,
      totalMinutes: Math.round(totalSec / 60),
      topArtist: topArtists[0]?.[0] || '—',
      topGenre: topGenres[0]?.[0] || '—',
      topGenres,
      topLanguages,
    };
  }, [history]);

  // Home feed, Artist Spotlight & Search/Explore state
  const [homeFeed, setHomeFeed] = useState<HomeFeedResponse | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
  const [spotlightArtists, setSpotlightArtists] = useState<ArtistProfile[]>([]);
  const [selectedArtistForView, setSelectedArtistForView] = useState<ArtistProfile | null>(null);
  const [selectedArtistCategory, setSelectedArtistCategory] = useState<string>('All');

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [selectedLanguage, setSelectedLanguage] = useState<string>('All');
  const [selectedSource, setSelectedSource] = useState<CatalogSource>('all');
  const [exploreTracks, setExploreTracks] = useState<Track[]>([]);
  const [exploreLoading, setExploreLoading] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<'collections' | 'history'>('collections');

  // Modals, Menus & Drawers
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioMinimized, setStudioMinimized] = useState(false);
  const [studioTab, setStudioTab] = useState<'eq' | 'queue' | 'lyrics'>('eq');
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [editingPlaylist, setEditingPlaylist] = useState<Playlist | null>(null);
  const [pendingTrackForNewPlaylist, setPendingTrackForNewPlaylist] = useState<Track | null>(null);
  const [addToPlaylistTrack, setAddToPlaylistTrack] = useState<Track | null>(null);
  const [shareTarget, setShareTarget] = useState<ReturnType<
    typeof buildShareTargetFromPlaylist
  > | null>(null);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [userMenuOpen]);

  // Shared Link Arrival State
  const [sharedPayload, setSharedPayload] = useState<SharePayload | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const jamCode = params.get('jam');
    const shareId = params.get('share');
    const encodedShare = params.get('s');

    if (jamCode) {
      setView('jam');
      void jam.joinRoom(jamCode);
    } else if (shareId) {
      fetch(`/api/shares/${encodeURIComponent(shareId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: {share?: SharePayload} | null) => {
          if (data?.share) {
            setSharedPayload(data.share);
            setView('shared');
          }
        })
        .catch(() => {});
    } else if (encodedShare) {
      try {
        const decoded = JSON.parse(
          decodeURIComponent(escape(atob(encodedShare)))
        ) as {
          type?: 'playlist' | 'track';
          title?: string;
          description?: string;
          coverStyle?: string;
          tracks?: Array<{
            i: string;
            t: string;
            a: string;
            al: string;
            g: string;
            l: string;
            d: number;
            w: string;
            s: string;
            y?: string;
            src: 'itunes' | 'youtube' | 'audius' | 'csv';
            f: boolean;
          }>;
        };
        if (decoded.title && Array.isArray(decoded.tracks)) {
          setSharedPayload({
            id: 'shared-link',
            type: decoded.type || 'playlist',
            title: decoded.title,
            description: decoded.description || '',
            creator: 'Moodify Listener',
            coverStyle: decoded.coverStyle || 'emerald',
            tracks: decoded.tracks.map((x) => ({
              id: x.i,
              title: x.t,
              artist: x.a,
              album: x.al,
              genre: x.g,
              language: x.l,
              duration: x.d,
              artwork: x.w,
              streamUrl: x.s,
              youtubeVideoId: x.y,
              source: x.src || 'itunes',
              isFullTrack: Boolean(x.f ?? true),
              bitrateLabel: x.src === 'audius' ? 'High Quality' : 'Streaming Audio',
            })),
            createdAt: new Date().toISOString(),
          });
          setView('shared');
        }
      } catch {
        // ignore invalid base64 payload
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep ?jam=CODE synced in URL while inside a Jam room for seamless refresh/share
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (jam.room?.code) {
      if (params.get('jam') !== jam.room.code) {
        window.history.replaceState({}, '', `/?jam=${encodeURIComponent(jam.room.code)}`);
      }
    } else if (params.has('jam')) {
      window.history.replaceState({}, '', '/');
    }
  }, [jam.room?.code]);

  // Load Home Feed & hydrate starter playlists once if empty
  useEffect(() => {
    if (!isOnline) {
      setHomeLoading(false);
      return;
    }
    let cancelled = false;
    setHomeLoading(true);

    fetch('/api/music/home')
      .then((r) => r.json())
      .then((data: HomeFeedResponse) => {
        if (cancelled) return;
        setHomeFeed(data);
        setPlaylists((prev) =>
          prev.map((pl) => {
            if (!pl.isFeatured || pl.tracks.length > 0) return pl;
            if (pl.id === 'pl-midnight-drive') {
              return {...pl, tracks: (data.englishHits || []).slice(0, 6)};
            }
            if (pl.id === 'pl-acoustic-sessions') {
              return {...pl, tracks: (data.englishHits || []).slice(4, 10)};
            }
            if (pl.id === 'pl-global-rhythms') {
              const mixed = [
                ...(data.hindiHits || []).slice(0, 3),
                ...(data.kpopHits || []).slice(0, 3),
                ...(data.latinHits || []).slice(0, 3),
              ];
              return {...pl, tracks: mixed};
            }
            if (pl.id === 'pl-electronic-pulse') {
              return {...pl, tracks: (data.fullLength || []).slice(0, 8)};
            }
            return pl;
          })
        );
      })
      .catch(() => {
        // ignore offline fetch failure
      })
      .finally(() => {
        if (!cancelled) setHomeLoading(false);
      });

    fetch('/api/music/artists?category=All')
      .then((r) => r.json())
      .then((data: {artists?: ArtistProfile[]}) => {
        if (!cancelled && Array.isArray(data.artists)) {
          setSpotlightArtists(data.artists.slice(0, 6));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isOnline]);

  // Execute search on Explore view
  const runSearch = useCallback(
    async (q: string, genre: string, language: string, source: CatalogSource) => {
      if (!isOnline) {
        setExploreTracks(offlineRecords.map((r) => r.track));
        return;
      }
      setExploreLoading(true);
      try {
        const params = new URLSearchParams({
          q,
          genre,
          language,
          source,
        });
        const res = await fetch(`/api/music/search?${params.toString()}`);
        const data = (await res.json()) as {tracks?: Track[]};
        setExploreTracks(data.tracks || []);
      } catch {
        showToast('Could not reach catalog. Check connection or play from Offline Vault.');
      } finally {
        setExploreLoading(false);
      }
    },
    [isOnline, offlineRecords, showToast]
  );

  // Trigger Explore load when filters change or entering Explore
  useEffect(() => {
    if (view !== 'explore') return;
    const timer = window.setTimeout(() => {
      void runSearch(searchQuery, selectedGenre, selectedLanguage, selectedSource);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [view, searchQuery, selectedGenre, selectedLanguage, selectedSource, runSearch]);

  // Handlers
  const handleToggleLike = useCallback(
    (track: Track) => {
      setLikedTracks((prev) => {
        const exists = prev.some((t) => t.id === track.id);
        const next = exists ? prev.filter((t) => t.id !== track.id) : [track, ...prev];
        showToast(
          exists
            ? `Removed "${track.title}" from Liked Songs`
            : `Saved "${track.title}" to Liked Songs`
        );
        void cloud.saveLikedToCloud(next);
        void mern.saveLikedToMern(next);
        return next;
      });
    },
    [cloud, mern, showToast]
  );

  const handleToggleOffline = useCallback(
    async (track: Track) => {
      if (offlineTrackIds.has(track.id)) {
        await removeOfflineTrack(track.id);
        await refreshOfflineVault();
        showToast(`Removed "${track.title}" from Offline Vault`);
        return;
      }
      if (track.source !== 'audius' || !track.streamUrl) {
        showToast(
          `"${track.title}" streams online only. Look for downloadable tracks to save for offline playback.`
        );
        return;
      }
      if (!isOnline) {
        showToast('Turn off Offline Mode to download new tracks.');
        return;
      }
      setDownloadingIds((prev) => new Set(prev).add(track.id));
      try {
        await saveTrackOffline(track);
        await refreshOfflineVault();
        showToast(`Saved "${track.title}" for offline playback`);
      } catch {
        showToast(`Failed to download "${track.title}" for offline playback.`);
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      }
    },
    [isOnline, offlineTrackIds, refreshOfflineVault, showToast]
  );

  const handleDownloadPlaylistOffline = useCallback(
    async (tracksToSave: Track[], label: string) => {
      if (!isOnline) {
        showToast('Connect online to download tracks into Offline Vault.');
        return;
      }
      const downloadable = tracksToSave.filter(
        (t) => t.source === 'audius' && Boolean(t.streamUrl) && !offlineTrackIds.has(t.id)
      );
      if (downloadable.length === 0) {
        showToast(
          `No additional downloadable tracks found in "${label}".`
        );
        return;
      }
      showToast(`Downloading ${downloadable.length} tracks from "${label}"...`);
      let savedCount = 0;
      for (const tr of downloadable) {
        setDownloadingIds((prev) => new Set(prev).add(tr.id));
        try {
          await saveTrackOffline(tr);
          savedCount += 1;
        } catch {
          // continue others
        } finally {
          setDownloadingIds((prev) => {
            const next = new Set(prev);
            next.delete(tr.id);
            return next;
          });
        }
      }
      await refreshOfflineVault();
      showToast(`Saved ${savedCount} tracks from "${label}" for offline playback.`);
    },
    [isOnline, offlineTrackIds, refreshOfflineVault, showToast]
  );

  const handleSavePlaylist = useCallback(
    (data: {name: string; description: string; coverAccent: Playlist['coverAccent']}) => {
      if (editingPlaylist) {
        const updated: Playlist = {
          ...editingPlaylist,
          ...data,
          updatedAt: new Date().toISOString(),
        };
        setPlaylists((prev) => prev.map((pl) => (pl.id === editingPlaylist.id ? updated : pl)));
        void cloud.savePlaylistToCloud(updated);
        void mern.savePlaylistToMern(updated);
        showToast(`Updated "${data.name}"`);
        setEditingPlaylist(null);
        return;
      }

      const newId = `pl-${Date.now().toString(36)}`;
      const created: Playlist = {
        id: newId,
        name: data.name,
        description: data.description,
        coverAccent: data.coverAccent,
        tracks: pendingTrackForNewPlaylist ? [pendingTrackForNewPlaylist] : [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setPlaylists((prev) => [created, ...prev]);
      void cloud.savePlaylistToCloud(created);
      void mern.savePlaylistToMern(created);
      setPendingTrackForNewPlaylist(null);
      setSelectedPlaylistId(newId);
      setView('playlist');
      showToast(`Created playlist "${data.name}"`);
    },
    [cloud, editingPlaylist, mern, pendingTrackForNewPlaylist, showToast]
  );

  const handleToggleTrackInPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      setPlaylists((prev) =>
        prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          const exists = pl.tracks.some((t) => t.id === track.id);
          const nextTracks = exists
            ? pl.tracks.filter((t) => t.id !== track.id)
            : [...pl.tracks, track];
          const updated: Playlist = {...pl, tracks: nextTracks, updatedAt: new Date().toISOString()};
          void cloud.savePlaylistToCloud(updated);
          void mern.savePlaylistToMern(updated);
          showToast(exists ? `Removed from "${pl.name}"` : `Added to "${pl.name}"`);
          return updated;
        })
      );
    },
    [cloud, mern, showToast]
  );

  const handleDeletePlaylist = useCallback(
    (playlistId: string) => {
      setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
      void cloud.deletePlaylistFromCloud(playlistId);
      void mern.deletePlaylistFromMern(playlistId);
      setSelectedPlaylistId(null);
      setView('library');
      showToast('Playlist deleted');
    },
    [cloud, mern, showToast]
  );

  const handleImportSharedPlaylist = useCallback(
    (payload: SharePayload) => {
      const newId = `pl-shared-${Date.now().toString(36)}`;
      const imported: Playlist = {
        id: newId,
        name: payload.title,
        description: payload.description || 'Imported from Moodify Share',
        coverAccent: (payload.coverStyle as Playlist['coverAccent']) || 'emerald',
        coverImage: payload.coverImage,
        tracks: payload.tracks,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setPlaylists((prev) => [imported, ...prev]);
      void cloud.savePlaylistToCloud(imported);
      void mern.savePlaylistToMern(imported);
      setSelectedPlaylistId(newId);
      setView('playlist');
      window.history.replaceState({}, '', '/');
      showToast(`Saved "${payload.title}" to your playlists`);
    },
    [cloud, mern, showToast]
  );

  const handleSaveJamAsPlaylist = useCallback(() => {
    if (!jam.room || jam.room.queue.length === 0) return;
    const seen = new Set<string>();
    const tracks: Track[] = [];
    for (const item of jam.room.queue) {
      if (!seen.has(item.track.id)) {
        seen.add(item.track.id);
        tracks.push(item.track);
      }
    }
    const newId = `pl-jam-${Date.now().toString(36)}`;
    const created: Playlist = {
      id: newId,
      name: `${jam.room.name} (Jam)`,
      description: `Saved from Live Jam ${jam.room.code} hosted by ${jam.room.hostName}`,
      coverAccent: 'emerald',
      coverImage: tracks[0]?.artwork,
      tracks,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setPlaylists((prev) => [created, ...prev]);
    void cloud.savePlaylistToCloud(created);
    void mern.savePlaylistToMern(created);
    setSelectedPlaylistId(newId);
    setView('playlist');
    showToast(`Saved "${created.name}" (${tracks.length} tracks) to Your Library`);
  }, [cloud, jam.room, mern, showToast]);

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) || null,
    [playlists, selectedPlaylistId]
  );

  const handleOpenPlaylist = (id: string) => {
    setSelectedPlaylistId(id);
    setView('playlist');
  };

  const handleTopSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setView('explore');
  };

  // Unified playback actions that seamlessly drive Jam Room when active
  const handlePlayTrack = useCallback(
    (track: Track, list?: Track[]) => {
      if (jam.room) {
        jam.playTrack(track, list);
      } else {
        audio.playTrack(track, list);
      }
    },
    [audio, jam]
  );

  const handleTogglePlayPause = useCallback(() => {
    if (jam.room) {
      jam.togglePlayPause(!audio.isPlaying, audio.currentTime);
    } else {
      void audio.togglePlayPause();
    }
  }, [audio, jam]);

  const handlePlayNext = useCallback(() => {
    if (jam.room) {
      jam.next(jam.room.currentIndex, false);
    } else {
      audio.playNext();
    }
  }, [audio, jam]);

  const handlePlayPrevious = useCallback(() => {
    if (jam.room) {
      jam.prev();
    } else {
      audio.playPrevious();
    }
  }, [audio, jam]);

  const handleSeek = useCallback(
    (time: number) => {
      if (jam.room) {
        jam.seek(time);
      } else {
        audio.seek(time);
      }
    },
    [audio, jam]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      if (jam.room) {
        jam.addToJamQueue(track);
        showToast(`Added "${track.title}" to Jam queue`);
      } else {
        audio.addToQueue(track);
        showToast(`Added "${track.title}" to queue`);
      }
    },
    [audio, jam, showToast]
  );

  return (
    <div className="min-h-screen bg-[#070b0a] text-zinc-100 flex flex-col">
      <OfflineIndicator
        isOnline={isOnline}
        onGoToOfflineVault={() => setView('offline')}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-lg bg-[#0d1413] border border-emerald-500/45 px-4 py-2 text-xs font-medium text-zinc-100 shadow-xl"
        >
          {toastMessage}
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex flex-col w-64 shrink-0 bg-[#090f0e] border-r border-white/[0.07] p-4 pb-24">
          <div className="flex items-center justify-between px-2 pb-5 border-b border-white/[0.06]">
            <button
              type="button"
              onClick={() => setView('home')}
              className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
            >
              <span className="w-7 h-7 rounded-lg bg-emerald-500 flex items-center justify-center text-zinc-950 font-bold text-sm">
                M
              </span>
              <span className="font-display text-lg font-bold tracking-tight text-zinc-100">
                Moodify
              </span>
            </button>
          </div>

          <nav className="mt-4 space-y-1" aria-label="Main navigation">
            {(
              [
                {id: 'home', label: 'Home', icon: Home},
                {id: 'artists', label: 'Artists', icon: Mic2},
                {id: 'explore', label: 'Explore Global', icon: Compass},
                {id: 'jam', label: 'Jam Session', icon: Radio},
                {id: 'library', label: 'Your Library', icon: Library},
                {id: 'offline', label: 'Offline Vault', icon: HardDrive},
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'artists') {
                      setSelectedArtistForView(null);
                      setSelectedArtistCategory('All');
                    }
                    setView(item.id);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    {item.label}
                  </span>
                  {item.id === 'jam' && jam.room && (
                    <span className="text-[11px] font-mono-tabular text-emerald-400">
                      Live · {jam.room.participants.length}
                    </span>
                  )}
                  {item.id === 'offline' && offlineRecords.length > 0 && (
                    <span className="text-xs font-mono-tabular text-zinc-500">
                      {offlineRecords.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Language & Genre Filters in Sidebar */}
          <div className="mt-5 pt-4 border-t border-white/[0.06] space-y-2.5 px-1">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-zinc-400">Browse Filters</span>
              {(selectedLanguage !== 'All' || selectedGenre !== 'All') && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLanguage('All');
                    setSelectedGenre('All');
                  }}
                  className="text-[11px] text-emerald-400 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>

            <div className="space-y-2">
              <div>
                <label htmlFor="sidebar-language" className="sr-only">
                  Language
                </label>
                <select
                  id="sidebar-language"
                  value={selectedLanguage}
                  onChange={(e) => {
                    setSelectedLanguage(e.target.value);
                    if (view !== 'explore') setView('explore');
                  }}
                  className="w-full rounded-lg bg-[#131317] border border-white/[0.08] px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500 transition-colors"
                >
                  {GLOBAL_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang === 'All' ? 'All Languages' : lang}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="sidebar-genre" className="sr-only">
                  Genre
                </label>
                <select
                  id="sidebar-genre"
                  value={selectedGenre}
                  onChange={(e) => {
                    setSelectedGenre(e.target.value);
                    if (view !== 'explore') setView('explore');
                  }}
                  className="w-full rounded-lg bg-[#131317] border border-white/[0.08] px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500 transition-colors"
                >
                  {GLOBAL_GENRES.map((genre) => (
                    <option key={genre} value={genre}>
                      {genre === 'All' ? 'All Genres' : genre}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Custom Playlists Section */}
          <div className="mt-5 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between px-2 mb-2">
              <span className="text-xs font-semibold text-zinc-400">Playlists</span>
              <button
                type="button"
                onClick={() => {
                  setEditingPlaylist(null);
                  setPendingTrackForNewPlaylist(null);
                  setPlaylistModalOpen(true);
                }}
                className="p-1.5 rounded-md text-zinc-400 hover:text-emerald-400 hover:bg-white/5 transition-colors"
                title="Create new playlist"
                aria-label="Create new playlist"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1 pr-1">
              {playlists.map((pl) => {
                const isSelected = view === 'playlist' && selectedPlaylistId === pl.id;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => handleOpenPlaylist(pl.id)}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors ${
                      isSelected
                        ? 'bg-white/[0.08] text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="w-8 h-8 rounded-md overflow-hidden shrink-0 border border-white/10">
                      <ArtworkImage
                        src={pl.coverImage || pl.tracks[0]?.artwork}
                        alt={pl.name}
                        accent={pl.coverAccent}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium truncate">{pl.name}</p>
                      <p className="text-[11px] text-zinc-500 font-mono-tabular truncate">
                        {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Jam Quick Card in Sidebar */}
          {jam.room && (
            <div className="mt-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-emerald-400">
                  Live Jam · {jam.room.code}
                </span>
                <span className="text-[11px] font-mono-tabular text-zinc-400">
                  {jam.room.participants.length} in room
                </span>
              </div>
              <p className="text-xs font-medium text-zinc-100 truncate">{jam.room.name}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setView('jam')}
                  className="flex-1 py-1.5 rounded-md bg-emerald-500 text-zinc-950 text-[11px] font-semibold hover:bg-emerald-400 transition-colors"
                >
                  Open Jam
                </button>
                <button
                  type="button"
                  onClick={jam.leaveRoom}
                  className="px-2.5 py-1.5 rounded-md bg-zinc-900/90 text-zinc-300 hover:text-rose-400 text-[11px] font-medium transition-colors"
                >
                  Leave
                </button>
              </div>
            </div>
          )}

        </aside>

        {/* Main Workspace Viewport */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Simplified Top Bar: Moodify Logo, Clean Search Pill, + Create / Jam, User Menu */}
          <header className="flex items-center justify-between gap-3 sm:gap-6 px-4 sm:px-8 py-3 border-b border-white/[0.07] bg-[#070b0a]/95 lg:sticky lg:top-0 z-30">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setView('home')}
                className="lg:hidden flex items-center gap-2 font-display text-lg font-bold tracking-tight text-zinc-100 whitespace-nowrap shrink-0"
              >
                <span className="w-6 h-6 rounded-md bg-emerald-500 flex items-center justify-center text-zinc-950 font-bold text-xs">
                  M
                </span>
                <span>Moodify</span>
              </button>

              <form onSubmit={handleTopSearchSubmit} className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (view !== 'explore') setView('explore');
                  }}
                  placeholder="Search songs, artists, or moods..."
                  className="w-full rounded-full bg-[#0d1413] border border-white/[0.09] pl-10 pr-4 py-2 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
                />
              </form>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {jam.room ? (
                <button
                  type="button"
                  onClick={() => setView('jam')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap shrink-0"
                >
                  <Radio className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Jam · {jam.room.code}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlaylist(null);
                    setPendingTrackForNewPlaylist(null);
                    setPlaylistModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create</span>
                </button>
              )}

              {/* Neat User Menu */}
              <div className="relative" ref={userMenuRef}>
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  aria-label="Open account and settings menu"
                  aria-expanded={userMenuOpen}
                  className="inline-flex items-center gap-1.5 pl-1.5 pr-2.5 py-1.5 rounded-full bg-[#0d1413] border border-white/10 text-xs font-medium text-zinc-200 hover:bg-zinc-800/80 transition-colors shrink-0"
                >
                  {cloud.user?.photoURL ? (
                    <img
                      src={cloud.user.photoURL}
                      alt={cloud.user.displayName || 'Account'}
                      className="w-6 h-6 rounded-full object-cover"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                      <User className="w-3.5 h-3.5" />
                    </span>
                  )}
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-xl bg-[#0e1715] border border-white/10 shadow-2xl p-2 z-50 space-y-1">
                    <div className="px-3 py-2 border-b border-white/[0.07]">
                      <p className="text-xs font-semibold text-zinc-100 truncate">
                        {cloud.user?.displayName || 'Moodify Listener'}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {cloud.user
                          ? cloud.syncing
                            ? 'Syncing library...'
                            : 'Cloud Sync active'
                          : 'Sign in to sync across devices'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setView('jam');
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-zinc-200 hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="flex items-center gap-2.5">
                        <Radio className="w-3.5 h-3.5 text-emerald-400" />
                        {jam.room ? `Open Jam (${jam.room.code})` : 'Start or Join Jam'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setEditingPlaylist(null);
                        setPendingTrackForNewPlaylist(null);
                        setPlaylistModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-zinc-200 hover:bg-white/[0.06] transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 text-emerald-400" />
                      <span>New Playlist</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setStudioTab('eq');
                        setStudioMinimized(false);
                        setStudioOpen(true);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-zinc-200 hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="flex items-center gap-2.5">
                        <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                        Sound &amp; Sleep Timer
                      </span>
                      {audio.isEqActive && (
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setView('offline');
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-zinc-200 hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="flex items-center gap-2.5">
                        <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
                        Offline Vault
                      </span>
                      {offlineRecords.length > 0 && (
                        <span className="text-[11px] font-mono-tabular text-zinc-400">
                          {offlineRecords.length}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setManualOfflineMode((v) => !v)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-zinc-200 hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="flex items-center gap-2.5">
                        {manualOfflineMode ? (
                          <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                        ) : (
                          <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                        {manualOfflineMode ? 'Offline Mode On' : 'Online Streaming'}
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {manualOfflineMode ? 'On' : 'Live'}
                      </span>
                    </button>

                    <div className="pt-1 border-t border-white/[0.07] space-y-1">
                      <div className="px-1">
                        <PWAInstallButton />
                      </div>
                      {cloud.user ? (
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            void cloud.signOutUser();
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-zinc-300 hover:text-rose-400 hover:bg-white/[0.05] transition-colors"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Sign Out</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            void cloud.signInWithGoogle();
                          }}
                          disabled={cloud.syncing}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-emerald-300 hover:bg-emerald-500/10 transition-colors"
                        >
                          <span className="flex items-center gap-2.5">
                            <Cloud className="w-3.5 h-3.5" />
                            <span>{cloud.syncing ? 'Signing in...' : 'Sign in with Google'}</span>
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Scrollable Content */}
          <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 pb-36 lg:pb-28 max-w-[1400px] w-full mx-auto space-y-10">
            {/* HOME VIEW */}
            {view === 'home' && (
              <>
                {/* Clean Nocturnal Emerald Hero Section */}
                <section className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden bg-gradient-to-br from-[#081c17] via-[#0c1413] to-[#090d0c] border border-emerald-500/20 items-stretch">
                  <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between gap-6">
                    <div className="space-y-4">
                      <p className="text-xs font-semibold tracking-wide text-emerald-400">
                        Stream. Jam. Offline. Free.
                      </p>
                      <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-zinc-100 leading-[1.12] [text-wrap:balance]">
                        Music for every shade of you. Your vibe, synced.
                      </h1>
                      <p className="text-sm sm:text-base text-zinc-300 max-w-xl leading-relaxed">
                        Discover songs across moods, languages, and artists, jam live with friends,
                        and let AI score your moment.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          const first = homeFeed?.fullLength?.[0] || homeFeed?.englishHits?.[0];
                          if (first) {
                            handlePlayTrack(first, homeFeed?.fullLength || [first]);
                          } else {
                            setView('explore');
                          }
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 text-zinc-950 text-xs sm:text-sm font-semibold hover:bg-emerald-400 transition-colors whitespace-nowrap"
                      >
                        <Play className="w-4 h-4 fill-zinc-950" />
                        Start Listening
                      </button>
                      <button
                        type="button"
                        onClick={() => setView('jam')}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#101c1a] border border-white/10 text-zinc-100 text-xs sm:text-sm font-medium hover:bg-[#152422] transition-colors whitespace-nowrap"
                      >
                        <Radio className="w-4 h-4 text-emerald-400" />
                        {jam.room ? `In Jam · ${jam.room.code}` : 'Jam With Friends'}
                      </button>
                    </div>
                  </div>

                  <div className="lg:col-span-5 min-h-[240px] lg:min-h-[340px] relative bg-[#06120f]">
                    <ArtworkImage
                      src={HERO_POSTER_IMAGE}
                      alt="Moodify nocturnal soundwave showcase"
                      className="w-full h-full object-cover object-center"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#091512] via-transparent to-transparent lg:bg-gradient-to-r lg:from-[#091512]/85 lg:via-transparent lg:to-transparent" />
                  </div>
                </section>

                {/* AI Vibe & Scene DJ */}
                <VibeDjBar
                  currentTrack={audio.currentTrack}
                  isPlaying={audio.isPlaying}
                  resolvingTrackId={audio.resolvingTrackId}
                  inJamRoom={Boolean(jam.room)}
                  onPlayTrack={handlePlayTrack}
                  onTogglePlayPause={handleTogglePlayPause}
                  onShiftUpcomingQueue={(nextTracks) => {
                    if (!jam.room) {
                      audio.replaceUpcomingQueue(nextTracks);
                    }
                  }}
                  onApplyEqPreset={(presetId) => audio.applyEqPreset(presetId)}
                  onSaveAsPlaylist={(title, description, tracks) => {
                    const newId = `pl-vibe-${Date.now().toString(36)}`;
                    const created: Playlist = {
                      id: newId,
                      name: title,
                      description,
                      coverAccent: 'emerald',
                      coverImage: tracks[0]?.artwork,
                      tracks,
                      createdAt: new Date().toISOString(),
                      updatedAt: new Date().toISOString(),
                    };
                    setPlaylists((prev) => [created, ...prev]);
                    void cloud.savePlaylistToCloud(created);
                    void mern.savePlaylistToMern(created);
                    setSelectedPlaylistId(newId);
                    setView('playlist');
                    showToast(`Saved "${title}" to Your Library`);
                  }}
                  onStartJamWithMix={(title, tracks) => {
                    if (tracks.length === 0) return;
                    if (jam.room) {
                      jam.addBatchToJamQueue(tracks);
                      showToast(`Added "${title}" to Live Jam queue`);
                      setView('jam');
                    } else {
                      void jam.createRoom({
                        roomName: title,
                        hostName: jam.displayName || cloud.user?.displayName || 'Host',
                        isPublic: true,
                        guestsCanControl: true,
                        initialTrack: tracks[0],
                        initialQueue: tracks,
                      });
                      setView('jam');
                    }
                  }}
                  onNotify={showToast}
                />

                {/* Artist Categories & Spotlight */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="text-lg sm:text-xl font-bold text-zinc-100">
                      Artist Spotlight
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedArtistForView(null);
                        setSelectedArtistCategory('All');
                        setView('artists');
                      }}
                      className="text-xs font-medium text-emerald-400 hover:underline whitespace-nowrap"
                    >
                      See all
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {ARTIST_CATEGORY_TABS.slice(0, 6).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setSelectedArtistForView(null);
                          setSelectedArtistCategory(cat);
                          setView('artists');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#0d1413] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  {spotlightArtists.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                      {spotlightArtists.slice(0, 6).map((artist) => (
                        <button
                          key={artist.slug}
                          type="button"
                          onClick={() => {
                            setSelectedArtistForView(artist);
                            setView('artists');
                          }}
                          className="group rounded-xl bg-[#0d1413] border border-white/[0.07] p-3.5 hover:bg-[#121c1a] hover:border-emerald-500/35 transition-colors text-left flex flex-col"
                        >
                          <div className="aspect-square rounded-full overflow-hidden bg-zinc-900 border border-white/10">
                            <ArtworkImage
                              src={artist.artwork}
                              alt={artist.name}
                              accent={artist.accent}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          </div>
                          <p className="mt-3 text-sm font-semibold text-zinc-100 truncate group-hover:text-emerald-300">
                            {artist.name}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                            {artist.category}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Curated Playlists */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg sm:text-xl font-bold text-zinc-100">
                      Featured Playlists
                    </h2>
                    <button
                      type="button"
                      onClick={() => setView('library')}
                      className="text-xs font-medium text-emerald-400 hover:underline whitespace-nowrap"
                    >
                      See all
                    </button>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {playlists.slice(0, 4).map((pl) => (
                      <div
                        key={pl.id}
                        className="group rounded-xl bg-[#131317] border border-white/[0.07] p-3.5 hover:bg-[#19191f] hover:border-white/[0.12] transition-colors flex flex-col"
                      >
                        <div className="relative aspect-square rounded-lg overflow-hidden bg-zinc-900 border border-white/[0.06]">
                          <ArtworkImage
                            src={pl.coverImage || pl.tracks[0]?.artwork}
                            alt={pl.name}
                            accent={pl.coverAccent}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (pl.tracks.length > 0) {
                                handlePlayTrack(pl.tracks[0], pl.tracks);
                              } else {
                                handleOpenPlaylist(pl.id);
                              }
                            }}
                            className="absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-opacity hover:bg-emerald-400"
                            aria-label={`Play ${pl.name}`}
                          >
                            <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenPlaylist(pl.id)}
                          className="mt-3 text-left"
                        >
                          <p className="text-sm font-semibold text-zinc-100 truncate">{pl.name}</p>
                          <p className="text-xs text-zinc-400 line-clamp-1 mt-0.5">
                            {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                          </p>
                        </button>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Jump Back In (Recently Played) */}
                {recentUniqueTracks.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg sm:text-xl font-bold text-zinc-100">
                        Jump Back In
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setLibraryTab('history');
                          setView('library');
                        }}
                        className="text-xs font-medium text-emerald-400 hover:underline whitespace-nowrap"
                      >
                        See all
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                      {recentUniqueTracks.slice(0, 6).map((track) => (
                        <TrackCard
                          key={`recent-${track.id}`}
                          track={track}
                          isActive={audio.currentTrack?.id === track.id}
                          isPlaying={audio.isPlaying}
                          isResolving={audio.resolvingTrackId === track.id}
                          isOfflineSaved={offlineTrackIds.has(track.id)}
                          isDownloadingOffline={downloadingIds.has(track.id)}
                          onPlay={() =>
                            audio.currentTrack?.id === track.id
                              ? handleTogglePlayPause()
                              : handlePlayTrack(track, recentUniqueTracks)
                          }
                          onToggleOffline={() => void handleToggleOffline(track)}
                          onAddToPlaylist={() => setAddToPlaylistTrack(track)}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Fresh Releases */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg sm:text-xl font-bold text-zinc-100">
                      Fresh Releases
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSource('audius');
                        setView('explore');
                      }}
                      className="text-xs font-medium text-emerald-400 hover:underline whitespace-nowrap"
                    >
                      See all
                    </button>
                  </div>

                  {homeLoading ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                      {Array.from({length: 6}).map((_, i) => (
                        <div
                          key={i}
                          className="rounded-xl bg-[#131317] border border-white/[0.06] p-3 animate-pulse space-y-3"
                        >
                          <div className="aspect-square rounded-lg bg-zinc-800" />
                          <div className="h-3.5 bg-zinc-800 rounded w-3/4" />
                          <div className="h-3 bg-zinc-800 rounded w-1/2" />
                        </div>
                      ))}
                    </div>
                  ) : !isOnline ? (
                    <div className="rounded-xl bg-[#131317] border border-white/[0.08] p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-zinc-100">
                          You are in Offline Mode
                        </p>
                        <p className="text-xs text-zinc-400 mt-1">
                          {offlineRecords.length} saved tracks are ready to play from your Offline Vault.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setView('offline')}
                        className="px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400"
                      >
                        Open Offline Vault
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                      {(homeFeed?.fullLength || []).slice(0, 6).map((track) => (
                        <TrackCard
                          key={track.id}
                          track={track}
                          isActive={audio.currentTrack?.id === track.id}
                          isPlaying={audio.isPlaying}
                          isResolving={audio.resolvingTrackId === track.id}
                          isOfflineSaved={offlineTrackIds.has(track.id)}
                          isDownloadingOffline={downloadingIds.has(track.id)}
                          onPlay={() =>
                            audio.currentTrack?.id === track.id
                              ? handleTogglePlayPause()
                              : handlePlayTrack(track, homeFeed?.fullLength || [track])
                          }
                          onToggleOffline={() => void handleToggleOffline(track)}
                          onAddToPlaylist={() => setAddToPlaylistTrack(track)}
                        />
                      ))}
                    </div>
                  )}
                </section>

                {/* Listen Across Languages */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg sm:text-xl font-bold text-zinc-100">
                      Listen Across Languages
                    </h2>
                    <button
                      type="button"
                      onClick={() => setView('explore')}
                      className="text-xs font-medium text-emerald-400 hover:underline whitespace-nowrap"
                    >
                      See all
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {GLOBAL_LANGUAGES.filter((l) => l !== 'All')
                      .slice(0, 6)
                      .map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => {
                            setSelectedLanguage(lang);
                            setSelectedGenre('All');
                            setView('explore');
                          }}
                          className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl bg-[#131317] border border-white/[0.07] hover:border-emerald-500/40 hover:bg-[#19191f] transition-colors text-left"
                        >
                          <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span className="text-xs font-medium text-zinc-200 truncate">{lang}</span>
                        </button>
                      ))}
                  </div>
                </section>
              </>
            )}

            {/* ARTISTS CATEGORY DIRECTORY VIEW */}
            {view === 'artists' && (
              <ArtistsView
                initialArtist={selectedArtistForView}
                initialCategory={selectedArtistCategory}
                currentTrack={audio.currentTrack}
                isPlaying={audio.isPlaying}
                resolvingTrackId={audio.resolvingTrackId}
                isOnline={isOnline}
                likedIds={likedIds}
                offlineTrackIds={offlineTrackIds}
                downloadingIds={downloadingIds}
                inJamRoom={Boolean(jam.room)}
                onPlayTrack={handlePlayTrack}
                onTogglePlayPause={handleTogglePlayPause}
                onToggleLike={handleToggleLike}
                onToggleOffline={(track) => void handleToggleOffline(track)}
                onDownloadArtistOffline={(tracks, artistName) =>
                  void handleDownloadPlaylistOffline(tracks, artistName)
                }
                onAddToPlaylist={(track) => setAddToPlaylistTrack(track)}
                onAddToQueue={handleAddToQueue}
                onShareTrack={(track) => setShareTarget(buildShareTargetFromTrack(track))}
                onStartJamWithArtist={(tracks, artistName) => {
                  if (tracks.length === 0) return;
                  if (jam.room) {
                    jam.addBatchToJamQueue(tracks.slice(0, 6));
                    showToast(`Queued ${artistName} tracks into Live Jam`);
                    setView('jam');
                  } else {
                    void jam.createRoom({
                      roomName: `${artistName} Jam`,
                      hostName: jam.displayName || cloud.user?.displayName || 'Host',
                      isPublic: true,
                      guestsCanControl: true,
                      initialTrack: tracks[0] || null,
                      initialQueue: tracks.slice(0, 8),
                    });
                    setView('jam');
                  }
                }}
              />
            )}

            {/* EXPLORE & GLOBAL SEARCH VIEW */}
            {view === 'explore' && (
              <section className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-zinc-100">
                      Explore Global Catalog
                    </h1>
                    <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                      Search any artist, song, album, genre, or language free of cost
                    </p>
                  </div>

                  {exploreTracks.length > 0 && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePlayTrack(exploreTracks[0], exploreTracks)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-zinc-950" />
                        Play Results
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleDownloadPlaylistOffline(
                            exploreTracks.slice(0, 8),
                            searchQuery || `${selectedLanguage} ${selectedGenre}`
                          )
                        }
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-400" />
                        Save Top 8 Offline
                      </button>
                    </div>
                  )}
                </div>

                {/* Compact Source Tabs & Mobile Filter Toggle */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded-lg border border-white/[0.06] overflow-x-auto">
                      {(
                        [
                          {id: 'all', label: 'All Songs'},
                          {id: 'itunes', label: 'Top Catalog'},
                          {id: 'csv', label: 'Classic Catalog'},
                          {id: 'audius', label: 'Offline Ready'},
                        ] as const
                      ).map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => setSelectedSource(src.id)}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            selectedSource === src.id
                              ? 'bg-zinc-800 text-emerald-400'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {src.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-3">
                      {(selectedLanguage !== 'All' || selectedGenre !== 'All') && (
                        <span className="text-xs text-zinc-400">
                          {[selectedLanguage !== 'All' ? selectedLanguage : null, selectedGenre !== 'All' ? selectedGenre : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}

                      {(searchQuery || selectedGenre !== 'All' || selectedLanguage !== 'All') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setSelectedGenre('All');
                            setSelectedLanguage('All');
                            setSelectedSource('all');
                          }}
                          className="text-xs text-emerald-400 hover:underline transition-colors whitespace-nowrap"
                        >
                          Reset
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setMobileFiltersOpen((v) => !v)}
                        className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                        Filters
                      </button>
                    </div>
                  </div>

                  {/* Mobile-only collapsible Language & Genre selects */}
                  {mobileFiltersOpen && (
                    <div className="lg:hidden grid grid-cols-2 gap-2.5 pt-1">
                      <select
                        value={selectedLanguage}
                        onChange={(e) => setSelectedLanguage(e.target.value)}
                        aria-label="Filter by language"
                        className="w-full rounded-lg bg-[#131317] border border-white/[0.08] px-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500"
                      >
                        {GLOBAL_LANGUAGES.map((lang) => (
                          <option key={lang} value={lang}>
                            {lang === 'All' ? 'All Languages' : lang}
                          </option>
                        ))}
                      </select>

                      <select
                        value={selectedGenre}
                        onChange={(e) => setSelectedGenre(e.target.value)}
                        aria-label="Filter by genre"
                        className="w-full rounded-lg bg-[#131317] border border-white/[0.08] px-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500"
                      >
                        {GLOBAL_GENRES.map((genre) => (
                          <option key={genre} value={genre}>
                            {genre === 'All' ? 'All Genres' : genre}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {/* Results List */}
                {exploreLoading ? (
                  <div className="space-y-2">
                    {Array.from({length: 8}).map((_, i) => (
                      <div
                        key={i}
                        className="h-14 rounded-lg bg-[#131317] border border-white/[0.05] animate-pulse"
                      />
                    ))}
                  </div>
                ) : exploreTracks.length === 0 ? (
                  <div className="rounded-xl bg-[#131317] border border-white/[0.07] p-10 text-center space-y-3">
                    <p className="text-sm font-semibold text-zinc-200">
                      No matching tracks found
                    </p>
                    <p className="text-xs text-zinc-400">
                      Try another artist name, genre, or switch language back to All.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {exploreTracks.map((track, idx) => (
                      <TrackRow
                        key={track.id}
                        track={track}
                        index={idx}
                        isActive={audio.currentTrack?.id === track.id}
                        isPlaying={audio.isPlaying}
                        isResolving={audio.resolvingTrackId === track.id}
                        isLiked={likedIds.has(track.id)}
                        isOfflineSaved={offlineTrackIds.has(track.id)}
                        isDownloadingOffline={downloadingIds.has(track.id)}
                        onPlay={() =>
                          audio.currentTrack?.id === track.id
                            ? handleTogglePlayPause()
                            : handlePlayTrack(track, exploreTracks)
                        }
                        onToggleLike={() => handleToggleLike(track)}
                        onToggleOffline={() => void handleToggleOffline(track)}
                        onAddToPlaylist={() => setAddToPlaylistTrack(track)}
                        onAddToQueue={() => handleAddToQueue(track)}
                        onShare={() => setShareTarget(buildShareTargetFromTrack(track))}
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* JAM SESSION VIEW */}
            {view === 'jam' && (
              <JamRoomView
                room={jam.room}
                publicRooms={jam.publicRooms}
                publicRoomsLoading={jam.publicRoomsLoading}
                connectionStatus={jam.connectionStatus}
                isBusy={jam.isBusy}
                isHost={jam.isHost}
                canControlPlayback={jam.canControlPlayback}
                displayName={jam.displayName}
                currentUserId={jam.userId}
                localCurrentTrack={audio.currentTrack}
                localQueue={audio.queue}
                audioCurrentTime={audio.currentTime}
                audioDuration={audio.duration}
                audioIsPlaying={audio.isPlaying}
                audioUnlockNeeded={audio.audioUnlockNeeded}
                onRefreshPublicRooms={() => void jam.fetchPublicRooms()}
                onCreateRoom={jam.createRoom}
                onJoinRoom={jam.joinRoom}
                onLeaveRoom={jam.leaveRoom}
                onUnlockAudio={() => {
                  const pos = jam.room ? jam.getEffectivePosition(jam.room) : undefined;
                  void audio.unlockAudio(pos);
                }}
                onTogglePlayPause={handleTogglePlayPause}
                onNext={handlePlayNext}
                onPrev={handlePlayPrevious}
                onSeek={handleSeek}
                onPlayQueueIndex={jam.playQueueIndex}
                onPlayTrackInJam={(track) => jam.playTrack(track)}
                onAddToJamQueue={(track) => {
                  jam.addToJamQueue(track);
                  showToast(`Added "${track.title}" to Jam queue`);
                }}
                onVoteQueueItem={jam.voteQueueItem}
                onSaveJamAsPlaylist={handleSaveJamAsPlaylist}
                onRemoveFromJamQueue={jam.removeFromJamQueue}
                onToggleGuestsCanControl={(allowed) => jam.updateSettings({guestsCanControl: allowed})}
                onSendChat={jam.sendChatMessage}
                onExploreMore={() => setView('explore')}
                onNotify={showToast}
              />
            )}

            {/* LIBRARY VIEW */}
            {view === 'library' && (
              <section className="space-y-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-zinc-100">
                      Your Library
                    </h1>
                    <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                      {playlists.length} playlists · {likedTracks.length} liked songs ·{' '}
                      {history.length} plays logged · {offlineRecords.length} saved offline
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded-lg border border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => setLibraryTab('collections')}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          libraryTab === 'collections'
                            ? 'bg-zinc-800 text-emerald-400'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Collections &amp; Liked
                      </button>
                      <button
                        type="button"
                        onClick={() => setLibraryTab('history')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          libraryTab === 'history'
                            ? 'bg-zinc-800 text-emerald-400'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        History &amp; Stats
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setView('offline')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 transition-colors whitespace-nowrap"
                    >
                      <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
                      Offline Vault
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPlaylist(null);
                        setPendingTrackForNewPlaylist(null);
                        setPlaylistModalOpen(true);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      Create Playlist
                    </button>
                  </div>
                </div>

                {libraryTab === 'collections' ? (
                  <>
                    {/* Custom Playlists Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {playlists.map((pl) => {
                        const accentObj =
                          PLAYLIST_ACCENTS.find((a) => a.id === pl.coverAccent) || PLAYLIST_ACCENTS[0];
                        return (
                          <div
                            key={pl.id}
                            className="rounded-xl bg-[#131317] border border-white/[0.07] p-4 flex items-center gap-4 hover:border-white/[0.14] transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => handleOpenPlaylist(pl.id)}
                              className={`w-20 h-20 rounded-lg overflow-hidden shrink-0 bg-gradient-to-br ${accentObj.gradient} border border-white/10`}
                            >
                              <ArtworkImage
                                src={pl.coverImage || pl.tracks[0]?.artwork}
                                alt={pl.name}
                                accent={pl.coverAccent}
                              />
                            </button>
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => handleOpenPlaylist(pl.id)}
                                className="text-left block w-full"
                              >
                                <h3 className="text-sm font-bold text-zinc-100 truncate">{pl.name}</h3>
                                <p className="text-xs text-zinc-400 truncate mt-0.5">
                                  {pl.description}
                                </p>
                                <p className="text-[11px] font-mono-tabular text-zinc-500 mt-1.5">
                                  {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                                </p>
                              </button>
                              <div className="flex items-center gap-2 mt-2">
                                {pl.tracks.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handlePlayTrack(pl.tracks[0], pl.tracks)}
                                    className="text-xs font-medium text-emerald-400 hover:underline"
                                  >
                                    Play
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setShareTarget(buildShareTargetFromPlaylist(pl))}
                                  className="text-xs font-medium text-zinc-400 hover:text-zinc-200"
                                >
                                  Share
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Liked Songs */}
                    <div className="space-y-3 pt-4 border-t border-white/[0.07]">
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
                          <Heart className="w-4 h-4 text-emerald-400 fill-emerald-400" />
                          Liked Songs ({likedTracks.length})
                        </h2>
                        {likedTracks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handlePlayTrack(likedTracks[0], likedTracks)}
                            className="text-xs font-medium text-emerald-400 hover:underline"
                          >
                            Play All Liked
                          </button>
                        )}
                      </div>

                      {likedTracks.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4">
                          Tap the heart icon on any track to collect your favorites here.
                        </p>
                      ) : (
                        <div className="space-y-1">
                          {likedTracks.map((track, idx) => (
                            <TrackRow
                              key={track.id}
                              track={track}
                              index={idx}
                              isActive={audio.currentTrack?.id === track.id}
                              isPlaying={audio.isPlaying}
                              isResolving={audio.resolvingTrackId === track.id}
                              isLiked={true}
                              isOfflineSaved={offlineTrackIds.has(track.id)}
                              isDownloadingOffline={downloadingIds.has(track.id)}
                              onPlay={() => handlePlayTrack(track, likedTracks)}
                              onToggleLike={() => handleToggleLike(track)}
                              onToggleOffline={() => void handleToggleOffline(track)}
                              onAddToPlaylist={() => setAddToPlaylistTrack(track)}
                              onAddToQueue={() => handleAddToQueue(track)}
                              onShare={() => setShareTarget(buildShareTargetFromTrack(track))}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  /* Listening History & Personal Stats Tab */
                  <div className="space-y-6">
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="rounded-xl bg-[#131317] border border-white/[0.07] p-4">
                        <p className="text-xs text-zinc-400">Tracks Played</p>
                        <p className="text-2xl font-bold font-mono-tabular text-zinc-100 mt-1">
                          {listeningStats.totalPlays}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#131317] border border-white/[0.07] p-4">
                        <p className="text-xs text-zinc-400">Listening Time</p>
                        <p className="text-2xl font-bold font-mono-tabular text-emerald-400 mt-1">
                          {listeningStats.totalMinutes}m
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#131317] border border-white/[0.07] p-4">
                        <p className="text-xs text-zinc-400">Top Artist</p>
                        <p className="text-lg font-bold text-zinc-100 truncate mt-1">
                          {listeningStats.topArtist}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#131317] border border-white/[0.07] p-4">
                        <p className="text-xs text-zinc-400">Top Genre</p>
                        <p className="text-lg font-bold text-zinc-100 truncate mt-1">
                          {listeningStats.topGenre}
                        </p>
                      </div>
                    </div>

                    {(listeningStats.topGenres.length > 0 ||
                      listeningStats.topLanguages.length > 0) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="rounded-xl bg-[#131317] border border-white/[0.07] p-5 space-y-3">
                          <h2 className="text-sm font-bold text-zinc-100">Top Genres</h2>
                          <div className="space-y-2.5">
                            {listeningStats.topGenres.map(([genre, count]) => {
                              const max = listeningStats.topGenres[0]?.[1] || 1;
                              return (
                                <div key={genre} className="space-y-1">
                                  <div className="flex justify-between text-xs">
                                    <span className="text-zinc-200">{genre}</span>
                                    <span className="font-mono-tabular text-zinc-400">
                                      {count} plays
                                    </span>
                                  </div>
                                  <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                                    <div
                                      className="h-full bg-emerald-500 rounded-full"
                                      style={{width: `${Math.max(12, (count / max) * 100)}%`}}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#131317] border border-white/[0.07] p-5 space-y-3">
                          <h2 className="text-sm font-bold text-zinc-100">Top Languages</h2>
                          <div className="space-y-2.5">
                            {listeningStats.topLanguages.map(([lang, count]) => {
                              const max = listeningStats.topLanguages[0]?.[1] || 1;
                              return (
                                <div key={lang} className="space-y-1">
                                  <div className="flex justify-between text-xs">
                                    <span className="text-zinc-200">{lang}</span>
                                    <span className="font-mono-tabular text-zinc-400">
                                      {count} plays
                                    </span>
                                  </div>
                                  <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                                    <div
                                      className="h-full bg-emerald-500 rounded-full"
                                      style={{width: `${Math.max(12, (count / max) * 100)}%`}}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="space-y-3 pt-2 border-t border-white/[0.07]">
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
                          <Clock className="w-4 h-4 text-emerald-400" />
                          Recently Played ({history.length})
                        </h2>
                        {history.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setHistory([]);
                              void mern.clearHistoryInMern();
                              showToast('Cleared listening history');
                            }}
                            className="text-xs text-zinc-400 hover:text-rose-400"
                          >
                            Clear History
                          </button>
                        )}
                      </div>

                      {history.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4">
                          Play any song to start tracking your listening history and personal stats.
                        </p>
                      ) : (
                        <div className="space-y-1">
                          {history.slice(0, 40).map((entry, idx) => (
                            <TrackRow
                              key={entry.id}
                              track={entry.track}
                              index={idx}
                              isActive={audio.currentTrack?.id === entry.track.id}
                              isPlaying={audio.isPlaying}
                              isResolving={audio.resolvingTrackId === entry.track.id}
                              isLiked={likedIds.has(entry.track.id)}
                              isOfflineSaved={offlineTrackIds.has(entry.track.id)}
                              isDownloadingOffline={downloadingIds.has(entry.track.id)}
                              onPlay={() =>
                                handlePlayTrack(
                                  entry.track,
                                  recentUniqueTracks.length > 0 ? recentUniqueTracks : [entry.track]
                                )
                              }
                              onToggleLike={() => handleToggleLike(entry.track)}
                              onToggleOffline={() => void handleToggleOffline(entry.track)}
                              onAddToPlaylist={() => setAddToPlaylistTrack(entry.track)}
                              onAddToQueue={() => handleAddToQueue(entry.track)}
                              onShare={() => setShareTarget(buildShareTargetFromTrack(entry.track))}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* PLAYLIST DETAIL VIEW */}
            {view === 'playlist' && activePlaylist && (
              <section className="space-y-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-end gap-6 rounded-2xl bg-[#121216] border border-white/[0.08] p-6">
                  <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-zinc-900">
                    <ArtworkImage
                      src={activePlaylist.coverImage || activePlaylist.tracks[0]?.artwork}
                      alt={activePlaylist.name}
                      accent={activePlaylist.coverAccent}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-3">
                    <p className="text-xs font-medium text-emerald-400">Custom Playlist</p>
                    <h1 className="font-display text-2xl sm:text-4xl font-bold text-zinc-100 tracking-tight">
                      {activePlaylist.name}
                    </h1>
                    <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl">
                      {activePlaylist.description}
                    </p>
                    <p className="text-xs font-mono-tabular text-zinc-500">
                      {activePlaylist.tracks.length}{' '}
                      {activePlaylist.tracks.length === 1 ? 'track' : 'tracks'} ·{' '}
                      {formatDuration(
                        activePlaylist.tracks.reduce((sum, t) => sum + (t.duration || 0), 0)
                      )}
                    </p>

                    <div className="flex flex-wrap items-center gap-2.5 pt-2">
                      <button
                        type="button"
                        disabled={activePlaylist.tracks.length === 0}
                        onClick={() =>
                          activePlaylist.tracks[0] &&
                          handlePlayTrack(activePlaylist.tracks[0], activePlaylist.tracks)
                        }
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-40 transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-zinc-950" />
                        Play Playlist
                      </button>

                      <button
                        type="button"
                        disabled={activePlaylist.tracks.length === 0}
                        onClick={() =>
                          void handleDownloadPlaylistOffline(
                            activePlaylist.tracks,
                            activePlaylist.name
                          )
                        }
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 disabled:opacity-40 transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-400" />
                        Download Offline
                      </button>

                      <button
                        type="button"
                        disabled={activePlaylist.tracks.length === 0}
                        onClick={() =>
                          setShareTarget(buildShareTargetFromPlaylist(activePlaylist))
                        }
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 disabled:opacity-40 transition-colors whitespace-nowrap"
                      >
                        <Share2 className="w-3.5 h-3.5 text-emerald-400" />
                        Share Playlist
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingPlaylist(activePlaylist);
                          setPlaylistModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/5 text-xs font-medium transition-colors whitespace-nowrap"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>

                      {!activePlaylist.isFeatured && (
                        <button
                          type="button"
                          onClick={() => handleDeletePlaylist(activePlaylist.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-white/5 text-xs font-medium transition-colors whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {activePlaylist.tracks.length === 0 ? (
                  <div className="rounded-xl bg-[#131317] border border-white/[0.07] p-10 text-center space-y-3">
                    <Disc3 className="w-8 h-8 text-zinc-600 mx-auto" />
                    <p className="text-sm font-semibold text-zinc-200">
                      This playlist has no tracks yet
                    </p>
                    <p className="text-xs text-zinc-400">
                      Explore any artist, language, or genre and tap the + button to add tracks here.
                    </p>
                    <button
                      type="button"
                      onClick={() => setView('explore')}
                      className="px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400"
                    >
                      Find Tracks
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {activePlaylist.tracks.map((track, idx) => (
                      <TrackRow
                        key={track.id}
                        track={track}
                        index={idx}
                        isActive={audio.currentTrack?.id === track.id}
                        isPlaying={audio.isPlaying}
                        isResolving={audio.resolvingTrackId === track.id}
                        isLiked={likedIds.has(track.id)}
                        isOfflineSaved={offlineTrackIds.has(track.id)}
                        isDownloadingOffline={downloadingIds.has(track.id)}
                        onPlay={() =>
                          audio.currentTrack?.id === track.id
                            ? handleTogglePlayPause()
                            : handlePlayTrack(track, activePlaylist.tracks)
                        }
                        onToggleLike={() => handleToggleLike(track)}
                        onToggleOffline={() => void handleToggleOffline(track)}
                        onAddToPlaylist={() => setAddToPlaylistTrack(track)}
                        onAddToQueue={() => handleAddToQueue(track)}
                        onShare={() => setShareTarget(buildShareTargetFromTrack(track))}
                        onRemoveFromPlaylist={() =>
                          handleToggleTrackInPlaylist(activePlaylist.id, track)
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* OFFLINE VAULT VIEW */}
            {view === 'offline' && (
              <section className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl bg-[#121216] border border-white/[0.08] p-6">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-zinc-100">
                      Offline Playback Vault
                    </h1>
                    <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                      Saved songs ready to play anytime without internet
                    </p>
                    <p className="text-xs font-mono-tabular text-emerald-400 mt-2">
                      {offlineRecords.length}{' '}
                      {offlineRecords.length === 1 ? 'track' : 'tracks'} saved ·{' '}
                      {formatBytes(totalOfflineBytes)} used
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setManualOfflineMode((v) => !v)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                        manualOfflineMode
                          ? 'bg-amber-500 text-zinc-950 border-amber-400'
                          : 'bg-zinc-900 text-zinc-200 border-white/10 hover:bg-zinc-800'
                      }`}
                    >
                      {manualOfflineMode ? (
                        <WifiOff className="w-3.5 h-3.5" />
                      ) : (
                        <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                      {manualOfflineMode ? 'Disable Offline Mode' : 'Test Offline Mode'}
                    </button>

                    {offlineRecords.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const list = offlineRecords.map((r) => r.track);
                            if (list[0]) handlePlayTrack(list[0], list);
                          }}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 transition-colors whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5 fill-zinc-950" />
                          Play All Offline
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void clearAllOfflineTracks().then(() => {
                              void refreshOfflineVault();
                              showToast('Cleared Offline Vault');
                            });
                          }}
                          className="px-3.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-400 hover:text-rose-400 text-xs font-medium transition-colors whitespace-nowrap"
                        >
                          Clear Vault
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {offlineRecords.length === 0 ? (
                  <div className="rounded-xl bg-[#131317] border border-white/[0.07] p-10 text-center space-y-3">
                    <Download className="w-8 h-8 text-zinc-600 mx-auto" />
                    <p className="text-sm font-semibold text-zinc-200">
                      No offline tracks downloaded yet
                    </p>
                    <p className="text-xs text-zinc-400 max-w-md mx-auto">
                      Click the download button on any track or playlist to cache the audio locally
                      and listen anywhere without internet.
                    </p>
                    <button
                      type="button"
                      onClick={() => setView('explore')}
                      className="px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400"
                    >
                      Discover Tracks to Save
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {offlineRecords.map((rec, idx) => {
                      const offlineList = offlineRecords.map((r) => r.track);
                      return (
                        <div key={rec.id} className="flex items-center gap-2">
                          <div className="flex-1 min-w-0">
                            <TrackRow
                              track={rec.track}
                              index={idx}
                              isActive={audio.currentTrack?.id === rec.track.id}
                              isPlaying={audio.isPlaying}
                              isResolving={audio.resolvingTrackId === rec.track.id}
                              isLiked={likedIds.has(rec.track.id)}
                              isOfflineSaved={true}
                              isDownloadingOffline={false}
                              onPlay={() =>
                                audio.currentTrack?.id === rec.track.id
                                  ? handleTogglePlayPause()
                                  : handlePlayTrack(rec.track, offlineList)
                              }
                              onToggleLike={() => handleToggleLike(rec.track)}
                              onToggleOffline={() => void handleToggleOffline(rec.track)}
                              onAddToPlaylist={() => setAddToPlaylistTrack(rec.track)}
                              onAddToQueue={() => handleAddToQueue(rec.track)}
                              onShare={() => setShareTarget(buildShareTargetFromTrack(rec.track))}
                            />
                          </div>
                          <span className="hidden lg:inline-block text-xs font-mono-tabular text-zinc-500 w-16 text-right shrink-0">
                            {formatBytes(rec.sizeBytes)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* SHARED LINK VIEW */}
            {view === 'shared' && sharedPayload && (
              <section className="space-y-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-end gap-6 rounded-2xl bg-[#121216] border border-emerald-500/25 p-6">
                  <div className="w-36 h-36 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-zinc-900">
                    <ArtworkImage
                      src={sharedPayload.coverImage || sharedPayload.tracks[0]?.artwork}
                      alt={sharedPayload.title}
                    />
                  </div>
                  <div className="space-y-3 flex-1 min-w-0">
                    <p className="text-xs font-medium text-emerald-400">
                      Shared {sharedPayload.type === 'track' ? 'Track' : 'Playlist'} on Moodify
                    </p>
                    <h1 className="font-display text-2xl sm:text-4xl font-bold text-zinc-100">
                      {sharedPayload.title}
                    </h1>
                    <p className="text-xs sm:text-sm text-zinc-400">{sharedPayload.description}</p>
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          sharedPayload.tracks[0] &&
                          handlePlayTrack(sharedPayload.tracks[0], sharedPayload.tracks)
                        }
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5 fill-zinc-950" />
                        Play Now
                      </button>
                      <button
                        type="button"
                        onClick={() => handleImportSharedPlaylist(sharedPayload)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100 text-xs font-medium hover:bg-zinc-800 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5 text-emerald-400" />
                        Save to My Library
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleDownloadPlaylistOffline(
                            sharedPayload.tracks,
                            sharedPayload.title
                          )
                        }
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-400" />
                        Save Offline
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  {sharedPayload.tracks.map((track, idx) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      index={idx}
                      isActive={audio.currentTrack?.id === track.id}
                      isPlaying={audio.isPlaying}
                      isResolving={audio.resolvingTrackId === track.id}
                      isLiked={likedIds.has(track.id)}
                      isOfflineSaved={offlineTrackIds.has(track.id)}
                      isDownloadingOffline={downloadingIds.has(track.id)}
                      onPlay={() => handlePlayTrack(track, sharedPayload.tracks)}
                      onToggleLike={() => handleToggleLike(track)}
                      onToggleOffline={() => void handleToggleOffline(track)}
                      onAddToPlaylist={() => setAddToPlaylistTrack(track)}
                      onAddToQueue={() => handleAddToQueue(track)}
                      onShare={() => setShareTarget(buildShareTargetFromTrack(track))}
                    />
                  ))}
                </div>
              </section>
            )}
          </main>
        </div>
      </div>

      {/* Fixed Bottom Player + Mobile Navigation (respecting <= 15% mobile sticky height) */}
      <div className="fixed bottom-0 left-0 right-0 z-40">
        <div className={audio.currentTrack ? 'block' : 'hidden lg:block'}>
          <PlayerBar
            currentTrack={audio.currentTrack}
            isPlaying={audio.isPlaying}
            isBuffering={audio.isBuffering || Boolean(audio.resolvingTrackId)}
            currentTime={audio.currentTime}
            duration={audio.duration}
            volume={audio.volume}
            isMuted={audio.isMuted}
            shuffle={audio.shuffle}
            repeat={audio.repeat}
            playingOfflineBlob={audio.playingOfflineBlob}
            isPreviewMode={audio.isPreviewMode}
            jamRoomCode={jam.room?.code || null}
            sleepTimerActive={audio.sleepTimerMode !== 'off'}
            eqActive={audio.isEqActive}
            isLiked={audio.currentTrack ? likedIds.has(audio.currentTrack.id) : false}
            isOfflineSaved={
              audio.currentTrack ? offlineTrackIds.has(audio.currentTrack.id) : false
            }
            isDownloadingOffline={
              audio.currentTrack ? downloadingIds.has(audio.currentTrack.id) : false
            }
            onTogglePlay={handleTogglePlayPause}
            onNext={handlePlayNext}
            onPrev={handlePlayPrevious}
            onSeek={handleSeek}
            onVolumeChange={(v) => {
              audio.setIsMuted(false);
              audio.setVolume(v);
            }}
            onToggleMute={() => audio.setIsMuted(!audio.isMuted)}
            onToggleShuffle={() => audio.setShuffle(!audio.shuffle)}
            onCycleRepeat={() =>
              audio.setRepeat(
                audio.repeat === 'off' ? 'all' : audio.repeat === 'all' ? 'one' : 'off'
              )
            }
            onToggleLike={() => audio.currentTrack && handleToggleLike(audio.currentTrack)}
            onToggleOffline={() =>
              audio.currentTrack && void handleToggleOffline(audio.currentTrack)
            }
            onOpenEQ={() => {
              setStudioTab('eq');
              setStudioMinimized(false);
              setStudioOpen(true);
            }}
            onOpenQueue={() => {
              setStudioTab('queue');
              setStudioMinimized(false);
              setStudioOpen(true);
            }}
            onOpenLyrics={() => {
              setStudioTab('lyrics');
              setStudioMinimized(false);
              setStudioOpen(true);
            }}
            onOpenJam={() => setView('jam')}
            onShare={() =>
              audio.currentTrack && setShareTarget(buildShareTargetFromTrack(audio.currentTrack))
            }
          />
        </div>

        {/* Mobile Bottom Tab Bar */}
        <nav
          className="lg:hidden grid grid-cols-5 items-center h-14 bg-[#070b0a]/95 backdrop-blur-xl border-t border-white/[0.08]"
          aria-label="Mobile navigation"
        >
          {(
            [
              {id: 'home', label: 'Home', icon: Home},
              {id: 'artists', label: 'Artists', icon: Mic2},
              {id: 'explore', label: 'Explore', icon: Compass},
              {id: 'jam', label: jam.room ? 'Live Jam' : 'Jam', icon: Radio},
              {id: 'library', label: 'Library', icon: Library},
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'artists') {
                    setSelectedArtistForView(null);
                    setSelectedArtistCategory('All');
                  }
                  setView(item.id);
                }}
                className={`flex flex-col items-center justify-center h-full gap-0.5 text-[10px] font-medium transition-colors ${
                  active
                    ? 'text-emerald-400'
                    : item.id === 'jam' && jam.room
                      ? 'text-emerald-300'
                      : 'text-zinc-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Drawers & Modals */}
      <AudioStudioDrawer
        open={studioOpen}
        minimized={studioMinimized}
        initialTab={studioTab}
        onClose={() => {
          setStudioOpen(false);
          setStudioMinimized(false);
        }}
        onToggleMinimize={() => setStudioMinimized((v) => !v)}
        analyserNode={audio.analyserNode}
        isPlaying={audio.isPlaying}
        currentTrack={audio.currentTrack}
        currentTime={audio.currentTime}
        canSeek={!jam.room || jam.canControlPlayback}
        eqEnabled={audio.eqEnabled}
        eqBands={audio.eqBands}
        activePresetId={audio.activePresetId}
        customPresets={audio.customPresets}
        isEqActive={audio.isEqActive}
        isYoutubeStream={audio.isYoutubeStream}
        audioQuality={audio.audioQuality}
        crossfadeEnabled={audio.crossfadeEnabled}
        autoPlayRadio={audio.autoPlayRadio}
        sleepTimerMode={audio.sleepTimerMode}
        sleepRemainingSec={audio.sleepRemainingSec}
        queue={audio.queue}
        currentIndex={audio.currentIndex}
        onToggleEqEnabled={() => audio.setEqEnabled(!audio.eqEnabled)}
        onUpdateEqBand={audio.updateEqBand}
        onApplyPreset={audio.applyEqPreset}
        onResetEq={() => {
          audio.resetEqToFlat();
          showToast('Reset EQ to Flat Reference');
        }}
        onSaveCustomPreset={(name) => {
          const created = audio.saveCustomPreset(name);
          if (created) showToast(`Saved custom preset "${created.name}"`);
        }}
        onDeleteCustomPreset={(id) => {
          audio.deleteCustomPreset(id);
          showToast('Removed custom preset');
        }}
        onChangeQuality={audio.setAudioQuality}
        onToggleCrossfade={() => audio.setCrossfadeEnabled(!audio.crossfadeEnabled)}
        onToggleAutoPlayRadio={() => audio.setAutoPlayRadio(!audio.autoPlayRadio)}
        onChangeSleepTimer={audio.setSleepTimer}
        onSeek={handleSeek}
        onPlayQueueItem={(track, idx) => {
          if (jam.room) {
            jam.playQueueIndex(idx);
          } else {
            audio.playTrack(track, audio.queue);
          }
        }}
        onRemoveQueueItem={(idx) => {
          if (jam.room) {
            const qItem = jam.room.queue[idx];
            if (qItem) jam.removeFromJamQueue(qItem.queueId);
          } else {
            audio.removeFromQueue(idx);
          }
        }}
      />

      <CreatePlaylistModal
        open={playlistModalOpen}
        editingPlaylist={editingPlaylist}
        onClose={() => {
          setPlaylistModalOpen(false);
          setEditingPlaylist(null);
          setPendingTrackForNewPlaylist(null);
        }}
        onSave={handleSavePlaylist}
      />

      <AddToPlaylistModal
        track={addToPlaylistTrack}
        playlists={playlists}
        onClose={() => setAddToPlaylistTrack(null)}
        onToggleTrackInPlaylist={handleToggleTrackInPlaylist}
        onCreateNewPlaylistWithTrack={(track) => {
          setAddToPlaylistTrack(null);
          setPendingTrackForNewPlaylist(track);
          setEditingPlaylist(null);
          setPlaylistModalOpen(true);
        }}
      />

      <ShareModal target={shareTarget} onClose={() => setShareTarget(null)} />
    </div>
  );
}
