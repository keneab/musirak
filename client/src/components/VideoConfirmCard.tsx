import type { ResolvedVideo } from '../types/downloader';
import { formatDurationAndSize } from '../utils/format';

interface VideoConfirmCardProps {
  video: ResolvedVideo;
  onCancel: () => void;
  onDownload: (video: ResolvedVideo) => void;
}

export function VideoConfirmCard({ video, onCancel, onDownload }: VideoConfirmCardProps) {
  return (
    <div className="confirm-card" role="region" aria-label="Confirm video download">
      <div className="confirm-card-body">
        <img src={video.thumbnail} alt={video.title} className="confirm-thumb" />
        <div className="confirm-meta">
          <div className="confirm-title">{video.title}</div>
          <div className="confirm-size">
            {formatDurationAndSize(
              video.duration,
              video.sizeFormatted,
              'Size unavailable'
            )}
          </div>
        </div>
      </div>
      <div className="confirm-actions">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn-primary" onClick={() => onDownload(video)}>
          Download
        </button>
      </div>
    </div>
  );
}
