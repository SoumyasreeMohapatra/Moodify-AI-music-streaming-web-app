import React from 'react';
import {Check, Download, Loader2, Pause, Play, Plus} from 'lucide-react';
import {formatDuration} from '../data/seedLibrary';
import type {Track} from '../types/music';
import {ArtworkImage} from './ArtworkImage';

interface TrackCardProps {
  track: Track;
  isActive: boolean;
  isPlaying: boolean;
  isResolving?: boolean;
  isOfflineSaved: boolean;
  isDownloadingOffline: boolean;
  onPlay: () => void;
  onToggleOffline: () => void;
  onAddToPlaylist: () => void;
}

export const TrackCard: React.FC<TrackCardProps> = ({
  track,
  isActive,
  isPlaying,
  isResolving = false,
  isOfflineSaved,
  isDownloadingOffline,
  onPlay,
  onToggleOffline,
  onAddToPlaylist,
}) => {
  return (
    <div className="group flex flex-col rounded-xl bg-[#131317] border border-white/[0.07] p-3 hover:bg-[#19191f] hover:border-white/[0.12] transition-colors">
      <div className="relative aspect-square rounded-lg overflow-hidden bg-zinc-900 border border-white/[0.06]">
        <ArtworkImage src={track.artwork} alt={`${track.title} artwork`} />
        <div
          className={`absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent transition-opacity flex items-end justify-between p-2.5 ${
            isActive || isResolving ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleOffline}
              disabled={isDownloadingOffline}
              className={`w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md transition-colors ${
                isOfflineSaved
                  ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                  : 'bg-black/60 text-zinc-200 hover:bg-black/80 border border-white/15'
              }`}
              title={isOfflineSaved ? 'Saved Offline' : 'Download Offline'}
              aria-label={isOfflineSaved ? 'Saved Offline' : 'Download Offline'}
            >
              {isDownloadingOffline ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isOfflineSaved ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onAddToPlaylist}
              className="w-8 h-8 rounded-full bg-black/60 text-zinc-200 hover:bg-black/80 border border-white/15 flex items-center justify-center backdrop-blur-md transition-colors"
              title="Add to playlist"
              aria-label="Add to playlist"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onPlay}
            className="w-10 h-10 rounded-full bg-emerald-500 text-zinc-950 hover:bg-emerald-400 flex items-center justify-center shadow-lg transition-transform active:scale-95"
            aria-label={isActive && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          >
            {isResolving ? (
              <Loader2 className="w-4 h-4 animate-spin text-zinc-950" />
            ) : isActive && isPlaying ? (
              <Pause className="w-4 h-4 fill-zinc-950" />
            ) : (
              <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
            )}
          </button>
        </div>
      </div>

      <div className="mt-3 min-w-0">
        <button
          type="button"
          onClick={onPlay}
          className={`block w-full text-left text-sm font-semibold truncate ${
            isActive ? 'text-emerald-400' : 'text-zinc-100'
          }`}
        >
          {track.title}
        </button>
        <p className="text-xs text-zinc-400 truncate mt-0.5">{track.artist}</p>
        <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mt-1.5 truncate font-mono-tabular">
          <span className="truncate">{track.genre}</span>
          <span aria-hidden="true">·</span>
          <span>{formatDuration(track.duration)}</span>
        </div>
      </div>
    </div>
  );
};
