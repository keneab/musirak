/**
 * Format a byte count into a human-readable string (e.g. "3.4 MB").
 * Returns null if bytes is not a positive finite number.
 */
export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return null;
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return null;

  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Format a duration in seconds as "M:SS" or "H:MM:SS".
 * Returns null if seconds is not a positive finite number.
 */
export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return null;
  const total = Math.floor(Number(seconds));
  if (!Number.isFinite(total) || total <= 0) return null;

  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const paddedSecs = String(secs).padStart(2, '0');

  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${paddedSecs}`;
  }
  return `${mins}:${paddedSecs}`;
}

/**
 * Sanitize a track title into a safe flat filename (without extension).
 */
export function sanitizeFilename(title) {
  const cleaned = String(title ?? '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');

  if (!cleaned) return 'audio';
  return cleaned.slice(0, 180);
}

/**
 * Extract a YouTube video ID from a URL or raw 11-character video ID.
 * Returns null if no valid video ID is found.
 */
export function parseVideoId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const candidate = url.pathname.split('/').filter(Boolean)[0];
      return candidate && /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
    }

    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com'
    ) {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;

      const parts = url.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'embed' || parts[0] === 'v' || parts[0] === 'live') &&
        /^[a-zA-Z0-9_-]{11}$/.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Extract a YouTube playlist ID from a URL or raw playlist ID.
 * Returns null if no valid playlist ID is found.
 */
export function parsePlaylistId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  if (/^(PL|OLAK|UU|LL|RD|FL)[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    const list = url.searchParams.get('list');
    if (list && /^[a-zA-Z0-9_-]+$/.test(list)) {
      return list;
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Create a structured JSON error payload.
 */
export function createErrorPayload(code, message, details = undefined) {
  const payload = {
    error: code,
    message,
  };
  if (details !== undefined) {
    payload.details = details;
  }
  return payload;
}
