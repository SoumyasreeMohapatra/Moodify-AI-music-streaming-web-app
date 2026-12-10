import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Info,
  Maximize2,
  Mic2,
  Minimize2,
  Moon,
  Power,
  Radio,
  RotateCcw,
  Sliders,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import {EQ_PRESETS, formatDuration} from '../data/seedLibrary';
import type {AudioQuality, EQBand, EQPreset, SleepTimerMode, Track} from '../types/music';
import {ArtworkImage} from './ArtworkImage';
import {LyricsPanel} from './LyricsPanel';

interface AudioStudioDrawerProps {
  open: boolean;
  minimized: boolean;
  initialTab: 'eq' | 'queue' | 'lyrics';
  onClose: () => void;
  onToggleMinimize: () => void;
  analyserNode: AnalyserNode | null;
  isPlaying: boolean;
  currentTrack: Track | null;
  currentTime: number;
  canSeek?: boolean;
  eqEnabled: boolean;
  eqBands: EQBand[];
  activePresetId: string;
  customPresets: EQPreset[];
  isEqActive: boolean;
  isYoutubeStream: boolean;
  audioQuality: AudioQuality;
  crossfadeEnabled: boolean;
  autoPlayRadio: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepRemainingSec: number;
  queue: Track[];
  currentIndex: number;
  onToggleEqEnabled: () => void;
  onUpdateEqBand: (index: number, gain: number) => void;
  onApplyPreset: (presetId: string) => void;
  onResetEq: () => void;
  onSaveCustomPreset: (name: string) => void;
  onDeleteCustomPreset: (presetId: string) => void;
  onChangeQuality: (q: AudioQuality) => void;
  onToggleCrossfade: () => void;
  onToggleAutoPlayRadio: () => void;
  onChangeSleepTimer: (mode: SleepTimerMode) => void;
  onSeek: (timeSec: number) => void;
  onPlayQueueItem: (track: Track, index: number) => void;
  onRemoveQueueItem: (index: number) => void;
}

const SLEEP_OPTIONS: Array<{id: SleepTimerMode; label: string}> = [
  {id: 'off', label: 'Off'},
  {id: '15', label: '15m'},
  {id: '30', label: '30m'},
  {id: '45', label: '45m'},
  {id: '60', label: '60m'},
  {id: 'track-end', label: 'End of Track'},
];

const SIMPLE_MOOD_PRESETS: Array<{id: string; label: string; subtitle: string}> = [
  {id: 'bass', label: 'Bass Boost', subtitle: 'Warm punch'},
  {id: 'vocal', label: 'Vocal Clarity', subtitle: 'Crisp lyrics'},
  {id: 'latenight', label: 'Late Night', subtitle: 'Soft highs'},
  {id: 'flat', label: 'Flat', subtitle: 'Natural balance'},
];

