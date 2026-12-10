import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Mic2} from 'lucide-react';
import {formatDuration} from '../data/seedLibrary';
import type {LyricsData, Track} from '../types/music';

interface LyricsPanelProps {
  track: Track | null;
  currentTime: number;
  canSeek?: boolean;
  onSeek: (timeSec: number) => void;
  compact?: boolean;
}

export const LyricsPanel: React.FC<LyricsPanelProps> = ({
  track,
  currentTime,
  canSeek = true,
  onSeek,
  compact = false,
}) => {
  const [lyrics, setLyrics] = useState<LyricsData | null>(null);
  const [loading, setLoading] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const lastTrackIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!track) {
      setLyrics(null);
      return;
    }
    let cancelled = false;
    lastTrackIdRef.current = track.id;
    setLoading(true);

    const params = new URLSearchParams({
      title: track.title,
      artist: track.artist,
      duration: String(Math.round(track.duration || 0)),
    });

    fetch(`/api/music/lyrics?${params.toString()}`)
      .then((r) => r.json())
      .then((data: LyricsData) => {
        if (!cancelled && lastTrackIdRef.current === track.id) {
          setLyrics({...data, trackId: track.id});
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyrics({
            trackId: track.id,
            title: track.title,
            artist: track.artist,
            syncedLines: [],
            plainLyrics: '',
            source: 'none',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [track]);

  const activeIndex = useMemo(() => {
    if (!lyrics || lyrics.syncedLines.length === 0) return -1;
    const lines = lyrics.syncedLines;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].timeSec <= currentTime + 0.3) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [currentTime, lyrics]);

  useEffect(() => {
    if (activeIndex >= 0 && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeIndex]);

  if (!track) {
    return (
      <div className="py-10 text-center space-y-2">
        <Mic2 className="w-7 h-7 text-zinc-600 mx-auto" />
        <p className="text-sm font-medium text-zinc-300">No track playing</p>
        <p className="text-xs text-zinc-500">
          Start playing any song to load time-synced lyrics.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-3 py-4 animate-pulse">
        {Array.from({length: 7}).map((_, i) => (
          <div
            key={i}
            className="h-4 rounded bg-zinc-800/80"
            style={{width: `${55 + ((i * 13) % 38)}%`}}
          />
        ))}
      </div>
    );
  }

  if (!lyrics || (lyrics.syncedLines.length === 0 && !lyrics.plainLyrics)) {
    return (
      <div className="py-10 text-center space-y-2">
        <Mic2 className="w-7 h-7 text-zinc-600 mx-auto" />
        <p className="text-sm font-medium text-zinc-300">Lyrics unavailable for this release</p>
        <p className="text-xs text-zinc-500">
          Instrumental tracks or newer uploads may not have synced lyrics yet.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-zinc-400">
        <span className="truncate font-medium text-zinc-200">
          {track.title} · {track.artist}
        </span>
        <span className="shrink-0 text-[11px] text-emerald-400">
          {lyrics.syncedLines.length > 0 ? 'Time-Synced · Tap line to seek' : 'Full Lyrics'}
        </span>
      </div>

      <div
        className={`overflow-y-auto pr-2 space-y-1.5 ${
          compact ? 'max-h-64' : 'max-h-[58vh]'
        }`}
      >
        {lyrics.syncedLines.length > 0 ? (
          lyrics.syncedLines.map((line, i) => {
            const isActive = i === activeIndex;
            const isPast = activeIndex >= 0 && i < activeIndex;
            return (
              <button
                key={`${line.timeSec}-${i}`}
                ref={isActive ? activeLineRef : undefined}
                type="button"
                disabled={!canSeek}
                onClick={() => canSeek && onSeek(line.timeSec)}
                className={`w-full text-left px-3 py-2 rounded-lg transition-all flex items-baseline gap-3 ${
                  isActive
                    ? 'bg-emerald-500/12 text-white font-semibold text-base'
                    : isPast
                      ? 'text-zinc-500 hover:text-zinc-300 text-sm'
                      : 'text-zinc-300 hover:text-white hover:bg-white/[0.04] text-sm'
                }`}
              >
                <span className="text-[11px] font-mono-tabular text-zinc-500 shrink-0 w-10">
                  {formatDuration(line.timeSec)}
                </span>
                <span className="leading-relaxed">{line.text}</span>
              </button>
            );
          })
        ) : (
          <div className="whitespace-pre-line text-sm text-zinc-300 leading-7 px-2 py-1">
            {lyrics.plainLyrics}
          </div>
        )}
      </div>
    </div>
  );
};
