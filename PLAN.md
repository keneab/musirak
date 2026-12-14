Project Plan Musirak Standalone Downloader (Web Prototype)

## 1. Objective & Hosting Architecture
Build a standalone local web application (React + TypeScript frontend + Node.js/Express backend) serving as a minimal, zero-config `yt-dlp` GUI. This prototype validates the exact user flow before porting into the Musirak Android app.

- **Web Prototype Hosting (Current Phase):** Hosted 100% locally on the developer's PC (`localhost:3001` for the Node.js backend and `localhost:5173` for the Vite React frontend). Do not deploy to cloud/datacenter servers (which YouTube rate-limits/blocks).
- **Final Android Integration (Future Phase):** When merged into Musirak, the local Node.js backend is replaced by `junkfood02/youtubedl-android` running 100% on-device via a Kotlin Native Module—no external cloud server required.

**Explicitly Out of Scope for This Phase:**
- Download Manager screen / active queue page (deferred to Phase 2).
- Quality, bitrate, or format selection menus (fixed automatically to best size-to-quality `.m4a`).
- Subfolder grouping by playlist name.

## 2. Tech Stack & Runtime Dependencies
- **Frontend:** React + TypeScript (Vite), `lucide-react` for minimal icons.
- **Backend:** Node.js + Express (`cors`), `youtubei.js` for InnerTube search and playlist track listing, and system `yt-dlp` + `ffmpeg` for audio extraction, metadata tagging, and cover art embedding.

## 3. Complete Functional & Behavioral Rules
1. **Search Bar State & Clearing Behavior:**
   - Starts vertically and horizontally centered on an empty screen.
   - Moves to the top on search submission and stays pinned at the top while viewing or editing queries.
   - If the search input is completely cleared/empty, the results list clears and the search bar smoothly returns back to the vertical center.
2. **Unified Search & Pagination:**
   - Returns the **top 10 most relevant results** per request.
   - Strictly filters out YouTube Shorts, channels, and livestreams—returning only normal videos/songs and playlists.
   - Displays exact `.m4a` file sizes fetched from YouTube beneath each song title.
   - Clicking **See more** at the bottom appends the next 10 results underneath the existing list so the user can keep scrolling continuously.
3. **Direct Link Paste Detection:**
   - Automatically detects when a YouTube URL is submitted instead of a search term.
   - **Direct Video Link:** Resolves the video's cover art, title, and exact `.m4a` download size, and displays a confirmation prompt before starting the download.
   - **Direct Playlist Link:** Immediately opens the Playlist Selection Popup for that playlist.
4. **Playlist Selection Popup:**
   - Displays the **playlist title at the top**.
   - **All songs start selected** by default.
   - Opens immediately with the tracklist and fills in each song's exact `.m4a` file size beneath its title live as it resolves from YouTube.
   - Bottom footer contains a **Select all / Deselect all** toggle and a **Download** button.
   - Clicking **Download** dispatches the selected tracks and closes the popup immediately back to the previous view.
   - Clicking the blurred background outside the popup closes it and returns to the previous view.
5. **Download Execution, Repeats & File Storage:**
   - **Repeat Clicks:** Clicking download on a song that was already downloaded downloads it again anyway (never disable or lock the button).
   - **Concurrency:** Downloads execute **1 by 1** sequentially in a backend FIFO queue so requests never get busy or throttled.
   - **Format & Metadata:** Saves as `.m4a` with embedded cover art (`--embed-thumbnail`) and metadata (`--add-metadata`).
   - **File Location:** Saves **flat** (no playlist subfolders). On this PC web test, triggers standard Chrome downloads into the user's Downloads folder (or per Chrome's download prompt setting). In the future Android app, saves flat into `Music/Musirak`.
6. **Error Handling:**
   - Any search, URL resolution, playlist fetch, or download failure displays a clear **popup error message** to the user while allowing remaining queued items to proceed cleanly.

## 4. Decoupled Architecture for Future Musirak Integration
- All backend calls from React must be isolated in `client/src/services/downloaderService.ts`.
- Later integration into Musirak only swaps `downloaderService.ts` from `localhost:3001` HTTP calls to the Kotlin `youtubedl-android` native module while keeping all UI components and state flows intact.
-
### B. Direct Video Link Resolution

- **Endpoint:** `GET /api/resolve-video?url=<encoded_url>`
    
- **Backend Logic:** Parses the video ID, fetches metadata and exact `.m4a` byte size from YouTube, and returns them for the confirmation card.
    
- **Response (`200 OK`):**
    
    JSON
    
    ```
    {
      "id": "dQw4w9WgXcQ",
      "title": "Video Title",
      "thumbnail": "[https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)",
      "sizeBytes": 4194304,
      "sizeFormatted": "4.0 MB"
    }
    ```
    

### C. Playlist Tracklist Fetch (Instant Open)

- **Endpoint:** `GET /api/playlist/:playlistId`
    
- **Backend Logic:** Returns the playlist title and full ordered track list immediately without waiting for per-track byte sizes.
    
- **Response (`200 OK`):**
    
    JSON
    
    ```
    {
      "id": "PLxxxxxxxxxxxx",
      "title": "Playlist Title",
      "tracks": [
        {
          "id": "videoId1",
          "title": "Track 1 Title",
          "thumbnail": "[https://i.ytimg.com/vi/videoId1/mqdefault.jpg](https://i.ytimg.com/vi/videoId1/mqdefault.jpg)",
          "sizeFormatted": null
        }
      ]
    }
    ```
    

### D. Progressive Playlist Track Size Stream (SSE)

- **Endpoint:** `GET /api/playlist/:playlistId/sizes` (`text/event-stream`)
    
- **Backend Logic:** Resolves exact `.m4a` sizes for each track in the playlist and emits an SSE `data:` frame per track as soon as it resolves so the open modal fills in sizes live. Automatically aborts remaining lookups if the client closes the connection (e.g., modal dismissed).
    
- **Event Payload:**
    
    JSON
    
    ```
    {
      "id": "videoId1",
      "sizeBytes": 3879731,
      "sizeFormatted": "3.7 MB"
    }
    ```
    

### E. Sequential Download Queue & Flat Chrome File Delivery

- **Endpoint:** `POST /api/downloads/enqueue`
    
- **Request Body:**
    
    JSON
    
    ```
    {
      "tracks": [
        { "id": "videoId1", "title": "Track 1 Title" }
      ]
    }
    ```
    
- **Queue & Execution Rules:**
    
    1. Every request appends a fresh job to an in-memory **FIFO sequential queue (`concurrency = 1`)**—never deduplicating or blocking repeat downloads of the same song, and never running two `yt-dlp` processes simultaneously.
        
    2. Executes `yt-dlp` with fixed optimal flags: `-f "bestaudio[ext=m4a]/bestaudio" --embed-thumbnail --add-metadata -o "<tempDir>/%(title)s.%(ext)s"`
        
    3. Output filenames are flat (`<sanitized_title>.m4a`) with no playlist subfolder paths.
        
- **Completion & Error Event Stream (`GET /api/downloads/events`, SSE):**
    
    - On job completion: Emits `{ "status": "ready", "jobId": "...", "title": "..." }`. The frontend immediately triggers a standard Chrome file download via `GET /api/downloads/file/:jobId` (`Content-Disposition: attachment; filename="<sanitized_title>.m4a"`), after which the server deletes the temp file.
        
    - On job failure: Emits `{ "status": "error", "jobId": "...", "title": "...", "message": "..." }`, prompting the frontend to show a popup error message while the queue continues to the next track.