function buildSmoothCurvePath(points: Array<{x: number; y: number}>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export const AudioStudioDrawer: React.FC<AudioStudioDrawerProps> = ({
  open,
  minimized,
  initialTab,
  onClose,
  onToggleMinimize,
  analyserNode,
  isPlaying,
  currentTrack,
  currentTime,
  canSeek = true,
  eqEnabled,
  eqBands,
  activePresetId,
  customPresets,
  isEqActive,
  isYoutubeStream,
  audioQuality,
  crossfadeEnabled,
  autoPlayRadio,
  sleepTimerMode,
  sleepRemainingSec,
  queue,
  currentIndex,
  onToggleEqEnabled,
  onUpdateEqBand,
  onApplyPreset,
  onResetEq,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onChangeQuality,
  onToggleCrossfade,
  onToggleAutoPlayRadio,
  onChangeSleepTimer,
  onSeek,
  onPlayQueueItem,
  onRemoveQueueItem,
}) => {
  const [tab, setTab] = useState<'eq' | 'queue' | 'lyrics'>(initialTab);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [draggingBandIdx, setDraggingBandIdx] = useState<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Live Web Audio frequency spectrum renderer
  useEffect(() => {
    if (!open || minimized || tab !== 'eq' || !advancedOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const bufferLength = analyserNode ? analyserNode.frequencyBinCount : 24;
    const dataArray = new Uint8Array(bufferLength);

    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      if (analyserNode && isPlaying && !isYoutubeStream) {
        analyserNode.getByteFrequencyData(dataArray);
      } else {
        for (let i = 0; i < bufferLength; i++) {
          dataArray[i] = Math.max(10, dataArray[i] * 0.9);
        }
      }

      const barCount = Math.min(24, bufferLength);
      const gap = 4;
      const barWidth = (width - gap * (barCount - 1)) / barCount;

      for (let i = 0; i < barCount; i++) {
        const val = dataArray[i] || 10;
        const pct = Math.max(0.08, val / 255);
        const barHeight = pct * (height - 8);
        const x = i * (barWidth + gap);
        const y = height - barHeight;

        ctx.fillStyle = isPlaying && !isYoutubeStream ? (eqEnabled ? '#10b981' : '#71717a') : '#3f3f46';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 3);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [advancedOpen, analyserNode, eqEnabled, isPlaying, isYoutubeStream, minimized, open, tab]);

  // Interactive SVG Frequency Curve Geometry
  const curveGeometry = useMemo(() => {
    const svgW = 500;
    const svgH = 112;
    const padX = 48;
    const padY = 14;
    const usableW = svgW - padX * 2;
    const usableH = svgH - padY * 2;
    const midY = padY + usableH / 2;

    const points = eqBands.map((band, i) => {
      const x = padX + (i / Math.max(1, eqBands.length - 1)) * usableW;
      const clamped = eqEnabled ? band.gain : 0;
      const y = midY - (clamped / 12) * (usableH / 2);
      return {x, y, band, index: i};
    });

    const linePath = buildSmoothCurvePath(points);
    const areaPath =
      points.length > 0
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${midY.toFixed(1)} L ${points[0].x.toFixed(1)} ${midY.toFixed(1)} Z`
        : '';

    return {svgW, svgH, padX, padY, usableW, usableH, midY, points, linePath, areaPath};
  }, [eqBands, eqEnabled]);

  const applyPointerToCurve = (clientX: number, clientY: number, lockIdx?: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const relX = ((clientX - rect.left) / rect.width) * curveGeometry.svgW;
    const relY = ((clientY - rect.top) / rect.height) * curveGeometry.svgH;

    let targetIdx = lockIdx ?? 0;
    if (lockIdx === undefined) {
      let bestDist = Infinity;
      for (const pt of curveGeometry.points) {
        const dist = Math.abs(pt.x - relX);
        if (dist < bestDist) {
          bestDist = dist;
          targetIdx = pt.index;
        }
      }
    }

    const normY = (curveGeometry.midY - relY) / (curveGeometry.usableH / 2);
    const gain = Math.max(-12, Math.min(12, Math.round(normY * 12)));
    onUpdateEqBand(targetIdx, gain);
    return targetIdx;
  };

  const handleSavePresetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetNameInput.trim()) return;
    onSaveCustomPreset(presetNameInput);
    setPresetNameInput('');
    setShowSaveInput(false);
  };

  if (!open) return null;

  const allPresets = [...EQ_PRESETS, ...customPresets];

  // Compact Floating Mini-Control Bar (non-blocking while browsing playlists)
  if (minimized) {
    return (
      <div
        role="region"
        aria-label="Audio Studio Mini Bar"
        className="fixed bottom-[126px] sm:bottom-[132px] lg:bottom-[84px] right-3 left-3 sm:left-auto sm:w-[460px] z-40 rounded-xl bg-[#121216]/95 backdrop-blur-xl border border-emerald-500/30 shadow-2xl p-3 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sliders className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-xs font-semibold text-zinc-100 truncate">Studio EQ Bar</span>
            <span
              className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                isEqActive
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : eqEnabled
                    ? 'bg-zinc-800 text-zinc-400'
                    : 'bg-zinc-800/80 text-zinc-500'
              }`}
            >
              {!eqEnabled ? 'Bypassed' : isEqActive ? 'EQ Active' : 'Flat'}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleEqEnabled}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                eqEnabled
                  ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                  : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
              title={eqEnabled ? 'Turn Master EQ Off' : 'Turn Master EQ On'}
            >
              <Power className="w-3 h-3" />
              {eqEnabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={onToggleMinimize}
              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/5 transition-colors"
              title="Expand Studio Dashboard"
              aria-label="Expand Studio Dashboard"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/5 transition-colors"
              title="Hide Studio (EQ stays active in background)"
              aria-label="Close Studio Mini Bar"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="mini-eq-preset" className="block text-[10px] text-zinc-500 mb-1">
              Sound Profile
            </label>
            <select
              id="mini-eq-preset"
              value={activePresetId}
              onChange={(e) => {
                if (e.target.value !== 'custom') onApplyPreset(e.target.value);
              }}
              className="w-full rounded-lg bg-[#18181d] border border-white/[0.08] px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
            >
              {allPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.isCustom ? ' (Custom)' : ''}
                </option>
              ))}
              {activePresetId === 'custom' && <option value="custom">Custom Curve</option>}
            </select>
          </div>

          <div>
            <label htmlFor="mini-sleep-timer" className="block text-[10px] text-zinc-500 mb-1">
              Sleep Timer{' '}
              {sleepTimerMode !== 'off' && (
                <span className="text-emerald-400 font-mono-tabular">
                  ({sleepTimerMode === 'track-end' ? 'Track End' : formatDuration(sleepRemainingSec)})
                </span>
              )}
            </label>
            <select
              id="mini-sleep-timer"
              value={sleepTimerMode}
              onChange={(e) => onChangeSleepTimer(e.target.value as SleepTimerMode)}
              className="w-full rounded-lg bg-[#18181d] border border-white/[0.08] px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
            >
              {SLEEP_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label === 'Off' ? 'Timer Off' : opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isYoutubeStream && (
          <p className="text-[10px] text-amber-300/90 flex items-center gap-1.5">
            <Info className="w-3 h-3 shrink-0" />
            Web Audio EQ applies to direct Indie &amp; Offline Vault streams.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end lg:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-2xl rounded-t-2xl sm:rounded-2xl bg-[#121216] border border-white/10 shadow-2xl overflow-hidden max-h-[88vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-white/[0.08]">
          <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded-lg border border-white/[0.06] overflow-x-auto">
            <button
              type="button"
              onClick={() => setTab('eq')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === 'eq' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sliders className="w-3.5 h-3.5 text-emerald-400" />
              Studio &amp; Timer
            </button>
            <button
              type="button"
              onClick={() => setTab('lyrics')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === 'lyrics' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Mic2 className="w-3.5 h-3.5 text-emerald-400" />
              Synced Lyrics
            </button>
            <button
              type="button"
              onClick={() => setTab('queue')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === 'queue' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Waves className="w-3.5 h-3.5 text-emerald-400" />
              Queue ({queue.length})
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleMinimize}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-zinc-100 hover:bg-white/5 transition-colors whitespace-nowrap"
              title="Collapse to Floating Mini Bar"
              aria-label="Collapse to Floating Mini Bar"
            >
              <Minimize2 className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Mini Bar</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/5 transition-colors"
              aria-label="Close Studio Drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {tab === 'eq' ? (
            <>
              {/* Simple Mode: 1-Tap Mood Sound Presets */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-zinc-100">Mood Sound Presets</p>
                    <p className="text-xs text-zinc-400">
                      One-tap sound tuning active across your session
                    </p>
                  </div>
                  {isEqActive && (
                    <button
                      type="button"
                      onClick={onResetEq}
                      className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-emerald-400 transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {SIMPLE_MOOD_PRESETS.map((preset) => {
                    const active = activePresetId === preset.id && eqEnabled;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onApplyPreset(preset.id)}
                        className={`rounded-xl px-3.5 py-3 text-left border transition-colors ${
                          active
                            ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                            : 'bg-[#0b1211] text-zinc-200 border-white/[0.08] hover:border-emerald-500/35 hover:bg-[#101a18]'
                        }`}
                      >
                        <p className="text-xs font-semibold">{preset.label}</p>
                        <p
                          className={`text-[11px] mt-0.5 ${
                            active ? 'text-zinc-900/80' : 'text-zinc-400'
                          }`}
                        >
                          {preset.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {customPresets.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {customPresets.map((preset) => (
                      <div
                        key={preset.id}
                        className={`inline-flex items-center rounded-lg border transition-colors ${
                          activePresetId === preset.id && eqEnabled
                            ? 'bg-emerald-500 text-zinc-950 border-emerald-400 font-semibold'
                            : 'bg-zinc-900 text-zinc-200 border-emerald-500/30 hover:bg-zinc-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onApplyPreset(preset.id)}
                          className="pl-3 pr-1.5 py-1.5 text-xs whitespace-nowrap"
                        >
                          {preset.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCustomPreset(preset.id)}
                          className={`pr-2 pl-1 py-1.5 transition-colors ${
                            activePresetId === preset.id && eqEnabled
                              ? 'text-zinc-900 hover:text-black'
                              : 'text-zinc-500 hover:text-rose-400'
                          }`}
                          aria-label={`Delete preset ${preset.name}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Simple Mode: Sleep Timer Slider */}
              <div className="rounded-xl bg-[#0b1211] border border-white/[0.08] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-100">
                    <Moon className="w-4 h-4 text-emerald-400" />
                    Sleep Timer
                  </span>
                  <span className="text-xs font-mono-tabular text-emerald-400">
                    {sleepTimerMode === 'off'
                      ? 'Off'
                      : sleepTimerMode === 'track-end'
                        ? 'End of Track'
                        : formatDuration(sleepRemainingSec)}
                  </span>
                </div>

                {(() => {
                  const sleepIdx = Math.max(
                    0,
                    SLEEP_OPTIONS.findIndex((o) => o.id === sleepTimerMode)
                  );
                  const pct = (sleepIdx / (SLEEP_OPTIONS.length - 1)) * 100;
                  return (
                    <div className="space-y-1.5">
                      <input
                        type="range"
                        min={0}
                        max={SLEEP_OPTIONS.length - 1}
                        step={1}
                        value={sleepIdx}
                        onChange={(e) => {
                          const opt = SLEEP_OPTIONS[Number(e.target.value)];
                          if (opt) onChangeSleepTimer(opt.id);
                        }}
                        aria-label="Sleep Timer duration"
                        className="musicfy-range w-full"
                        style={{
                          background: `linear-gradient(to right, #10b981 ${pct}%, #27272a ${pct}%)`,
                        }}
                      />
                      <div className="flex items-center justify-between text-[10px] font-mono-tabular text-zinc-500">
                        {SLEEP_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onChangeSleepTimer(opt.id)}
                            className={
                              sleepTimerMode === opt.id
                                ? 'text-emerald-400 font-semibold'
                                : 'hover:text-zinc-300'
                            }
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Progressive Disclosure Toggle: Advanced Audio Controls */}
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                aria-expanded={advancedOpen}
                className="w-full flex items-center justify-between rounded-xl bg-zinc-900/70 border border-white/[0.08] px-4 py-3 text-xs font-medium text-zinc-200 hover:bg-zinc-900 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                  Advanced Audio Controls
                </span>
                {advancedOpen ? (
                  <ChevronUp className="w-4 h-4 text-zinc-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-zinc-400" />
                )}
              </button>

              {advancedOpen && (
                <div className="space-y-5 pt-1">
                  {/* Master EQ Control Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#0b0b0f] border border-white/[0.08] px-4 py-3">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={eqEnabled}
                        onClick={onToggleEqEnabled}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                          eqEnabled ? 'bg-emerald-500' : 'bg-zinc-700'
                        }`}
                        aria-label="Master EQ On/Off"
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-zinc-950 transition-transform ${
                            eqEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                      <div>
                        <span className="text-xs font-semibold text-zinc-100">
                          Master Equalizer {eqEnabled ? 'On' : 'Off'}
                        </span>
                        <p className="text-[11px] text-zinc-500">
                          5-band parametric curve with live sound shaping
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={onResetEq}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
                      Reset to Flat
                    </button>
                  </div>

                  {isYoutubeStream && (
                    <div className="flex items-center gap-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-200">
                      <Info className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        Fine-grain equalizer sliders shape direct Indie and Offline tracks.
                      </span>
                    </div>
                  )}

                  {/* Interactive Frequency Curve + 5-Band Parametric Equalizer */}
                  <div className="rounded-xl bg-[#09090b] border border-white/[0.08] p-4 space-y-4">
                    <div className="relative">
                      <svg
                        ref={svgRef}
                        viewBox={`0 0 ${curveGeometry.svgW} ${curveGeometry.svgH}`}
                        className="w-full h-28 select-none touch-none cursor-crosshair"
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId);
                          const idx = applyPointerToCurve(e.clientX, e.clientY);
                          if (idx !== undefined) setDraggingBandIdx(idx);
                        }}
                        onPointerMove={(e) => {
                          if (draggingBandIdx === null) return;
                          applyPointerToCurve(e.clientX, e.clientY, draggingBandIdx);
                        }}
                        onPointerUp={() => setDraggingBandIdx(null)}
                        onPointerCancel={() => setDraggingBandIdx(null)}
                      >
                        <defs>
                          <linearGradient id="musicfyEqGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="0%"
                              stopColor={eqEnabled ? '#10b981' : '#71717a'}
                              stopOpacity="0.35"
                            />
                            <stop
                              offset="100%"
                              stopColor={eqEnabled ? '#10b981' : '#71717a'}
                              stopOpacity="0.02"
                            />
                          </linearGradient>
                        </defs>

                        <line
                          x1={curveGeometry.padX - 10}
                          y1={curveGeometry.padY}
                          x2={curveGeometry.svgW - 14}
                          y2={curveGeometry.padY}
                          stroke="rgba(255,255,255,0.08)"
                          strokeDasharray="3 3"
                        />
                        <line
                          x1={curveGeometry.padX - 10}
                          y1={curveGeometry.midY}
                          x2={curveGeometry.svgW - 14}
                          y2={curveGeometry.midY}
                          stroke="rgba(255,255,255,0.22)"
                        />
                        <line
                          x1={curveGeometry.padX - 10}
                          y1={curveGeometry.svgH - curveGeometry.padY}
                          x2={curveGeometry.svgW - 14}
                          y2={curveGeometry.svgH - curveGeometry.padY}
                          stroke="rgba(255,255,255,0.08)"
                          strokeDasharray="3 3"
                        />

                        <text x="6" y={curveGeometry.padY + 4} fill="#71717a" fontSize="10" fontFamily="monospace">
                          +12dB
                        </text>
                        <text x="14" y={curveGeometry.midY + 4} fill="#a1a1aa" fontSize="10" fontFamily="monospace">
                          0dB
                        </text>
                        <text
                          x="8"
                          y={curveGeometry.svgH - curveGeometry.padY + 4}
                          fill="#71717a"
                          fontSize="10"
                          fontFamily="monospace"
                        >
                          -12dB
                        </text>

                        {curveGeometry.points.map((pt) => (
                          <line
                            key={`guide-${pt.index}`}
                            x1={pt.x}
                            y1={curveGeometry.padY}
                            x2={pt.x}
                            y2={curveGeometry.svgH - curveGeometry.padY}
                            stroke="rgba(255,255,255,0.05)"
                          />
                        ))}

                        {curveGeometry.areaPath && (
                          <path d={curveGeometry.areaPath} fill="url(#musicfyEqGrad)" />
                        )}
                        {curveGeometry.linePath && (
                          <path
                            d={curveGeometry.linePath}
                            fill="none"
                            stroke={eqEnabled ? '#10b981' : '#71717a'}
                            strokeWidth="2.5"
                            strokeLinecap="round"
                          />
                        )}

                        {curveGeometry.points.map((pt) => (
                          <circle
                            key={`node-${pt.index}`}
                            cx={pt.x}
                            cy={pt.y}
                            r={draggingBandIdx === pt.index ? 7 : 5.5}
                            fill={eqEnabled ? '#10b981' : '#71717a'}
                            stroke="#09090b"
                            strokeWidth="2"
                          />
                        ))}
                      </svg>
                    </div>

                    <div className="grid grid-cols-5 gap-3 pt-2 border-t border-white/[0.06]">
                      {eqBands.map((band, idx) => (
                        <div key={band.frequency} className="flex flex-col items-center gap-1.5">
                          <span
                            className={`text-xs font-mono-tabular font-semibold ${
                              eqEnabled ? 'text-emerald-400' : 'text-zinc-500'
                            }`}
                          >
                            {band.gain > 0 ? `+${band.gain}` : band.gain} dB
                          </span>
                          <input
                            type="range"
                            min={-12}
                            max={12}
                            step={1}
                            value={band.gain}
                            onChange={(e) => onUpdateEqBand(idx, Number(e.target.value))}
                            className="musicfy-range w-full accent-emerald-500"
                            style={{
                              background: `linear-gradient(to right, ${eqEnabled ? '#10b981' : '#52525b'} ${((band.gain + 12) / 24) * 100}%, #27272a ${((band.gain + 12) / 24) * 100}%)`,
                            }}
                            aria-label={`${band.shortName || band.label} ${band.label} gain`}
                          />
                          <div className="text-center leading-tight">
                            <p className="text-[11px] font-medium text-zinc-200">
                              {band.shortName || band.label}
                            </p>
                            <p className="text-[10px] font-mono-tabular text-zinc-500">{band.label}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Additional Profiles & Save Custom Preset */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-zinc-300">More Profiles &amp; Custom</p>
                      <button
                        type="button"
                        onClick={() => setShowSaveInput((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:underline whitespace-nowrap"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        Save Current Preset
                      </button>
                    </div>

                    {showSaveInput && (
                      <form onSubmit={handleSavePresetSubmit} className="flex gap-2">
                        <input
                          type="text"
                          value={presetNameInput}
                          onChange={(e) => setPresetNameInput(e.target.value)}
                          maxLength={32}
                          placeholder="Preset name (e.g. Late Night Bass)"
                          className="flex-1 rounded-lg bg-[#18181d] border border-white/[0.1] px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                        />
                        <button
                          type="submit"
                          disabled={!presetNameInput.trim()}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-40 transition-colors whitespace-nowrap"
                        >
                          Save
                        </button>
                      </form>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {EQ_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onApplyPreset(preset.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                            activePresetId === preset.id && eqEnabled
                              ? 'bg-emerald-500 text-zinc-950 border-emerald-400 font-semibold'
                              : 'bg-zinc-900 text-zinc-300 border-white/10 hover:bg-zinc-800'
                          }`}
                        >
                          {preset.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Live Frequency Spectrum */}
                  <div className="rounded-xl bg-[#09090b] border border-white/[0.07] p-3">
                    <canvas ref={canvasRef} width={560} height={64} className="w-full h-16" />
                  </div>

                  {/* Audio Engine Profile, Smooth Fade-In & Smart Song Radio */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/[0.08]">
                    <div>
                      <p className="text-xs font-medium text-zinc-400 mb-2">Audio Engine Profile</p>
                      <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded-lg border border-white/[0.06]">
                        {(
                          [
                            {id: 'lossless', label: 'Studio'},
                            {id: 'high', label: 'High'},
                            {id: 'saver', label: 'Saver'},
                          ] as const
                        ).map((q) => (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => onChangeQuality(q.id)}
                            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                              audioQuality === q.id
                                ? 'bg-emerald-500 text-zinc-950 font-semibold'
                                : 'text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {q.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between rounded-xl bg-zinc-900/70 border border-white/[0.06] px-3.5 py-2.5">
                        <span className="text-xs font-medium text-zinc-200">Smooth Fade-In</span>
                        <button
                          type="button"
                          onClick={onToggleCrossfade}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                            crossfadeEnabled
                              ? 'bg-emerald-500 text-zinc-950 font-semibold'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {crossfadeEnabled ? 'On' : 'Off'}
                        </button>
                      </div>

                      <div className="flex items-center justify-between rounded-xl bg-zinc-900/70 border border-white/[0.06] px-3.5 py-2.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                          <Radio className="w-3.5 h-3.5 text-emerald-400" />
                          Smart Song Radio
                        </span>
                        <button
                          type="button"
                          onClick={onToggleAutoPlayRadio}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                            autoPlayRadio
                              ? 'bg-emerald-500 text-zinc-950 font-semibold'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {autoPlayRadio ? 'On' : 'Off'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : tab === 'lyrics' ? (
            <LyricsPanel
              track={currentTrack}
              currentTime={currentTime}
              canSeek={canSeek}
              onSeek={onSeek}
            />
          ) : (
            <div className="space-y-2">
              {queue.length === 0 ? (
                <p className="text-sm text-zinc-400 py-8 text-center">
                  Your playback queue is empty. Select any track to start listening.
                </p>
              ) : (
                queue.map((item, idx) => {
                  const isCurrent = idx === currentIndex;
                  return (
                    <div
                      key={`${item.id}-${idx}`}
                      className={`flex items-center gap-3 p-2.5 rounded-lg border ${
                        isCurrent
                          ? 'bg-emerald-500/10 border-emerald-500/30'
                          : 'bg-zinc-900/50 border-white/[0.05] hover:bg-zinc-900'
                      }`}
                    >
                      <span className="w-6 text-center text-xs font-mono-tabular text-zinc-500">
                        {idx + 1}
                      </span>
                      <div className="w-10 h-10 rounded-md overflow-hidden shrink-0">
                        <ArtworkImage src={item.artwork} alt={item.title} />
                      </div>
                      <button
                        type="button"
                        onClick={() => onPlayQueueItem(item, idx)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={`text-sm font-medium truncate ${
                            isCurrent ? 'text-emerald-400' : 'text-zinc-100'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-xs text-zinc-400 truncate">
                          {item.artist} · {formatDuration(item.duration)}
                        </p>
                      </button>
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={() => onRemoveQueueItem(idx)}
                          className="p-2 text-zinc-500 hover:text-rose-400 transition-colors"
                          aria-label="Remove from queue"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
