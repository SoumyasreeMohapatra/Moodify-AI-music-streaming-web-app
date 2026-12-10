import React, {useEffect, useState} from 'react';
import {
  ArrowLeft,
  Disc3,
  Download,
  Play,
  Radio,
  Search,
  Shuffle,
  UserCheck,
} from 'lucide-react';
import type {ArtistProfile, Track} from '../types/music';
import {ArtworkImage} from './ArtworkImage';
import {TrackRow} from './TrackRow';

interface ArtistsViewProps {
  initialArtist?: ArtistProfile | null;
  initialCategory?: string;
  currentTrack: Track | null;
  isPlaying: boolean;
  resolvingTrackId?: string | null;
  isOnline: boolean;
  likedIds: Set<string>;
  offlineTrackIds: Set<string>;
  downloadingIds: Set<string>;
  inJamRoom: boolean;
  onPlayTrack: (track: Track, list?: Track[]) => void;
  onTogglePlayPause: () => void;
  onToggleLike: (track: Track) => void;
  onToggleOffline: (track: Track) => void;
  onDownloadArtistOffline: (tracks: Track[], artistName: string) => void;
  onAddToPlaylist: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onShareTrack: (track: Track) => void;
  onStartJamWithArtist: (tracks: Track[], artistName: string) => void;
}

const DEFAULT_CATEGORIES = [
  'All',
  'Global Pop',
  'Bollywood & Hindi',
  'K-Pop & Korean',
  'Hip-Hop & R&B',
  'Electronic & Club',
  'Indie & Acoustic',
  'Latin & Afrobeats',
  'Rock & Alternative',
];

