# SONORA — Technical Architecture

## 1. Architectural Overview

SONORA is a native desktop music streaming and local audiophile library application built on **Tauri 2**, combining a high-performance **Rust** native core with a reactive **React 19 + TypeScript (strict)** user interface rendered via Vite.

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                           SONORA DESKTOP SHELL                             │
│                        (Tauri 2 Native WebView)                            │
├────────────────────────────────────────────────────────────────────────────┤
│  FRONTEND (React + TypeScript + Tailwind CSS + Framer Motion + Zustand)    │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌───────────────────┐  │
│  │ Design System│ │ 27 App Pages │ │ State Stores │ │ Typed IPC Bridge  │  │
│  │ Tokens & UI  │ │ Virtual Lists│ │ (UI/Player)  │ │ services/tauri.ts │  │
│  └──────────────┘ └──────────────┘ └──────────────┘ └─────────┬─────────┘  │
├───────────────────────────────────────────────────────────────┼────────────┤
│                      Tauri 2 IPC (Commands + Events)          │            │
│               Strict Capability Sandbox & Input Validation    ▼            │
├────────────────────────────────────────────────────────────────────────────┤
│  RUST NATIVE BACKEND (src-tauri/src)                                       │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ commands/       Validated #[tauri::command] entrypoints              │  │
│  ├───────────────┬──────────────────┬──────────────────┬────────────────┤  │
│  │ audio/        │ database/        │ services/        │ providers/     │  │
│  │ - Symphonia   │ - SQLite (SQLx)  │ - Folder Scanner │ - Provider     │  │
│  │ - CPAL Output │ - Migrations     │ - Watchdog       │   Trait        │  │
│  │ - 10-Band EQ  │ - FTS5 Search    │ - Recommender    │ - Local Files  │  │
│  │ - Crossfade   │ - Transactions   │ - Downloads      │ - RSS Podcasts │  │
│  │ - Gapless     │ - Indexes        │ - Auth & Sync    │ - Radio / Open │  │
│  │ - ReplayGain  │                  │ - Lyrics (LRCLIB)│ - Licensed API │  │
│  ├───────────────┴──────────────────┴──────────────────┴────────────────┤  │
│  │ security/ (Path validation, Argon2id, Token vault, CSP enforcement)  │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────┘
```

## 2. Frontend / Backend Separation

### Frontend Responsibilities (`src/`)
- **Presentation & Interaction**: Layout shell (resizable sidebars, bottom player, mini-player, full-screen view), animations (Framer Motion), virtualized lists for 50,000+ track libraries, drag-and-drop queue/playlist reordering, context menus, and keyboard shortcut routing.
- **State Orchestration**: Lightweight Zustand stores synchronized with backend truth via Tauri events (`playback://state`, `playback://position`, `library://scan-progress`, `downloads://progress`). The frontend never mutates SQLite directly and never holds audio file handles.
- **Typed IPC Layer (`src/services/tauriClient.ts`)**: All calls to Rust go through strictly typed wrappers returning discriminated results (`SonoraResult<T>`), with graceful fallback inspection when running Vite in standalone browser preview mode.

### Backend Responsibilities (`src-tauri/src/`)
- **Single-Engine Audio Pipeline (`audio/`)**: Owns the sole `AudioEngine` actor running on a dedicated real-time-safe thread paired with Tokio async decoding workers. Decodes MP3, FLAC, WAV, OGG/Vorbis, AAC/M4A via **Symphonia**, processes DSP (10-band biquad EQ, bass/treble shelf, stereo balance, mono downmix, ReplayGain normalization, crossfade mixer, playback speed resampling), and outputs via **CPAL** to the selected OS audio device.
- **Persistent Storage (`database/`)**: Owns the SQLite connection pool (`WAL` mode, foreign keys enforced, `FTS5` full-text search indexes) and versioned migrations in `migrations/`.
- **Background Workers (`services/`)**: Async Tokio tasks for local folder watching (`notify`), audio metadata & embedded cover extraction (`lofty`), download manager with pause/resume/cancel, recommendation scoring engine, and optional cloud sync.
- **Provider Abstraction (`providers/`)**: Unified `MusicProvider` trait decoupling local files, podcast RSS feeds, open internet radio directories, authorized lyrics services, and optional licensed streaming adapters.
- **Security Boundary (`security/`)**: Canonical path validation (preventing path traversal), strict Tauri 2 capabilities (`capabilities/default.json`), CSP headers, input sanitization, Argon2id password hashing, and OS keychain/encrypted token storage.

## 3. Concurrency & Reliability Guarantees
1. **Single Audio Engine Invariant**: Managed as `Arc<AudioEngine>` in Tauri app state. Starting a track always transitions the single engine state machine—preventing overlapping audio streams except intentional crossfade overlap between outgoing and incoming buffers.
2. **Non-Blocking UI**: All disk I/O, metadata parsing, SQLite queries, and network calls run off the main thread in Tokio worker tasks.
3. **Structured Error Handling**: Unified `SonoraError` enum serialized as `{ code, message, details }` across IPC so the UI renders actionable error banners and toasts rather than silent failures.
4. **Honest Provider States**: Any feature requiring external credentials, licenses, or a sync server exposes a real adapter interface and an honest availability/configuration status rather than fabricated data.
