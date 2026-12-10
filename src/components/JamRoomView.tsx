import React, {useEffect, useRef, useState} from 'react';
import {
  ArrowBigUp,
  BookmarkPlus,
  Check,
  Copy,
  Link2,
  ListPlus,
  Lock,
  LogOut,
  Mic2,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  SkipBack,
  SkipForward,
  Trash2,
  Unlock,
  Users,
  Volume2,
} from 'lucide-react';
import {formatDuration} from '../data/seedLibrary';
import type {JamConnectionStatus} from '../hooks/useJamRoom';
import type {JamRoomState, JamRoomSummary, Track} from '../types/music';
import {ArtworkImage} from './ArtworkImage';
import {LyricsPanel} from './LyricsPanel';

interface JamRoomViewProps {
  room: JamRoomState | null;
  publicRooms: JamRoomSummary[];
  publicRoomsLoading: boolean;
  connectionStatus: JamConnectionStatus;
  isBusy: boolean;
  isHost: boolean;
  canControlPlayback: boolean;
  displayName: string;
  currentUserId: string;
  localCurrentTrack: Track | null;
  localQueue: Track[];
  audioCurrentTime: number;
  audioDuration: number;
  audioIsPlaying: boolean;
  audioUnlockNeeded: boolean;
  onRefreshPublicRooms: () => void;
  onCreateRoom: (options: {
    roomName: string;
    hostName: string;
    guestsCanControl: boolean;
    isPublic: boolean;
    initialTrack?: Track | null;
    initialQueue?: Track[];
  }) => Promise<string | null>;
  onJoinRoom: (code: string, guestName?: string) => Promise<boolean>;
  onLeaveRoom: () => void;
  onUnlockAudio: () => void;
  onTogglePlayPause: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (time: number) => void;
  onPlayQueueIndex: (index: number) => void;
  onPlayTrackInJam: (track: Track) => void;
  onAddToJamQueue: (track: Track) => void;
  onVoteQueueItem: (queueId: string) => void;
  onSaveJamAsPlaylist: () => void;
  onRemoveFromJamQueue: (queueId: string) => void;
  onToggleGuestsCanControl: (allowed: boolean) => void;
  onSendChat: (text: string, kind?: 'chat' | 'reaction') => void;
  onExploreMore: () => void;
  onNotify: (msg: string) => void;
}

const REACTION_CHOICES = ['🔥', '🎵', '💃', '❤️', '🙌'];

