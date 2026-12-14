import cors from 'cors';
import express from 'express';
import { downloadQueue } from './downloadQueue.js';
import { createErrorPayload } from './utils.js';
import {
  getPlaylistDetails,
  resolveVideoByUrl,
  searchYouTube,
  streamPlaylistSizes,
  streamSearchSizes,
} from './youtube.js';

const PORT = Number(process.env.PORT) || 3001;
const app = express();

app.use(
  cors({
    origin: true,
    exposedHeaders: ['Content-Disposition'],
  })
);
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/search', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      return res
        .status(400)
        .json(createErrorPayload('INVALID_QUERY', 'Query parameter "q" is required.'));
    }

    const page = req.query.page ? Number(req.query.page) : 1;
    if (!Number.isInteger(page) || page < 1) {
      return res
        .status(400)
        .json(createErrorPayload('INVALID_PAGE', 'Query parameter "page" must be a positive integer.'));
    }

    const result = await searchYouTube(q, page);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

app.get('/api/search/sizes', async (req, res) => {
  const rawIds = typeof req.query.ids === 'string' ? req.query.ids.trim() : '';
  const ids = rawIds
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  if (ids.length === 0) {
    return res
      .status(400)
      .json(createErrorPayload('INVALID_IDS', 'Query parameter "ids" is required.'));
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const controller = new AbortController();
  req.on('close', () => {
    controller.abort();
  });

  try {
    await streamSearchSizes(ids, {
      signal: controller.signal,
      onSize: (payload) => {
        if (!res.writableEnded && !controller.signal.aborted) {
          res.write(`event: size\ndata: ${JSON.stringify(payload)}\n\n`);
        }
      },
    });

    if (!res.writableEnded && !controller.signal.aborted) {
      res.write('event: done\ndata: {}\n\n');
      res.end();
    }
  } catch (err) {
    if (!res.writableEnded && !controller.signal.aborted) {
      const errorPayload = createErrorPayload(
        err?.code || 'SEARCH_SIZES_ERROR',
        err?.message || 'Failed to resolve search track sizes.'
      );
      res.write(`event: error\ndata: ${JSON.stringify(errorPayload)}\n\n`);
      res.end();
    }
  }
});

app.get('/api/resolve-video', async (req, res, next) => {
  try {
    const url = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!url) {
      return res
        .status(400)
        .json(createErrorPayload('INVALID_VIDEO_URL', 'Query parameter "url" is required.'));
    }

    const video = await resolveVideoByUrl(url);
    return res.json(video);
  } catch (err) {
    return next(err);
  }
});

app.get('/api/playlist/:playlistId', async (req, res, next) => {
  try {
    const seedVideoId =
      typeof req.query.seedVideoId === 'string'
        ? req.query.seedVideoId.trim()
        : undefined;
    const playlist = await getPlaylistDetails(req.params.playlistId, seedVideoId);
    return res.json(playlist);
  } catch (err) {
    return next(err);
  }
});

app.get('/api/playlist/:playlistId/sizes', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const controller = new AbortController();
  req.on('close', () => {
    controller.abort();
  });

  const seedVideoId =
    typeof req.query.seedVideoId === 'string'
      ? req.query.seedVideoId.trim()
      : undefined;
  const rawIds = typeof req.query.ids === 'string' ? req.query.ids.trim() : '';
  const ids = rawIds
    ? rawIds
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    : undefined;

  try {
    await streamPlaylistSizes(req.params.playlistId, {
      seedVideoId,
      ids,
      signal: controller.signal,
      onSize: (payload) => {
        if (!res.writableEnded && !controller.signal.aborted) {
          res.write(`event: size\ndata: ${JSON.stringify(payload)}\n\n`);
        }
      },
    });

    if (!res.writableEnded && !controller.signal.aborted) {
      res.write('event: done\ndata: {}\n\n');
      res.end();
    }
  } catch (err) {
    if (!res.writableEnded && !controller.signal.aborted) {
      const errorPayload = createErrorPayload(
        err?.code || 'PLAYLIST_SIZES_ERROR',
        err?.message || 'Failed to resolve playlist track sizes.'
      );
      res.write(`event: error\ndata: ${JSON.stringify(errorPayload)}\n\n`);
      res.end();
    }
  }
});

app.post('/api/downloads/enqueue', (req, res) => {
  const tracks = req.body?.tracks;
  if (!Array.isArray(tracks) || tracks.length === 0) {
    return res
      .status(400)
      .json(
        createErrorPayload(
          'INVALID_TRACKS',
          'Request body must include a non-empty "tracks" array.'
        )
      );
  }

  for (const track of tracks) {
    if (!track || typeof track.id !== 'string' || !track.id.trim()) {
      return res
        .status(400)
        .json(
          createErrorPayload(
            'INVALID_TRACK_ITEM',
            'Each track must have a valid string "id".'
          )
        );
    }
  }

  const jobs = downloadQueue.enqueue(tracks);
  return res.status(202).json({ queued: jobs });
});

app.get('/api/downloads/events', (req, res) => {
  downloadQueue.addSseClient(res);
});

app.get('/api/downloads/file/:jobId', (req, res) => {
  const streamed = downloadQueue.streamFileToResponse(req.params.jobId, res);
  if (!streamed) {
    return res
      .status(404)
      .json(
        createErrorPayload(
          'FILE_NOT_FOUND',
          'Download file not found or already retrieved.'
        )
      );
  }
});

app.use((req, res) => {
  res
    .status(404)
    .json(createErrorPayload('NOT_FOUND', `Route ${req.method} ${req.path} not found.`));
});

app.use((err, _req, res, _next) => {
  const status = Number.isInteger(err?.status) ? err.status : 500;
  const code = err?.code || 'INTERNAL_ERROR';
  const message = err?.message || 'An unexpected server error occurred.';
  res.status(status).json(createErrorPayload(code, message));
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Musirak backend listening on http://localhost:${PORT}`);
});
