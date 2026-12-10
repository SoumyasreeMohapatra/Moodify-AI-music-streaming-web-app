import React from 'react';
import {
  Check,
  Download,
  Heart,
  ListPlus,
  Loader2,
  Pause,
  Play,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import {formatDuration} from '../data/seedLibrary';
import type {Track} from '../types/music';
import {ArtworkImage} from './ArtworkImage';

interface TrackRowProps {
  track: Track;
  index: number;
  isActive: boolean;
  isPlaying: boolean;
  isResolving?: boolean;
  isLiked: boolean;
  isOfflineSaved: boolean;
  isDownloadingOffline: boolean;
  onPlay: () => void;
  onToggleLike: () => void;
  onToggleOffline: () => void;
  onAddToPlaylist: () => void;
  onAddToQueue: () => void;
  onShare: () => void;
  onRemoveFromPlaylist?: () => void;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  index,
  isActive,
  isPlaying,
  isResolving = false,
  isLiked,
  isOfflineSaved,
  isDownloadingOffline,
  onPlay,
  onToggleLike,
  onToggleOffline,
  onAddToPlaylist,
  onAddToQueue,
  onShare,
  onRemoveFromPlaylist,
}) => {
  return (
    <div
      className={`group flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-colors ${
        isActive
          ? 'bg-emerald-500/10 border-emerald-500/25'
          : 'bg-transparent border-transparent hover:bg-white/[0.04] hover:border-white/[0.06]'
      }`}
    >
      {/* Index / Play toggle */}
      <button
        type="button"
        onClick={onPlay}
        className="w-8 h-8 flex items-center justify-center shrink-0 text-xs font-mono-tabular text-zinc-400 hover:text-emerald-400 transition-colors"
        aria-label={isActive && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
      >
        {isResolving ? (
          <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
        ) : isActive && isPlaying ? (
          <Pause className="w-4 h-4 text-emerald-400 fill-emerald-400" />
        ) : (
          <>
            <span className={`group-hover:hidden ${isActive ? 'text-emerald-400 font-semibold' : ''}`}>
              {index + 1}
            </span>
            <Play className="w-4 h-4 hidden group-hover:block text-zinc-100 fill-zinc-100" />
          </>
        )}
      </button>

      {/* Artwork */}
      <button
        type="button"
        onClick={onPlay}
        className="w-11 h-11 rounded-md overflow-hidden shrink-0 border border-white/10 bg-zinc-900"
        aria-label={`Play ${track.title}`}
      >
        <ArtworkImage src={track.artwork} alt={`${track.title} cover`} />
      </button>

      {/* Title & unboxed metadata */}
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onPlay}
          className={`block w-full text-left text-sm font-medium truncate ${
            isActive ? 'text-emerald-400' : 'text-zinc-100'
          }`}
        >
          {track.title}
        </button>
        <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate mt-0.5">
          <span className="truncate text-zinc-300">{track.artist}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">{track.genre}</span>
          {track.language && track.language !== 'Global' && (
            <span className="hidden group-hover:inline truncate text-zinc-500">
              · {track.language}
            </span>
          )}
          {track.album && (
            <span className="hidden group-hover:inline truncate text-zinc-500">
              · {track.album}
            </span>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
        <button
          type="button"
          onClick={onToggleLike}
          className={`p-2 rounded-lg transition-colors min-w-[36px] min-h-[36px] flex items-center justify-center ${
            isLiked ? 'text-emerald-400' : 'text-zinc-500 hover:text-zinc-200'
          }`}
          title={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
          aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
        >
          <Heart className={`w-4 h-4 ${isLiked ? 'fill-emerald-400' : ''}`} />
        </button>

        <button
          type="button"
          onClick={onToggleOffline}
          disabled={isDownloadingOffline}
          className={`p-2 rounded-lg transition-colors min-w-[36px] min-h-[36px] flex items-center justify-center ${
            isOfflineSaved
              ? 'text-emerald-400 bg-emerald-500/10'
              : 'text-zinc-500 hover:text-zinc-200'
          }`}
          title={
            isOfflineSaved
              ? 'Saved Offline (click to remove)'
              : track.source === 'audius'
                ? 'Download for Offline Playback'
                : 'Offline download available on Indie (Audius) tracks'
          }
          aria-label={isOfflineSaved ? 'Remove offline copy' : 'Download for offline playback'}
        >
          {isDownloadingOffline ? (
            <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          ) : isOfflineSaved ? (
            <Check className="w-4 h-4" />
          ) : (
            <Download className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          onClick={onAddToPlaylist}
          className="p-2 rounded-lg text-zinc-500 hover:text-zinc-200 transition-colors min-w-[36px] min-h-[36px] flex items-center justify-center"
          title="Add to custom playlist"
          aria-label="Add to custom playlist"
        >
          <Plus className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onAddToQueue}
          className="hidden sm:flex p-2 rounded-lg text-zinc-500 hover:text-zinc-200 transition-colors min-w-[36px] min-h-[36px] items-center justify-center"
          title="Add to queue"
          aria-label="Add to queue"
        >
          <ListPlus className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onShare}
          className="hidden sm:flex p-2 rounded-lg text-zinc-500 hover:text-zinc-200 transition-colors min-w-[36px] min-h-[36px] items-center justify-center"
          title="Share track"
          aria-label="Share track"
        >
          <Share2 className="w-4 h-4" />
        </button>

        {onRemoveFromPlaylist && (
          <button
            type="button"
            onClick={onRemoveFromPlaylist}
            className="p-2 rounded-lg text-zinc-500 hover:text-rose-400 transition-colors min-w-[36px] min-h-[36px] flex items-center justify-center"
            title="Remove from playlist"
            aria-label="Remove from playlist"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}

        <span className="w-11 text-right text-xs font-mono-tabular text-zinc-500 hidden md:inline-block">
          {formatDuration(track.duration)}
        </span>
      </div>
    </div>
  );
};
