# Musirak

A web app for searching YouTube and downloading videos or playlists as audio/video files. React frontend, Node.js backend.

## Features

- Search YouTube by keyword or paste a link
- Confirm a video before downloading (title, thumbnail, duration)
- Playlist support
- Server-side download queue
- Error handling with clear error messages in the UI

## Tech stack

| Part | Stack |
|------|-------|
| Client | React, TypeScript, Vite |
| Server | Node.js, Express, [youtubei.js](https://github.com/LuanRT/YouTube.js) |


## Project structure

```
musirak/
├── client/      # React + Vite frontend
├── server/      # Express API and download queue

```

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org/) 18 or newer
- npm

### 1. Clone

```
git clone https://github.com/keneab/musirak.git
cd musirak
```

### 2. Start the server

```
cd server
npm install
node src/index.js
```

### 3. Start the client

In a second terminal:

```
cd client
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173).


## Disclaimer

This project is for personal and educational use. Downloading content from YouTube may violate its Terms of Service, and you are responsible for respecting copyright law. Only download content you have the right to.

## Author

[keneab](https://github.com/keneab)
