import {useCallback, useEffect, useRef, useState} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {auth, db, googleProvider, handleFirestoreError, OperationType} from '../firebase';
import type {
  AudioQuality,
  HistoryEntry,
  Playlist,
  SleepTimerMode,
  StudioPreferences,
  Track,
} from '../types/music';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `id_${Date.now().toString(36)}`;
}

function sanitizeTrackForCloud(t: Track): Track {
  return {
    id: String(t.id || '').slice(0, 160),
    title: String(t.title || 'Untitled').slice(0, 200),
    artist: String(t.artist || 'Artist').slice(0, 160),
    album: String(t.album || 'Single').slice(0, 160),
    genre: String(t.genre || 'Music').slice(0, 80),
    language: String(t.language || 'Global').slice(0, 80),
    duration: Math.max(0, Math.min(36000, Math.round(Number(t.duration) || 180))),
    artwork: String(t.artwork || '').slice(0, 500),
    streamUrl: String(t.streamUrl || '').slice(0, 500),
    ...(t.youtubeVideoId ? {youtubeVideoId: String(t.youtubeVideoId).slice(0, 64)} : {}),
    source: t.source === 'audius' || t.source === 'csv' ? t.source : 'youtube',
    isFullTrack: Boolean(t.isFullTrack ?? true),
    bitrateLabel: String(t.bitrateLabel || 'Full Track').slice(0, 80),
    ...(t.releaseYear ? {releaseYear: String(t.releaseYear).slice(0, 16)} : {}),
  };
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function sanitizeStudioPrefsForCloud(prefs: StudioPreferences): StudioPreferences {
  const audioQuality: AudioQuality =
    prefs.audioQuality === 'high' || prefs.audioQuality === 'saver'
      ? prefs.audioQuality
      : 'lossless';
  const sleepTimerMode: SleepTimerMode =
    prefs.sleepTimerMode === '15' ||
    prefs.sleepTimerMode === '30' ||
    prefs.sleepTimerMode === '45' ||
    prefs.sleepTimerMode === '60' ||
    prefs.sleepTimerMode === 'track-end'
      ? prefs.sleepTimerMode
      : 'off';

  const clampG = (v: unknown) => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? Math.max(-12, Math.min(12, Math.round(n))) : 0;
  };

  return {
    eqEnabled: Boolean(prefs.eqEnabled),
    activePresetId: String(prefs.activePresetId || 'flat').slice(0, 64) || 'flat',
    gains: [
      clampG(prefs.gains?.[0]),
      clampG(prefs.gains?.[1]),
      clampG(prefs.gains?.[2]),
      clampG(prefs.gains?.[3]),
      clampG(prefs.gains?.[4]),
    ],
    customPresets: (prefs.customPresets || []).slice(0, 20).map((p) => ({
      id: String(p.id || '').slice(0, 64),
      name: String(p.name || 'Custom').slice(0, 32),
      gains: [
        clampG(p.gains?.[0]),
        clampG(p.gains?.[1]),
        clampG(p.gains?.[2]),
        clampG(p.gains?.[3]),
        clampG(p.gains?.[4]),
      ],
      isCustom: true,
    })),
    audioQuality,
    crossfadeEnabled: Boolean(prefs.crossfadeEnabled),
    autoPlayRadio: Boolean(prefs.autoPlayRadio),
    sleepTimerMode,
  };
}

interface UseCloudSyncOptions {
  playlists: Playlist[];
  likedTracks: Track[];
  history: HistoryEntry[];
  studioPrefs: StudioPreferences;
  onApplyCloudPlaylists: (playlists: Playlist[]) => void;
  onApplyCloudLiked: (tracks: Track[]) => void;
  onApplyCloudHistory: (entries: HistoryEntry[]) => void;
  onApplyCloudStudioPrefs: (prefs: StudioPreferences) => void;
  onNotice?: (msg: string) => void;
}