export const ArtistsView: React.FC<ArtistsViewProps> = ({
  initialArtist = null,
  initialCategory = 'All',
  currentTrack,
  isPlaying,
  resolvingTrackId = null,
  isOnline,
  likedIds,
  offlineTrackIds,
  downloadingIds,
  inJamRoom,
  onPlayTrack,
  onTogglePlayPause,
  onToggleLike,
  onToggleOffline,
  onDownloadArtistOffline,
  onAddToPlaylist,
  onAddToQueue,
  onShareTrack,
  onStartJamWithArtist,
}) => {
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory);
  const [artistQuery, setArtistQuery] = useState('');
  const [artists, setArtists] = useState<ArtistProfile[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [selectedArtist, setSelectedArtist] = useState<ArtistProfile | null>(initialArtist);
  const [artistTracks, setArtistTracks] = useState<Track[]>([]);
  const [artistArtworkOverride, setArtistArtworkOverride] = useState('');
  const [tracksLoading, setTracksLoading] = useState(false);

  useEffect(() => {
    if (initialArtist) {
      setSelectedArtist(initialArtist);
    }
  }, [initialArtist]);

  useEffect(() => {
    setSelectedCategory(initialCategory || 'All');
  }, [initialCategory]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams({
        category: selectedCategory,
        q: artistQuery.trim(),
      });
      fetch(`/api/music/artists?${params.toString()}`)
        .then((r) => r.json())
        .then((data: {categories?: string[]; artists?: ArtistProfile[]; totalCount?: number}) => {
          if (cancelled) return;
          if (Array.isArray(data.categories) && data.categories.length > 0) {
            setCategories(data.categories);
          }
          setArtists(data.artists || []);
          setTotalCount(data.totalCount || (data.artists?.length ?? 0));
        })
        .catch(() => {
          if (!cancelled) setArtists([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedCategory, artistQuery]);

  useEffect(() => {
    if (!selectedArtist) {
      setArtistTracks([]);
      setArtistArtworkOverride('');
      return;
    }
    let cancelled = false;
    setTracksLoading(true);
    const params = new URLSearchParams({
      artist: selectedArtist.name,
      language: selectedArtist.language,
      genre: selectedArtist.genre,
      ...(selectedArtist.itunesArtistId ? {artistId: selectedArtist.itunesArtistId} : {}),
    });
    fetch(`/api/music/artists/tracks?${params.toString()}`)
      .then((r) => r.json())
      .then((data: {artwork?: string; tracks?: Track[]}) => {
        if (cancelled) return;
        setArtistTracks(data.tracks || []);
        if (data.artwork) setArtistArtworkOverride(data.artwork);
      })
      .catch(() => {
        if (!cancelled) setArtistTracks([]);
      })
      .finally(() => {
        if (!cancelled) setTracksLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedArtist]);

  const handleQuickPlayArtist = async (artist: ArtistProfile) => {
    try {
      const params = new URLSearchParams({
        artist: artist.name,
        language: artist.language,
        genre: artist.genre,
        ...(artist.itunesArtistId ? {artistId: artist.itunesArtistId} : {}),
      });
      const res = await fetch(`/api/music/artists/tracks?${params.toString()}`);
      const data = (await res.json()) as {tracks?: Track[]; artwork?: string};
      const list = data.tracks || [];
      if (list.length > 0) {
        onPlayTrack(list[0], list);
      } else {
        setSelectedArtist(artist);
      }
    } catch {
      setSelectedArtist(artist);
    }
  };

  // Detail Discography View for Selected Artist
  if (selectedArtist) {
    const heroArtwork = artistArtworkOverride || selectedArtist.artwork || artistTracks[0]?.artwork;
    return (
      <section className="space-y-6">
        <button
          type="button"
          onClick={() => setSelectedArtist(null)}
          className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400 hover:text-emerald-400 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Artist Categories
        </button>

        <div className="flex flex-col sm:flex-row items-start sm:items-end gap-6 rounded-2xl bg-[#0d1413] border border-emerald-500/20 p-6">
          <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl overflow-hidden shrink-0 border border-white/10 bg-zinc-900">
            <ArtworkImage
              src={heroArtwork}
              alt={selectedArtist.name}
              accent={selectedArtist.accent}
            />
          </div>

          <div className="min-w-0 flex-1 space-y-2.5">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <UserCheck className="w-3.5 h-3.5" />
              {selectedArtist.category}
            </p>
            <h1 className="font-display text-2xl sm:text-4xl font-bold text-zinc-100 tracking-tight">
              {selectedArtist.name}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-300 max-w-2xl">{selectedArtist.bio}</p>
            <p className="text-xs font-mono-tabular text-zinc-400">
              {selectedArtist.genre} · {selectedArtist.language} ·{' '}
              {artistTracks.length > 0 ? artistTracks.length : selectedArtist.trackCount} full tracks
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                disabled={artistTracks.length === 0}
                onClick={() => artistTracks[0] && onPlayTrack(artistTracks[0], artistTracks)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-zinc-950" />
                Play All
              </button>

              <button
                type="button"
                disabled={artistTracks.length === 0}
                onClick={() => {
                  if (artistTracks.length === 0) return;
                  const shuffled = [...artistTracks].sort(() => Math.random() - 0.5);
                  onPlayTrack(shuffled[0], shuffled);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5 text-emerald-400" />
                Shuffle
              </button>

              <button
                type="button"
                disabled={artistTracks.length === 0}
                onClick={() => onStartJamWithArtist(artistTracks, selectedArtist.name)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Radio className="w-3.5 h-3.5 text-emerald-400" />
                {inJamRoom ? 'Queue in Jam' : 'Jam Artist Mix'}
              </button>

              <button
                type="button"
                disabled={artistTracks.length === 0 || !isOnline}
                onClick={() => onDownloadArtistOffline(artistTracks, selectedArtist.name)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-200 text-xs font-medium hover:bg-zinc-800 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                Save Offline
              </button>
            </div>
          </div>
        </div>

        {tracksLoading ? (
          <div className="space-y-2">
            {Array.from({length: 6}).map((_, i) => (
              <div
                key={i}
                className="h-14 rounded-lg bg-[#0f1615] border border-white/[0.06] animate-pulse"
              />
            ))}
          </div>
        ) : artistTracks.length === 0 ? (
          <div className="rounded-xl bg-[#0d1413] border border-white/[0.07] p-10 text-center space-y-2">
            <Disc3 className="w-8 h-8 text-zinc-600 mx-auto" />
            <p className="text-sm font-semibold text-zinc-200">
              No playable tracks resolved right now
            </p>
            <p className="text-xs text-zinc-400">
              Check your connection or browse another artist category.
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {artistTracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                isActive={currentTrack?.id === track.id}
                isPlaying={isPlaying}
                isResolving={resolvingTrackId === track.id}
                isLiked={likedIds.has(track.id)}
                isOfflineSaved={offlineTrackIds.has(track.id)}
                isDownloadingOffline={downloadingIds.has(track.id)}
                onPlay={() =>
                  currentTrack?.id === track.id
                    ? onTogglePlayPause()
                    : onPlayTrack(track, artistTracks)
                }
                onToggleLike={() => onToggleLike(track)}
                onToggleOffline={() => onToggleOffline(track)}
                onAddToPlaylist={() => onAddToPlaylist(track)}
                onAddToQueue={() => onAddToQueue(track)}
                onShare={() => onShareTrack(track)}
              />
            ))}
          </div>
        )}
      </section>
    );
  }

  // Artist Category Directory View
  return (
    <section className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-400">Artist Directory</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-zinc-100 mt-1">
            Browse by Artist Category
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Explore global artists grouped by sound, region, and genre — stream full tracks or launch a Jam.
          </p>
        </div>

        <div className="relative w-full md:w-72 shrink-0">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={artistQuery}
            onChange={(e) => setArtistQuery(e.target.value)}
            placeholder="Filter artists or genres..."
            aria-label="Filter artists"
            className="w-full rounded-lg bg-[#0d1413] border border-white/[0.09] pl-9 pr-3 py-2 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
          />
        </div>
      </div>

      {/* Category Filter Buttons */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto pb-1"
        role="tablist"
        aria-label="Artist categories"
      >
        {categories.map((cat) => {
          const active = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                active
                  ? 'bg-emerald-500 text-zinc-950 border-emerald-400 font-semibold'
                  : 'bg-[#0d1413] text-zinc-300 border-white/[0.07] hover:bg-[#131d1b] hover:text-zinc-100'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between text-xs text-zinc-400">
        <span>
          {selectedCategory === 'All' ? 'All Artist Categories' : selectedCategory} ·{' '}
          <span className="font-mono-tabular text-zinc-300">{totalCount}</span> artists
        </span>
        {(selectedCategory !== 'All' || artistQuery) && (
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('All');
              setArtistQuery('');
            }}
            className="text-emerald-400 hover:underline"
          >
            Show All Categories
          </button>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {Array.from({length: 12}).map((_, i) => (
            <div
              key={i}
              className="rounded-xl bg-[#0d1413] border border-white/[0.06] p-3.5 animate-pulse space-y-3"
            >
              <div className="aspect-square rounded-full bg-zinc-800/80" />
              <div className="h-3.5 bg-zinc-800 rounded w-3/4 mx-auto" />
              <div className="h-3 bg-zinc-800 rounded w-1/2 mx-auto" />
            </div>
          ))}
        </div>
      ) : artists.length === 0 ? (
        <div className="rounded-xl bg-[#0d1413] border border-white/[0.07] p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-zinc-200">No artists matched your filter</p>
          <p className="text-xs text-zinc-400">
            Try clearing the search box or switching back to All categories.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {artists.map((artist) => (
            <div
              key={`${artist.category}-${artist.slug}`}
              className="group rounded-xl bg-[#0d1413] border border-white/[0.07] p-3.5 hover:bg-[#121c1a] hover:border-emerald-500/30 transition-colors flex flex-col"
            >
              <div className="relative aspect-square rounded-full overflow-hidden bg-zinc-900 border border-white/10">
                <button
                  type="button"
                  onClick={() => setSelectedArtist(artist)}
                  className="w-full h-full block"
                  aria-label={`Open ${artist.name}`}
                >
                  <ArtworkImage
                    src={artist.artwork}
                    alt={artist.name}
                    accent={artist.accent}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => void handleQuickPlayArtist(artist)}
                  aria-label={`Play ${artist.name}`}
                  className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-opacity hover:bg-emerald-400"
                >
                  <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setSelectedArtist(artist)}
                className="mt-3 text-left space-y-1"
              >
                <p className="text-sm font-semibold text-zinc-100 truncate group-hover:text-emerald-300 transition-colors">
                  {artist.name}
                </p>
                <p className="text-[11px] text-zinc-400 truncate">
                  {artist.genre} · {artist.language}
                </p>
                <p className="text-[11px] font-mono-tabular text-zinc-500 truncate">
                  {artist.category} · {artist.trackCount} tracks
                </p>
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
