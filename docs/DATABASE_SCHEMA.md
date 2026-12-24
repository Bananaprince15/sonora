# SONORA — Database Schema Design

SONORA uses **SQLite 3** in `WAL` (Write-Ahead Logging) journal mode with `PRAGMA foreign_keys = ON`, managed via versioned SQL migrations in [`migrations/0001_initial_schema.sql`](file:///home/antigravity/sonora/migrations/0001_initial_schema.sql).

## Core Entity Relationship Overview

```text
users ──┬──< playlists ──< playlist_tracks >── tracks >── albums >── artists
        ├──< playlist_folders                    │  ├──< track_genres >── genres
        ├──< liked_songs >───────────────────────┤  ├──< local_files
        ├──< followed_artists >── artists        │  ├──< lyrics_metadata
        ├──< saved_albums >── albums             │  ├──< downloads
        ├──< playback_history >──────────────────┤  └──< queue_items
        ├──< listening_stats >───────────────────┤
        ├──< recommendations                     │
        ├──< podcast_subscriptions ──< podcast_episodes
        ├──< audiobooks ──< audiobook_chapters & bookmarks
        ├──< equalizer_presets
        ├──< user_settings
        ├──< search_history
        └──< user_follows / sessions
```

## Table Inventory (28 Tables + FTS5 Virtual Tables)

| Domain | Tables | Purpose |
|---|---|---|
| **Identity & Social** | `users`, `user_sessions`, `user_follows`, `listening_activity` | Guest & registered accounts (Argon2id hashes), session tokens, social graph, friend activity. |
| **Core Catalog** | `artists`, `albums`, `tracks`, `genres`, `track_genres`, `artist_relations` | Unified metadata across local files and external providers (`provider_id`, `external_id`). |
| **Library & Playlists** | `playlist_folders`, `playlists`, `playlist_tracks`, `smart_playlist_rules`, `liked_songs`, `saved_albums`, `followed_artists` | User curation, nested folders, manual drag-and-drop ordering (`position`), and rule-based smart playlists. |
| **Playback & History** | `playback_state`, `queue_items`, `playback_history`, `listening_stats` | Persistent playback position/resume across restarts, ordered queue, play/skip telemetry. |
| **Local Library** | `local_folders`, `local_files` | Watched directories, file hashes (duplicate detection), missing-file flags, extracted tag metadata. |
| **Audio & Lyrics** | `lyrics_metadata`, `equalizer_presets`, `user_settings` | Synced LRC/plain lyrics cache, built-in & custom 10-band EQ profiles, typed app preferences. |
| **Offline & Discovery** | `downloads`, `recommendations`, `recommendation_exclusions`, `search_history` | Download queue/status/byte tracking, generated mixes/scores, excluded artists/tracks, search history. |
| **Spoken Word** | `podcast_subscriptions`, `podcast_episodes`, `audiobooks`, `audiobook_chapters`, `bookmarks` | Separate spoken-word persistence with resume positions and chapter bookmarks. |
| **Full-Text Search** | `tracks_fts`, `artists_fts`, `albums_fts` | SQLite FTS5 trigram/unicode61 indexes for instant prefix + typo-tolerant search across 50k+ items. |

## Indexing & Performance Strategy
- Composite indexes on `(user_id, played_at DESC)` for instant Recently Played queries.
- Unique constraints on `(provider_id, external_id)` and `local_files(file_path)` to guarantee idempotent rescans.
- Partial / covering indexes on `tracks(album_id, disc_number, track_number)` and `playlist_tracks(playlist_id, position)`.
- Batched transactions for folder scans (committing chunks of 250 tracks per transaction) so large library scans never lock the UI.
