import { Check } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { DownloadTrackInput, PlaylistDetails } from '../types/downloader';
import { formatDurationAndSize } from '../utils/format';

interface PlaylistModalProps {
  playlist: PlaylistDetails;
  onClose: () => void;
  onDownload: (tracks: DownloadTrackInput[]) => void;
}

export function PlaylistModal({ playlist, onClose, onDownload }: PlaylistModalProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(playlist.tracks.map((track) => track.id))
  );

  const allSelected =
    playlist.tracks.length > 0 && selectedIds.size === playlist.tracks.length;

  const selectedCount = selectedIds.size;

  const selectedTracks = useMemo(
    () =>
      playlist.tracks
        .filter((track) => selectedIds.has(track.id))
        .map((track) => ({ id: track.id, title: track.title })),
    [playlist.tracks, selectedIds]
  );

  const toggleTrack = (trackId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      return next;
    });
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(playlist.tracks.map((track) => track.id)));
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="playlist-modal-title"
    >
      <div className="playlist-modal" onClick={(e) => e.stopPropagation()}>
        <div className="playlist-modal-header">
          <h2 id="playlist-modal-title" className="playlist-modal-title">
            {playlist.title}
          </h2>
          <span className="playlist-modal-subtitle">
            {selectedCount} of {playlist.tracks.length} selected
          </span>
        </div>

        <div className="playlist-track-list">
          {playlist.tracks.map((track) => {
            const isSelected = selectedIds.has(track.id);
            return (
              <button
                key={track.id}
                type="button"
                className="playlist-track-row"
                onClick={() => toggleTrack(track.id)}
                aria-pressed={isSelected}
              >
                <img
                  src={track.thumbnail}
                  alt={track.title}
                  className="playlist-track-thumb"
                  loading="lazy"
                />
                <div className="playlist-track-meta">
                  <span className="playlist-track-title" title={track.title}>
                    {track.title}
                  </span>
                  <span className="playlist-track-size">
                    {formatDurationAndSize(track.duration, track.sizeFormatted)}
                  </span>
                </div>
                <span
                  className={`radio-circle ${isSelected ? 'radio-circle--selected' : ''}`}
                  aria-hidden="true"
                >
                  {isSelected && <Check size={12} strokeWidth={2.75} />}
                </span>
              </button>
            );
          })}
        </div>

        <div className="playlist-modal-footer">
          <button type="button" className="select-all-row" onClick={toggleAll}>
            <span>{allSelected ? 'Deselect all' : 'Select all'}</span>
            <span
              className={`radio-circle ${allSelected ? 'radio-circle--selected' : ''}`}
              aria-hidden="true"
            >
              {allSelected && <Check size={12} strokeWidth={2.75} />}
            </span>
          </button>

          <button
            type="button"
            className="playlist-download-btn"
            disabled={selectedCount === 0}
            onClick={() => onDownload(selectedTracks)}
          >
            Download
          </button>
        </div>
      </div>
    </div>
  );
}