export const JamRoomView: React.FC<JamRoomViewProps> = ({
  room,
  publicRooms,
  publicRoomsLoading,
  connectionStatus,
  isBusy,
  isHost,
  canControlPlayback,
  displayName,
  currentUserId,
  localCurrentTrack,
  localQueue,
  audioCurrentTime,
  audioDuration,
  audioIsPlaying,
  audioUnlockNeeded,
  onRefreshPublicRooms,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onUnlockAudio,
  onTogglePlayPause,
  onNext,
  onPrev,
  onSeek,
  onPlayQueueIndex,
  onPlayTrackInJam,
  onAddToJamQueue,
  onVoteQueueItem,
  onSaveJamAsPlaylist,
  onRemoveFromJamQueue,
  onToggleGuestsCanControl,
  onSendChat,
  onExploreMore,
  onNotify,
}) => {
  const [hostNameInput, setHostNameInput] = useState(displayName);
  const [roomNameInput, setRoomNameInput] = useState(`${displayName}'s Jam`);
  const [guestsCanControlInput, setGuestsCanControlInput] = useState(true);
  const [isPublicInput, setIsPublicInput] = useState(true);
  const [seedCurrentAudio, setSeedCurrentAudio] = useState(true);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [guestNameInput, setGuestNameInput] = useState(displayName);

  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickResults, setQuickResults] = useState<Track[]>([]);
  const [quickLoading, setQuickLoading] = useState(false);
  const [chatText, setChatText] = useState('');
  const [showJamLyrics, setShowJamLyrics] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!room) {
      onRefreshPublicRooms();
    }
  }, [room, onRefreshPublicRooms]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [room?.messages.length]);

  const handleCopy = async (kind: 'code' | 'link') => {
    if (!room) return;
    const text =
      kind === 'code' ? room.code : `${window.location.origin}/?jam=${encodeURIComponent(room.code)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      onNotify(kind === 'code' ? `Copied room code ${room.code}` : 'Copied Jam invite link');
      window.setTimeout(() => setCopiedType(null), 2000);
    } catch {
      onNotify('Copy failed — share the code manually.');
    }
  };

  const handleQuickSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) return;
    setQuickLoading(true);
    try {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(q)}&source=all`);
      const data = (await res.json()) as {tracks?: Track[]};
      setQuickResults((data.tracks || []).slice(0, 8));
    } catch {
      onNotify('Could not search tracks right now.');
    } finally {
      setQuickLoading(false);
    }
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    onSendChat(chatText, 'chat');
    setChatText('');
  };

  if (!room) {
    return (
      <section className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-emerald-400">
              Live Multi-User Listening · In Sync
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-zinc-100 mt-1">
              Moodify Jam Rooms
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1 max-w-2xl">
              Create a shared listening room or join with a code. Everyone hears the same songs
              together, queues tracks, and reacts live.
            </p>
          </div>
        </div>

        {/* Create & Join Split Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Create Jam Card */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onCreateRoom({
                roomName: roomNameInput,
                hostName: hostNameInput,
                guestsCanControl: guestsCanControlInput,
                isPublic: isPublicInput,
                initialTrack: seedCurrentAudio ? localCurrentTrack : null,
                initialQueue: seedCurrentAudio ? localQueue : [],
              });
            }}
            className="rounded-2xl bg-[#121216] border border-white/[0.08] p-6 space-y-5"
          >
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                <Radio className="w-5 h-5" />
              </span>
              <div>
                <h2 className="text-base font-bold text-zinc-100">Start a New Jam</h2>
                <p className="text-xs text-zinc-400">
                  Host a synchronized room and invite friends by link or code
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Jam Room Name
                </label>
                <input
                  type="text"
                  value={roomNameInput}
                  onChange={(e) => setRoomNameInput(e.target.value)}
                  maxLength={80}
                  placeholder="Friday Night Vibes"
                  className="w-full rounded-lg bg-[#18181d] border border-white/[0.08] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Your Display Name
                </label>
                <input
                  type="text"
                  value={hostNameInput}
                  onChange={(e) => setHostNameInput(e.target.value)}
                  maxLength={40}
                  placeholder="Alex"
                  className="w-full rounded-lg bg-[#18181d] border border-white/[0.08] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="space-y-2.5 text-xs text-zinc-300">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={guestsCanControlInput}
                  onChange={(e) => setGuestsCanControlInput(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
                />
                <span>Let everyone play, pause, skip, and add songs together</span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublicInput}
                  onChange={(e) => setIsPublicInput(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
                />
                <span>List room in Live Jam Directory below</span>
              </label>

              {localCurrentTrack && (
                <label className="flex items-center gap-2.5 cursor-pointer text-emerald-300">
                  <input
                    type="checkbox"
                    checked={seedCurrentAudio}
                    onChange={(e) => setSeedCurrentAudio(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
                  />
                  <span className="truncate">
                    Start with current track: {localCurrentTrack.title}
                  </span>
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 text-zinc-950 text-xs sm:text-sm font-semibold hover:bg-emerald-400 disabled:opacity-50 transition-colors"
            >
              <Radio className="w-4 h-4" />
              {isBusy ? 'Creating Jam Room...' : 'Create Jam Room'}
            </button>
          </form>

          {/* Join Jam Card */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onJoinRoom(joinCodeInput, guestNameInput);
            }}
            className="rounded-2xl bg-[#121216] border border-white/[0.08] p-6 space-y-5 flex flex-col justify-between"
          >
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-zinc-800 text-zinc-200 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5 text-emerald-400" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-zinc-100">Join a Friend&apos;s Jam</h2>
                  <p className="text-xs text-zinc-400">
                    Enter the 6-character Jam code or open a shared invite link
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Room Code
                  </label>
                  <input
                    type="text"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    maxLength={10}
                    placeholder="e.g. M7X9K2"
                    className="w-full rounded-lg bg-[#18181d] border border-white/[0.08] px-3 py-2 text-sm font-mono-tabular tracking-widest uppercase text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Your Display Name
                  </label>
                  <input
                    type="text"
                    value={guestNameInput}
                    onChange={(e) => setGuestNameInput(e.target.value)}
                    maxLength={40}
                    placeholder="Sam"
                    className="w-full rounded-lg bg-[#18181d] border border-white/[0.08] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy || !joinCodeInput.trim()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-zinc-100 text-zinc-950 text-xs sm:text-sm font-semibold hover:bg-white disabled:opacity-45 transition-colors self-start"
            >
              <Users className="w-4 h-4" />
              {isBusy ? 'Joining...' : 'Join Jam Room'}
            </button>
          </form>
        </div>

        {/* Live Public Jam Directory */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-zinc-100">Active Public Jams</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Jump into an active listening room right now
              </p>
            </div>
            <button
              type="button"
              onClick={onRefreshPublicRooms}
              disabled={publicRoomsLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-300 hover:bg-zinc-800 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${publicRoomsLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {publicRooms.length === 0 ? (
            <div className="rounded-xl bg-[#131317] border border-white/[0.07] p-8 text-center">
              <p className="text-sm font-medium text-zinc-300">No active public Jam rooms yet</p>
              <p className="text-xs text-zinc-500 mt-1">
                Start one above and share the invite link with friends to listen together.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {publicRooms.map((r) => (
                <div
                  key={r.code}
                  className="rounded-xl bg-[#131317] border border-white/[0.08] p-4 flex items-center gap-3.5 hover:border-emerald-500/35 transition-colors"
                >
                  <div className="w-14 h-14 rounded-lg overflow-hidden shrink-0 bg-zinc-900 border border-white/10">
                    <ArtworkImage src={r.currentTrack?.artwork} alt={r.name} accent="emerald" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-zinc-100 truncate">{r.name}</h3>
                      <span className="text-[11px] font-mono-tabular text-emerald-400 shrink-0">
                        {r.code}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      {r.currentTrack
                        ? `${r.currentTrack.title} · ${r.currentTrack.artist}`
                        : `Hosted by ${r.hostName}`}
                    </p>
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-[11px] font-mono-tabular text-zinc-500">
                        {r.participantCount} {r.participantCount === 1 ? 'listener' : 'listeners'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void onJoinRoom(r.code, guestNameInput)}
                        className="text-xs font-semibold text-emerald-400 hover:underline"
                      >
                        Join Jam
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  // ACTIVE JAM STUDIO VIEW
  const currentItem =
    room.currentIndex >= 0 && room.currentIndex < room.queue.length
      ? room.queue[room.currentIndex]
      : null;
  const activeTrack = currentItem?.track || null;
  const safeDuration = audioDuration > 0 ? audioDuration : activeTrack?.duration || 180;
  const progressPct = Math.min(100, Math.max(0, (audioCurrentTime / safeDuration) * 100));

  return (
    <section className="space-y-6">
      {/* Room Header Banner */}
      <div className="rounded-2xl bg-[#121216] border border-emerald-500/25 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-400 font-medium">
            <span>Live Jam Room</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">Code {room.code}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-zinc-300">
              {room.participants.length}{' '}
              {room.participants.length === 1 ? 'person jamming' : 'people jamming'}
            </span>
            {connectionStatus === 'reconnecting' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-400">Reconnecting...</span>
              </>
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-zinc-100 truncate">
            {room.name}
          </h1>
          <p className="text-xs text-zinc-400">
            Hosted by {room.hostName}
            {isHost ? ' (You)' : ''} ·{' '}
            {room.guestsCanControl
              ? 'Everyone can control playback & queue'
              : 'Host controls playback · Guests can queue songs'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {audioUnlockNeeded && activeTrack && (
            <button
              type="button"
              onClick={onUnlockAudio}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 transition-colors whitespace-nowrap"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Tap to Sync Audio
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopy('link')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
          >
            {copiedType === 'link' ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
            {copiedType === 'link' ? 'Copied Link' : 'Invite Link'}
          </button>

          <button
            type="button"
            onClick={onSaveJamAsPlaylist}
            disabled={room.queue.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 disabled:opacity-40 transition-colors whitespace-nowrap"
            title="Save Jam queue as a playlist in Your Library"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-emerald-400" />
            Save Playlist
          </button>

          <button
            type="button"
            onClick={() => void handleCopy('code')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-mono-tabular hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            {copiedType === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {room.code}
          </button>

          {isHost && (
            <button
              type="button"
              onClick={() => onToggleGuestsCanControl(!room.guestsCanControl)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 transition-colors whitespace-nowrap"
              title="Toggle whether guests can pause, skip, and seek"
            >
              {room.guestsCanControl ? (
                <Unlock className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              )}
              {room.guestsCanControl ? 'Guest Controls On' : 'Host-Only Controls'}
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-300 hover:text-rose-400 hover:border-rose-500/30 text-xs font-medium transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Leave Jam
          </button>
        </div>
      </div>

      {/* Main 12-Col Jam Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Now Jamming Stage + Quick Add Search + Collaborative Queue */}
        <div className="lg:col-span-7 space-y-6">
          {/* Now Jamming Stage */}
          <div className="rounded-2xl bg-[#131317] border border-white/[0.08] p-5 sm:p-6">
            {activeTrack ? (
              <div className="flex flex-col sm:flex-row gap-5 items-center sm:items-start">
                <div className="w-32 h-32 sm:w-36 sm:h-36 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-zinc-900">
                  <ArtworkImage src={activeTrack.artwork} alt={activeTrack.title} />
                </div>

                <div className="flex-1 min-w-0 w-full space-y-3 text-center sm:text-left">
                  <div>
                    <p className="text-[11px] font-medium text-emerald-400">
                      Now Jamming · Added by {currentItem?.addedBy || room.hostName}
                    </p>
                    <h2 className="text-lg sm:text-xl font-bold text-zinc-100 truncate mt-0.5">
                      {activeTrack.title}
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-400 truncate">
                      {activeTrack.artist} · {activeTrack.genre}
                    </p>
                  </div>

                  {/* Synchronized Seek Bar */}
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] font-mono-tabular text-zinc-400 w-9 text-right">
                      {formatDuration(audioCurrentTime)}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={safeDuration}
                      step={0.5}
                      value={Math.min(audioCurrentTime, safeDuration)}
                      disabled={!canControlPlayback}
                      onChange={(e) => onSeek(Number(e.target.value))}
                      className="musicfy-range flex-1"
                      style={{
                        background: `linear-gradient(to right, #10b981 ${progressPct}%, #27272a ${progressPct}%)`,
                      }}
                      aria-label="Seek Jam playback"
                    />
                    <span className="text-[11px] font-mono-tabular text-zinc-400 w-9">
                      {formatDuration(safeDuration)}
                    </span>
                  </div>

                  {/* Playback Controls & Live Lyrics Toggle */}
                  <div className="flex flex-wrap items-center justify-center sm:justify-between gap-3 pt-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onPrev}
                        disabled={!canControlPlayback}
                        className="p-2 rounded-lg text-zinc-300 hover:text-white disabled:opacity-35 transition-colors"
                        aria-label="Previous track in Jam"
                      >
                        <SkipBack className="w-4 h-4 fill-current" />
                      </button>

                      <button
                        type="button"
                        onClick={onTogglePlayPause}
                        disabled={!canControlPlayback}
                        className="w-10 h-10 rounded-full bg-emerald-500 text-zinc-950 hover:bg-emerald-400 disabled:opacity-40 flex items-center justify-center transition-colors"
                        aria-label={audioIsPlaying ? 'Pause Jam' : 'Play Jam'}
                      >
                        {audioIsPlaying ? (
                          <Pause className="w-4 h-4 fill-zinc-950" />
                        ) : (
                          <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={onNext}
                        disabled={!canControlPlayback}
                        className="p-2 rounded-lg text-zinc-300 hover:text-white disabled:opacity-35 transition-colors"
                        aria-label="Next track in Jam"
                      >
                        <SkipForward className="w-4 h-4 fill-current" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {!canControlPlayback && (
                        <span className="text-[11px] text-zinc-500">
                          Playback locked by host
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowJamLyrics((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                          showJamLyrics
                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                            : 'bg-zinc-900 border-white/10 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        <Mic2 className="w-3.5 h-3.5 text-emerald-400" />
                        Live Lyrics
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-6 space-y-2">
                <p className="text-sm font-semibold text-zinc-200">Jam queue is empty</p>
                <p className="text-xs text-zinc-400">
                  Search any song below or click + Jam on tracks in Explore to start listening together.
                </p>
              </div>
            )}

            {activeTrack && showJamLyrics && (
              <div className="mt-5 pt-5 border-t border-white/[0.08]">
                <LyricsPanel
                  track={activeTrack}
                  currentTime={audioCurrentTime}
                  canSeek={canControlPlayback}
                  onSeek={onSeek}
                  compact
                />
              </div>
            )}
          </div>

          {/* Quick Add Songs Inside Jam Room */}
          <div className="rounded-2xl bg-[#131317] border border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-zinc-100">Add Songs to This Jam</h3>
              <button
                type="button"
                onClick={onExploreMore}
                className="text-xs text-emerald-400 hover:underline whitespace-nowrap"
              >
                Browse Full Catalog
              </button>
            </div>

            <form onSubmit={handleQuickSearch} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder="Search any song, artist, Hindi, K-Pop, English..."
                  className="w-full rounded-lg bg-[#18181d] border border-white/[0.08] pl-9 pr-3 py-2 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="submit"
                disabled={quickLoading || !quickQuery.trim()}
                className="px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                {quickLoading ? 'Searching...' : 'Search'}
              </button>
            </form>

            {quickResults.length > 0 && (
              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {quickResults.map((track) => (
                  <div
                    key={track.id}
                    className="flex items-center gap-3 p-2 rounded-lg bg-[#18181d]/70 hover:bg-[#1f1f26] transition-colors"
                  >
                    <div className="w-10 h-10 rounded-md overflow-hidden shrink-0 border border-white/10 bg-zinc-900">
                      <ArtworkImage src={track.artwork} alt={track.title} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-zinc-100 truncate">{track.title}</p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {track.artist} · {formatDuration(track.duration)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canControlPlayback && (
                        <button
                          type="button"
                          onClick={() => onPlayTrackInJam(track)}
                          className="p-1.5 rounded-md bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500 hover:text-zinc-950 transition-colors"
                          title="Play now for everyone"
                          aria-label={`Play ${track.title} in Jam`}
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onAddToJamQueue(track)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 text-emerald-400" />
                        Queue
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Collaborative Jam Queue */}
          <div className="rounded-2xl bg-[#131317] border border-white/[0.08] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
                <ListPlus className="w-4 h-4 text-emerald-400" />
                Shared Jam Queue ({room.queue.length})
              </h3>
            </div>

            {room.queue.length === 0 ? (
              <p className="text-xs text-zinc-500 py-3">
                No tracks queued yet. Add a song above to start jamming.
              </p>
            ) : (
              <div className="space-y-1">
                {room.queue.map((item, idx) => {
                  const isCurrent = idx === room.currentIndex;
                  return (
                    <div
                      key={item.queueId}
                      className={`flex items-center gap-3 px-2.5 py-2 rounded-lg border transition-colors ${
                        isCurrent
                          ? 'bg-emerald-500/10 border-emerald-500/30'
                          : 'border-transparent hover:bg-white/[0.04]'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!canControlPlayback}
                        onClick={() => onPlayQueueIndex(idx)}
                        className="w-6 text-center text-xs font-mono-tabular text-zinc-400 hover:text-emerald-400 disabled:opacity-60 shrink-0"
                        title={canControlPlayback ? 'Play this track' : undefined}
                      >
                        {isCurrent && audioIsPlaying ? (
                          <Pause className="w-3.5 h-3.5 text-emerald-400 mx-auto" />
                        ) : (
                          idx + 1
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={!canControlPlayback}
                        onClick={() => onPlayQueueIndex(idx)}
                        className="w-10 h-10 rounded-md overflow-hidden shrink-0 border border-white/10 bg-zinc-900"
                      >
                        <ArtworkImage src={item.track.artwork} alt={item.track.title} />
                      </button>

                      <button
                        type="button"
                        disabled={!canControlPlayback}
                        onClick={() => onPlayQueueIndex(idx)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={`text-xs font-semibold truncate ${
                            isCurrent ? 'text-emerald-400' : 'text-zinc-100'
                          }`}
                        >
                          {item.track.title}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {item.track.artist} · Added by {item.addedBy}
                        </p>
                      </button>

                      <span className="text-[11px] font-mono-tabular text-zinc-500 shrink-0">
                        {formatDuration(item.track.duration)}
                      </span>

                      {idx > room.currentIndex && (
                        <button
                          type="button"
                          onClick={() => onVoteQueueItem(item.queueId)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono-tabular border transition-colors shrink-0 ${
                            item.upvoterIds?.includes(currentUserId)
                              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                              : 'bg-zinc-900 border-white/10 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800'
                          }`}
                          title="Upvote track in Jam queue"
                          aria-label={`Upvote ${item.track.title}`}
                        >
                          <ArrowBigUp
                            className={`w-3.5 h-3.5 ${
                              item.upvoterIds?.includes(currentUserId) ? 'fill-emerald-400' : ''
                            }`}
                          />
                          {item.upvoterIds?.length || 0}
                        </button>
                      )}

                      {canControlPlayback && (
                        <button
                          type="button"
                          onClick={() => onRemoveFromJamQueue(item.queueId)}
                          className="p-1.5 rounded-md text-zinc-500 hover:text-rose-400 transition-colors shrink-0"
                          aria-label={`Remove ${item.track.title} from Jam queue`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Listeners Presence & Live Room Chat */}
        <div className="lg:col-span-5 space-y-6">
          {/* Listeners List */}
          <div className="rounded-2xl bg-[#131317] border border-white/[0.08] p-5 space-y-3">
            <h3 className="text-sm font-bold text-zinc-100 flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-400" />
                Listeners in Room
              </span>
              <span className="text-xs font-mono-tabular text-zinc-400">
                {room.participants.length}
              </span>
            </h3>

            <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
              {room.participants.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg bg-[#18181d]/70"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-zinc-950 shrink-0"
                      style={{backgroundColor: p.color || '#10b981'}}
                    >
                      {p.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="text-xs font-medium text-zinc-100 truncate">
                      {p.name}
                      {p.id === currentUserId ? ' (You)' : ''}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-zinc-400 shrink-0">
                    {p.isHost ? 'Host' : 'Listener'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Live Room Chat & Emoji Reactions */}
          <div className="rounded-2xl bg-[#131317] border border-white/[0.08] p-5 flex flex-col h-[400px]">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.06]">
              <h3 className="text-sm font-bold text-zinc-100">Live Jam Chat</h3>
              <div className="flex items-center gap-1">
                {REACTION_CHOICES.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => onSendChat(emoji, 'reaction')}
                    className="w-7 h-7 rounded-md bg-[#1a1a20] hover:bg-zinc-800 text-sm flex items-center justify-center transition-transform active:scale-90"
                    title={`React ${emoji}`}
                    aria-label={`Send ${emoji} reaction`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-3 space-y-2.5 pr-1">
              {room.messages.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-8">
                  Say hi or drop a reaction while listening together.
                </p>
              ) : (
                room.messages.map((m) => (
                  <div key={m.messageId} className="text-xs leading-relaxed">
                    <span className="font-semibold" style={{color: m.userColor || '#10b981'}}>
                      {m.userName}
                    </span>
                    {m.kind === 'reaction' ? (
                      <span className="text-zinc-300 ml-1.5">reacted {m.text}</span>
                    ) : (
                      <span className="text-zinc-200 ml-1.5 break-words">{m.text}</span>
                    )}
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            <form onSubmit={handleChatSubmit} className="pt-3 border-t border-white/[0.06] flex gap-2">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                maxLength={280}
                placeholder="Message the Jam room..."
                className="flex-1 rounded-lg bg-[#18181d] border border-white/[0.08] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={!chatText.trim()}
                className="px-3 py-2 rounded-lg bg-emerald-500 text-zinc-950 hover:bg-emerald-400 disabled:opacity-40 transition-colors"
                aria-label="Send message"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
};
