import type {
  DownloadTrackInput,
  ParsedYouTubeUrl,
  PlaylistDetails,
  PlaylistSizeEvent,
  ResolvedVideo,
  SearchResponse,
} from '../types/downloader';

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') || 'http://localhost:3001';

async function parseErrorResponse(res: Response, fallbackMessage: string): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.error?.message === 'string' && data.error.message.trim()) {
      return data.error.message;
    }
    if (typeof data?.message === 'string' && data.message.trim()) {
      return data.message;
    }
  } catch {
    // Ignore JSON parse errors on non-JSON error responses
  }
  return `${fallbackMessage} (HTTP ${res.status})`;
}

export function parseYouTubeUrl(rawInput: string): ParsedYouTubeUrl | null {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return null;
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const isYouTubeHost =
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtu.be';

  if (!isYouTubeHost) {
    return null;
  }

  const listId = parsed.searchParams.get('list')?.trim();
  const videoId = parsed.searchParams.get('v')?.trim();

  if (host === 'youtu.be') {
    const pathId = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    if (pathId) {
      return { kind: 'video', url: parsed.toString() };
    }
    return null;
  }

  if (parsed.pathname === '/playlist' && listId) {
    return { kind: 'playlist', playlistId: listId, url: parsed.toString() };
  }

  if (videoId) {
    return { kind: 'video', url: parsed.toString() };
  }

  if (
    parsed.pathname.startsWith('/shorts/') ||
    parsed.pathname.startsWith('/live/') ||
    parsed.pathname.startsWith('/embed/')
  ) {
    return { kind: 'video', url: parsed.toString() };
  }

  if (listId) {
    return { kind: 'playlist', playlistId: listId, url: parsed.toString() };
  }

  return null;
}

export async function searchYouTube(query: string, page = 1): Promise<SearchResponse> {
  const params = new URLSearchParams({
    q: query,
    page: String(page),
  });

  const res = await fetch(`${API_BASE_URL}/api/search?${params.toString()}`);
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, 'Search failed'));
  }

  return res.json();
}

export async function resolveVideoUrl(url: string): Promise<ResolvedVideo> {
  const params = new URLSearchParams({ url });
  const res = await fetch(`${API_BASE_URL}/api/resolve-video?${params.toString()}`);
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, 'Failed to resolve video link'));
  }

  return res.json();
}

export async function getPlaylistDetails(
  playlistId: string,
  seedVideoId?: string | null
): Promise<PlaylistDetails> {
  const params = new URLSearchParams();
  if (seedVideoId) {
    params.set('seedVideoId', seedVideoId);
  }
  const qs = params.toString();
  const res = await fetch(
    `${API_BASE_URL}/api/playlist/${encodeURIComponent(playlistId)}${qs ? `?${qs}` : ''}`
  );
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, 'Failed to load playlist'));
  }

  return res.json();
}

export function subscribePlaylistSizes(
  playlistId: string,
  callbacks: {
    onSize: (event: PlaylistSizeEvent) => void;
    onDone?: () => void;
    onError?: (message: string) => void;
  },
  options?: {
    seedVideoId?: string | null;
    trackIds?: string[];
  }
): () => void {
  const params = new URLSearchParams();
  if (options?.seedVideoId) {
    params.set('seedVideoId', options.seedVideoId);
  }
  if (options?.trackIds && options.trackIds.length > 0) {
    params.set('ids', options.trackIds.join(','));
  }
  const qs = params.toString();
  const url = `${API_BASE_URL}/api/playlist/${encodeURIComponent(playlistId)}/sizes${qs ? `?${qs}` : ''}`;
  const source = new EventSource(url);
  let closed = false;

  const cleanup = () => {
    if (!closed) {
      closed = true;
      source.close();
    }
  };

  const handleSizeFrame = (event: MessageEvent) => {
    try {
      const payload = JSON.parse(event.data) as PlaylistSizeEvent;
      if (payload && payload.id) {
        callbacks.onSize(payload);
      }
    } catch {
      // Ignore malformed frame
    }
  };

  source.onmessage = handleSizeFrame;
  source.addEventListener('size', handleSizeFrame);

  source.addEventListener('done', () => {
    cleanup();
    callbacks.onDone?.();
  });

  source.addEventListener('error', (event) => {
    if (closed) return;
    if (event instanceof MessageEvent && typeof event.data === 'string' && event.data) {
      try {
        const parsed = JSON.parse(event.data);
        const msg =
          parsed?.error?.message ||
          parsed?.message ||
          'Failed to resolve playlist track sizes.';
        cleanup();
        callbacks.onError?.(msg);
        return;
      } catch {
        // Fall through
      }
    }
    cleanup();
  });

  return cleanup;
}

export function subscribeSearchSizes(
  ids: string[],
  onSize: (event: PlaylistSizeEvent) => void,
  onError?: (message: string) => void,
  onDone?: () => void
): () => void {
  if (ids.length === 0) {
    onDone?.();
    return () => {};
  }

  const params = new URLSearchParams({ ids: ids.join(',') });
  const url = `${API_BASE_URL}/api/search/sizes?${params.toString()}`;
  const source = new EventSource(url);
  let closed = false;

  const cleanup = () => {
    if (!closed) {
      closed = true;
      source.close();
    }
  };

  const handleSizeFrame = (event: MessageEvent) => {
    try {
      const payload = JSON.parse(event.data) as PlaylistSizeEvent;
      if (payload && payload.id) {
        onSize(payload);
      }
    } catch {
      // Ignore malformed frame
    }
  };

  source.onmessage = handleSizeFrame;
  source.addEventListener('size', handleSizeFrame);

  source.addEventListener('done', () => {
    cleanup();
    onDone?.();
  });

  source.addEventListener('error', (event) => {
    if (closed) return;
    if (event instanceof MessageEvent && typeof event.data === 'string' && event.data) {
      try {
        const parsed = JSON.parse(event.data);
        const msg =
          parsed?.error?.message ||
          parsed?.message ||
          'Failed to resolve search result sizes.';
        cleanup();
        onError?.(msg);
        return;
      } catch {
        // Fall through
      }
    }
    cleanup();
  });

  return cleanup;
}

export async function enqueueDownloads(tracks: DownloadTrackInput[]): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/downloads/enqueue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tracks }),
  });

  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, 'Failed to start download'));
  }
}

export function triggerBrowserDownload(jobId: string): void {
  const link = document.createElement('a');
  link.href = `${API_BASE_URL}/api/downloads/file/${encodeURIComponent(jobId)}`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function subscribeDownloadEvents(callbacks: {
  onReady: (payload: { jobId: string; title: string }) => void;
  onError: (message: string) => void;
}): () => void {
  const source = new EventSource(`${API_BASE_URL}/api/downloads/events`);

  source.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data?.status === 'ready' && typeof data.jobId === 'string') {
        callbacks.onReady({ jobId: data.jobId, title: data.title || 'audio' });
      } else if (data?.status === 'error') {
        const prefix = data.title ? `${data.title}: ` : '';
        callbacks.onError(`${prefix}${data.message || 'Download failed.'}`);
      }
    } catch {
      // Ignore malformed SSE payload
    }
  };

  return () => {
    source.close();
  };
}
