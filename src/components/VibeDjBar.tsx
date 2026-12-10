import React, {useMemo, useRef, useState} from 'react';
import {
  Camera,
  Loader2,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import {EQ_PRESETS, formatDuration} from '../data/seedLibrary';
import type {Track} from '../types/music';
import {ArtworkImage} from './ArtworkImage';

export interface VibeDjTrack extends Track {
  linerNote: string;
  energy: number;
}

interface VibeDjResult {
  vibeTitle: string;
  sceneSummary: string;
  recommendedEqPresetId: string;
  eqReason: string;
  recommendedEnergy: number;
  tracks: VibeDjTrack[];
  swapPool: VibeDjTrack[];
}

interface VibeDjBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  resolvingTrackId?: string | null;
  inJamRoom: boolean;
  onPlayTrack: (track: Track, list?: Track[]) => void;
  onTogglePlayPause: () => void;
  onShiftUpcomingQueue: (nextTracks: Track[]) => void;
  onApplyEqPreset: (presetId: string) => void;
  onSaveAsPlaylist: (title: string, description: string, tracks: Track[]) => void;
  onStartJamWithMix: (title: string, tracks: Track[]) => void;
  onNotify: (message: string) => void;
}

const EXAMPLE_MOMENTS = [
  'Rainy 2 AM coding session in Bhubaneswar',
  'Post-gym sunset cooldown',
  'Late-night highway drive with neon lights',
  'Sunday morning coffee & acoustic sunbeams',
];

function buildEnergyMatchedList(
  allPool: VibeDjTrack[],
  targetEnergy: number,
  lockedTrackId?: string
): VibeDjTrack[] {
  const locked = lockedTrackId ? allPool.find((t) => t.id === lockedTrackId) : undefined;
  const remaining = allPool.filter((t) => t.id !== locked?.id);

  // Sort by closeness to targetEnergy, breaking ties gently toward energetic direction
  const sorted = [...remaining].sort((a, b) => {
    const diffA = Math.abs((a.energy ?? 50) - targetEnergy);
    const diffB = Math.abs((b.energy ?? 50) - targetEnergy);
    if (diffA !== diffB) return diffA - diffB;
    return targetEnergy >= 50
      ? (b.energy ?? 50) - (a.energy ?? 50)
      : (a.energy ?? 50) - (b.energy ?? 50);
  });

  if (locked) {
    return [locked, ...sorted.slice(0, 11)];
  }
  return sorted.slice(0, 12);
}

