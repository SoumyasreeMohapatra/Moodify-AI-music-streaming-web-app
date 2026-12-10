import React, {useEffect, useState} from 'react';
import {Check, Plus, X} from 'lucide-react';
import {PLAYLIST_ACCENTS} from '../data/seedLibrary';
import type {Playlist, Track} from '../types/music';
import {ArtworkImage} from './ArtworkImage';

interface CreatePlaylistModalProps {
  open: boolean;
  editingPlaylist: Playlist | null;
  onClose: () => void;
  onSave: (data: {name: string; description: string; coverAccent: Playlist['coverAccent']}) => void;
}

export const CreatePlaylistModal: React.FC<CreatePlaylistModalProps> = ({
  open,
  editingPlaylist,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [coverAccent, setCoverAccent] = useState<Playlist['coverAccent']>('emerald');

  useEffect(() => {
    if (editingPlaylist) {
      setName(editingPlaylist.name);
      setDescription(editingPlaylist.description);
      setCoverAccent(editingPlaylist.coverAccent);
    } else {
      setName('');
      setDescription('');
      setCoverAccent('emerald');
    }
  }, [editingPlaylist, open]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      description: description.trim() || 'Custom Moodify collection',
      coverAccent,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-[#121216] border border-white/10 p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-zinc-100">
            {editingPlaylist ? 'Edit Playlist' : 'Create Custom Playlist'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/5"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="playlist-name" className="block text-xs font-medium text-zinc-400 mb-1.5">
              Playlist Name
            </label>
            <input
              id="playlist-name"
              type="text"
              required
              maxLength={64}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Late Night Mumbai, Workout Bass, Tokyo Lo-Fi..."
              className="w-full rounded-lg bg-zinc-900 border border-white/10 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label htmlFor="playlist-desc" className="block text-xs font-medium text-zinc-400 mb-1.5">
              Description
            </label>
            <textarea
              id="playlist-desc"
              rows={2}
              maxLength={200}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the mood, language, or genre blend..."
              className="w-full rounded-lg bg-zinc-900 border border-white/10 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 resize-none"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-zinc-400 mb-2">Cover Tone</span>
            <div className="grid grid-cols-5 gap-2">
              {PLAYLIST_ACCENTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCoverAccent(item.id)}
                  className={`py-2 px-2 rounded-lg text-xs font-medium border transition-colors ${
                    coverAccent === item.id
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/10 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:bg-white/5 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 text-zinc-950 hover:bg-emerald-400 transition-colors"
          >
            {editingPlaylist ? 'Save Changes' : 'Create Playlist'}
          </button>
        </div>
      </form>
    </div>
  );
};

interface AddToPlaylistModalProps {
  track: Track | null;
  playlists: Playlist[];
  onClose: () => void;
  onToggleTrackInPlaylist: (playlistId: string, track: Track) => void;
  onCreateNewPlaylistWithTrack: (track: Track) => void;
}

export const AddToPlaylistModal: React.FC<AddToPlaylistModalProps> = ({
  track,
  playlists,
  onClose,
  onToggleTrackInPlaylist,
  onCreateNewPlaylistWithTrack,
}) => {
  if (!track) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#121216] border border-white/10 p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-zinc-100">Add to Playlist</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/5"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-3 p-2.5 rounded-xl bg-zinc-900/70 border border-white/[0.06]">
          <div className="w-10 h-10 rounded-md overflow-hidden shrink-0">
            <ArtworkImage src={track.artwork} alt={track.title} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-zinc-100 truncate">{track.title}</p>
            <p className="text-xs text-zinc-400 truncate">{track.artist}</p>
          </div>
        </div>

        <div className="space-y-1.5 max-h-60 overflow-y-auto">
          {playlists.map((pl) => {
            const exists = pl.tracks.some((t) => t.id === track.id);
            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => onToggleTrackInPlaylist(pl.id, track)}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg bg-zinc-900/50 hover:bg-zinc-900 border border-white/[0.05] transition-colors text-left"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-100 truncate">{pl.name}</p>
                  <p className="text-xs text-zinc-500 font-mono-tabular">
                    {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                  </p>
                </div>
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                    exists ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {exists ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onCreateNewPlaylistWithTrack(track)}
          className="w-full py-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/20 transition-colors flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" />
          New Playlist with This Track
        </button>
      </div>
    </div>
  );
};
