import React, {useCallback, useRef, useState} from 'react';
import {
  Check,
  Download,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Moon,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {formatDuration} from '../data/seedLibrary';
import type {RepeatMode, Track} from '../types/music';
import {ArtworkImage} from './ArtworkImage';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  playingOfflineBlob: boolean;
  isPreviewMode?: boolean;
  jamRoomCode?: string | null;
  sleepTimerActive?: boolean;
  eqActive?: boolean;
  isLiked: boolean;
  isOfflineSaved: boolean;
  isDownloadingOffline: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onToggleOffline: () => void;
  onOpenEQ: () => void;
  onOpenQueue: () => void;
  onOpenLyrics: () => void;
  onOpenJam?: () => void;
  onShare: () => void;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({
  currentTrack,
  isPlaying,
  isBuffering,
  currentTime,
  duration,
  volume,
  isMuted,
  shuffle,
  repeat,
  playingOfflineBlob,
  isPreviewMode,
  jamRoomCode,
  sleepTimerActive,
  eqActive,
  isLiked,
  isOfflineSaved,
  isDownloadingOffline,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onToggleOffline,
  onOpenEQ,
  onOpenQueue,
  onOpenLyrics,
  onOpenJam,
  onShare,
}) => {
  const safeDuration = duration > 0 ? duration : currentTrack?.duration || 30;
  const trackBarRef = useRef<HTMLDivElement | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);

  const displayTime = isScrubbing ? scrubTime : Math.min(currentTime, safeDuration);
  const progressPct = Math.min(100, Math.max(0, (displayTime / safeDuration) * 100));

  const computeTimeFromClientX = useCallback(
    (clientX: number) => {
      const el = trackBarRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return ratio * safeDuration;
    },
    [safeDuration]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!currentTrack) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const targetTime = computeTimeFromClientX(e.clientX);
    setScrubTime(targetTime);
    setIsScrubbing(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing || !currentTrack) return;
    setScrubTime(computeTimeFromClientX(e.clientX));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finalTime = computeTimeFromClientX(e.clientX);
    setIsScrubbing(false);
    onSeek(finalTime);
  };

  const handlePointerCancel = () => {
    if (isScrubbing) setIsScrubbing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!currentTrack) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSeek(Math.min(safeDuration, currentTime + 5));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSeek(Math.max(0, currentTime - 5));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSeek(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSeek(safeDuration);
    }
  };

  return (
    <div className="relative bg-[#0e0e12]/95 backdrop-blur-xl px-3 sm:px-5 pt-3 pb-2.5">
      {/* Floating Timestamp Readout while scrubbing on Mobile */}
      {isScrubbing && currentTrack && (
        <div
          aria-hidden="true"
          className="md:hidden pointer-events-none absolute -top-9 z-30 -translate-x-1/2 rounded-md bg-[#0a1412] border border-emerald-500/45 px-2.5 py-0.5 text-[11px] font-mono-tabular text-zinc-100 shadow-lg whitespace-nowrap"
          style={{left: `clamp(3.25rem, ${progressPct}%, calc(100% - 3.25rem))`}}
        >
          <span className="text-emerald-400 font-semibold">{formatDuration(displayTime)}</span>
          <span className="text-zinc-500"> / </span>
          <span>{formatDuration(safeDuration)}</span>
        </div>
      )}

      {/* Thin, Draggable Emerald Progress & Seek Bar along the top edge */}
      <div
        ref={trackBarRef}
        role="slider"
        tabIndex={currentTrack ? 0 : -1}
        aria-label="Seek track progress"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDuration)}
        aria-valuenow={Math.round(displayTime)}
        aria-valuetext={`${formatDuration(displayTime)} of ${formatDuration(safeDuration)}`}
        aria-disabled={!currentTrack}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleKeyDown}
        className={`group/seek absolute -top-2.5 left-0 right-0 h-5 flex items-center touch-none select-none z-20 focus:outline-none ${
          currentTrack ? 'cursor-pointer' : 'pointer-events-none'
        }`}
      >
        <div
          className={`relative w-full bg-white/[0.08] overflow-visible transition-all duration-150 ${
            isScrubbing ? 'h-[5px]' : 'h-[2.5px] group-hover/seek:h-[5px] group-focus-visible/seek:h-[5px]'
          }`}
        >
          <div
            className="h-full bg-emerald-500 relative transition-none"
            style={{width: `${progressPct}%`}}
          >
            {currentTrack && (
              <span
                className={`absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 w-3.5 h-3.5 rounded-full bg-emerald-400 ring-2 ring-[#0e0e12] shadow-md transition-transform duration-150 ${
                  isScrubbing
                    ? 'scale-110'
                    : 'scale-0 group-hover/seek:scale-100 group-focus-visible/seek:scale-100'
                }`}
              />
            )}
          </div>
        </div>
      </div>

      <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-3 sm:gap-5">
        {/* Left: Track Info */}
        <div className="flex items-center gap-3 min-w-0 flex-1 lg:w-[280px] lg:flex-none">
          {currentTrack ? (
            <>
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-lg overflow-hidden shrink-0 border border-white/10 bg-zinc-900">
                <ArtworkImage src={currentTrack.artwork} alt={currentTrack.title} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <p className="text-sm font-semibold text-zinc-100 truncate">
                    {currentTrack.title}
                  </p>
                  {isPreviewMode && (
                    <span
                      title="Playing 30-second audio preview"
                      className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-medium text-amber-300 shrink-0"
                    >
                      Preview
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-400 truncate">
                  {currentTrack.artist}
                  {jamRoomCode && (
                    <span className="text-emerald-400"> · Jam {jamRoomCode}</span>
                  )}
                  {!jamRoomCode && playingOfflineBlob && (
                    <span className="text-emerald-400"> · Offline Vault</span>
                  )}
                </p>
              </div>
              <div className="hidden sm:flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={onToggleLike}
                  className={`p-2 rounded-lg transition-colors ${
                    isLiked ? 'text-emerald-400' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                  aria-label="Like track"
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-emerald-400' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={onToggleOffline}
                  disabled={isDownloadingOffline}
                  className={`p-2 rounded-lg transition-colors ${
                    isOfflineSaved ? 'text-emerald-400' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                  title={isOfflineSaved ? 'Saved Offline' : 'Download for Offline'}
                  aria-label="Save offline"
                >
                  {isDownloadingOffline ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isOfflineSaved ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-3 text-xs text-zinc-500">
              <div className="w-11 h-11 rounded-lg bg-zinc-900 border border-white/[0.06] shrink-0" />
              <div>
                <p className="text-zinc-300 font-medium">Ready to listen</p>
                <p className="text-zinc-500">Select any track to stream</p>
              </div>
            </div>
          )}
        </div>

        {/* Center: Controls & Compact Timestamps */}
        <div className="flex items-center justify-center gap-2 sm:gap-3.5 flex-none">
          <div className="flex items-center gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={onToggleShuffle}
              className={`hidden sm:flex p-1.5 rounded-md transition-colors ${
                shuffle ? 'text-emerald-400' : 'text-zinc-500 hover:text-zinc-200'
              }`}
              aria-label="Toggle shuffle"
            >
              <Shuffle className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              className="p-2 rounded-lg text-zinc-300 hover:text-white disabled:opacity-35 transition-colors"
              aria-label="Previous track"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              className="w-10 h-10 rounded-full bg-emerald-500 text-zinc-950 hover:bg-emerald-400 disabled:opacity-40 flex items-center justify-center transition-transform active:scale-95"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isBuffering ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-zinc-950" />
              ) : (
                <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              className="p-2 rounded-lg text-zinc-300 hover:text-white disabled:opacity-35 transition-colors"
              aria-label="Next track"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              className={`hidden sm:flex p-1.5 rounded-md transition-colors ${
                repeat !== 'off' ? 'text-emerald-400' : 'text-zinc-500 hover:text-zinc-200'
              }`}
              aria-label="Cycle repeat mode"
            >
              {repeat === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onOpenEQ}
              className={`sm:hidden relative p-2 rounded-lg transition-colors ${
                sleepTimerActive || eqActive
                  ? 'text-emerald-400 bg-emerald-500/10'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
              aria-label="Open Studio Equalizer & Sleep Timer"
            >
              {sleepTimerActive ? <Moon className="w-4 h-4" /> : <Sliders className="w-4 h-4" />}
              {eqActive && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400" />
              )}
            </button>
          </div>

          {currentTrack && (
            <div className="hidden md:flex items-center gap-1 text-xs font-mono-tabular text-zinc-400 whitespace-nowrap shrink-0 pl-1">
              <span className={isScrubbing ? 'text-emerald-400 font-semibold' : 'text-zinc-200'}>
                {formatDuration(displayTime)}
              </span>
              <span className="text-zinc-600">/</span>
              <span>{formatDuration(safeDuration)}</span>
            </div>
          )}
        </div>

        {/* Right: EQ, Queue, Share, Volume */}
        <div className="hidden sm:flex items-center justify-end gap-1.5 lg:w-[280px] shrink-0">
          {onOpenJam && (
            <button
              type="button"
              onClick={onOpenJam}
              className={`p-2 rounded-lg transition-colors ${
                jamRoomCode
                  ? 'text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5'
              }`}
              title={jamRoomCode ? `Open Jam Room ${jamRoomCode}` : 'Start or Join a Jam'}
              aria-label="Open Jam Room"
            >
              <Radio className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenLyrics}
            className="p-2 rounded-lg text-zinc-400 hover:text-emerald-400 hover:bg-white/5 transition-colors"
            title="Synced Lyrics"
            aria-label="Open Synced Lyrics"
          >
            <Mic2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onOpenEQ}
            className={`relative p-2 rounded-lg transition-colors ${
              sleepTimerActive || eqActive
                ? 'text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20'
                : 'text-zinc-400 hover:text-emerald-400 hover:bg-white/5'
            }`}
            title={
              eqActive
                ? 'Studio Equalizer Active & Sleep Timer'
                : 'Studio Equalizer & Sleep Timer'
            }
            aria-label="Open Studio Equalizer & Sleep Timer"
          >
            {sleepTimerActive ? <Moon className="w-4 h-4" /> : <Sliders className="w-4 h-4" />}
            {eqActive && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenQueue}
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/5 transition-colors"
            title="Playback Queue"
            aria-label="Open Playback Queue"
          >
            <ListMusic className="w-4 h-4" />
          </button>
          {currentTrack && (
            <button
              type="button"
              onClick={onShare}
              className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/5 transition-colors"
              title="Share Track"
              aria-label="Share current track"
            >
              <Share2 className="w-4 h-4" />
            </button>
          )}
          <div className="hidden xl:flex items-center gap-2 ml-1 w-28">
            <button
              type="button"
              onClick={onToggleMute}
              className="p-1.5 text-zinc-400 hover:text-zinc-100 transition-colors"
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="musicfy-range w-full"
              style={{
                background: `linear-gradient(to right, #10b981 ${(isMuted ? 0 : volume) * 100}%, #27272a ${(isMuted ? 0 : volume) * 100}%)`,
              }}
              aria-label="Volume"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
