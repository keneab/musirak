import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sanitizeFilename } from './utils.js';

const TEMP_ROOT = path.join(os.tmpdir(), 'musidlp');
const READY_TTL_MS = 15 * 60 * 1000;
const HEARTBEAT_MS = 25 * 1000;
const YTDLP_BIN = process.env.YTDLP_PATH || 'yt-dlp';

class DownloadQueueManager {
  constructor() {
    this.queue = [];
    this.isProcessing = false;
    this.sseClients = new Set();
    this.readyFiles = new Map();
    this._initTempRoot();
  }

  async _initTempRoot() {
    try {
      await fsp.rm(TEMP_ROOT, { recursive: true, force: true });
      await fsp.mkdir(TEMP_ROOT, { recursive: true });
    } catch {
      // Best-effort cleanup on startup
    }
  }

  /**
   * Register an SSE response stream for download ready/error events.
   */
  addSseClient(res) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': ping\n\n');
      }
    }, HEARTBEAT_MS);

    const client = { res, heartbeat };
    this.sseClients.add(client);

    res.on('close', () => {
      clearInterval(heartbeat);
      this.sseClients.delete(client);
    });
  }

  _broadcast(payload) {
    const frame = `data: ${JSON.stringify(payload)}\n\n`;
    for (const client of this.sseClients) {
      if (!client.res.writableEnded) {
        client.res.write(frame);
      }
    }
  }

  /**
   * Append tracks to the FIFO sequential queue (concurrency = 1).
   * Never deduplicates repeat downloads.
   */
  enqueue(tracks) {
    const jobs = tracks.map((track) => ({
      jobId: crypto.randomUUID(),
      id: String(track.id).trim(),
      title: String(track.title || track.id).trim(),
    }));

    this.queue.push(...jobs);
    this._processNext();

    return jobs;
  }

  async _processNext() {
    if (this.isProcessing) return;
    const job = this.queue.shift();
    if (!job) return;

    this.isProcessing = true;
    const jobTempDir = path.join(TEMP_ROOT, job.jobId);

    try {
      await fsp.mkdir(jobTempDir, { recursive: true });
      const safeTitle = sanitizeFilename(job.title);
      const outputTemplate = path.join(jobTempDir, `${safeTitle}.%(ext)s`);

      await this._runYtDlp(job.id, outputTemplate);

      const files = await fsp.readdir(jobTempDir);
      const audioFile =
        files.find((f) => f.toLowerCase().endsWith('.m4a')) ||
        files.find(
          (f) =>
            !f.endsWith('.part') &&
            !f.endsWith('.ytdl') &&
            !f.endsWith('.jpg') &&
            !f.endsWith('.webp') &&
            !f.endsWith('.png')
        );

      if (!audioFile) {
        throw new Error('yt-dlp finished without producing an audio file');
      }

      const filePath = path.join(jobTempDir, audioFile);
      const downloadFilename = `${safeTitle}.m4a`;

      const cleanupTimer = setTimeout(() => {
        this.cleanupReadyFile(job.jobId);
      }, READY_TTL_MS);

      this.readyFiles.set(job.jobId, {
        jobId: job.jobId,
        title: job.title,
        filePath,
        filename: downloadFilename,
        jobTempDir,
        cleanupTimer,
      });

      this._broadcast({
        status: 'ready',
        jobId: job.jobId,
        title: job.title,
      });
    } catch (err) {
      await fsp.rm(jobTempDir, { recursive: true, force: true }).catch(() => {});
      this._broadcast({
        status: 'error',
        jobId: job.jobId,
        title: job.title,
        message: err?.message || 'Download failed',
      });
    } finally {
      this.isProcessing = false;
      if (this.queue.length > 0) {
        setImmediate(() => this._processNext());
      }
    }
  }

  _runYtDlp(videoId, outputTemplate) {
    return new Promise((resolve, reject) => {
      const url = `https://www.youtube.com/watch?v=${videoId}`;
      const args = [
        '-f',
        'bestaudio[ext=m4a]/bestaudio',
        '--embed-thumbnail',
        '--add-metadata',
        '--no-playlist',
        '-o',
        outputTemplate,
        url,
      ];

      const proc = spawn(YTDLP_BIN, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stderr = '';
      proc.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
        if (stderr.length > 4000) {
          stderr = stderr.slice(-4000);
        }
      });

      proc.on('error', (err) => {
        if (err.code === 'ENOENT') {
          reject(
            new Error(
              `yt-dlp executable not found ("${YTDLP_BIN}"). Ensure yt-dlp is installed and on PATH.`
            )
          );
          return;
        }
        reject(err);
      });

      proc.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          const msg =
            stderr
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean)
              .slice(-3)
              .join(' | ') || `yt-dlp exited with code ${code}`;
          reject(new Error(msg));
        }
      });
    });
  }

  getReadyFile(jobId) {
    return this.readyFiles.get(jobId) || null;
  }

  async cleanupReadyFile(jobId) {
    const entry = this.readyFiles.get(jobId);
    if (!entry) return;
    clearTimeout(entry.cleanupTimer);
    this.readyFiles.delete(jobId);
    await fsp.rm(entry.jobTempDir, { recursive: true, force: true }).catch(() => {});
  }

  streamFileToResponse(jobId, res) {
    const entry = this.readyFiles.get(jobId);
    if (!entry || !fs.existsSync(entry.filePath)) {
      return false;
    }

    const asciiFallback = entry.filename.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, "'");
    const encodedName = encodeURIComponent(entry.filename);

    res.setHeader('Content-Type', 'audio/mp4');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`
    );

    const stream = fs.createReadStream(entry.filePath);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      this.cleanupReadyFile(jobId);
    };

    stream.on('error', () => {
      cleanup();
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.end();
      }
    });

    res.on('finish', cleanup);
    res.on('close', cleanup);

    stream.pipe(res);
    return true;
  }
}

export const downloadQueue = new DownloadQueueManager();
