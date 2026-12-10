import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {DEFAULT_EQ_BANDS, EQ_PRESETS} from '../data/seedLibrary';
import type {
  AudioQuality,
  EQBand,
  EQPreset,
  RepeatMode,
  SleepTimerMode,
  StudioPreferences,
  Track,
} from '../types/music';
import {getOfflineTrack} from '../utils/offlineDb';
import {
  getCachedYoutubeId,
  resolveYouTubeVideoOnDemand,
  setCachedYoutubeId,
} from '../utils/ytVideoCache';

const STORAGE_STUDIO_PREFS_KEY = 'musicfy_studio_prefs_v1';
const STORAGE_SLEEP_ENDS_AT_KEY = 'musicfy_sleep_ends_at_v1';

function clampGain(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-12, Math.min(12, Math.round(n)));
}

function normalizeGains(raw: unknown): [number, number, number, number, number] {
  if (!Array.isArray(raw)) return [0, 0, 0, 0, 0];
  return [
    clampGain(raw[0]),
    clampGain(raw[1]),
    clampGain(raw[2]),
    clampGain(raw[3]),
    clampGain(raw[4]),
  ];
}

function sanitizeCustomPresets(raw: unknown): EQPreset[] {
  if (!Array.isArray(raw)) return [];
  const list: EQPreset[] = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = String(obj.id || '').trim().slice(0, 64);
    const name = String(obj.name || '').trim().slice(0, 32);
    if (!id || !name) continue;
    list.push({
      id,
      name,
      gains: normalizeGains(obj.gains),
      isCustom: true,
    });
  }
  return list;
}

function loadInitialStudioPrefs(): StudioPreferences {
  let legacyRadio = true;
  try {
    const legacy = localStorage.getItem('musicfy_autoplay_radio_v1');
    if (legacy !== null) legacyRadio = legacy === 'true';
  } catch {
    // ignore
  }

  try {
    const raw = localStorage.getItem(STORAGE_STUDIO_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudioPreferences>;
      const validQuality: AudioQuality =
        parsed.audioQuality === 'high' || parsed.audioQuality === 'saver'
          ? parsed.audioQuality
          : 'lossless';
      const validSleep: SleepTimerMode =
        parsed.sleepTimerMode === '15' ||
        parsed.sleepTimerMode === '30' ||
        parsed.sleepTimerMode === '45' ||
        parsed.sleepTimerMode === '60' ||
        parsed.sleepTimerMode === 'track-end'
          ? parsed.sleepTimerMode
          : 'off';

      return {
        eqEnabled: parsed.eqEnabled !== false,
        activePresetId: typeof parsed.activePresetId === 'string' && parsed.activePresetId ? parsed.activePresetId : 'flat',
        gains: normalizeGains(parsed.gains),
        customPresets: sanitizeCustomPresets(parsed.customPresets),
        audioQuality: validQuality,
        crossfadeEnabled: parsed.crossfadeEnabled !== false,
        autoPlayRadio: typeof parsed.autoPlayRadio === 'boolean' ? parsed.autoPlayRadio : legacyRadio,
        sleepTimerMode: validSleep,
      };
    }
  } catch {
    // ignore storage errors
  }

  return {
    eqEnabled: true,
    activePresetId: 'flat',
    gains: [0, 0, 0, 0, 0],
    customPresets: [],
    audioQuality: 'lossless',
    crossfadeEnabled: true,
    autoPlayRadio: legacyRadio,
    sleepTimerMode: 'off',
  };
}

interface YTPlayerInstance {
  loadVideoById: (arg: string | {videoId: string; startSeconds?: number}) => void;
  cueVideoById: (arg: string | {videoId: string; startSeconds?: number}) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      height?: string | number;
      width?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: {target: YTPlayerInstance}) => void;
        onStateChange?: (event: {data: number; target: YTPlayerInstance}) => void;
        onError?: (event: {data: number; target: YTPlayerInstance}) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface UseAudioEngineOptions {
  isOnline: boolean;
  onError?: (message: string) => void;
  onTrackEnded?: (endedTrack: Track | null, endedIndex: number) => boolean | void;
}

