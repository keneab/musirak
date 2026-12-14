import { Home, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import './App.css';
import { ErrorModal } from './components/ErrorModal';
import { PlaylistModal } from './components/PlaylistModal';
import { ResultsList } from './components/ResultsList';
import { SearchBar } from './components/SearchBar';
import { VideoConfirmCard } from './components/VideoConfirmCard';
import {
  enqueueDownloads,
  getPlaylistDetails,
  parseYouTubeUrl,
  resolveVideoUrl,
  searchYouTube,
  subscribeDownloadEvents,
  subscribePlaylistSizes,
  subscribeSearchSizes,
  triggerBrowserDownload,
} from './services/downloaderService';
import type {
  DownloadTrackInput,
  PlaylistDetails,
  PlaylistResult,
  ResolvedVideo,
  SearchResultItem,
  SongResult,
} from './types/downloader';

export function App() {
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [hasMore, setHasMore] = useState(false);

  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isResolvingVideo, setIsResolvingVideo] = useState(false);
  const [isLoadingPlaylist, setIsLoadingPlaylist] = useState(false);

  const [resolvedVideo, setResolvedVideo] = useState<ResolvedVideo | null>(null);
  const [activePlaylist, setActivePlaylist] = useState<
    (PlaylistDetails & { seedVideoId?: string | null }) | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const searchSizesUnsubRef = useRef<(() => void) | null>(null);

  const closeSearchSizesStream = useCallback(() => {
    if (searchSizesUnsubRef.current) {
      searchSizesUnsubRef.current();
      searchSizesUnsubRef.current = null;
    }
  }, []);

  const startSearchSizesStream = useCallback(
    (items: SearchResultItem[]) => {
      closeSearchSizesStream();
      const songIds = items
        .filter((item): item is SongResult => item.type === 'song' && item.sizeFormatted === null)
        .map((item) => item.id);

      if (songIds.length === 0) {
        return;
      }

      const idSet = new Set(songIds);
      searchSizesUnsubRef.current = subscribeSearchSizes(
        songIds,
        ({ id, sizeBytes, sizeFormatted }) => {
          setResults((prev) =>
            prev.map((item) =>
              item.type === 'song' && item.id === id
                ? { ...item, sizeBytes, sizeFormatted }
                : item
            )
          );
        },
        undefined,
        () => {
          searchSizesUnsubRef.current = null;
          setResults((prev) =>
            prev.map((item) =>
              item.type === 'song' && idSet.has(item.id) && item.sizeFormatted === null
                ? { ...item, sizeFormatted: 'Size unavailable' }
                : item
            )
          );
        }
      );
    },
    [closeSearchSizesStream]
  );

  // Global download completion & error SSE listener and unmount cleanup
  useEffect(() => {
    const unsubscribe = subscribeDownloadEvents({
      onReady: ({ jobId }) => {
        triggerBrowserDownload(jobId);
      },
      onError: (message) => {
        setErrorMessage(message);
      },
    });
    return () => {
      unsubscribe();
      closeSearchSizesStream();
    };
  }, [closeSearchSizesStream]);

  // Progressive playlist track size SSE stream while State D modal is open
  const activePlaylistId = activePlaylist?.id ?? null;
  const activePlaylistSeedVideoId = activePlaylist?.seedVideoId ?? null;
  const activePlaylistTrackIdsRef = useRef<string[]>([]);

  useEffect(() => {
    if (!activePlaylistId) {
      return;
    }

    const unsubscribe = subscribePlaylistSizes(
      activePlaylistId,
      {
        onSize: ({ id, sizeBytes, sizeFormatted }) => {
          setActivePlaylist((prev) => {
            if (!prev || prev.id !== activePlaylistId) {
              return prev;
            }
            return {
              ...prev,
              tracks: prev.tracks.map((track) =>
                track.id === id ? { ...track, sizeBytes, sizeFormatted } : track
              ),
            };
          });
        },
        onDone: () => {
          setActivePlaylist((prev) => {
            if (!prev || prev.id !== activePlaylistId) {
              return prev;
            }
            return {
              ...prev,
              tracks: prev.tracks.map((track) =>
                track.sizeFormatted === null
                  ? { ...track, sizeFormatted: 'Size unavailable' }
                  : track
              ),
            };
          });
        },
        onError: (message) => {
          setErrorMessage(message);
        },
      },
      {
        seedVideoId: activePlaylistSeedVideoId,
        trackIds: activePlaylistTrackIdsRef.current,
      }
    );

    return unsubscribe;
  }, [activePlaylistId, activePlaylistSeedVideoId]);

  const resetToCentered = useCallback(() => {
    requestSeqRef.current += 1;
    closeSearchSizesStream();
    setSubmittedQuery('');
    setPage(1);
    setResults([]);
    setHasMore(false);
    setResolvedVideo(null);
    setActivePlaylist(null);
    setHasSearched(false);
    setIsSearching(false);
    setIsLoadingMore(false);
    setIsResolvingVideo(false);
    setIsLoadingPlaylist(false);
  }, [closeSearchSizesStream]);

  const handleGoHome = useCallback(() => {
    setQuery('');
    resetToCentered();
  }, [resetToCentered]);

  const handleQueryChange = (value: string) => {
    setQuery(value);
    if (value === '') {
      resetToCentered();
    }
  };

  const openPlaylistById = async (playlistId: string, seedVideoId?: string | null) => {
    const reqId = ++requestSeqRef.current;
    setIsLoadingPlaylist(true);
    try {
      const playlist = await getPlaylistDetails(playlistId, seedVideoId);
      if (requestSeqRef.current !== reqId) {
        return;
      }
      activePlaylistTrackIdsRef.current = playlist.tracks.map((t) => t.id);
      setActivePlaylist({ ...playlist, seedVideoId });
    } catch (err) {
      if (requestSeqRef.current !== reqId) {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to load playlist.'
      );
    } finally {
      if (requestSeqRef.current === reqId) {
        setIsLoadingPlaylist(false);
      }
    }
  };

  const handleSubmit = async () => {
    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }

    const parsedUrl = parseYouTubeUrl(trimmed);

    if (parsedUrl?.kind === 'playlist') {
      await openPlaylistById(parsedUrl.playlistId);
      return;
    }

    if (parsedUrl?.kind === 'video') {
      const reqId = ++requestSeqRef.current;
      closeSearchSizesStream();
      setHasSearched(false);
      setResults([]);
      setHasMore(false);
      setResolvedVideo(null);
      setIsResolvingVideo(true);

      try {
        const video = await resolveVideoUrl(parsedUrl.url);
        if (requestSeqRef.current !== reqId) {
          return;
        }
        setResolvedVideo(video);
      } catch (err) {
        if (requestSeqRef.current !== reqId) {
          return;
        }
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to resolve video link.'
        );
      } finally {
        if (requestSeqRef.current === reqId) {
          setIsResolvingVideo(false);
        }
      }
      return;
    }

    // Standard unified search
    const reqId = ++requestSeqRef.current;
    closeSearchSizesStream();
    setResolvedVideo(null);
    setResults([]);
    setHasMore(false);
    setPage(1);
    setSubmittedQuery(trimmed);
    setHasSearched(true);
    setIsSearching(true);

    try {
      const data = await searchYouTube(trimmed, 1);
      if (requestSeqRef.current !== reqId) {
        return;
      }
      setResults(data.items);
      setHasMore(Boolean(data.hasMore));
      startSearchSizesStream(data.items);
    } catch (err) {
      if (requestSeqRef.current !== reqId) {
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      if (requestSeqRef.current === reqId) {
        setIsSearching(false);
      }
    }
  };

  const handleSeeMore = async () => {
    if (!submittedQuery || isLoadingMore) {
      return;
    }

    const nextPage = page + 1;
    const reqId = requestSeqRef.current;
    closeSearchSizesStream();
    setIsLoadingMore(true);

    try {
      const data = await searchYouTube(submittedQuery, nextPage);
      if (requestSeqRef.current !== reqId) {
        return;
      }
      setResults((prev) => [...prev, ...data.items]);
      setHasMore(Boolean(data.hasMore));
      setPage(nextPage);
      startSearchSizesStream(data.items);
    } catch (err) {
      if (requestSeqRef.current !== reqId) {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to load more results.'
      );
    } finally {
      if (requestSeqRef.current === reqId) {
        setIsLoadingMore(false);
      }
    }
  };

  const handleQueueTracks = async (tracks: DownloadTrackInput[]) => {
    if (tracks.length === 0) {
      return;
    }
    try {
      await enqueueDownloads(tracks);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to queue download.'
      );
    }
  };

  const handleDownloadSong = (song: SongResult) => {
    void handleQueueTracks([{ id: song.id, title: song.title }]);
  };

  const handleOpenPlaylistRow = (playlist: PlaylistResult) => {
    void openPlaylistById(playlist.id, playlist.seedVideoId);
  };

  const handleConfirmVideoDownload = (video: ResolvedVideo) => {
    setResolvedVideo(null);
    void handleQueueTracks([{ id: video.id, title: video.title }]);
  };

  const handlePlaylistDownload = (tracks: DownloadTrackInput[]) => {
    setActivePlaylist(null);
    void handleQueueTracks(tracks);
  };

  const isPinned =
    hasSearched ||
    isSearching ||
    isResolvingVideo ||
    results.length > 0 ||
    resolvedVideo !== null;

  const isBusy = isSearching || isResolvingVideo || isLoadingPlaylist;

  return (
    <main className={`page-shell ${isPinned ? 'page-shell--pinned' : ''}`}>
      {isPinned && (
        <button
          type="button"
          className="home-btn"
          onClick={handleGoHome}
          aria-label="Return to home"
          title="Home"
        >
          <Home size={18} strokeWidth={2} />
        </button>
      )}

      <div className="content-column">
        <SearchBar
          query={query}
          isBusy={isBusy}
          onChange={handleQueryChange}
          onSubmit={() => void handleSubmit()}
        />

        {(isSearching || isResolvingVideo) && (
          <div className="status-row" role="status" aria-live="polite">
            <Loader2 size={16} className="spin-icon" />
            <span>{isResolvingVideo ? 'Resolving video...' : 'Searching...'}</span>
          </div>
        )}

        {resolvedVideo && !isResolvingVideo && (
          <VideoConfirmCard
            video={resolvedVideo}
            onCancel={() => setResolvedVideo(null)}
            onDownload={handleConfirmVideoDownload}
          />
        )}

        {results.length > 0 && !isSearching && (
          <ResultsList
            items={results}
            hasMore={hasMore}
            isLoadingMore={isLoadingMore}
            onDownloadSong={handleDownloadSong}
            onOpenPlaylist={handleOpenPlaylistRow}
            onSeeMore={() => void handleSeeMore()}
          />
        )}

        {hasSearched &&
          !isSearching &&
          !isResolvingVideo &&
          !resolvedVideo &&
          results.length === 0 && (
            <div className="empty-results" role="status">
              No results found
            </div>
          )}
      </div>

      {activePlaylist && (
        <PlaylistModal
          playlist={activePlaylist}
          onClose={() => setActivePlaylist(null)}
          onDownload={handlePlaylistDownload}
        />
      )}

      {errorMessage && (
        <ErrorModal
          message={errorMessage}
          onDismiss={() => setErrorMessage(null)}
        />
      )}
    </main>
  );
}

export default App;
