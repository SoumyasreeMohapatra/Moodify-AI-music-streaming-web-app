import React, {useEffect, useRef, useState} from 'react';
import {Check, Copy, Download, ExternalLink, Loader2, Share2, X} from 'lucide-react';
import type {Playlist, Track} from '../types/music';

interface ShareTarget {
  type: 'playlist' | 'track';
  title: string;
  description: string;
  coverStyle: string;
  coverImage?: string;
  tracks: Track[];
}

interface ShareModalProps {
  target: ShareTarget | null;
  onClose: () => void;
}

export function buildShareTargetFromPlaylist(playlist: Playlist): ShareTarget {
  return {
    type: 'playlist',
    title: playlist.name,
    description: playlist.description || `${playlist.tracks.length} tracks curated on Moodify`,
    coverStyle: playlist.coverAccent,
    coverImage: playlist.coverImage || playlist.tracks[0]?.artwork,
    tracks: playlist.tracks,
  };
}

export function buildShareTargetFromTrack(track: Track): ShareTarget {
  return {
    type: 'track',
    title: track.title,
    description: `${track.artist} · ${track.album} · ${track.genre}`,
    coverStyle: 'emerald',
    coverImage: track.artwork,
    tracks: [track],
  };
}

export const ShareModal: React.FC<ShareModalProps> = ({target, onClose}) => {
  const [shareUrl, setShareUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;

    const generateLink = async () => {
      setLoading(true);
      setCopied(false);

      // Compact fallback payload encoded in URL hash so links remain resilient
      const compactTracks = target.tracks.slice(0, 15).map((t) => ({
        i: t.id,
        t: t.title,
        a: t.artist,
        al: t.album,
        g: t.genre,
        l: t.language,
        d: t.duration,
        w: t.artwork,
        s: t.streamUrl,
        y: t.youtubeVideoId,
        src: t.source,
        f: t.isFullTrack,
      }));
      const encodedFallback = btoa(
        unescape(
          encodeURIComponent(
            JSON.stringify({
              type: target.type,
              title: target.title,
              description: target.description,
              coverStyle: target.coverStyle,
              tracks: compactTracks,
            })
          )
        )
      );

      try {
        const res = await fetch('/api/shares', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            type: target.type,
            title: target.title,
            description: target.description,
            creator: 'Moodify Listener',
            coverStyle: target.coverStyle,
            coverImage: target.coverImage,
            tracks: target.tracks,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {shareId: string};
          if (!cancelled) {
            const url = `${window.location.origin}/?share=${encodeURIComponent(data.shareId)}`;
            setShareUrl(url);
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fallback to URL-encoded link when offline
      }

      if (!cancelled) {
        setShareUrl(`${window.location.origin}/?s=${encodeURIComponent(encodedFallback)}`);
        setLoading(false);
      }
    };

    void generateLink();
    return () => {
      cancelled = true;
    };
  }, [target]);

  // Render downloadable high-res social share card on Canvas
  useEffect(() => {
    if (!target || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;

    const drawCard = (img?: HTMLImageElement) => {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#0f1714');
      grad.addColorStop(0.55, '#09090b');
      grad.addColorStop(1, '#111115');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Subtle border
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(12, 12, w - 24, h - 24);

      // Artwork box
      const artSize = 180;
      const artX = 36;
      const artY = 36;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(artX, artY, artSize, artSize, 14);
      ctx.clip();
      if (img) {
        ctx.drawImage(img, artX, artY, artSize, artSize);
      } else {
        ctx.fillStyle = '#18181b';
        ctx.fillRect(artX, artY, artSize, artSize);
        ctx.fillStyle = '#10b981';
        ctx.fillRect(artX + 62, artY + 60, 12, 60);
        ctx.fillRect(artX + 84, artY + 42, 12, 96);
        ctx.fillRect(artX + 106, artY + 68, 12, 52);
      }
      ctx.restore();

      // Metadata text
      ctx.fillStyle = '#10b981';
      ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(target.type === 'playlist' ? 'MOODIFY PLAYLIST' : 'MOODIFY TRACK', 240, 62);

      ctx.fillStyle = '#f4f4f5';
      ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
      const titleLine = target.title.length > 26 ? `${target.title.slice(0, 25)}…` : target.title;
      ctx.fillText(titleLine, 240, 102);

      ctx.fillStyle = '#a1a1aa';
      ctx.font = '400 15px "DM Sans", sans-serif';
      const descLine =
        target.description.length > 44
          ? `${target.description.slice(0, 43)}…`
          : target.description;
      ctx.fillText(descLine, 240, 134);

      ctx.fillStyle = '#71717a';
      ctx.font = '500 13px "JetBrains Mono", monospace';
      ctx.fillText(
        `${target.tracks.length} ${target.tracks.length === 1 ? 'TRACK' : 'TRACKS'} · FREE STREAM`,
        240,
        172
      );

      ctx.fillStyle = '#f4f4f5';
      ctx.font = '700 16px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Moodify', 240, 212);
    };

    drawCard();

    if (target.coverImage) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => drawCard(img);
      img.onerror = () => drawCard();
      img.src = target.coverImage;
    }
  }, [target]);

  if (!target) return null;

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard fallback
    }
  };

  const handleNativeShare = async () => {
    if (!navigator.share || !shareUrl) return;
    try {
      await navigator.share({
        title: `${target.title} on Moodify`,
        text: `Listen to ${target.title} free on Moodify`,
        url: shareUrl,
      });
    } catch {
      // user cancelled share sheet
    }
  };

  const handleDownloadCard = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `moodify-${target.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const shareText = encodeURIComponent(`Listen to "${target.title}" free on Moodify`);
  const encodedUrl = encodeURIComponent(shareUrl);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#121216] border border-white/10 p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-zinc-100">Share on Social</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Send a playable Moodify link or download your Share Card
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/5"
            aria-label="Close Share Modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Visual Share Card Preview */}
        <div className="rounded-xl overflow-hidden border border-white/10 bg-[#09090b]">
          <canvas ref={canvasRef} width={600} height={252} className="w-full h-auto block" />
        </div>

        {/* Share URL copy box */}
        <div className="flex items-center gap-2">
          <input
            type="text"
            readOnly
            value={loading ? 'Creating share link...' : shareUrl}
            className="flex-1 rounded-lg bg-zinc-900 border border-white/10 px-3 py-2 text-xs font-mono-tabular text-zinc-300 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={loading || !shareUrl}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy Link
              </>
            )}
          </button>
        </div>

        {/* Social Platform Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-100 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5 text-emerald-400" />
              System Share
            </button>
          )}
          <a
            href={`https://wa.me/?text=${shareText}%20${encodedUrl}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition-colors"
          >
            WhatsApp
            <ExternalLink className="w-3 h-3 text-zinc-500" />
          </a>
          <a
            href={`https://twitter.com/intent/tweet?text=${shareText}&url=${encodedUrl}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition-colors"
          >
            X / Twitter
            <ExternalLink className="w-3 h-3 text-zinc-500" />
          </a>
          <a
            href={`https://t.me/share/url?url=${encodedUrl}&text=${shareText}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition-colors"
          >
            Telegram
            <ExternalLink className="w-3 h-3 text-zinc-500" />
          </a>
          <button
            type="button"
            onClick={handleDownloadCard}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-emerald-500/30 hover:bg-emerald-500/10 text-xs font-medium text-emerald-300 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Save Card PNG
          </button>
        </div>
      </div>
    </div>
  );
};
