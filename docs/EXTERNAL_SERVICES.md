# SONORA — External Services, Licensing & Provider Architecture

SONORA is designed to be **100% functional offline with local music** while exposing clean, standards-compliant adapters for authorized external content sources. No proprietary APIs, DRM bypasses, or unauthorized lyric scrapers are used.

## Provider Matrix

| Provider / Service | Role | Auth / Requirements | Availability Without External Keys |
|---|---|---|---|
| **Local Files Provider** (`local`) | Scans local audio folders (MP3, FLAC, WAV, OGG, M4A), extracts tags & artwork, watches changes. | None (native filesystem access via user-selected folders). | **Always available** (primary offline engine). |
| **Podcast RSS Provider** (`podcast_rss`) | Subscribes to standard RSS/Atom podcast feeds, parses episodes, streams/downloads permitted audio enclosures. | None for public RSS; optional Podcast Index API key for directory search. | **Available** via direct RSS URL & Apple iTunes Search public podcast lookup. |
| **Internet Radio Provider** (`radio_browser`) | Public community directory (Radio Browser API) for live internet radio streams. | None (public open API). | **Available** when online. |
| **Audiobooks Provider** (`audiobooks`) | Local audiobook folders (M4B/MP3 chapters) + public-domain LibriVox API catalog. | None for local M4B/MP3 and LibriVox public domain catalog. | **Available** locally & via LibriVox API. |
| **Lyrics Provider** (`lrclib` + Embedded Tags) | Reads embedded `USLT`/`SYLT` and sidecar `.lrc` files first; optionally queries **LRCLIB** (open, non-commercial synced lyrics API) with user consent. | None for embedded/`.lrc`; optional LRCLIB toggle in settings. | **Available** for embedded/`.lrc` & LRCLIB. |
| **Metadata Enrichment** (`musicbrainz` / `coverartarchive`) | Optional artist bios, release types, and high-res cover art lookups via MusicBrainz & Cover Art Archive. | Standard User-Agent header + 1 req/sec rate limiter. | **Available** when online (strictly rate-limited). |
| **Licensed Streaming Adapter** (`subsonic` / `navidrome` / `jellyfin` / OAuth catalog) | Connects to user-owned OpenSubsonic/Navidrome/Jellyfin servers or licensed streaming catalogs via OAuth2. | User server URL + credentials or provider OAuth client ID. | **Adapter implemented**; displays clear configuration state until user connects a server/account. |
| **Cloud Sync & Social Backend** (`sonora_sync`) | Multi-device profile, playlist sync, friend activity, collaborative playlists. | Optional self-hosted SONORA Sync API URL (REST + WebSocket). Local SQLite account mode works fully offline. | **Local accounts work offline**; multi-device cloud sync activates when a sync server endpoint is configured. |

## Strict Compliance Rules
1. **No DRM Bypass**: Only tracks the user owns locally or streams explicitly marked downloadable by their provider (e.g., RSS enclosures, LibriVox, Subsonic servers) can be downloaded.
2. **No Hardcoded Secrets**: All API keys, OAuth tokens, and server credentials are entered by the user at runtime and stored securely outside source control.
3. **Graceful Degradation**: If offline or unconfigured, every provider reports an explicit `ProviderStatus` (`connected`, `offline`, `unconfigured`, `rate_limited`, `error`) shown cleanly in the UI.
