import {useCallback, useEffect, useRef, useState} from 'react';
import type {
  HistoryEntry,
  MernUser,
  Playlist,
  StudioPreferences,
  Track,
} from '../types/music';

const OWNER_KEY_STORAGE = 'musicfy_mern_owner_key_v1';

function getOrCreateOwnerKey(): string {
  try {
    const existing = localStorage.getItem(OWNER_KEY_STORAGE);
    if (existing && /^[a-zA-Z0-9_-]{6,80}$/.test(existing)) {
      return existing;
    }
    const created = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(OWNER_KEY_STORAGE, created);
    return created;
  } catch {
    return 'guest-default';
  }
}

interface UseMernSyncOptions {
  playlists: Playlist[];
  likedTracks: Track[];
  studioPrefs: StudioPreferences;
  onApplyMernPlaylists: (playlists: Playlist[]) => void;
  onApplyMernLiked: (tracks: Track[]) => void;
  onApplyMernHistory: (entries: HistoryEntry[]) => void;
  onApplyMernStudioPrefs: (prefs: StudioPreferences) => void;
}

export function useMernSync({
  playlists,
  likedTracks,
  studioPrefs,
  onApplyMernPlaylists,
  onApplyMernLiked,
  onApplyMernHistory,
  onApplyMernStudioPrefs,
}: UseMernSyncOptions) {
  const [ownerKey] = useState<string>(() => getOrCreateOwnerKey());
  const [mernEngine, setMernEngine] = useState<'mongodb' | 'server-store'>('server-store');
  const [mernUser, setMernUser] = useState<MernUser | null>(null);
  // Bearer token kept strictly in React memory (never persisted in localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [bootstrapped, setBootstrapped] = useState(false);

  const lastStudioJsonRef = useRef<string>('');
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  const likedRef = useRef(likedTracks);
  likedRef.current = likedTracks;

  const onApplyPlaylistsRef = useRef(onApplyMernPlaylists);
  onApplyPlaylistsRef.current = onApplyMernPlaylists;
  const onApplyLikedRef = useRef(onApplyMernLiked);
  onApplyLikedRef.current = onApplyMernLiked;
  const onApplyHistoryRef = useRef(onApplyMernHistory);
  onApplyHistoryRef.current = onApplyMernHistory;
  const onApplyStudioPrefsRef = useRef(onApplyMernStudioPrefs);
  onApplyStudioPrefsRef.current = onApplyMernStudioPrefs;

  const getHeaders = useCallback(
    (hasJson = false): Record<string, string> => {
      const h: Record<string, string> = {};
      if (hasJson) h['Content-Type'] = 'application/json';
      if (authToken) h.Authorization = `Bearer ${authToken}`;
      return h;
    },
    [authToken]
  );

  // Bootstrap persisted state from Express + MongoDB / server-store
  useEffect(() => {
    let cancelled = false;
    setBootstrapped(false);

    fetch(`/api/mern/bootstrap?ownerKey=${encodeURIComponent(ownerKey)}`, {
      headers: getHeaders(false),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            engine?: 'mongodb' | 'server-store';
            playlists?: Playlist[];
            likedTracks?: Track[] | null;
            history?: HistoryEntry[];
            studioPrefs?: StudioPreferences | null;
          } | null
        ) => {
          if (cancelled || !data) return;
          if (data.engine) setMernEngine(data.engine);

          if (Array.isArray(data.playlists) && data.playlists.length > 0) {
            onApplyPlaylistsRef.current(data.playlists);
          } else {
            // Seed initial playlists to MERN store once
            for (const pl of playlistsRef.current.slice(0, 10)) {
              if (!pl.isFeatured || pl.tracks.length > 0) {
                void fetch(`/api/mern/playlists/${encodeURIComponent(pl.id)}`, {
                  method: 'PUT',
                  headers: getHeaders(true),
                  body: JSON.stringify({ownerKey, ...pl}),
                }).catch(() => {});
              }
            }
          }

          if (Array.isArray(data.likedTracks)) {
            onApplyLikedRef.current(data.likedTracks);
          } else if (likedRef.current.length > 0) {
            void fetch('/api/mern/liked', {
              method: 'PUT',
              headers: getHeaders(true),
              body: JSON.stringify({ownerKey, tracks: likedRef.current}),
            }).catch(() => {});
          }

          if (Array.isArray(data.history) && data.history.length > 0) {
            onApplyHistoryRef.current(data.history);
          }

          if (data.studioPrefs) {
            lastStudioJsonRef.current = JSON.stringify(data.studioPrefs);
            onApplyStudioPrefsRef.current(data.studioPrefs);
          }
        }
      )
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setBootstrapped(true);
      });

    return () => {
      cancelled = true;
    };
  }, [getHeaders, ownerKey]);

  const savePlaylistToMern = useCallback(
    async (pl: Playlist) => {
      try {
        await fetch(`/api/mern/playlists/${encodeURIComponent(pl.id)}`, {
          method: 'PUT',
          headers: getHeaders(true),
          body: JSON.stringify({ownerKey, ...pl}),
        });
      } catch {
        // Offline / transient network errors safely preserve local state
      }
    },
    [getHeaders, ownerKey]
  );

  const deletePlaylistFromMern = useCallback(
    async (playlistId: string) => {
      try {
        await fetch(
          `/api/mern/playlists/${encodeURIComponent(playlistId)}?ownerKey=${encodeURIComponent(ownerKey)}`,
          {
            method: 'DELETE',
            headers: getHeaders(false),
          }
        );
      } catch {
        // Ignore transient network errors
      }
    },
    [getHeaders, ownerKey]
  );

  const saveLikedToMern = useCallback(
    async (tracks: Track[]) => {
      try {
        await fetch('/api/mern/liked', {
          method: 'PUT',
          headers: getHeaders(true),
          body: JSON.stringify({ownerKey, tracks}),
        });
      } catch {
        // Ignore transient errors
      }
    },
    [getHeaders, ownerKey]
  );

  const recordHistoryInMern = useCallback(
    async (entry: HistoryEntry) => {
      try {
        await fetch('/api/mern/history', {
          method: 'POST',
          headers: getHeaders(true),
          body: JSON.stringify({ownerKey, ...entry}),
        });
      } catch {
        // Ignore transient errors
      }
    },
    [getHeaders, ownerKey]
  );

  const clearHistoryInMern = useCallback(async () => {
    try {
      await fetch(`/api/mern/history?ownerKey=${encodeURIComponent(ownerKey)}`, {
        method: 'DELETE',
        headers: getHeaders(false),
      });
    } catch {
      // Ignore transient errors
    }
  }, [getHeaders, ownerKey]);

  // Debounced sync of persistent Studio EQ & playback settings to Express + MongoDB
  useEffect(() => {
    if (!bootstrapped) return;
    const serialized = JSON.stringify(studioPrefs);
    if (serialized === lastStudioJsonRef.current) return;
    lastStudioJsonRef.current = serialized;

    const timer = window.setTimeout(() => {
      void fetch('/api/mern/preferences', {
        method: 'PUT',
        headers: getHeaders(true),
        body: JSON.stringify({ownerKey, studioPrefs}),
      }).catch(() => {});
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [bootstrapped, getHeaders, ownerKey, studioPrefs]);

  const registerMern = useCallback(
    async (displayName: string, email: string, password: string) => {
      const res = await fetch('/api/mern/auth/register', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({displayName, email, password}),
      });
      const data = (await res.json()) as {token?: string; user?: MernUser; error?: string};
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Could not create account.');
      }
      setAuthToken(data.token);
      setMernUser(data.user);
      return data.user;
    },
    []
  );

  const signInMern = useCallback(async (email: string, password: string) => {
    const res = await fetch('/api/mern/auth/login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({email, password}),
    });
    const data = (await res.json()) as {token?: string; user?: MernUser; error?: string};
    if (!res.ok || !data.token || !data.user) {
      throw new Error(data.error || 'Invalid credentials.');
    }
    setAuthToken(data.token);
    setMernUser(data.user);
    return data.user;
  }, []);

  const signOutMern = useCallback(() => {
    setAuthToken(null);
    setMernUser(null);
  }, []);

  return {
    mernEngine,
    mernUser,
    savePlaylistToMern,
    deletePlaylistFromMern,
    saveLikedToMern,
    recordHistoryInMern,
    clearHistoryInMern,
    registerMern,
    signInMern,
    signOutMern,
  };
}
