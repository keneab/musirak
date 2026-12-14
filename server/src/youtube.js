import { Innertube, Log, YTNodes } from 'youtubei.js';
import {
  formatBytes,
  formatDuration,
  parsePlaylistId,
  parseVideoId,
} from './utils.js';

Log.setLevel(Log.Level.NONE);

const PAGE_SIZE = 10;
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const PLAYLIST_CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_PLAYLIST_TRACKS = 500;
const SIZE_LOOKUP_CONCURRENCY = 4;
const DEFAULT_WEB_CLIENT_VERSION = '2.20261125.00.00';
const YT_WEB_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

let innertubePromise = null;

/**
 * Get or lazily initialize the shared Innertube client.
 */
async function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = Innertube.create().catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}

const searchCache = new Map();
const playlistTracksCache = new Map();
const mixSeedCache = new Map();

function pruneExpiredCache(cache, ttlMs) {
  const now = Date.now();
  for (const [key, entry] of cache.entries()) {
    if (now - entry.createdAt > ttlMs) {
      cache.delete(key);
    }
  }
}

function textOf(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value.toString === 'function') {
    const str = value.toString();
    if (str && str !== '[object Object]') return str;
  }
  if (typeof value.text === 'string') return value.text;
  return '';
}

function isShortVideo(node) {
  if (!node) return false;
  if (node.is_shorts) return true;
  const url =
    node.endpoint?.metadata?.url ||
    node.navigation_endpoint?.command_metadata?.web_command_metadata?.url ||
    '';
  if (typeof url === 'string' && url.includes('/shorts/')) return true;
  const durationText = textOf(node.duration).toUpperCase();
  if (durationText === 'SHORTS') return true;
  return false;
}

function isLiveVideo(node) {
  if (!node) return false;
  if (node.is_live || node.is_upcoming) return true;
  const durationText = textOf(node.duration).toUpperCase();
  if (durationText === 'LIVE') return true;
  if (Array.isArray(node.badges)) {
    for (const badge of node.badges) {
      const label = textOf(badge?.label || badge?.text || badge).toUpperCase();
      if (label === 'LIVE' || label.includes('LIVE NOW')) return true;
    }
  }
  if (Array.isArray(node.thumbnail_overlays)) {
    for (const overlay of node.thumbnail_overlays) {
      if (overlay?.style === 'LIVE') return true;
    }
  }
  return false;
}

function extractNodeDuration(node) {
  if (!node) return null;

  if (typeof node.duration?.text === 'string') {
    const t = node.duration.text.trim();
    if (/^\d+(?::\d{2}){1,2}$/.test(t)) return t;
  }
  if (Number.isFinite(Number(node.duration?.seconds)) && Number(node.duration.seconds) > 0) {
    return formatDuration(node.duration.seconds);
  }
  if (typeof node.length_text?.text === 'string') {
    const t = node.length_text.text.trim();
    if (/^\d+(?::\d{2}){1,2}$/.test(t)) return t;
  }

  if (Array.isArray(node.thumbnail_overlays)) {
    for (const overlay of node.thumbnail_overlays) {
      if (overlay?.type === 'ThumbnailOverlayTimeStatus') {
        const t = textOf(overlay.text).trim();
        if (/^\d+(?::\d{2}){1,2}$/.test(t)) return t;
      }
    }
  }

  const lockupOverlays =
    node.content_image?.overlays ||
    node.content_image?.primary_thumbnail?.overlays ||
    [];
  for (const overlay of lockupOverlays) {
    for (const badge of overlay?.badges || []) {
      const t = textOf(badge?.text).trim();
      if (/^\d+(?::\d{2}){1,2}$/.test(t)) return t;
    }
  }

  return null;
}

function parseTrackCount(node) {
  const raw =
    node.video_count_short?.text ||
    textOf(node.video_count) ||
    node.video_count;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const digits = String(raw ?? '').replace(/[^\d]/g, '');
  return digits ? Number.parseInt(digits, 10) : 0;
}

