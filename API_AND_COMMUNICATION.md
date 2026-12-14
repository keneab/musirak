# Backend API & Client-Server Communication Specification

## 1. Base Configuration
- **Local Backend URL:** `http://localhost:3001`
- **Protocols:** REST JSON (`application/json`), Server-Sent Events (`text/event-stream`) for progressive playlist track sizes and download completion triggers, and binary `audio/mp4` streaming for standard Chrome file downloads.

---

## 2. Endpoints & Data Contracts

### A. Unified Search (10 Filtered Items + Append Pagination)
- **Endpoint:** `GET /api/search?q=<query>&page=<number>`
- **Backend Logic:**
  1. Searches YouTube via `youtubei.js`.
  2. **Strict Filter:** Includes only standard videos (`type === 'Video'`, excluding `/shorts/`, `is_live` streams, and channels) and playlists (`type === 'Playlist'`).
  3. Returns **10 items** per page so the frontend can append subsequent pages underneath on `"See more"`.
  4. Resolves exact `.m4a` (`itag 140` / best m4a audio) `contentLength` in bytes for all video entries in the 10-item batch in parallel before responding.
- **Response (`200 OK`):**
  ```json
  {
    "items": [
      {
        "type": "song",
        "id": "dQw4w9WgXcQ",
        "title": "Song Title",
        "thumbnail": "[https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg](https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg)",
        "sizeBytes": 3565158,
        "sizeFormatted": "3.4 MB"
      },
      {
        "type": "playlist",
        "id": "PLxxxxxxxxxxxx",
        "title": "Playlist Title",
        "thumbnails": ["url1", "url2", "url3"],
        "trackCount": 18
      }
    ],
    "hasMore": true
  }