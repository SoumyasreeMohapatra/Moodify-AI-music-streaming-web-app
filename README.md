# 🎧 Moodify (Musicfy)

**An AI-powered, full-stack music streaming PWA** with a mood-based "Vibe DJ", real-time collaborative Jam Rooms, a built-in studio equalizer, synced lyrics and offline playback.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-blue?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?logo=mongodb&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-FFCA28?logo=firebase&logoColor=black)
![Gemini](https://img.shields.io/badge/Gemini_API-8E75B2?logo=googlegemini&logoColor=white)

<!-- screenshot or demo GIF here: ![Moodify screenshot](docs/screenshot.png) -->
<img width="1183" height="850" alt="Screenshot (408)" src="https://github.com/user-attachments/assets/e7ac69ea-21e8-421a-bb1f-afd56008dfe9" />
<img width="1199" height="848" alt="Screenshot (409)" src="https://github.com/user-attachments/assets/25ceb49d-3e01-46d2-9e31-6918381d4cc5" />
<img width="1189" height="838" alt="Screenshot (410)" src="https://github.com/user-attachments/assets/4d29c9bc-1153-48a0-afd1-77b93e4fa029" />
<img width="1176" height="840" alt="Screenshot (411)" src="https://github.com/user-attachments/assets/6b4f8b86-8320-4c84-9215-90147388b0ad" />
<img width="1201" height="861" alt="Screenshot (412)" src="https://github.com/user-attachments/assets/4cf66ff9-ac7d-4579-aeb7-174c7c76ecda" />
<img width="1191" height="847" alt="Screenshot (413)" src="https://github.com/user-attachments/assets/fff2bddf-e9d3-4b24-a66b-267ef913d7c8" />
<img width="1208" height="855" alt="Screenshot (414)" src="https://github.com/user-attachments/assets/f20a9791-4ad1-4c39-845f-3d57e103c6ba" />








---

## ✨ Features

- **🎵 Multi-source streaming:** unified search, home discovery, artist pages and radio, aggregating iTunes, Audius, YouTube and a CSV catalog behind one REST API.
- **🤖 Vibe DJ (Gemini):** describe a mood in text or upload an image and get a curated queue with per-track liner notes, an energy score and a recommended EQ preset.
- **👥 Jam Rooms:** real-time listening sessions over WebSockets with shareable room codes, a shared upvotable queue, live chat, reactions, presence and host/guest permissions.
- **🎚️ Studio equalizer:** 5-band Web Audio API EQ (Sub-Bass to Brilliance), dynamic compressor, analyser, six presets plus custom saved presets.
- **⏱️ Playback tools:** crossfade, repeat modes, sleep timer and synced lyrics (LRCLIB).
- **📚 Library:** playlists, liked songs, listening history and shareable links.
- **🔐 Dual auth:** Google sign-in (Firebase) with real-time Firestore sync, or email/password through the MongoDB backend.
- **📴 Offline-first PWA:** installable, with service worker caching and IndexedDB offline tracks.

---

## 🧱 Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, Motion, Lucide |
| Backend | Node.js, Express, `ws` (WebSockets), `tsx` |
| Database | MongoDB (Mongoose) with local JSON fallback, Firebase Firestore |
| Auth | Firebase Auth (Google), scrypt + HMAC-signed bearer tokens |
| AI | Google Gemini (`@google/genai`) |
| Audio | Web Audio API (biquad filters, compressor, analyser) |
| PWA | `vite-plugin-pwa`, Workbox, IndexedDB |

---

## 🚀 Getting Started

### Prerequisites

- Node.js 20+ (or Bun)
- A [Gemini API key](https://aistudio.google.com/apikey)
- *(Optional)* YouTube Data API v3 key, MongoDB URI, Firebase project

### Installation

```bash
git clone https://github.com/<your-username>/moodify.git
cd moodify
npm install        # or: bun install
cp .env.example .env
```

### Environment variables

Edit `.env`:

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Powers the Vibe DJ feature |
| `YOUTUBE_API_KEY` | No | Enables full-track search and resolution via YouTube |
| `MONGODB_URI` | No | MongoDB connection string. If empty, the app falls back to a local JSON store |
| `AUTH_SECRET` | Recommended | Secret used to sign auth tokens for email/password login |
| `APP_URL` | No | Public URL of the deployed app (used for share links) |
| `PORT` | No | Server port (default `3000`) |

### Firebase (for Google sign-in and cloud sync)

1. Create a Firebase project and enable **Google Auth** and **Firestore**.
2. Replace the values in `firebase-applet-config.json` with your own project's web config.
3. Deploy the security rules from `firestore.rules`.

### Run

```bash
npm run dev        # development server (Express + Vite) on http://localhost:3000
npm run build      # production build
npm start          # run in production mode
npm run lint       # type-check with tsc
```

---

## 📁 Project Structure

```
├── server.ts              # Express app: music, lyrics, radio, audio proxy, share APIs
├── jamServer.ts           # WebSocket server for Jam Rooms (/ws/jam)
├── server/
│   ├── db/                # MongoDB connection + JSON fallback
│   ├── models/            # Mongoose models
│   ├── routes/            # artistsApi, mernApi (auth/library), vibeDjApi (Gemini)
│   └── services/          # iTunes catalog service
├── src/
│   ├── App.tsx
│   ├── components/        # PlayerBar, JamRoomView, AudioStudioDrawer, LyricsPanel, ...
│   ├── hooks/             # useAudioEngine, useJamRoom, useCloudSync, useMernSync, ...
│   ├── data/              # Seed library, EQ presets
│   └── utils/             # IndexedDB offline storage
├── firestore.rules        # Firestore security rules
└── security_spec.md       # Threat model and adversarial test payloads
```

---

## 🔌 API Overview

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Health check |
| GET | `/api/music/search` | Search tracks |
| GET | `/api/music/home` | Home feed |
| GET | `/api/music/radio` | Radio / similar tracks |
| GET | `/api/music/lyrics` | Synced lyrics (LRCLIB) |
| GET | `/api/music/artists` | Artist catalog and tracks |
| POST | `/api/ai/vibe-dj` | Generate a mood-based queue (Gemini) |
| POST | `/api/mern/auth/register` · `/login` | Email/password auth |
| GET/PUT/POST/DELETE | `/api/mern/...` | Playlists, liked songs, history, preferences |
| POST/GET | `/api/shares` | Create and open shared links |
| WS | `/ws/jam` | Real-time Jam Room channel |

---

## 🔒 Security

- Firestore rules enforce strict per-user ownership, immutable timestamps, field whitelisting and size limits.
- Passwords are hashed with scrypt; sessions use HMAC-SHA256 signed tokens.
- The threat model and 12 adversarial payloads are documented in [`security_spec.md`](./security_spec.md).

---

## 🗺️ Roadmap

- [ ] Unit and integration tests
- [ ] Docker setup
- [ ] Social features (follow friends, public profiles)
- [ ] Mobile-optimized gestures

---

## ⚠️ Disclaimer

This project is for educational and portfolio purposes. Streamed audio comes from third-party sources; respect their terms of service and applicable copyright laws.

## 📄 License

Released under the [MIT License](./LICENSE). *(Add a `LICENSE` file before publishing.)*

## 👤 Author

**Soumyasree Mohapatra**
B.Tech CSE, ITER, Siksha 'O' Anusandhan University
[GitHub](https://github.com/<your-username>) · [LinkedIn](https://linkedin.com/in/<your-handle>)
