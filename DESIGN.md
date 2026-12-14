
# UI & Visual Design Specification
## 1. Visual Theme & Color Palette
- **Mode:** Light mode only.
- **Primary Canvas Background:** Light grey (`#F2F3F5`).
- **Card & Surface Fill (Search Pill, Result Rows, Modals):** Pure white (`#FFFFFF`) with subtle 1px borders (`#E2E4E8`).
- **Text Hierarchy:**
  - Primary text (song/playlist titles): `#18191B`
  - Secondary/muted text (file size, track count, `(playlist)` tag): `#6E737D`
- **Accent Color (Conservative Light-Blueish):**
  - Soft light-blue accent (`#5B9BD5`) used strictly for small visual cues: focused search pill border, inline submit arrow button, selected radio circles in the playlist popup, and primary `Download` action buttons. Never use large blue surfaces or heavy gradients.
- **UI Constraints:**
  - Single-outline inputs only (never double-outlined boxes).
  - Zero non-functional placeholder widgets, navigation bars, or sidebars.
  - Zero quality/bitrate/format selection controls.

## 2. Screen States & Layout Transitions

### State A: Initial Centered Landing State (and Empty Input Reset)
- **Layout:** Full-viewport (`100vh`) centered container; nothing visible except a single pill-shaped search box (`max-width: 600px`, `height: 52px`, `border-radius: 999px`) with placeholder `"Search..."`.
- **Typing Cue:** Typing 1+ characters reveals a compact circular submit arrow button (`36px x 36px`, `#5B9BD5` fill, white arrow icon) inside the right end of the pill.
- **Reset Rule:** Whenever the user clears the input back to an empty string (`""`), any open results collapse and the search pill animates smoothly back to this centered position.

### State B: Active Search Results State
- **Top Search Bar:** Pinned at the top (`padding-top: 32px`, `max-width: 600px`, centered horizontally).
- **Unified Results List:** Drops down directly beneath the pill (`margin-top: 20px`) as a vertical stack (`gap: 10px`) mixing songs and playlists:
  - **Song Row:**
    - Left: Cover art thumbnail (`48px x 48px`, `border-radius: 8px`).
    - Middle: Song title (1-line ellipsis, `14px`, medium-semibold) + exact `.m4a` size (`12px`, muted `#6E737D`) directly beneath.
    - Right: Circular download icon button (`36px x 36px`). Clicking triggers immediate download (and allows repeat downloads if clicked again).
  - **Playlist Row:**
    - Left: Stacked/overlayed multi-layer cover art (`48px x 48px` footprint with 2–3 layered thumbnail cards offset subtly to indicate a playlist).
    - Middle: Playlist title + muted `(playlist)` label (`14px`), with track count (`12px`, muted) beneath.
    - Right: Circular download icon button (`36px x 36px`). Clicking opens State D.
- **Pagination Control:** A subtle `"See more"` button centered below the list that appends the next 10 results underneath without replacing existing items.

### State C: Direct Video Link Confirmation Card
- **Trigger:** User submits a direct YouTube video URL in the search pill.
- **Layout:** Appears directly beneath the top search pill, displaying the video's cover art, full title, exact `.m4a` file size, and two buttons: `"Cancel"` and `"Download"` (`#5B9BD5`).

### State D: Playlist Selection Popup (Modal)
- **Backdrop:** Covers the search bar and results list with a frosted blur (`backdrop-filter: blur(10px)`, `background: rgba(242, 243, 245, 0.65)`). Clicking anywhere on the blurred background closes the popup and returns to the previous view.
- **Modal Card:** Centered floating card (`max-width: 480px`, `max-height: 80vh`, `border-radius: 18px`, `#FFFFFF` fill).
- **Header:** Playlist title at the top (`16px`, semibold) with selected track count subtitle.
- **Track List:** Scrollable rows; each row shows cover art (`40px x 40px`), song title + small muted exact size beneath (filling in live as sizes resolve), and a circular selection toggle (`20px x 20px`) on the right. All tracks start selected (`#5B9BD5` fill + white checkmark).
- **Pinned Footer:** Separated by a thin divider (`#E2E4E8`), containing a `"Select all"` / `"Deselect all"` toggle row above a full-width pill `"Download"` button (`#5B9BD5` fill). Clicking `"Download"` queues the selected songs and immediately closes the modal.

### State E: Popup Error Message
- **Trigger:** Any failed search, invalid/unavailable direct link, playlist fetch error, or `yt-dlp` download failure.
- **Layout:** Clean centered error popup over a subtle blurred backdrop showing the clear error reason and a single `"Dismiss"` / `"OK"` button.