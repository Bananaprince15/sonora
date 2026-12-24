# SONORA — Native Desktop Music Streaming & Audiophile Library Application

**SONORA** is a complete, production-structured desktop music application built with **Tauri 2**, **Rust**, **React 19**, **TypeScript (strict)**, **Vite**, **SQLite 3 (WAL + FTS5)**, **Symphonia**, **CPAL**, **Lofty**, **Notify**, **Argon2id**, and **Framer Motion**.

## Architecture & Documentation
- [Technical Architecture](docs/ARCHITECTURE.md)
- [Database Schema (28 Relational Tables + 3 FTS5 Indexes)](docs/DATABASE_SCHEMA.md)
- [External Services & Provider Licensing](docs/EXTERNAL_SERVICES.md)
- [10-Phase Implementation Roadmap](docs/ROADMAP.md)
- [Initial SQLite Migration](migrations/0001_initial_schema.sql)

## Implemented Subsystems (Phases 1–10)
1. **Foundation & Design System**: Dark Obsidian + Warm Signal Amber default theme + Light Mode, 12 accessible UI primitives, strict Tauri 2 CSP & capabilities, path traversal and media extension security guards.
2. **Desktop Shell & All 27 Pages**: Resizable/collapsible Left Sidebar, Center Workspace, resizable/hideable Right Context Panel (`Now Playing` / `Lyrics` / `Queue`), Bottom Player bar, Mini-player & Full-screen player modes, and global keyboard shortcuts (`Space`, `Ctrl+K`, `Ctrl+E`, `Ctrl+N`, `Ctrl+Q`, `Ctrl+L`, `Ctrl+Arrows`, `F11`, `Escape`) that respect text input focus.
3. **Single-Instance Native Audio & DSP Engine**: Symphonia decoder (MP3, FLAC, WAV, OGG, M4A, ALAC, AIFF), CPAL output device enumeration & switching, real-time 10-band biquad EQ (14 built-in presets + custom profiles), bass/treble shelves, stereo balance, mono downmix, ReplayGain normalization, playback speed (`0.5x–2.0x`), fade-in/out, crossfade, and gapless preloading.
4. **SQLite 3 Persistence & Local Music Library**: Automatic WAL migrations, recursive folder scanner (`walkdir` + `lofty`), embedded cover art extraction, sidecar `.lrc` lyrics discovery, SHA-256 duplicate detection, missing-file verification, on-disk metadata tag editing, `notify` filesystem watcher, and playback state/queue persistence across restarts.
5. **Library, Playlists & Search**: Liked Songs, Saved Albums, Followed Artists, standard & rule-based Smart Playlists, drag-and-drop reordering, M3U import/export, virtualized track list for large libraries, and Damerau-Levenshtein typo-tolerant global search with history.
6. **Lyrics, Podcasts, Audiobooks & Downloads**: Synchronized LRC parser with click-to-seek and opt-in LRCLIB lookup, RSS 2.0 podcast subscriptions & episode progress, audiobook bookmarks & sleep timer, and resumable HTTP Range download manager for permitted sources.
7. **Recommendations & Accounts**: History-driven Daily Mixes, Discover, Frequently Played, Mood Mixes, and user exclusions; offline Guest Mode + local Argon2id user accounts, SHA-256 sessions, JSON library export, and optional self-hosted Sync Server configuration.
8. **Native Desktop Integration**: System Tray menu (`Show SONORA`, `Play / Pause`, `Quit`), remembered window dimensions/position, and OS audio/playlist file associations.

## Development & Verification Commands

```bash
# Install frontend dependencies
npm install

# Strict TypeScript check
npm run typecheck

# Frontend integration & component tests (Vitest + Testing Library)
npm test

# Production frontend bundle
npm run build

# Native Rust checks & unit/integration tests
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml

# Launch native Tauri 2 desktop app
npm run tauri dev
```