export function useAudioEngine({isOnline, onError, onTrackEnded}: UseAudioEngineOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyPromiseRef = useRef<Promise<YTPlayerInstance> | null>(null);
  const activeModeRef = useRef<'html5' | 'youtube'>('html5');
  const retrySwapIdsRef = useRef<Set<string>>(new Set());

  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [resolvingTrackId, setResolvingTrackId] = useState<string | null>(null);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const initialPrefsRef = useRef<StudioPreferences | null>(null);
  if (!initialPrefsRef.current) {
    initialPrefsRef.current = loadInitialStudioPrefs();
  }
  const initPrefs = initialPrefsRef.current;

  const [audioQuality, setAudioQuality] = useState<AudioQuality>(initPrefs.audioQuality);
  const [crossfadeEnabled, setCrossfadeEnabled] = useState<boolean>(initPrefs.crossfadeEnabled);
  const [eqEnabled, setEqEnabled] = useState<boolean>(initPrefs.eqEnabled);
  const [eqBands, setEqBands] = useState<EQBand[]>(() =>
    DEFAULT_EQ_BANDS.map((band, i) => ({...band, gain: initPrefs.gains[i] ?? 0}))
  );
  const [activePresetId, setActivePresetId] = useState<string>(initPrefs.activePresetId);
  const [customPresets, setCustomPresets] = useState<EQPreset[]>(initPrefs.customPresets);
  const [playingOfflineBlob, setPlayingOfflineBlob] = useState(false);
  const [audioUnlockNeeded, setAudioUnlockNeeded] = useState(false);
  const [autoPlayRadio, setAutoPlayRadio] = useState<boolean>(initPrefs.autoPlayRadio);
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>(() => {
    if (initPrefs.sleepTimerMode === 'track-end') return 'track-end';
    if (initPrefs.sleepTimerMode === 'off') return 'off';
    try {
      const endsAtRaw = Number(localStorage.getItem(STORAGE_SLEEP_ENDS_AT_KEY) || 0);
      if (endsAtRaw > Date.now()) {
        return initPrefs.sleepTimerMode;
      }
    } catch {
      // ignore
    }
    return 'off';
  });
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(() => {
    try {
      const endsAtRaw = Number(localStorage.getItem(STORAGE_SLEEP_ENDS_AT_KEY) || 0);
      if (endsAtRaw > Date.now()) return endsAtRaw;
    } catch {
      // ignore
    }
    return null;
  });
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(() => {
    try {
      const endsAtRaw = Number(localStorage.getItem(STORAGE_SLEEP_ENDS_AT_KEY) || 0);
      if (endsAtRaw > Date.now()) return Math.max(0, Math.ceil((endsAtRaw - Date.now()) / 1000));
    } catch {
      // ignore
    }
    return 0;
  });

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;

  // Refs to avoid stale closures inside YouTube & audio event callbacks
  const currentTrackRef = useRef<Track | null>(null);
  currentTrackRef.current = currentTrack;
  const currentIndexRef = useRef<number>(currentIndex);
  currentIndexRef.current = currentIndex;
  const currentTimeRef = useRef<number>(currentTime);
  currentTimeRef.current = currentTime;
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const autoPlayRadioRef = useRef<boolean>(autoPlayRadio);
  autoPlayRadioRef.current = autoPlayRadio;
  const sleepTimerModeRef = useRef<SleepTimerMode>(sleepTimerMode);
  sleepTimerModeRef.current = sleepTimerMode;
  const eqEnabledRef = useRef<boolean>(eqEnabled);
  eqEnabledRef.current = eqEnabled;
  const eqBandsRef = useRef<EQBand[]>(eqBands);
  eqBandsRef.current = eqBands;
  const audioQualityRef = useRef<AudioQuality>(audioQuality);
  audioQualityRef.current = audioQuality;
  const radioFetchingRef = useRef<boolean>(false);
  const lastSeekGuardRef = useRef<{time: number; at: number} | null>(null);
  const pendingHtml5SeekRef = useRef<number | null>(null);
  const loadSeqRef = useRef<number>(0);
  const playNextRef = useRef<() => void>(() => {});
  const playPreviewFallbackRef = useRef<
    (track: Track, options?: {startTimeSec?: number; autoPlay?: boolean}) => Promise<boolean>
  >(async () => false);
  const onTrackEndedRef = useRef(onTrackEnded);
  onTrackEndedRef.current = onTrackEnded;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  const studioPreferences: StudioPreferences = useMemo(
    () => ({
      eqEnabled,
      activePresetId,
      gains: [
        eqBands[0]?.gain ?? 0,
        eqBands[1]?.gain ?? 0,
        eqBands[2]?.gain ?? 0,
        eqBands[3]?.gain ?? 0,
        eqBands[4]?.gain ?? 0,
      ],
      customPresets,
      audioQuality,
      crossfadeEnabled,
      autoPlayRadio,
      sleepTimerMode,
    }),
    [
      activePresetId,
      audioQuality,
      autoPlayRadio,
      crossfadeEnabled,
      customPresets,
      eqBands,
      eqEnabled,
      sleepTimerMode,
    ]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_STUDIO_PREFS_KEY, JSON.stringify(studioPreferences));
      localStorage.setItem('musicfy_autoplay_radio_v1', String(autoPlayRadio));
    } catch {
      // ignore
    }
  }, [autoPlayRadio, studioPreferences]);

  const getAudioElement = useCallback(() => {
    if (!audioRef.current) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      audioRef.current = el;
    }
    return audioRef.current;
  }, []);

  const initWebAudioChain = useCallback(() => {
    const audioEl = getAudioElement();
    if (audioCtxRef.current) {
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
      return;
    }

    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!Ctx) return;

      const ctx = new Ctx();
      const source = ctx.createMediaElementSource(audioEl);

      const filters = DEFAULT_EQ_BANDS.map((band, index) => {
        const filter = ctx.createBiquadFilter();
        filter.type =
          index === 0 ? 'lowshelf' : index === DEFAULT_EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = band.frequency;
        filter.Q.value = 1.1;
        filter.gain.value = eqEnabledRef.current ? (eqBandsRef.current[index]?.gain ?? 0) : 0;
        return filter;
      });

      const quality = audioQualityRef.current;
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = quality === 'lossless' ? -16 : quality === 'high' ? -22 : -28;
      compressor.knee.value = 24;
      compressor.ratio.value = quality === 'lossless' ? 2 : quality === 'high' ? 3.5 : 6;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.18;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.78;

      let prevNode: AudioNode = source;
      for (const filter of filters) {
        prevNode.connect(filter);
        prevNode = filter;
      }
      prevNode.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(ctx.destination);

      audioCtxRef.current = ctx;
      sourceNodeRef.current = source;
      filtersRef.current = filters;
      compressorRef.current = compressor;
      analyserRef.current = analyser;
    } catch {
      // Fallback: native HTMLAudioElement playback
    }
  }, [getAudioElement]);

  // Ensure YouTube IFrame Player API is loaded & instantiated once
  const ensureYouTubePlayer = useCallback((): Promise<YTPlayerInstance> => {
    if (ytPlayerRef.current) return Promise.resolve(ytPlayerRef.current);
    if (ytReadyPromiseRef.current) return ytReadyPromiseRef.current;

    ytReadyPromiseRef.current = new Promise<YTPlayerInstance>((resolve, reject) => {
      let host = document.getElementById('musicfy-yt-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'musicfy-yt-host';
        host.style.position = 'fixed';
        host.style.left = '-9999px';
        host.style.top = '-9999px';
        host.style.width = '240px';
        host.style.height = '180px';
        host.style.pointerEvents = 'none';
        host.style.opacity = '0';
        const inner = document.createElement('div');
        inner.id = 'musicfy-yt-iframe';
        host.appendChild(inner);
        document.body.appendChild(host);
      }

      const mountPlayer = () => {
        if (!window.YT?.Player) {
          reject(new Error('YouTube Player API failed to load'));
          return;
        }
        const player = new window.YT.Player('musicfy-yt-iframe', {
          height: 180,
          width: 240,
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              ytPlayerRef.current = e.target;
              e.target.setVolume(Math.round(volumeRef.current * 100));
              if (isMutedRef.current) e.target.mute();
              resolve(e.target);
            },
            onStateChange: (e) => {
              if (activeModeRef.current !== 'youtube') return;
              if (e.data === 1) {
                setIsPlaying(true);
                setIsBuffering(false);
                const d = e.target.getDuration?.();
                if (d && Number.isFinite(d) && d > 0) setDuration(d);
              } else if (e.data === 2) {
                setIsPlaying(false);
                setIsBuffering(false);
              } else if (e.data === 3) {
                setIsBuffering(true);
              } else if (e.data === 0) {
                const handled = onTrackEndedRef.current?.(currentTrackRef.current, currentIndexRef.current);
                if (handled !== true) {
                  playNextRef.current();
                }
              }
            },
            onError: () => {
              if (activeModeRef.current !== 'youtube') return;
              const tr = currentTrackRef.current;
              const currentVid = tr ? tr.youtubeVideoId || getCachedYoutubeId(tr.id) || '' : '';
              if (tr && !retrySwapIdsRef.current.has(tr.id)) {
                retrySwapIdsRef.current.add(tr.id);
                // Auto-swap to an alternate embeddable official audio stream, or fall back to previewUrl
                void resolveYouTubeVideoOnDemand(tr, currentVid || undefined)
                  .then(async (alt) => {
                    if (alt.youtubeVideoId && ytPlayerRef.current) {
                      setQueue((prev) =>
                        prev.map((q) =>
                          q.id === tr.id
                            ? {
                                ...q,
                                youtubeVideoId: alt.youtubeVideoId || q.youtubeVideoId,
                              }
                            : q
                        )
                      );
                      ytPlayerRef.current.loadVideoById(alt.youtubeVideoId);
                    } else if (tr.previewUrl) {
                      const ok = await playPreviewFallbackRef.current(tr);
                      if (!ok) {
                        setIsBuffering(false);
                        setIsPlaying(false);
                      }
                    } else {
                      setIsBuffering(false);
                      setIsPlaying(false);
                      onError?.(`"${tr.title}" could not be embedded. Skipping.`);
                    }
                  })
                  .catch(async () => {
                    if (tr.previewUrl && (await playPreviewFallbackRef.current(tr))) {
                      return;
                    }
                    setIsBuffering(false);
                    setIsPlaying(false);
                  });
              } else if (tr?.previewUrl) {
                void playPreviewFallbackRef.current(tr).then((ok) => {
                  if (!ok) {
                    setIsBuffering(false);
                    setIsPlaying(false);
                  }
                });
              } else {
                setIsBuffering(false);
                setIsPlaying(false);
                onError?.(`Unable to play "${tr?.title || 'track'}" right now.`);
              }
            },
          },
        });
        ytPlayerRef.current = player;
      };

      if (window.YT?.Player) {
        mountPlayer();
        return;
      }

      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        mountPlayer();
      };

      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.async = true;
        tag.onerror = () => reject(new Error('Could not load YouTube IFrame API'));
        document.head.appendChild(tag);
      }
    });

    return ytReadyPromiseRef.current;
  }, [onError]);

  // Apply EQ band updates & Master EQ On/Off bypass in real time
  useEffect(() => {
    filtersRef.current.forEach((filter, idx) => {
      if (eqBands[idx]) {
        filter.gain.value = eqEnabled ? eqBands[idx].gain : 0;
      }
    });
  }, [eqBands, eqEnabled]);

  // Apply quality dynamics tuning
  useEffect(() => {
    const comp = compressorRef.current;
    if (!comp) return;
    if (audioQuality === 'lossless') {
      comp.threshold.value = -16;
      comp.ratio.value = 2;
    } else if (audioQuality === 'high') {
      comp.threshold.value = -22;
      comp.ratio.value = 3.5;
    } else {
      comp.threshold.value = -28;
      comp.ratio.value = 6;
    }
  }, [audioQuality]);

  // Apply volume & mute to both engines
  useEffect(() => {
    const el = getAudioElement();
    el.volume = isMuted ? 0 : volume;
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setVolume(Math.round(volume * 100));
        if (isMuted) ytPlayerRef.current.mute();
        else ytPlayerRef.current.unMute();
      } catch {
        // ignore if player not ready yet
      }
    }
  }, [getAudioElement, isMuted, volume]);

  // Poll YouTube currentTime & duration smoothly
  useEffect(() => {
    if (!isPlaying) return;
    const interval = window.setInterval(() => {
      if (activeModeRef.current === 'youtube' && ytPlayerRef.current) {
        try {
          const t = ytPlayerRef.current.getCurrentTime?.() || 0;
          const d = ytPlayerRef.current.getDuration?.() || 0;
          if (d && Number.isFinite(d) && d > 0) setDuration(d);
          if (Number.isFinite(t)) {
            const guard = lastSeekGuardRef.current;
            if (guard && Date.now() - guard.at < 800) {
              if (Math.abs(t - guard.time) < 1.2) {
                lastSeekGuardRef.current = null;
                setCurrentTime(t);
              }
            } else {
              lastSeekGuardRef.current = null;
              setCurrentTime(t);
            }
          }
        } catch {
          // ignore
        }
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [isPlaying]);

  const playPreviewFallback = useCallback(
    async (track: Track, options?: {startTimeSec?: number; autoPlay?: boolean}): Promise<boolean> => {
      if (!track.previewUrl) return false;
      const el = getAudioElement();
      ytPlayerRef.current?.pauseVideo?.();
      activeModeRef.current = 'html5';
      initWebAudioChain();
      setPlayingOfflineBlob(false);
      setIsPreviewMode(true);

      el.src = `/api/audio-proxy?url=${encodeURIComponent(track.previewUrl)}`;
      const startTimeSec = Math.max(0, options?.startTimeSec || 0);
      setDuration(30);

      if (startTimeSec > 0.25) {
        el.addEventListener(
          'loadedmetadata',
          () => {
            try {
              el.currentTime = Math.min(startTimeSec, 29);
            } catch {
              // ignore seek error
            }
          },
          {once: true}
        );
      }

      el.volume = isMutedRef.current ? 0 : volumeRef.current;

      if (options?.autoPlay !== false) {
        await el.play();
        setIsPlaying(true);
      } else {
        setIsPlaying(false);
      }
      setIsBuffering(false);
      return true;
    },
    [getAudioElement, initWebAudioChain]
  );

  playPreviewFallbackRef.current = playPreviewFallback;

  const loadAndPlayTrack = useCallback(
    async (track: Track, options?: {startTimeSec?: number; autoPlay?: boolean}) => {
      const seq = ++loadSeqRef.current;
      const startTimeSec = Math.max(0, options?.startTimeSec || 0);
      const autoPlay = options?.autoPlay !== false;
      const el = getAudioElement();

      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }

      setAudioUnlockNeeded(false);
      setIsPreviewMode(false);
      setResolvingTrackId(null);
      setIsBuffering(true);
      lastSeekGuardRef.current = null;
      pendingHtml5SeekRef.current = null;
      setCurrentTime(startTimeSec);
      setDuration(track.duration || 0);

      try {
        // 1. Check IndexedDB Offline Vault first (for offline-saved tracks)
        const offlineRecord = await getOfflineTrack(track.id);
        if (seq !== loadSeqRef.current) return;

        if (offlineRecord?.audioBlob) {
          ytPlayerRef.current?.pauseVideo?.();
          activeModeRef.current = 'html5';
          initWebAudioChain();

          const objUrl = URL.createObjectURL(offlineRecord.audioBlob);
          activeObjectUrlRef.current = objUrl;
          el.src = objUrl;
          setPlayingOfflineBlob(true);
          el.volume = isMuted ? 0 : volume;
          if (startTimeSec > 0.25) {
            el.addEventListener(
              'loadedmetadata',
              () => {
                try {
                  el.currentTime = startTimeSec;
                } catch {
                  // ignore seek error
                }
              },
              {once: true}
            );
          }
          if (autoPlay) {
            await el.play();
            setIsPlaying(true);
          } else {
            setIsPlaying(false);
          }
          setIsBuffering(false);
          return;
        }

        if (!isOnline) {
          setIsBuffering(false);
          setIsPlaying(false);
          onError?.(
            `"${track.title}" is not saved offline. Connect online or play a track from Offline Vault.`
          );
          return;
        }

        // 2. Decoupled Playback for iTunes, CSV, or YouTube-backed tracks (resolve videoId on-demand)
        if (
          track.source === 'itunes' ||
          track.source === 'youtube' ||
          track.source === 'csv' ||
          track.youtubeVideoId
        ) {
          el.pause();
          setPlayingOfflineBlob(false);

          let videoId = track.youtubeVideoId || getCachedYoutubeId(track.id);
          if (track.youtubeVideoId) {
            setCachedYoutubeId(track.id, track.youtubeVideoId);
          }

          if (!videoId) {
            setResolvingTrackId(track.id);
            let resolved;
            try {
              resolved = await resolveYouTubeVideoOnDemand(track);
            } finally {
              setResolvingTrackId((curr) => (curr === track.id ? null : curr));
            }
            if (seq !== loadSeqRef.current) return;

            if (resolved.youtubeVideoId) {
              videoId = resolved.youtubeVideoId;
              // Never overwrite iTunes title, artist, artwork, album, or genre
              setQueue((prev) =>
                prev.map((q) => (q.id === track.id ? {...q, youtubeVideoId: videoId || undefined} : q))
              );
            }
          }

          if (!videoId) {
            if (track.previewUrl && (await playPreviewFallback(track, {startTimeSec, autoPlay}))) {
              return;
            }
            throw new Error('Could not resolve a playable stream for this track.');
          }

          activeModeRef.current = 'youtube';
          const yt = await ensureYouTubePlayer();
          if (seq !== loadSeqRef.current) return;

          yt.setVolume(Math.round(volumeRef.current * 100));
          if (isMutedRef.current) yt.mute();
          else yt.unMute();
          if (autoPlay) {
            yt.loadVideoById({videoId, startSeconds: Math.floor(startTimeSec)});
            setIsPlaying(true);
          } else {
            yt.cueVideoById({videoId, startSeconds: Math.floor(startTimeSec)});
            setIsPlaying(false);
            setIsBuffering(false);
          }
          return;
        }

        // 3. Direct Full-Length Audio Stream (Audius + Web Audio EQ)
        ytPlayerRef.current?.pauseVideo?.();
        activeModeRef.current = 'html5';
        initWebAudioChain();
        el.src = track.streamUrl;
        setPlayingOfflineBlob(false);

        if (startTimeSec > 0.25) {
          el.addEventListener(
            'loadedmetadata',
            () => {
              try {
                el.currentTime = startTimeSec;
              } catch {
                // ignore seek error
              }
            },
            {once: true}
          );
        }

        if (crossfadeEnabled && startTimeSec < 1) {
          el.volume = 0.05;
        } else {
          el.volume = isMuted ? 0 : volume;
        }

        if (autoPlay) {
          await el.play();
          setIsPlaying(true);
          setIsBuffering(false);

          if (crossfadeEnabled && startTimeSec < 1) {
            const targetVol = isMuted ? 0 : volume;
            const steps = 10;
            let step = 0;
            const timer = window.setInterval(() => {
              step += 1;
              el.volume = Math.min(targetVol, (targetVol * step) / steps);
              if (step >= steps) window.clearInterval(timer);
            }, 40);
          }
        } else {
          setIsPlaying(false);
          setIsBuffering(false);
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setIsBuffering(false);
        setIsPlaying(false);
        setResolvingTrackId(null);
        const msg = err instanceof Error ? err.message : 'Unable to stream this track.';
        if (msg.includes('NotAllowed')) {
          setAudioUnlockNeeded(true);
          onError?.('Tap Play or Sync Audio to unlock Jam audio in this browser.');
        } else {
          onError?.(`Could not play "${track.title}".`);
        }
      }
    },
    [
      crossfadeEnabled,
      ensureYouTubePlayer,
      getAudioElement,
      initWebAudioChain,
      isMuted,
      isOnline,
      onError,
      playPreviewFallback,
      volume,
    ]
  );

  const playTrack = useCallback(
    (track: Track, list?: Track[]) => {
      if (list && list.length > 0) {
        const idx = list.findIndex((t) => t.id === track.id);
        setQueue(list);
        setCurrentIndex(idx >= 0 ? idx : 0);
      } else {
        setQueue((prev) => {
          const existingIdx = prev.findIndex((t) => t.id === track.id);
          if (existingIdx >= 0) {
            setCurrentIndex(existingIdx);
            return prev;
          }
          const next = [track, ...prev];
          setCurrentIndex(0);
          return next;
        });
      }
      void loadAndPlayTrack(track);
    },
    [loadAndPlayTrack]
  );

  const togglePlayPause = useCallback(async () => {
    if (!currentTrack) return;

    if (activeModeRef.current === 'youtube' && ytPlayerRef.current) {
      if (isPlaying) {
        ytPlayerRef.current.pauseVideo();
        setIsPlaying(false);
      } else {
        ytPlayerRef.current.playVideo();
        setIsPlaying(true);
      }
      return;
    }

    const el = getAudioElement();
    initWebAudioChain();

    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        void loadAndPlayTrack(currentTrack);
      }
    }
  }, [currentTrack, getAudioElement, initWebAudioChain, isPlaying, loadAndPlayTrack]);

  const pauseNow = useCallback(() => {
    if (activeModeRef.current === 'youtube' && ytPlayerRef.current) {
      ytPlayerRef.current.pauseVideo();
    } else {
      getAudioElement().pause();
    }
    setIsPlaying(false);
  }, [getAudioElement]);

  const setSleepTimer = useCallback((mode: SleepTimerMode) => {
    setSleepTimerMode(mode);
    if (mode === 'off' || mode === 'track-end') {
      setSleepEndsAt(null);
      setSleepRemainingSec(0);
      try {
        localStorage.removeItem(STORAGE_SLEEP_ENDS_AT_KEY);
      } catch {
        // ignore
      }
    } else {
      const mins = Number(mode);
      const targetEnd = Date.now() + mins * 60 * 1000;
      setSleepEndsAt(targetEnd);
      setSleepRemainingSec(mins * 60);
      try {
        localStorage.setItem(STORAGE_SLEEP_ENDS_AT_KEY, String(targetEnd));
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    if (!sleepEndsAt) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((sleepEndsAt - Date.now()) / 1000));
      setSleepRemainingSec(rem);
      if (rem <= 0) {
        pauseNow();
        setSleepTimerMode('off');
        setSleepEndsAt(null);
        try {
          localStorage.removeItem(STORAGE_SLEEP_ENDS_AT_KEY);
        } catch {
          // ignore
        }
        onError?.('Sleep timer finished — playback paused.');
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [onError, pauseNow, sleepEndsAt]);

  const playNext = useCallback(() => {
    if (queue.length === 0) return;
    if (sleepTimerModeRef.current === 'track-end') {
      pauseNow();
      setSleepTimerMode('off');
      setSleepEndsAt(null);
      onError?.('Sleep timer paused playback at the end of the track.');
      return;
    }

    if (repeat === 'one' && currentTrack) {
      if (activeModeRef.current === 'youtube' && ytPlayerRef.current) {
        ytPlayerRef.current.seekTo(0, true);
        ytPlayerRef.current.playVideo();
      } else {
        const el = getAudioElement();
        el.currentTime = 0;
        void el.play();
      }
      return;
    }

    let nextIdx = currentIndex + 1;
    if (shuffle && queue.length > 1) {
      let randIdx = Math.floor(Math.random() * queue.length);
      if (randIdx === currentIndex) {
        randIdx = (currentIndex + 1) % queue.length;
      }
      nextIdx = randIdx;
    } else if (nextIdx >= queue.length) {
      if (repeat === 'all') {
        nextIdx = 0;
      } else if (autoPlayRadioRef.current && isOnline && currentTrack && !radioFetchingRef.current) {
        radioFetchingRef.current = true;
        const excludeIds = queue.map((t) => t.id).join(',');
        const params = new URLSearchParams({
          title: currentTrack.title,
          artist: currentTrack.artist,
          genre: currentTrack.genre || 'All',
          language: currentTrack.language || 'All',
          excludeIds,
        });
        fetch(`/api/music/radio?${params.toString()}`)
          .then((r) => r.json())
          .then((data: {tracks?: Track[]}) => {
            const fresh = data.tracks || [];
            if (fresh.length > 0) {
              const startAt = queue.length;
              setQueue((prev) => [...prev, ...fresh]);
              setCurrentIndex(startAt);
              void loadAndPlayTrack(fresh[0]);
            } else {
              setIsPlaying(false);
            }
          })
          .catch(() => {
            setIsPlaying(false);
          })
          .finally(() => {
            radioFetchingRef.current = false;
          });
        return;
      } else {
        setIsPlaying(false);
        return;
      }
    }

    const nextTrack = queue[nextIdx];
    if (nextTrack) {
      setCurrentIndex(nextIdx);
      void loadAndPlayTrack(nextTrack);
    }
  }, [currentIndex, currentTrack, getAudioElement, isOnline, loadAndPlayTrack, onError, pauseNow, queue, repeat, shuffle]);

  playNextRef.current = playNext;

  const playPrevious = useCallback(() => {
    if (currentTime > 4) {
      if (activeModeRef.current === 'youtube' && ytPlayerRef.current) {
        ytPlayerRef.current.seekTo(0, true);
      } else {
        getAudioElement().currentTime = 0;
      }
      setCurrentTime(0);
      return;
    }
    if (queue.length === 0) return;
    const prevIdx = currentIndex <= 0 ? queue.length - 1 : currentIndex - 1;
    const prevTrack = queue[prevIdx];
    if (prevTrack) {
      setCurrentIndex(prevIdx);
      void loadAndPlayTrack(prevTrack);
    }
  }, [currentIndex, currentTime, getAudioElement, loadAndPlayTrack, queue]);

  const seek = useCallback(
    (timeSeconds: number) => {
      if (!Number.isFinite(timeSeconds)) return;
      const el = getAudioElement();
      const rawMax =
        duration > 0
          ? duration
          : activeModeRef.current === 'youtube'
            ? ytPlayerRef.current?.getDuration?.() || currentTrackRef.current?.duration || 0
            : (Number.isFinite(el.duration) && el.duration > 0 ? el.duration : currentTrackRef.current?.duration || 0);
      const clamped = rawMax > 0 ? Math.max(0, Math.min(timeSeconds, rawMax)) : Math.max(0, timeSeconds);

      lastSeekGuardRef.current = {time: clamped, at: Date.now()};
      setCurrentTime(clamped);

      if (activeModeRef.current === 'youtube' && ytPlayerRef.current) {
        try {
          ytPlayerRef.current.seekTo(clamped, true);
        } catch {
          // ignore seek error before player ready
        }
        return;
      }

      if (el.readyState >= 1 && Number.isFinite(el.duration) && el.duration > 0) {
        const htmlClamped = Math.max(0, Math.min(clamped, el.duration));
        el.currentTime = htmlClamped;
        pendingHtml5SeekRef.current = null;
      } else {
        pendingHtml5SeekRef.current = clamped;
      }
    },
    [duration, getAudioElement]
  );

  const addToQueue = useCallback((track: Track) => {
    setQueue((prev) => {
      if (prev.some((t) => t.id === track.id)) return prev;
      return [...prev, track];
    });
  }, []);

  const removeFromQueue = useCallback(
    (index: number) => {
      setQueue((prev) => {
        if (index === currentIndex) return prev;
        const next = prev.filter((_, i) => i !== index);
        if (index < currentIndex) {
          setCurrentIndex((ci) => Math.max(0, ci - 1));
        }
        return next;
      });
    },
    [currentIndex]
  );

  const replaceUpcomingQueue = useCallback((nextUpcoming: Track[]) => {
    setQueue((prev) => {
      const idx = currentIndexRef.current;
      if (idx < 0 || idx >= prev.length) {
        return nextUpcoming;
      }
      const head = prev.slice(0, idx + 1);
      const headIds = new Set(head.map((t) => t.id));
      const filteredUpcoming = nextUpcoming.filter((t) => !headIds.has(t.id));
      return [...head, ...filteredUpcoming];
    });
  }, []);

  const updateEqBand = useCallback((index: number, gain: number) => {
    setActivePresetId('custom');
    setEqBands((prev) =>
      prev.map((band, i) => (i === index ? {...band, gain: clampGain(gain)} : band))
    );
  }, []);

  const applyEqPreset = useCallback(
    (presetId: string) => {
      const preset =
        EQ_PRESETS.find((p) => p.id === presetId) || customPresets.find((p) => p.id === presetId);
      if (!preset) return;
      setEqEnabled(true);
      setActivePresetId(preset.id);
      setEqBands((prev) => prev.map((band, i) => ({...band, gain: preset.gains[i] ?? 0})));
    },
    [customPresets]
  );

  const resetEqToFlat = useCallback(() => {
    setActivePresetId('flat');
    setEqBands((prev) => prev.map((band) => ({...band, gain: 0})));
  }, []);

  const saveCustomPreset = useCallback(
    (rawName: string): EQPreset | null => {
      const trimmed = rawName.trim().slice(0, 32);
      if (!trimmed) return null;
      const gains: [number, number, number, number, number] = [
        eqBands[0]?.gain ?? 0,
        eqBands[1]?.gain ?? 0,
        eqBands[2]?.gain ?? 0,
        eqBands[3]?.gain ?? 0,
        eqBands[4]?.gain ?? 0,
      ];
      const created: EQPreset = {
        id: `custom-${Date.now().toString(36)}`,
        name: trimmed,
        gains,
        isCustom: true,
      };
      setCustomPresets((prev) => [created, ...prev.filter((p) => p.name.toLowerCase() !== trimmed.toLowerCase())].slice(0, 20));
      setActivePresetId(created.id);
      setEqEnabled(true);
      return created;
    },
    [eqBands]
  );

  const deleteCustomPreset = useCallback(
    (presetId: string) => {
      setCustomPresets((prev) => prev.filter((p) => p.id !== presetId));
      setActivePresetId((curr) => (curr === presetId ? 'custom' : curr));
    },
    []
  );

  const applyStudioPreferences = useCallback(
    (prefs: Partial<StudioPreferences>) => {
      if (typeof prefs.eqEnabled === 'boolean') setEqEnabled(prefs.eqEnabled);
      if (typeof prefs.activePresetId === 'string' && prefs.activePresetId) {
        setActivePresetId(prefs.activePresetId);
      }
      if (Array.isArray(prefs.gains)) {
        const clean = normalizeGains(prefs.gains);
        setEqBands((prev) => prev.map((band, i) => ({...band, gain: clean[i] ?? 0})));
      }
      if (Array.isArray(prefs.customPresets)) {
        setCustomPresets(sanitizeCustomPresets(prefs.customPresets));
      }
      if (prefs.audioQuality === 'lossless' || prefs.audioQuality === 'high' || prefs.audioQuality === 'saver') {
        setAudioQuality(prefs.audioQuality);
      }
      if (typeof prefs.crossfadeEnabled === 'boolean') {
        setCrossfadeEnabled(prefs.crossfadeEnabled);
      }
      if (typeof prefs.autoPlayRadio === 'boolean') {
        setAutoPlayRadio(prefs.autoPlayRadio);
      }
      if (
        prefs.sleepTimerMode === 'off' ||
        prefs.sleepTimerMode === 'track-end' ||
        prefs.sleepTimerMode === '15' ||
        prefs.sleepTimerMode === '30' ||
        prefs.sleepTimerMode === '45' ||
        prefs.sleepTimerMode === '60'
      ) {
        if (prefs.sleepTimerMode !== sleepTimerModeRef.current) {
          setSleepTimer(prefs.sleepTimerMode);
        }
      }
    },
    [setSleepTimer]
  );

  // Quietly pre-resolve the queued next track in the background (0 UI blocking)
  useEffect(() => {
    if (!isOnline || currentIndex < 0) return;
    const nextTrack = queue[currentIndex + 1];
    if (!nextTrack) return;
    if (
      nextTrack.source !== 'itunes' &&
      nextTrack.source !== 'csv' &&
      nextTrack.source !== 'youtube'
    ) {
      return;
    }
    if (nextTrack.youtubeVideoId || getCachedYoutubeId(nextTrack.id)) return;

    const timer = window.setTimeout(() => {
      void resolveYouTubeVideoOnDemand(nextTrack);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [currentIndex, isOnline, queue]);

  const isEqActive = useMemo(
    () => eqEnabled && (activePresetId !== 'flat' || eqBands.some((b) => b.gain !== 0)),
    [activePresetId, eqBands, eqEnabled]
  );

  const isYoutubeStream = useMemo(
    () =>
      Boolean(
        currentTrack &&
          !playingOfflineBlob &&
          !isPreviewMode &&
          (currentTrack.source === 'itunes' ||
            currentTrack.source === 'youtube' ||
            currentTrack.source === 'csv' ||
            Boolean(currentTrack.youtubeVideoId))
      ),
    [currentTrack, isPreviewMode, playingOfflineBlob]
  );

  // Wire HTML5 audio events
  useEffect(() => {
    const el = getAudioElement();

    const onTimeUpdate = () => {
      if (activeModeRef.current === 'html5') {
        const t = el.currentTime || 0;
        const guard = lastSeekGuardRef.current;
        if (guard && Date.now() - guard.at < 600) {
          if (Math.abs(t - guard.time) < 1.2) {
            lastSeekGuardRef.current = null;
            setCurrentTime(t);
          }
        } else {
          lastSeekGuardRef.current = null;
          setCurrentTime(t);
        }
      }
    };
    const onLoadedMetadata = () => {
      if (activeModeRef.current === 'html5') {
        if (el.duration && Number.isFinite(el.duration)) {
          setDuration(el.duration);
          if (pendingHtml5SeekRef.current !== null) {
            const target = Math.max(0, Math.min(pendingHtml5SeekRef.current, el.duration));
            pendingHtml5SeekRef.current = null;
            try {
              el.currentTime = target;
              setCurrentTime(target);
            } catch {
              // ignore
            }
          }
        }
        setIsBuffering(false);
      }
    };
    const onWaiting = () => {
      if (activeModeRef.current === 'html5') setIsBuffering(true);
    };
    const onPlaying = () => {
      if (activeModeRef.current === 'html5') {
        setIsBuffering(false);
        setIsPlaying(true);
      }
    };
    const onPause = () => {
      if (activeModeRef.current === 'html5') setIsPlaying(false);
    };
    const onEnded = () => {
      if (activeModeRef.current === 'html5') {
        const handled = onTrackEndedRef.current?.(currentTrackRef.current, currentIndexRef.current);
        if (handled !== true) {
          playNextRef.current();
        }
      }
    };

    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('waiting', onWaiting);
    el.addEventListener('playing', onPlaying);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);

    return () => {
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('waiting', onWaiting);
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
    };
  }, [getAudioElement]);

  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
    };
  }, []);

  const syncFromJam = useCallback(
    async (params: {
      track: Track | null;
      queue: Track[];
      currentIndex: number;
      isPlaying: boolean;
      targetTimeSec: number;
    }) => {
      const {track, queue: jamQueue, currentIndex: jamIdx, isPlaying: shouldPlay, targetTimeSec} = params;
      setQueue(jamQueue);
      setCurrentIndex(jamIdx);

      if (!track) {
        const el = getAudioElement();
        el.pause();
        ytPlayerRef.current?.pauseVideo?.();
        setIsPlaying(false);
        setIsBuffering(false);
        setCurrentTime(0);
        return;
      }

      const prevTrack = currentTrackRef.current;
      if (prevTrack && prevTrack.id === track.id) {
        const drift = Math.abs(currentTimeRef.current - targetTimeSec);
        if (activeModeRef.current === 'youtube' && ytPlayerRef.current) {
          if (drift > 2.2) {
            ytPlayerRef.current.seekTo(targetTimeSec, true);
            setCurrentTime(targetTimeSec);
          }
          if (shouldPlay && !isPlayingRef.current) {
            ytPlayerRef.current.playVideo();
            setIsPlaying(true);
          } else if (!shouldPlay && isPlayingRef.current) {
            ytPlayerRef.current.pauseVideo();
            setIsPlaying(false);
          }
        } else {
          const el = getAudioElement();
          if (drift > 2.2 && Number.isFinite(el.duration) && el.duration > 0) {
            el.currentTime = Math.min(targetTimeSec, el.duration);
            setCurrentTime(el.currentTime);
          }
          if (shouldPlay && el.paused) {
            try {
              initWebAudioChain();
              await el.play();
              setAudioUnlockNeeded(false);
              setIsPlaying(true);
            } catch {
              setAudioUnlockNeeded(true);
              setIsPlaying(false);
            }
          } else if (!shouldPlay && !el.paused) {
            el.pause();
            setIsPlaying(false);
          }
        }
        return;
      }

      await loadAndPlayTrack(track, {startTimeSec: targetTimeSec, autoPlay: shouldPlay});
    },
    [getAudioElement, initWebAudioChain, loadAndPlayTrack]
  );

  const unlockAudio = useCallback(
    async (targetTimeSec?: number) => {
      const track = currentTrackRef.current;
      if (!track) return;
      setAudioUnlockNeeded(false);
      if (activeModeRef.current === 'youtube' && ytPlayerRef.current) {
        if (typeof targetTimeSec === 'number') {
          ytPlayerRef.current.seekTo(targetTimeSec, true);
        }
        ytPlayerRef.current.playVideo();
        setIsPlaying(true);
        return;
      }
      const el = getAudioElement();
      initWebAudioChain();
      if (typeof targetTimeSec === 'number' && Number.isFinite(el.duration)) {
        el.currentTime = Math.min(targetTimeSec, el.duration);
      }
      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        await loadAndPlayTrack(track, {startTimeSec: targetTimeSec || 0, autoPlay: true});
      }
    },
    [getAudioElement, initWebAudioChain, loadAndPlayTrack]
  );

  return {
    currentTrack,
    queue,
    currentIndex,
    isPlaying,
    isBuffering,
    resolvingTrackId,
    isPreviewMode,
    currentTime,
    duration,
    volume,
    isMuted,
    shuffle,
    repeat,
    audioQuality,
    crossfadeEnabled,
    eqEnabled,
    eqBands,
    activePresetId,
    customPresets,
    isEqActive,
    isYoutubeStream,
    studioPreferences,
    playingOfflineBlob,
    audioUnlockNeeded,
    autoPlayRadio,
    sleepTimerMode,
    sleepRemainingSec,
    analyserNode: analyserRef.current,
    playTrack,
    togglePlayPause,
    playNext,
    playPrevious,
    seek,
    setVolume,
    setIsMuted,
    setShuffle,
    setRepeat,
    setAudioQuality,
    setCrossfadeEnabled,
    setAutoPlayRadio,
    setSleepTimer,
    pauseNow,
    setEqEnabled,
    updateEqBand,
    applyEqPreset,
    resetEqToFlat,
    saveCustomPreset,
    deleteCustomPreset,
    applyStudioPreferences,
    addToQueue,
    removeFromQueue,
    replaceUpcomingQueue,
    syncFromJam,
    unlockAudio,
  };
}