function isLockupShort(node) {
  const tapUrl =
    node.renderer_context?.command_context?.on_tap?.payload?.url ||
    node.on_tap_endpoint?.payload?.url ||
    '';
  if (typeof tapUrl === 'string' && tapUrl.includes('/shorts/')) return true;

  const overlays =
    node.content_image?.overlays ||
    node.content_image?.primary_thumbnail?.overlays ||
    [];
  for (const overlay of overlays) {
    for (const badge of overlay?.badges || []) {
      const label = textOf(badge?.text).toUpperCase();
      if (label === 'SHORTS') return true;
    }
  }
  return false;
}

function isLockupLive(node) {
  let hasDurationBadge = false;
  const overlays =
    node.content_image?.overlays ||
    node.content_image?.primary_thumbnail?.overlays ||
    [];
  for (const overlay of overlays) {
    for (const badge of overlay?.badges || []) {
      if (badge?.badge_style === 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE') {
        return true;
      }
      const label = textOf(badge?.text).toUpperCase();
      if (label === 'LIVE' || label.includes('LIVE NOW')) return true;
      if (/\d+:\d+/.test(label)) hasDurationBadge = true;
    }
  }
  const hasNodeDuration = Boolean(textOf(node.duration).trim());
  if (!hasNodeDuration && !hasDurationBadge) {
    return true;
  }
  return false;
}

function extractLockupPlaylistThumbnails(node) {
  const urls = [];
  const primaryImages =
    node.content_image?.primary_thumbnail?.image ||
    node.content_image?.image ||
    [];
  if (Array.isArray(primaryImages) && primaryImages[0]?.url) {
    urls.push(primaryImages[0].url);
  }
  if (Array.isArray(node.content_image?.secondary_thumbnails)) {
    for (const thumb of node.content_image.secondary_thumbnails) {
      const u = thumb?.image?.[0]?.url;
      if (u) urls.push(u);
    }
  }
  return urls.slice(0, 3);
}

function extractSeedVideoIdFromNode(node, playlistId) {
  const tapPayload =
    node?.renderer_context?.command_context?.on_tap?.payload ||
    node?.on_tap_endpoint?.payload ||
    node?.endpoint?.payload ||
    null;
  const candidate = tapPayload?.videoId;
  if (typeof candidate === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(candidate)) {
    return candidate;
  }
  return deriveSeedVideoIdFromPlaylistId(playlistId);
}

function deriveSeedVideoIdFromPlaylistId(playlistId) {
  if (typeof playlistId !== 'string') return null;
  for (const prefix of ['RDMM', 'RD']) {
    if (playlistId.startsWith(prefix)) {
      const rest = playlistId.slice(prefix.length);
      if (/^[a-zA-Z0-9_-]{11}$/.test(rest)) {
        return rest;
      }
    }
  }
  return null;
}

function extractLockupPlaylistTrackCount(node) {
  const overlays =
    node.content_image?.primary_thumbnail?.overlays ||
    node.content_image?.overlays ||
    [];
  for (const overlay of overlays) {
    if (overlay?.type === 'ThumbnailOverlayBadgeView') {
      for (const badge of overlay.badges || []) {
        const text = String(badge?.text ?? '').trim();
        if (!text || /\bmix\b/i.test(text)) continue;
        const digits = text.replace(/[^\d]/g, '');
        if (digits) return Number.parseInt(digits, 10);
      }
    }
  }
  return null;
}

function rawText(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value.simpleText === 'string') return value.simpleText.trim();
  if (typeof value.content === 'string') return value.content.trim();
  if (Array.isArray(value.runs)) {
    return value.runs.map((r) => r?.text || '').join('').trim();
  }
  return '';
}