export const VibeDjBar: React.FC<VibeDjBarProps> = ({
  currentTrack,
  isPlaying,
  resolvingTrackId = null,
  inJamRoom,
  onPlayTrack,
  onTogglePlayPause,
  onShiftUpcomingQueue,
  onApplyEqPreset,
  onSaveAsPlaylist,
  onStartJamWithMix,
  onNotify,
}) => {
  const [prompt, setPrompt] = useState('');
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string>('image/jpeg');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<VibeDjResult | null>(null);
  const [vibeEnergy, setVibeEnergy] = useState<number>(50);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allPool = useMemo(() => {
    if (!result) return [];
    const seen = new Set<string>();
    const combined: VibeDjTrack[] = [];
    for (const t of [...result.tracks, ...result.swapPool]) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        combined.push(t);
      }
    }
    return combined;
  }, [result]);

  const activeMixTracks = useMemo(() => {
    if (!result) return [];
    // If slider hasn't moved away from recommendedEnergy, preserve Gemini's curated order
    if (Math.abs(vibeEnergy - result.recommendedEnergy) <= 4) {
      return result.tracks.slice(0, 12);
    }
    const isPlayingFromMix = currentTrack && allPool.some((t) => t.id === currentTrack.id);
    return buildEnergyMatchedList(
      allPool,
      vibeEnergy,
      isPlayingFromMix ? currentTrack?.id : undefined
    );
  }, [allPool, currentTrack, result, vibeEnergy]);

  const handleImagePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setErrorMsg('Please choose a scene photo smaller than 4 MB.');
      return;
    }
    const mime = file.type || 'image/jpeg';
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx > 0) {
        setImagePreviewUrl(dataUrl);
        setImageBase64(dataUrl.slice(commaIdx + 1));
        setImageMimeType(mime);
        setErrorMsg(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const clearImage = () => {
    setImagePreviewUrl(null);
    setImageBase64(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleGenerate = async (overridePrompt?: string) => {
    const effectivePrompt = (overridePrompt !== undefined ? overridePrompt : prompt).trim();
    if (!effectivePrompt && !imageBase64) {
      setErrorMsg('Type how your moment feels or add a photo of your surroundings.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/ai/vibe-dj', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          prompt: effectivePrompt,
          ...(imageBase64 ? {imageBase64, imageMimeType} : {}),
        }),
      });
      const data = (await res.json()) as Partial<VibeDjResult> & {error?: string};
      if (!res.ok || !data.tracks || data.tracks.length === 0) {
        throw new Error(data.error || 'Could not craft a mix for this moment.');
      }

      const cleanResult: VibeDjResult = {
        vibeTitle: data.vibeTitle || 'Your Moodify Mix',
        sceneSummary: data.sceneSummary || 'Curated for your moment.',
        recommendedEqPresetId: data.recommendedEqPresetId || 'flat',
        eqReason: data.eqReason || '',
        recommendedEnergy: data.recommendedEnergy ?? 50,
        tracks: data.tracks,
        swapPool: data.swapPool || [],
      };

      setResult(cleanResult);
      setVibeEnergy(cleanResult.recommendedEnergy);
      onApplyEqPreset(cleanResult.recommendedEqPresetId);
      const presetLabel =
        EQ_PRESETS.find((p) => p.id === cleanResult.recommendedEqPresetId)?.name || 'Balanced';
      onNotify(`AI Vibe DJ tuned "${cleanResult.vibeTitle}" · Sound Profile: ${presetLabel}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate AI Vibe mix.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleEnergyShift = (nextVal: number) => {
    setVibeEnergy(nextVal);
    if (!result) return;
    const isPlayingFromMix = currentTrack && allPool.some((t) => t.id === currentTrack.id);
    const shifted = buildEnergyMatchedList(
      allPool,
      nextVal,
      isPlayingFromMix ? currentTrack?.id : undefined
    );
    if (isPlayingFromMix) {
      const upcomingOnly = shifted.filter((t) => t.id !== currentTrack?.id);
      onShiftUpcomingQueue(upcomingOnly);
    }
  };

  const presetLabel =
    EQ_PRESETS.find((p) => p.id === result?.recommendedEqPresetId)?.name || 'Balanced';

  return (
    <section className="space-y-4">
      {/* Glowing "Describe Your Moment" Bar */}
      <div className="relative rounded-2xl p-[1px] bg-gradient-to-r from-emerald-500/45 via-teal-400/35 to-emerald-500/45 shadow-[0_0_40px_-14px_rgba(16,185,129,0.45)]">
        <div className="rounded-2xl bg-[#0a1412]/95 px-4 sm:px-6 py-4 sm:py-5 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
              <h2 className="text-sm sm:text-base font-semibold text-zinc-100">
                AI Vibe &amp; Scene DJ
              </h2>
            </div>
            <p className="text-xs text-zinc-400">
              Type your setting or snap a scene to score a 12-track mix
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleGenerate();
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
          >
            <div className="relative flex-1 flex items-center rounded-xl bg-[#070d0c] border border-emerald-500/25 focus-within:border-emerald-400 transition-colors px-3 py-1.5 gap-2">
              {imagePreviewUrl && (
                <div className="relative w-8 h-8 rounded-lg overflow-hidden shrink-0 border border-emerald-500/40">
                  <img
                    src={imagePreviewUrl}
                    alt="Scene preview"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={clearImage}
                    aria-label="Remove scene photo"
                    className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-zinc-950 text-zinc-200 flex items-center justify-center hover:text-rose-400"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              )}

              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder='Describe your moment (e.g. "rainy 2 AM coding session in Bhubaneswar")...'
                aria-label="Describe your moment"
                className="flex-1 bg-transparent py-1.5 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none min-w-0"
              />

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleImagePicked}
                className="hidden"
                aria-label="Upload scene photo"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-2 rounded-lg text-zinc-400 hover:text-emerald-400 hover:bg-white/5 transition-colors shrink-0"
                title="Upload or snap a photo of your surroundings"
                aria-label="Upload or snap scene photo"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>

            <button
              type="submit"
              disabled={loading || (!prompt.trim() && !imageBase64)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 text-zinc-950 text-xs sm:text-sm font-semibold hover:bg-emerald-400 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Scoring Vibe...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Generate Mix
                </>
              )}
            </button>
          </form>

          {/* Subtle quick prompt suggestions */}
          {!result && (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              {EXAMPLE_MOMENTS.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => {
                    setPrompt(ex);
                    void handleGenerate(ex);
                  }}
                  className="text-[11px] text-zinc-400 hover:text-emerald-300 bg-white/[0.03] hover:bg-emerald-500/10 border border-white/[0.06] rounded-lg px-2.5 py-1 transition-colors whitespace-nowrap shrink-0"
                >
                  {ex}
                </button>
              ))}
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2">
              {errorMsg}
            </p>
          )}
        </div>
      </div>

      {/* Generated 12-Track AI Vibe Session */}
      {result && activeMixTracks.length > 0 && (
        <div className="rounded-2xl bg-[#0c1413] border border-emerald-500/25 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-400">
                <span className="font-semibold">AI Vibe Setlist · {activeMixTracks.length} Tracks</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                  EQ: {presetLabel}
                </span>
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-zinc-100">
                {result.vibeTitle}
              </h3>
              <p className="text-xs sm:text-sm text-zinc-300 max-w-2xl leading-relaxed">
                {result.sceneSummary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onPlayTrack(activeMixTracks[0], activeMixTracks)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-zinc-950" />
                Play Mix
              </button>
              <button
                type="button"
                onClick={() =>
                  onSaveAsPlaylist(result.vibeTitle, result.sceneSummary, activeMixTracks)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                Save Playlist
              </button>
              <button
                type="button"
                onClick={() => onStartJamWithMix(result.vibeTitle, activeMixTracks)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 transition-colors whitespace-nowrap"
              >
                <Radio className="w-3.5 h-3.5 text-emerald-400" />
                {inJamRoom ? 'Queue in Jam' : 'Jam Mix'}
              </button>
              <button
                type="button"
                onClick={() => setResult(null)}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/5 transition-colors"
                title="Clear AI Mix"
                aria-label="Clear AI Mix"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Real-Time "Shift Vibe" Energy Slider */}
          <div className="rounded-xl bg-[#070d0c] border border-white/[0.08] px-4 py-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-200">Shift Vibe</span>
              <span className="font-mono-tabular text-emerald-400">
                {vibeEnergy < 35
                  ? 'Deep Calm'
                  : vibeEnergy < 65
                    ? 'Balanced Flow'
                    : 'High Energy'}{' '}
                · {vibeEnergy}%
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-[11px] text-zinc-400 whitespace-nowrap">Calmer</span>
              <input
                type="range"
                min={5}
                max={95}
                step={5}
                value={vibeEnergy}
                onChange={(e) => handleEnergyShift(Number(e.target.value))}
                aria-label="Shift Vibe energy slider"
                className="musicfy-range flex-1"
                style={{
                  background: `linear-gradient(to right, #10b981 ${vibeEnergy}%, #27272a ${vibeEnergy}%)`,
                }}
              />
              <span className="text-[11px] text-zinc-400 whitespace-nowrap">Higher Energy</span>
            </div>
          </div>

          {/* 12-Track List with AI-Written Liner Notes */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {activeMixTracks.map((track, idx) => {
              const isActive = currentTrack?.id === track.id;
              const isResolving = resolvingTrackId === track.id;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() =>
                    isActive ? onTogglePlayPause() : onPlayTrack(track, activeMixTracks)
                  }
                  className={`group flex items-start gap-3 p-3 rounded-xl border text-left transition-colors ${
                    isActive
                      ? 'bg-emerald-500/12 border-emerald-500/35'
                      : 'bg-[#08100f] border-white/[0.06] hover:bg-[#101c1a] hover:border-white/[0.12]'
                  }`}
                >
                  <div className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-white/10 bg-zinc-900">
                    <ArtworkImage src={track.artwork} alt={track.title} />
                    <div
                      className={`absolute inset-0 bg-black/55 flex items-center justify-center transition-opacity ${
                        isActive || isResolving ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {isResolving ? (
                        <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                      ) : isActive && isPlaying ? (
                        <Pause className="w-4 h-4 text-emerald-400 fill-emerald-400" />
                      ) : (
                        <Play className="w-4 h-4 text-emerald-400 fill-emerald-400 ml-0.5" />
                      )}
                    </div>
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className={`text-sm font-semibold truncate ${
                          isActive ? 'text-emerald-400' : 'text-zinc-100'
                        }`}
                      >
                        {idx + 1}. {track.title}
                      </p>
                      <span className="text-[11px] font-mono-tabular text-zinc-500 shrink-0">
                        {formatDuration(track.duration)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 truncate">
                      {track.artist} · {track.language}
                    </p>
                    {track.linerNote && (
                      <p className="text-[11px] text-zinc-400/90 leading-snug line-clamp-2">
                        {track.linerNote}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
