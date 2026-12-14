import { Download } from 'lucide-react';
import type { PlaylistResult, SearchResultItem, SongResult } from '../types/downloader';
import { formatDurationAndSize } from '../utils/format';

interface ResultsListProps {
  items: SearchResultItem[];
  hasMore: boolean;
  isLoadingMore: boolean;
  onDownloadSong: (song: SongResult) => void;
  onOpenPlaylist: (playlist: PlaylistResult) => void;
  onSeeMore: () => void;
}

function PlaylistThumbnailStack({ thumbnails, title }: { thumbnails: string[]; title: string }) {
  const front = thumbnails[0] || '';
  const mid = thumbnails[1] || front;
  const back = thumbnails[2] || mid;

  return (
    <div className="playlist-thumb-stack" aria-hidden="true">
      {back && <img src={back} alt="" className="playlist-thumb-layer playlist-thumb-layer--back" />}
      {mid && <img src={mid} alt="" className="playlist-thumb-layer playlist-thumb-layer--mid" />}
      {front && (
        <img
          src={front}
          alt={title}
          className="playlist-thumb-layer playlist-thumb-layer--front"
        />
      )}
    </div>
  );
}

export function ResultsList({
  items,
  hasMore,
  isLoadingMore,
  onDownloadSong,
  onOpenPlaylist,
  onSeeMore,
}: ResultsListProps) {
  return (
    <>
      <div className="results-list">
        {items.map((item) => {
          if (item.type === 'song') {
            return (
              <div key={`song-${item.id}`} className="result-row">
                <img
                  src={item.thumbnail}
                  alt={item.title}
                  className="song-thumb"
                  loading="lazy"
                />
                <div className="result-meta">
                  <div className="result-title-line">
                    <span className="result-title" title={item.title}>
                      {item.title}
                    </span>
                  </div>
                  <span className="result-subtitle">
                    {formatDurationAndSize(item.duration, item.sizeFormatted)}
                  </span>
                </div>
                <button
                  type="button"
                  className="row-download-btn"
                  onClick={() => onDownloadSong(item)}
                  aria-label={`Download ${item.title}`}
                  title="Download .m4a"
                >
                  <Download size={16} strokeWidth={2} />
                </button>
              </div>
            );
          }

          const trackLabel =
            typeof item.trackCount === 'number'
              ? `${item.trackCount} ${item.trackCount === 1 ? 'track' : 'tracks'}`
              : 'Mix';

          return (
            <div key={`playlist-${item.id}`} className="result-row">
              <PlaylistThumbnailStack thumbnails={item.thumbnails} title={item.title} />
              <div className="result-meta">
                <div className="result-title-line">
                  <span className="result-title" title={item.title}>
                    {item.title}
                  </span>
                  <span className="playlist-tag">(playlist)</span>
                </div>
                <span className="result-subtitle">{trackLabel}</span>
              </div>
              <button
                type="button"
                className="row-download-btn"
                onClick={() => onOpenPlaylist(item)}
                aria-label={`Open playlist ${item.title}`}
                title="Select tracks to download"
              >
                <Download size={16} strokeWidth={2} />
              </button>
            </div>
          );
        })}
      </div>

      {hasMore && (
        <div className="see-more-wrap">
          <button
            type="button"
            className="see-more-btn"
            onClick={onSeeMore}
            disabled={isLoadingMore}
          >
            {isLoadingMore ? 'Loading...' : 'See more'}
          </button>
        </div>
      )}
    </>
  );
}
