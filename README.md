# P2P WebShare

> Direct browser-to-browser file transfer — no servers, no uploads, no middlemen.

Drop a file, share a link, and the file travels directly from your browser to the recipient's over an encrypted WebRTC data channel. The server facilitates the initial handshake only — it never sees your file.

---

## Live Demo

> _To be added after deployment_

---

## How It Works

```
Sender's Browser ──── WebRTC DataChannel ──── Receiver's Browser
        │                                              │
        └──────────── Signaling Server ────────────────┘
                (handshake only, no file data)
```

1. Sender drops a file → a unique Room ID and share link are generated
2. Sender's browser computes a SHA-256 hash of the file
3. Receiver opens the link → both browsers connect to the signaling server
4. The signaling server relays SDP offer/answer and ICE candidates so both peers find each other
5. A direct `RTCDataChannel` opens — the server is no longer involved
6. The file is split into 16 KB chunks and streamed over the data channel with buffer-overflow protection
7. Receiver reassembles the chunks, recomputes SHA-256, and triggers an automatic download if hashes match

---

## Features

- Drag-and-drop file zone with click-to-browse fallback
- Unique Room ID generation and copyable share URL
- QR code display for easy mobile sharing
- Full ICE candidate buffering to handle race conditions
- 16 KB chunked transfer with send-buffer overflow protection
- SHA-256 integrity verification — computed pre-transfer, verified post-reassembly
- Verification result sent back to sender over the data channel
- Real-time progress bar, transfer speed (MB/s), and ETA
- Auto-download triggered on successful verification
- Graceful disconnect handling — no crashes or freezes
- Re-share button so the receiver can rejoin with the same link
- `room-not-found` event: receiver gets a clear "link has expired" message instead of hanging
- Metadata timeout: if the data channel opens but no file arrives within 12 s, the UI reports it cleanly
- Tab-visibility warning if either peer backgrounds the tab during transfer

---

## Tech Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | React + TypeScript (Vite) | Component-based async state management; type-safe WebRTC objects |
| Styling | Tailwind CSS | Utility-first, no runtime cost |
| P2P | Raw WebRTC API | Full control, no abstraction hiding internals |
| File Hashing | Web Crypto API (native) | Built into all modern browsers, async, no library needed |
| Signaling Backend | Node.js + Socket.io | Minimal WebSocket room management in very few lines |
| File Reading | `File.slice()` + `ArrayBuffer` | Efficient binary chunking without loading the whole file into memory |
| Frontend Hosting | Vercel (planned) | Zero-config HTTPS, required for WebRTC in production |
| Backend Hosting | Render (planned) | Free tier with persistent WebSocket support |

---

## Project Structure

```
/
├── frontend/
│   └── src/
│       ├── pages/
│       │   ├── Home.tsx                   # Sender view — drop zone, link generation, re-share
│       │   └── Room.tsx                   # Receiver view — progress, download, error states
│       ├── hooks/
│       │   ├── useWebRTC.ts               # Full WebRTC lifecycle: handshake, chunking, verification
│       │   └── useSignaling.ts            # Socket.io connection and signaling message relay
│       ├── components/
│       │   ├── DropZone.tsx               # Drag-and-drop + click-to-browse file input
│       │   ├── TransferProgressPanel.tsx  # Progress bar, speed, ETA, verification banner
│       │   └── QRCode.tsx                 # Canvas-based QR code for the share link
│       └── utils/
│           ├── crypto.ts                  # SHA-256 via Web Crypto API
│           └── fileChunker.ts             # File.slice() chunking logic
└── backend/
    ├── server.js                          # Express + Socket.io signaling server
    └── roomManager.js                     # Room creation, peer joining, rejoin, cleanup
```

---

## Local Setup

### Prerequisites

- Node.js 18+
- npm 9+

### 1. Clone the repository

```bash
git clone https://github.com/your-username/p2p-webshare.git
cd p2p-webshare
```

### 2. Start the signaling server

```bash
cd backend
npm install
node server.js
# Running on http://localhost:3001
```

### 3. Start the frontend

```bash
cd frontend
npm install
npm run dev
# Running on http://localhost:5173
```

### 4. Test a transfer

1. Open `http://localhost:5173` in Tab 1 (sender)
2. Drop any file onto the drop zone
3. Click **Generate Share Link** and copy the link
4. Open the link in Tab 2 (receiver)
5. Watch the transfer complete and the file download automatically

> **Note:** Both tabs must be open simultaneously — this is P2P, there is no server-side storage.

---

## Signaling Message Protocol

All WebRTC negotiation travels through a single `signal` Socket.io event.

| Message | Direction | Payload |
|---|---|---|
| `offer` | Sender → Receiver | SDP offer object |
| `answer` | Receiver → Sender | SDP answer object |
| `ice-candidate` | Either → Either | ICE candidate object |
| `peer-joined` | Server → Sender | `{ roomId }` |
| `peer-disconnected` | Server → Remaining peer | _(empty)_ |
| `room-not-found` | Server → Receiver | `{ roomId }` |

## Data Channel Message Protocol

All file data travels over the `RTCDataChannel` directly between browsers.

| Message | Type | Content |
|---|---|---|
| `metadata` | JSON string | `{ type, fileName, fileSize, totalChunks, sha256 }` |
| chunk | `ArrayBuffer` | Raw binary chunk bytes |
| `done` | JSON string | `{ type: 'done' }` |
| `verified` | JSON string | `{ type: 'verified', success: boolean }` |

---

## Planned Features

- **Zero-Knowledge Encryption** — AES-GCM chunk encryption with the key embedded in the URL hash fragment, never sent to the server
- **Large File Support (>500 MB)** — Origin Private File System (OPFS) to write chunks directly to disk instead of RAM
- **Connection Resume** — track the last verified chunk index so a dropped transfer can resume from where it left off
- **Multi-Peer Mesh** — split the file across multiple senders to increase total download speed for the receiver

---