export function useCloudSync({
  playlists,
  likedTracks,
  history,
  studioPrefs,
  onApplyCloudPlaylists,
  onApplyCloudLiked,
  onApplyCloudHistory,
  onApplyCloudStudioPrefs,
  onNotice,
}: UseCloudSyncOptions) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const knownCloudPlaylistIdsRef = useRef<Set<string>>(new Set());
  const likedDocExistsRef = useRef<boolean>(false);
  const studioDocExistsRef = useRef<boolean>(false);
  const studioBootstrappedRef = useRef<boolean>(false);
  const lastCloudStudioJsonRef = useRef<string>('');
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  const likedRef = useRef(likedTracks);
  likedRef.current = likedTracks;
  const historyRef = useRef(history);
  historyRef.current = history;
  const studioPrefsRef = useRef(studioPrefs);
  studioPrefsRef.current = studioPrefs;

  const onApplyPlaylistsRef = useRef(onApplyCloudPlaylists);
  onApplyPlaylistsRef.current = onApplyCloudPlaylists;
  const onApplyLikedRef = useRef(onApplyCloudLiked);
  onApplyLikedRef.current = onApplyCloudLiked;
  const onApplyHistoryRef = useRef(onApplyCloudHistory);
  onApplyHistoryRef.current = onApplyCloudHistory;
  const onApplyStudioPrefsRef = useRef(onApplyCloudStudioPrefs);
  onApplyStudioPrefsRef.current = onApplyCloudStudioPrefs;
  const onNoticeRef = useRef(onNotice);
  onNoticeRef.current = onNotice;

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        knownCloudPlaylistIdsRef.current.clear();
        likedDocExistsRef.current = false;
        studioDocExistsRef.current = false;
        studioBootstrappedRef.current = false;
        lastCloudStudioJsonRef.current = '';
      }
    });
    return unsub;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    try {
      setSyncing(true);
      await signInWithPopup(auth, googleProvider);
      onNoticeRef.current?.('Signed in — syncing playlists, likes, and history to your account');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled';
      if (!msg.includes('popup-closed-by-user')) {
        onNoticeRef.current?.('Could not complete Google sign-in.');
      }
    } finally {
      setSyncing(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    onNoticeRef.current?.('Signed out of Cloud Sync (local library kept on this device)');
  }, []);

  const savePlaylistToCloud = useCallback(async (pl: Playlist, uidOverride?: string) => {
    const uid = uidOverride || auth.currentUser?.uid;
    if (!uid) return;
    const plId = sanitizeId(pl.id);
    const docPath = `users/${uid}/playlists/${plId}`;
    const ref = doc(db, 'users', uid, 'playlists', plId);

    const payloadBase = {
      name: String(pl.name || 'Untitled Playlist').trim().slice(0, 120) || 'Untitled Playlist',
      description: String(pl.description || '').slice(0, 400),
      coverAccent: pl.coverAccent || 'emerald',
      ...(pl.coverImage && pl.coverImage.length <= 500
        ? {coverImage: pl.coverImage}
        : {}),
      tracks: pl.tracks.slice(0, 100).map(sanitizeTrackForCloud),
      updatedAt: serverTimestamp(),
    };

    try {
      if (knownCloudPlaylistIdsRef.current.has(plId)) {
        await updateDoc(ref, payloadBase);
      } else {
        await setDoc(ref, {
          ownerId: uid,
          ...payloadBase,
          createdAt: serverTimestamp(),
        });
        knownCloudPlaylistIdsRef.current.add(plId);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    }
  }, []);

  const deletePlaylistFromCloud = useCallback(async (playlistId: string) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const plId = sanitizeId(playlistId);
    const docPath = `users/${uid}/playlists/${plId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'playlists', plId));
      knownCloudPlaylistIdsRef.current.delete(plId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    }
  }, []);

  const saveLikedToCloud = useCallback(async (tracks: Track[], uidOverride?: string) => {
    const uid = uidOverride || auth.currentUser?.uid;
    if (!uid) return;
    const docPath = `users/${uid}/library/liked`;
    const ref = doc(db, 'users', uid, 'library', 'liked');
    const cleanTracks = tracks.slice(0, 200).map(sanitizeTrackForCloud);
    try {
      if (likedDocExistsRef.current) {
        await updateDoc(ref, {
          tracks: cleanTracks,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ownerId: uid,
          tracks: cleanTracks,
          updatedAt: serverTimestamp(),
        });
        likedDocExistsRef.current = true;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    }
  }, []);

  const recordPlayInCloud = useCallback(async (track: Track) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const entryId = `h_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const docPath = `users/${uid}/history/${entryId}`;
    const clean = sanitizeTrackForCloud(track);
    try {
      await setDoc(doc(db, 'users', uid, 'history', entryId), {
        ownerId: uid,
        trackId: clean.id,
        title: clean.title,
        artist: clean.artist,
        album: clean.album,
        genre: clean.genre,
        language: clean.language,
        duration: clean.duration,
        artwork: clean.artwork,
        streamUrl: clean.streamUrl,
        ...(clean.youtubeVideoId ? {youtubeVideoId: clean.youtubeVideoId} : {}),
        source: clean.source,
        playedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  }, []);

  const saveStudioPrefsToCloud = useCallback(
    async (prefs: StudioPreferences, uidOverride?: string) => {
      const uid = uidOverride || auth.currentUser?.uid;
      if (!uid) return;
      const docPath = `users/${uid}/preferences/studio`;
      const ref = doc(db, 'users', uid, 'preferences', 'studio');
      const clean = sanitizeStudioPrefsForCloud(prefs);
      const firestorePayload = {
        ...clean,
        customPresets: clean.customPresets.map((p) => ({
          id: p.id,
          name: p.name,
          gains: p.gains,
        })),
      };
      lastCloudStudioJsonRef.current = JSON.stringify(clean);

      try {
        if (studioDocExistsRef.current) {
          await updateDoc(ref, {
            ...firestorePayload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: uid,
            ...firestorePayload,
            updatedAt: serverTimestamp(),
          });
          studioDocExistsRef.current = true;
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, docPath);
      }
    },
    []
  );

  // Bootstrap profile + live listeners when signed in
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;
    let cancelled = false;

    const bootstrapAndSync = async () => {
      setSyncing(true);
      try {
        const userRef = doc(db, 'users', uid);
        const userSnap = await getDoc(userRef).catch((err) =>
          handleFirestoreError(err, OperationType.GET, `users/${uid}`)
        );
        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid,
            displayName: (user?.displayName || 'Musicfy Listener').slice(0, 80),
            ...(user?.photoURL && user.photoURL.length <= 500
              ? {photoUrl: user.photoURL}
              : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `users/${uid}`));
        }

        // Seed any custom local playlists not yet in cloud
        const plPath = `users/${uid}/playlists`;
        const plQuery = query(collection(db, plPath), where('ownerId', '==', uid), limit(50));
        const plSnap = await getDocs(plQuery).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, plPath)
        );
        const cloudIds = new Set(plSnap.docs.map((d) => d.id));
        knownCloudPlaylistIdsRef.current = cloudIds;

        if (plSnap.empty && playlistsRef.current.length > 0) {
          for (const localPl of playlistsRef.current.slice(0, 15)) {
            if (!localPl.isFeatured || localPl.tracks.length > 0) {
              await savePlaylistToCloud(localPl, uid);
            }
          }
        }

        // Seed liked tracks if cloud doc doesn't exist yet
        const likedRefDoc = doc(db, 'users', uid, 'library', 'liked');
        const likedSnap = await getDoc(likedRefDoc).catch((err) =>
          handleFirestoreError(err, OperationType.GET, `users/${uid}/library/liked`)
        );
        likedDocExistsRef.current = likedSnap.exists();
        if (!likedSnap.exists() && likedRef.current.length > 0) {
          await saveLikedToCloud(likedRef.current, uid);
        }

        // Seed Studio EQ & playback preferences if cloud doc doesn't exist yet
        const studioRefDoc = doc(db, 'users', uid, 'preferences', 'studio');
        const studioSnap = await getDoc(studioRefDoc).catch((err) =>
          handleFirestoreError(err, OperationType.GET, `users/${uid}/preferences/studio`)
        );
        studioDocExistsRef.current = studioSnap.exists();
        if (!studioSnap.exists()) {
          await saveStudioPrefsToCloud(studioPrefsRef.current, uid);
        }
        studioBootstrappedRef.current = true;

        // One-time load of cloud listening history
        const histPath = `users/${uid}/history`;
        const histQuery = query(collection(db, histPath), where('ownerId', '==', uid), limit(100));
        const histSnap = await getDocs(histQuery).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, histPath)
        );
        if (!cancelled && !histSnap.empty) {
          const cloudHistory: HistoryEntry[] = histSnap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                playedAt: tsToIso(data.playedAt),
                track: {
                  id: String(data.trackId || ''),
                  title: String(data.title || ''),
                  artist: String(data.artist || ''),
                  album: String(data.album || 'Single'),
                  genre: String(data.genre || 'Music'),
                  language: String(data.language || 'Global'),
                  duration: Number(data.duration || 180),
                  artwork: String(data.artwork || ''),
                  streamUrl: String(data.streamUrl || ''),
                  youtubeVideoId: data.youtubeVideoId ? String(data.youtubeVideoId) : undefined,
                  source:
                    data.source === 'audius' || data.source === 'csv' ? data.source : 'youtube',
                  isFullTrack: true,
                  bitrateLabel:
                    data.source === 'audius'
                      ? 'Full Track · 320 kbps MP3'
                      : 'Full Track · YouTube Audio',
                },
              };
            })
            .sort((a, b) => b.playedAt.localeCompare(a.playedAt));

          // Merge with any unpushed local history
          const seenKeys = new Set(
            cloudHistory.map((h) => `${h.track.id}::${h.playedAt.slice(0, 16)}`)
          );
          const merged = [
            ...cloudHistory,
            ...historyRef.current.filter(
              (h) => !seenKeys.has(`${h.track.id}::${h.playedAt.slice(0, 16)}`)
            ),
          ]
            .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
            .slice(0, 200);
          onApplyHistoryRef.current(merged);
        }
      } finally {
        if (!cancelled) setSyncing(false);
      }
    };

    void bootstrapAndSync();

    // Live playlist listener
    const plPath = `users/${uid}/playlists`;
    const plLiveQuery = query(collection(db, plPath), where('ownerId', '==', uid), limit(50));
    const unsubPlaylists = onSnapshot(
      plLiveQuery,
      (snapshot) => {
        if (snapshot.empty) return;
        const cloudPlaylists: Playlist[] = [];
        const nextIds = new Set<string>();
        for (const d of snapshot.docs) {
          nextIds.add(d.id);
          const data = d.data();
          cloudPlaylists.push({
            id: d.id,
            name: String(data.name || 'Playlist'),
            description: String(data.description || ''),
            coverAccent: (data.coverAccent as Playlist['coverAccent']) || 'emerald',
            coverImage: data.coverImage ? String(data.coverImage) : undefined,
            tracks: Array.isArray(data.tracks) ? (data.tracks as Track[]) : [],
            createdAt: tsToIso(data.createdAt),
            updatedAt: tsToIso(data.updatedAt),
          });
        }
        knownCloudPlaylistIdsRef.current = nextIds;
        onApplyPlaylistsRef.current(cloudPlaylists);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, plPath);
      }
    );

    // Live liked songs listener
    const likedPath = `users/${uid}/library/liked`;
    const unsubLiked = onSnapshot(
      doc(db, 'users', uid, 'library', 'liked'),
      (snap) => {
        if (!snap.exists()) return;
        likedDocExistsRef.current = true;
        const data = snap.data();
        if (Array.isArray(data.tracks)) {
          onApplyLikedRef.current(data.tracks as Track[]);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, likedPath);
      }
    );

    // Live Studio EQ preferences listener
    const studioPath = `users/${uid}/preferences/studio`;
    const unsubStudio = onSnapshot(
      doc(db, 'users', uid, 'preferences', 'studio'),
      (snap) => {
        if (!snap.exists()) return;
        studioDocExistsRef.current = true;
        const data = snap.data();
        const clean = sanitizeStudioPrefsForCloud({
          eqEnabled: Boolean(data.eqEnabled),
          activePresetId: String(data.activePresetId || 'flat'),
          gains: (Array.isArray(data.gains) ? data.gains : [0, 0, 0, 0, 0]) as [
            number,
            number,
            number,
            number,
            number,
          ],
          customPresets: Array.isArray(data.customPresets) ? data.customPresets : [],
          audioQuality: data.audioQuality,
          crossfadeEnabled: Boolean(data.crossfadeEnabled),
          autoPlayRadio: Boolean(data.autoPlayRadio),
          sleepTimerMode: data.sleepTimerMode,
        });
        const nextJson = JSON.stringify(clean);
        if (nextJson !== lastCloudStudioJsonRef.current) {
          lastCloudStudioJsonRef.current = nextJson;
          onApplyStudioPrefsRef.current(clean);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, studioPath);
      }
    );

    return () => {
      cancelled = true;
      unsubPlaylists();
      unsubLiked();
      unsubStudio();
    };
  }, [
    authReady,
    saveLikedToCloud,
    savePlaylistToCloud,
    saveStudioPrefsToCloud,
    uid,
    user?.displayName,
    user?.photoURL,
  ]);

  // Debounced auto-sync for Studio EQ & playback settings (>= 1.2s to protect Firestore write quota)
  useEffect(() => {
    if (!authReady || !uid || !studioBootstrappedRef.current) return;
    const clean = sanitizeStudioPrefsForCloud(studioPrefs);
    const nextJson = JSON.stringify(clean);
    if (nextJson === lastCloudStudioJsonRef.current) return;

    const timer = window.setTimeout(() => {
      void saveStudioPrefsToCloud(studioPrefs, uid);
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [authReady, saveStudioPrefsToCloud, studioPrefs, uid]);

  return {
    user,
    authReady,
    syncing,
    signInWithGoogle,
    signOutUser,
    savePlaylistToCloud,
    deletePlaylistFromCloud,
    saveLikedToCloud,
    recordPlayInCloud,
    saveStudioPrefsToCloud,
  };
}