function extractJsonObjectAfter(html, marker) {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const start = html.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function extractYtInitialData(html) {
  return (
    extractJsonObjectAfter(html, 'var ytInitialData =') ||
    extractJsonObjectAfter(html, 'window["ytInitialData"] =') ||
    null
  );
}

function isRawVideoShort(vr) {
  const url = vr?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || '';
  if (typeof url === 'string' && url.includes('/shorts/')) return true;
  if (vr?.navigationEndpoint?.reelWatchEndpoint) return true;
  const lengthStr = rawText(vr?.lengthText).toUpperCase();
  if (lengthStr === 'SHORTS') return true;
  return false;
}

function isRawVideoLive(vr) {
  const lengthStr = rawText(vr?.lengthText).toUpperCase();
  if (lengthStr === 'LIVE') return true;
  if (Array.isArray(vr?.badges)) {
    for (const badge of vr.badges) {
      const label = rawText(badge?.metadataBadgeRenderer?.label || badge?.label).toUpperCase();
      if (label === 'LIVE' || label.includes('LIVE NOW')) return true;
    }
  }
  if (Array.isArray(vr?.thumbnailOverlays)) {
    for (const overlay of vr.thumbnailOverlays) {
      const style = overlay?.thumbnailOverlayTimeStatusRenderer?.style;
      if (style === 'LIVE') return true;
    }
  }
  return false;
}

function extractVideoRendererItem(vr) {
  const id = typeof vr?.videoId === 'string' ? vr.videoId.trim() : '';
  if (!id) return null;

  const duration = rawText(vr.lengthText);
  if (!duration) return null;
  if (isRawVideoShort(vr) || isRawVideoLive(vr)) return null;

  const title = rawText(vr.title);
  if (!title) return null;

  const thumbSources = vr.thumbnail?.thumbnails;
  const thumbnail =
    (Array.isArray(thumbSources) && thumbSources[thumbSources.length - 1]?.url) ||
    `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

  return {
    type: 'song',
    id,
    title,
    thumbnail,
    duration,
    sizeBytes: null,
    sizeFormatted: null,
  };
}

function extractPlaylistRendererItem(pr) {
  const id = typeof pr?.playlistId === 'string' ? pr.playlistId.trim() : '';
  const title = rawText(pr?.title);
  if (!id || !title) return null;

  const thumbnails = [];
  if (Array.isArray(pr.thumbnails)) {
    for (const group of pr.thumbnails) {
      const url = group?.thumbnails?.[0]?.url;
      if (typeof url === 'string' && url) thumbnails.push(url);
    }
  }
  if (thumbnails.length === 0 && Array.isArray(pr.thumbnail?.thumbnails)) {
    const url = pr.thumbnail.thumbnails[0]?.url;
    if (typeof url === 'string' && url) thumbnails.push(url);
  }

  const countRaw = rawText(pr.videoCount) || rawText(pr.videoCountShortText);
  const digits = countRaw.replace(/[^\d]/g, '');
  const trackCount = id.startsWith('RD') ? null : digits ? Number.parseInt(digits, 10) : null;

  const seedVideoId = id.startsWith('RD')
    ? pr.navigationEndpoint?.watchEndpoint?.videoId || deriveSeedVideoIdFromPlaylistId(id)
    : undefined;
  if (seedVideoId) {
    mixSeedCache.set(id, seedVideoId);
  }

  return {
    type: 'playlist',
    id,
    title,
    thumbnails: thumbnails.slice(0, 3),
    trackCount,
    ...(seedVideoId ? { seedVideoId } : {}),
  };
}

function extractLockupViewModelItem(lvm) {
  const contentType = lvm?.contentType || '';
  if (contentType === 'LOCKUP_CONTENT_TYPE_CHANNEL' || contentType === 'CHANNEL') {
    return null;
  }

  const onTapCommand = lvm?.rendererContext?.commandContext?.onTap?.innertubeCommand;
  const watchEndpoint = onTapCommand?.watchEndpoint;
  const id = (
    lvm?.contentId ||
    watchEndpoint?.playlistId ||
    watchEndpoint?.videoId ||
    ''
  ).trim();
  const title =
    rawText(lvm?.metadata?.lockupMetadataViewModel?.title) ||
    rawText(lvm?.metadata?.title);

  if (!id || !title) return null;

  const isPlaylist =
    contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' ||
    contentType === 'PLAYLIST' ||
    Boolean(lvm?.contentImage?.collectionThumbnailViewModel) ||
    id.startsWith('PL') ||
    id.startsWith('OLAK5uy_') ||
    id.startsWith('RD');

  if (isPlaylist) {
    const collection = lvm?.contentImage?.collectionThumbnailViewModel;
    const primaryThumb =
      collection?.primaryThumbnail?.thumbnailViewModel || lvm?.contentImage?.thumbnailViewModel;
    const thumbnails = [];
    const primaryUrl = primaryThumb?.image?.sources?.[0]?.url;
    if (typeof primaryUrl === 'string' && primaryUrl) {
      thumbnails.push(primaryUrl);
    }
    if (Array.isArray(collection?.secondaryThumbnails)) {
      for (const sec of collection.secondaryThumbnails) {
        const u = sec?.thumbnailViewModel?.image?.sources?.[0]?.url;
        if (typeof u === 'string' && u) thumbnails.push(u);
      }
    }

    let trackCount = null;
    if (!id.startsWith('RD')) {
      for (const overlay of primaryThumb?.overlays || []) {
        const badges = overlay?.thumbnailOverlayBadgeViewModel?.thumbnailBadges || [];
        for (const badge of badges) {
          const text = rawText(badge?.thumbnailBadgeViewModel?.text);
          if (!text || /\bmix\b/i.test(text)) continue;
          const digits = text.replace(/[^\d]/g, '');
          if (digits) {
            trackCount = Number.parseInt(digits, 10);
            break;
          }
        }
        if (trackCount !== null) break;
      }
    }

    const seedVideoId = id.startsWith('RD')
      ? (typeof watchEndpoint?.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(watchEndpoint.videoId)
          ? watchEndpoint.videoId
          : deriveSeedVideoIdFromPlaylistId(id))
      : undefined;
    if (seedVideoId) {
      mixSeedCache.set(id, seedVideoId);
    }

    return {
      type: 'playlist',
      id,
      title,
      thumbnails: thumbnails.slice(0, 3),
      trackCount,
      ...(seedVideoId ? { seedVideoId } : {}),
    };
  }

  // Video lockupViewModel
  const tapUrl = onTapCommand?.commandMetadata?.webCommandMetadata?.url || '';
  if (typeof tapUrl === 'string' && tapUrl.includes('/shorts/')) return null;

  const thumbVm = lvm?.contentImage?.thumbnailViewModel;
  let duration = '';
  for (const overlay of thumbVm?.overlays || []) {
    const bottomBadges = overlay?.thumbnailBottomOverlayViewModel?.badges || [];
    const overlayBadges = overlay?.thumbnailOverlayBadgeViewModel?.thumbnailBadges || [];
    for (const entry of [...bottomBadges, ...overlayBadges]) {
      const badge = entry?.thumbnailBadgeViewModel || entry;
      if (badge?.badgeStyle === 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE') return null;
      const text = rawText(badge?.text);
      const upper = text.toUpperCase();
      if (upper === 'LIVE' || upper.includes('LIVE NOW') || upper === 'SHORTS') return null;
      if (/^\d+(?::\d{2}){1,2}$/.test(text)) {
        duration = text;
      }
    }
  }
  if (!duration) return null;

  const thumbnail =
    thumbVm?.image?.sources?.[0]?.url || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

  return {
    type: 'song',
    id,
    title,
    thumbnail,
    duration,
    sizeBytes: null,
    sizeFormatted: null,
  };
}

function extractCorrectedQuery(node) {
  const renderer = node?.didYouMeanRenderer || node?.showingResultsForRenderer;
  if (!renderer) return null;
  return (
    rawText(renderer.correctedQuery) ||
    renderer.didYouMeanEndpoint?.searchEndpoint?.query ||
    renderer.correctedQueryEndpoint?.searchEndpoint?.query ||
    null
  );
}

/**
 * Recursively walk ytInitialData (or a /youtubei/v1/search continuation payload)
 * to capture every videoRenderer, lockupViewModel, playlistRenderer, continuation token,
 * and spelling-correction query while preserving original page order and deduplicating by id.
 */
function walkSearchTree(root, seenIds = new Set()) {
  const items = [];
  let continuationToken = null;
  let correctedQuery = null;

  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) {
        visit(child);
      }
      return;
    }

    if (node.videoRenderer) {
      const item = extractVideoRendererItem(node.videoRenderer);
      if (item && !seenIds.has(item.id)) {
        seenIds.add(item.id);
        items.push(item);
      }
      return;
    }

    if (node.lockupViewModel) {
      const item = extractLockupViewModelItem(node.lockupViewModel);
      if (item && !seenIds.has(item.id)) {
        seenIds.add(item.id);
        items.push(item);
      }
      return;
    }

    if (node.playlistRenderer) {
      const item = extractPlaylistRendererItem(node.playlistRenderer);
      if (item && !seenIds.has(item.id)) {
        seenIds.add(item.id);
        items.push(item);
      }
      return;
    }

    if (!continuationToken && node.continuationItemRenderer) {
      const tok =
        node.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
      if (typeof tok === 'string' && tok.trim()) {
        continuationToken = tok.trim();
      }
    }

    if (!correctedQuery && (node.didYouMeanRenderer || node.showingResultsForRenderer)) {
      const candidate = extractCorrectedQuery(node);
      if (typeof candidate === 'string' && candidate.trim()) {
        correctedQuery = candidate.trim();
      }
    }

    for (const val of Object.values(node)) {
      visit(val);
    }
  }

  visit(root);
  return { items, continuationToken, correctedQuery };
}

async function fetchInitialSearchData(query) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: YT_WEB_HEADERS });
  if (!res.ok) {
    throw new Error(`YouTube search request failed (HTTP ${res.status})`);
  }
  const html = await res.text();
  const ytInitialData = extractYtInitialData(html);
  if (!ytInitialData) {
    throw new Error('Failed to extract ytInitialData from YouTube search response.');
  }
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || null;
  const clientVersion =
    html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] || DEFAULT_WEB_CLIENT_VERSION;

  return { ytInitialData, apiKey, clientVersion };
}

async function fetchContinuationSearchData(token, apiKey, clientVersion) {
  const endpoint = `https://www.youtube.com/youtubei/v1/search?prettyPrint=false${
    apiKey ? `&key=${encodeURIComponent(apiKey)}` : ''
  }`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...YT_WEB_HEADERS,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: clientVersion || DEFAULT_WEB_CLIENT_VERSION,
          hl: 'en',
          gl: 'US',
        },
      },
      continuation: token,
    }),
  });

  if (!res.ok) {
    throw new Error(`YouTube search continuation failed (HTTP ${res.status})`);
  }
  return res.json();
}

/**
 * Extract the exact .m4a (itag 140 / best audio/mp4) contentLength in bytes.
 */
function extractM4aSizeBytes(info) {
  const adaptive = info?.streaming_data?.adaptive_formats;
  if (!Array.isArray(adaptive) || adaptive.length === 0) return null;

  const itag140 = adaptive.find(
    (f) => f?.itag === 140 && Number(f?.content_length) > 0
  );
  if (itag140) return Number(itag140.content_length);

  const m4aFormats = adaptive
    .filter(
      (f) =>
        typeof f?.mime_type === 'string' &&
        f.mime_type.includes('audio/mp4') &&
        Number(f?.content_length) > 0
    )
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

  if (m4aFormats.length > 0) {
    return Number(m4aFormats[0].content_length);
  }

  const anyAudio = adaptive
    .filter(
      (f) =>
        f?.has_audio &&
        !f?.has_video &&
        Number(f?.content_length) > 0
    )
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

  if (anyAudio.length > 0) {
    return Number(anyAudio[0].content_length);
  }

  return null;
}

/**
 * Resolve exact .m4a byte size for a single video ID.
 */
export async function resolveVideoSize(videoId) {
  const yt = await getInnertube();
  const info = await yt.getBasicInfo(videoId);
  const sizeBytes = extractM4aSizeBytes(info);
  return {
    id: videoId,
    sizeBytes,
    sizeFormatted: formatBytes(sizeBytes),
  };
}

async function createSearchSession(query) {
  let { ytInitialData, apiKey, clientVersion } = await fetchInitialSearchData(query);
  let seenIds = new Set();
  let parsed = walkSearchTree(ytInitialData, seenIds);

  // If 0 items and YouTube provided a didYouMean / showingResultsFor correction, re-fetch once
  if (
    parsed.items.length === 0 &&
    parsed.correctedQuery &&
    parsed.correctedQuery.toLowerCase() !== query.toLowerCase()
  ) {
    const retried = await fetchInitialSearchData(parsed.correctedQuery);
    ytInitialData = retried.ytInitialData;
    apiKey = retried.apiKey || apiKey;
    clientVersion = retried.clientVersion || clientVersion;
    seenIds = new Set();
    parsed = walkSearchTree(ytInitialData, seenIds);
  }

  return {
    items: parsed.items,
    seenIds,
    continuationToken: parsed.continuationToken,
    apiKey,
    clientVersion,
    createdAt: Date.now(),
  };
}

/**
 * Unified search returning 10 filtered items (songs + playlists) per page
 * via direct ytInitialData scraping and /youtubei/v1/search pagination.
 */
export async function searchYouTube(query, page = 1) {
  pruneExpiredCache(searchCache, SEARCH_CACHE_TTL_MS);

  const normalizedQuery = query.trim();
  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const neededCount = pageNum * PAGE_SIZE;

  let session = searchCache.get(normalizedQuery);

  if (!session) {
    session = await createSearchSession(normalizedQuery);
    searchCache.set(normalizedQuery, session);
  }

  while (session.items.length < neededCount && session.continuationToken) {
    try {
      const contData = await fetchContinuationSearchData(
        session.continuationToken,
        session.apiKey,
        session.clientVersion
      );
      const parsed = walkSearchTree(contData, session.seenIds);
      session.items.push(...parsed.items);
      session.continuationToken = parsed.continuationToken;
      session.createdAt = Date.now();
      if (parsed.items.length === 0 && !parsed.continuationToken) {
        break;
      }
    } catch {
      // Stale continuation token: re-create fresh search session once
      searchCache.delete(normalizedQuery);
      session = await createSearchSession(normalizedQuery);
      searchCache.set(normalizedQuery, session);
      while (session.items.length < neededCount && session.continuationToken) {
        const contData = await fetchContinuationSearchData(
          session.continuationToken,
          session.apiKey,
          session.clientVersion
        );
        const parsed = walkSearchTree(contData, session.seenIds);
        session.items.push(...parsed.items);
        session.continuationToken = parsed.continuationToken;
        session.createdAt = Date.now();
        if (parsed.items.length === 0 && !parsed.continuationToken) {
          break;
        }
      }
      break;
    }
  }

  const start = (pageNum - 1) * PAGE_SIZE;
  const items = session.items.slice(start, start + PAGE_SIZE);

  const hasMore =
    session.items.length > start + PAGE_SIZE || Boolean(session.continuationToken);

  return {
    items,
    hasMore,
  };
}

/**
 * Stream exact .m4a sizes for an arbitrary list of video IDs, aborting on signal.
 */
export async function streamSearchSizes(videoIds, { signal, onSize }) {
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(videoIds) ? videoIds : [])
        .map((id) => String(id).trim())
        .filter(Boolean)
    )
  );

  if (signal?.aborted || uniqueIds.length === 0) return;

  let index = 0;
  const workerCount = Math.min(SIZE_LOOKUP_CONCURRENCY, uniqueIds.length);

  async function worker() {
    while (!signal?.aborted) {
      const current = index++;
      if (current >= uniqueIds.length) return;

      const id = uniqueIds[current];
      try {
        const result = await resolveVideoSize(id);
        if (signal?.aborted) return;
        onSize(result);
      } catch {
        if (signal?.aborted) return;
        onSize({
          id,
          sizeBytes: null,
          sizeFormatted: null,
        });
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
}

/**
 * Resolve a direct YouTube video URL/ID to its title, thumbnail, and exact .m4a size.
 */
export async function resolveVideoByUrl(urlOrId) {
  const videoId = parseVideoId(urlOrId);
  if (!videoId) {
    const err = new Error('Invalid YouTube video URL or ID');
    err.code = 'INVALID_VIDEO_URL';
    err.status = 400;
    throw err;
  }

  const yt = await getInnertube();
  const info = await yt.getBasicInfo(videoId);
  const title = info?.basic_info?.title?.trim();

  if (!title) {
    const err = new Error('Video not found or unavailable');
    err.code = 'VIDEO_NOT_FOUND';
    err.status = 404;
    throw err;
  }

  const sizeBytes = extractM4aSizeBytes(info);

  return {
    id: videoId,
    title,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    duration: formatDuration(info?.basic_info?.duration),
    sizeBytes,
    sizeFormatted: formatBytes(sizeBytes),
  };
}

function mapPlaylistItems(rawItems) {
  const tracks = [];
  if (!Array.isArray(rawItems)) return tracks;

  for (const item of rawItems) {
    if (!item) continue;
    const isLockup = item.type === 'LockupView';
    const id = isLockup
      ? item.content_id ||
        item.renderer_context?.command_context?.on_tap?.payload?.videoId ||
        item.id
      : item.id || item.video_id;
    const title = isLockup
      ? textOf(item.metadata?.title).trim()
      : textOf(item.title).trim();

    if (!id || !title) continue;
    // Skip private/deleted placeholders
    if (title === '[Private video]' || title === '[Deleted video]') continue;

    tracks.push({
      id,
      title,
      thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
      duration: extractNodeDuration(item),
      sizeBytes: null,
      sizeFormatted: null,
    });
  }

  return tracks;
}

/**
 * Fetch playlist title and full ordered track list without waiting for per-track sizes.
 * Supports both standard playlists (PL.../OLAK...) and auto-generated Mixes (RD...).
 */
export async function getPlaylistDetails(playlistIdOrUrl, seedVideoId) {
  pruneExpiredCache(playlistTracksCache, PLAYLIST_CACHE_TTL_MS);

  const playlistId = parsePlaylistId(playlistIdOrUrl) || playlistIdOrUrl?.trim();
  if (!playlistId) {
    const err = new Error('Invalid playlist ID');
    err.code = 'INVALID_PLAYLIST_ID';
    err.status = 400;
    throw err;
  }

  const yt = await getInnertube();

  if (playlistId.startsWith('RD')) {
    const resolvedSeed =
      (typeof seedVideoId === 'string' && seedVideoId.trim()) ||
      mixSeedCache.get(playlistId) ||
      deriveSeedVideoIdFromPlaylistId(playlistId);

    if (!resolvedSeed) {
      const err = new Error(
        'A seedVideoId is required to load this auto-generated YouTube Mix.'
      );
      err.code = 'SEED_VIDEO_REQUIRED';
      err.status = 400;
      throw err;
    }

    const endpoint = new YTNodes.NavigationEndpoint({
      watchEndpoint: {
        videoId: resolvedSeed,
        playlistId,
      },
    });
    const info = await yt.getInfo(endpoint);
    const title = textOf(info?.playlist?.title).trim() || 'YouTube Mix';
    const tracks = mapPlaylistItems(info?.playlist?.contents).slice(
      0,
      MAX_PLAYLIST_TRACKS
    );

    playlistTracksCache.set(playlistId, {
      tracks,
      createdAt: Date.now(),
    });

    return {
      id: playlistId,
      title,
      tracks,
    };
  }

  let playlist = await yt.getPlaylist(playlistId);
  const title = textOf(playlist?.info?.title).trim() || 'Untitled Playlist';

  const initialRaw =
    playlist.items?.length > 0
      ? playlist.items
      : playlist.page?.contents_memo?.get('LockupView') ||
        playlist.page?.contents_memo?.get('PlaylistVideo') ||
        [];

  const tracks = mapPlaylistItems(initialRaw);

  while (playlist.has_continuation && tracks.length < MAX_PLAYLIST_TRACKS) {
    playlist = await playlist.getContinuation();
    const nextRaw =
      playlist.items?.length > 0
        ? playlist.items
        : playlist.page?.contents_memo?.get('LockupView') ||
          playlist.page?.contents_memo?.get('PlaylistVideo') ||
          [];
    if (nextRaw.length === 0) break;
    tracks.push(...mapPlaylistItems(nextRaw));
  }

  const dedupedTracks = tracks.slice(0, MAX_PLAYLIST_TRACKS);
  playlistTracksCache.set(playlistId, {
    tracks: dedupedTracks,
    createdAt: Date.now(),
  });

  return {
    id: playlistId,
    title,
    tracks: dedupedTracks,
  };
}

/**
 * Stream exact .m4a sizes for every track in a playlist (or explicit ids), aborting on signal.
 */
export async function streamPlaylistSizes(
  playlistId,
  { seedVideoId, ids, signal, onSize }
) {
  if (Array.isArray(ids) && ids.length > 0) {
    await streamSearchSizes(ids, { signal, onSize });
    return;
  }

  pruneExpiredCache(playlistTracksCache, PLAYLIST_CACHE_TTL_MS);

  let tracks = playlistTracksCache.get(playlistId)?.tracks;
  if (!tracks) {
    const details = await getPlaylistDetails(playlistId, seedVideoId);
    tracks = details.tracks;
  }

  if (signal?.aborted || tracks.length === 0) return;

  await streamSearchSizes(
    tracks.map((t) => t.id),
    { signal, onSize }
  );
}
