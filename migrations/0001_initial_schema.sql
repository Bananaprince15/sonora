-- SONORA Initial Relational Schema (SQLite 3)
-- Enforces foreign keys, indexed lookups, FTS5 full-text search, and multi-provider metadata.

PRAGMA foreign_keys = ON;

-- ============================================================================
-- 1. USERS, SESSIONS & SOCIAL
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL UNIQUE,
    email TEXT UNIQUE,
    email_verified INTEGER NOT NULL DEFAULT 0,
    password_hash TEXT,
    display_name TEXT NOT NULL,
    avatar_path TEXT,
    bio TEXT DEFAULT '',
    is_guest INTEGER NOT NULL DEFAULT 0,
    private_listening INTEGER NOT NULL DEFAULT 0,
    sync_server_url TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS user_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    device_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    expires_at TEXT NOT NULL,
    revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);

CREATE TABLE IF NOT EXISTS user_follows (
    follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (follower_id, followee_id),
    CHECK (follower_id <> followee_id)
);

-- ============================================================================
-- 2. CORE MUSIC CATALOG (LOCAL + EXTERNAL PROVIDERS)
-- ============================================================================

CREATE TABLE IF NOT EXISTS artists (
    id TEXT PRIMARY KEY NOT NULL,
    provider_id TEXT NOT NULL DEFAULT 'local',
    external_id TEXT,
    name TEXT NOT NULL,
    sort_name TEXT NOT NULL,
    biography TEXT DEFAULT '',
    artwork_path TEXT,
    monthly_listeners INTEGER,
    genres_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (provider_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_artists_name ON artists(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS artist_relations (
    artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
    related_artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
    similarity_score REAL NOT NULL DEFAULT 0.5,
    PRIMARY KEY (artist_id, related_artist_id)
);

CREATE TABLE IF NOT EXISTS albums (
    id TEXT PRIMARY KEY NOT NULL,
    provider_id TEXT NOT NULL DEFAULT 'local',
    external_id TEXT,
    artist_id TEXT REFERENCES artists(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    album_type TEXT NOT NULL DEFAULT 'album' CHECK (album_type IN ('album', 'single', 'ep', 'compilation', 'live')),
    release_date TEXT,
    release_year INTEGER,
    genre TEXT,
    artwork_path TEXT,
    dominant_color TEXT,
    credits_json TEXT NOT NULL DEFAULT '{}',
    total_tracks INTEGER NOT NULL DEFAULT 0,
    total_duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (provider_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_albums_artist ON albums(artist_id);
CREATE INDEX IF NOT EXISTS idx_albums_title ON albums(title COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_albums_release_year ON albums(release_year DESC);

CREATE TABLE IF NOT EXISTS genres (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE IF NOT EXISTS tracks (
    id TEXT PRIMARY KEY NOT NULL,
    provider_id TEXT NOT NULL DEFAULT 'local',
    external_id TEXT,
    album_id TEXT REFERENCES albums(id) ON DELETE SET NULL,
    artist_id TEXT REFERENCES artists(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    artist_name TEXT NOT NULL DEFAULT 'Unknown Artist',
    album_title TEXT NOT NULL DEFAULT 'Unknown Album',
    track_number INTEGER,
    disc_number INTEGER NOT NULL DEFAULT 1,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    release_year INTEGER,
    genre TEXT,
    mood TEXT,
    bpm REAL,
    sample_rate INTEGER,
    bit_depth INTEGER,
    bitrate_kbps INTEGER,
    channels INTEGER,
    codec TEXT,
    replaygain_track_db REAL,
    replaygain_album_db REAL,
    explicit INTEGER NOT NULL DEFAULT 0,
    is_instrumental INTEGER NOT NULL DEFAULT 0,
    is_downloadable INTEGER NOT NULL DEFAULT 0,
    rating INTEGER DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
    play_count INTEGER NOT NULL DEFAULT 0,
    skip_count INTEGER NOT NULL DEFAULT 0,
    artwork_path TEXT,
    source_uri TEXT NOT NULL,
    date_added TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (provider_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_tracks_album ON tracks(album_id, disc_number, track_number);
CREATE INDEX IF NOT EXISTS idx_tracks_artist ON tracks(artist_id);
CREATE INDEX IF NOT EXISTS idx_tracks_title ON tracks(title COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_tracks_genre ON tracks(genre COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_tracks_date_added ON tracks(date_added DESC);
CREATE INDEX IF NOT EXISTS idx_tracks_play_count ON tracks(play_count DESC);

CREATE TABLE IF NOT EXISTS track_genres (
    track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    genre_id TEXT NOT NULL REFERENCES genres(id) ON DELETE CASCADE,
    PRIMARY KEY (track_id, genre_id)
);

-- ============================================================================
-- 3. LOCAL MUSIC FILES & WATCHED FOLDERS
-- ============================================================================

CREATE TABLE IF NOT EXISTS local_folders (
    id TEXT PRIMARY KEY NOT NULL,
    path TEXT NOT NULL UNIQUE,
    auto_scan INTEGER NOT NULL DEFAULT 1,
    last_scanned_at TEXT,
    track_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS local_files (
    id TEXT PRIMARY KEY NOT NULL,
    track_id TEXT NOT NULL UNIQUE REFERENCES tracks(id) ON DELETE CASCADE,
    folder_id TEXT REFERENCES local_folders(id) ON DELETE SET NULL,
    file_path TEXT NOT NULL UNIQUE,
    file_size_bytes INTEGER NOT NULL DEFAULT 0,
    file_hash TEXT,
    modified_at TEXT,
    is_missing INTEGER NOT NULL DEFAULT 0,
    is_duplicate INTEGER NOT NULL DEFAULT 0,
    last_verified_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_local_files_hash ON local_files(file_hash);
CREATE INDEX IF NOT EXISTS idx_local_files_missing ON local_files(is_missing);

-- ============================================================================
-- 4. PLAYLISTS, SMART PLAYLISTS & LIBRARY CURATION
-- ============================================================================

CREATE TABLE IF NOT EXISTS playlist_folders (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES playlist_folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS playlists (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    folder_id TEXT REFERENCES playlist_folders(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    artwork_path TEXT,
    is_public INTEGER NOT NULL DEFAULT 0,
    is_collaborative INTEGER NOT NULL DEFAULT 0,
    is_smart INTEGER NOT NULL DEFAULT 0,
    smart_match_all INTEGER NOT NULL DEFAULT 1,
    smart_limit INTEGER,
    smart_sort_by TEXT DEFAULT 'date_added',
    smart_sort_dir TEXT DEFAULT 'desc',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_playlists_user ON playlists(user_id);

CREATE TABLE IF NOT EXISTS playlist_tracks (
    id TEXT PRIMARY KEY NOT NULL,
    playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    added_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    position INTEGER NOT NULL DEFAULT 0,
    added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_playlist_tracks_order ON playlist_tracks(playlist_id, position);

CREATE TABLE IF NOT EXISTS smart_playlist_rules (
    id TEXT PRIMARY KEY NOT NULL,
    playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    field TEXT NOT NULL CHECK (field IN ('genre', 'artist', 'album', 'release_year', 'date_added', 'play_count', 'rating', 'duration_ms', 'liked')),
    operator TEXT NOT NULL CHECK (operator IN ('eq', 'neq', 'contains', 'gt', 'gte', 'lt', 'lte', 'in_last_days')),
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS liked_songs (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    liked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (user_id, track_id)
);
CREATE INDEX IF NOT EXISTS idx_liked_songs_recent ON liked_songs(user_id, liked_at DESC);

CREATE TABLE IF NOT EXISTS saved_albums (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    saved_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (user_id, album_id)
);

CREATE TABLE IF NOT EXISTS followed_artists (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
    followed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (user_id, artist_id)
);

-- ============================================================================
-- 5. PLAYBACK, QUEUE, HISTORY, STATS & RECOMMENDATIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS playback_state (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    current_track_id TEXT REFERENCES tracks(id) ON DELETE SET NULL,
    position_ms INTEGER NOT NULL DEFAULT 0,
    volume REAL NOT NULL DEFAULT 0.85,
    muted INTEGER NOT NULL DEFAULT 0,
    shuffle INTEGER NOT NULL DEFAULT 0,
    repeat_mode TEXT NOT NULL DEFAULT 'off' CHECK (repeat_mode IN ('off', 'one', 'all')),
    playback_speed REAL NOT NULL DEFAULT 1.0,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS queue_items (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    source_context TEXT,
    added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_queue_user_pos ON queue_items(user_id, position);

CREATE TABLE IF NOT EXISTS playback_history (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    played_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    listened_ms INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    skipped INTEGER NOT NULL DEFAULT 0,
    hour_of_day INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_history_user_time ON playback_history(user_id, played_at DESC);
CREATE INDEX IF NOT EXISTS idx_history_track ON playback_history(track_id);

CREATE TABLE IF NOT EXISTS listening_stats (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stat_date TEXT NOT NULL,
    total_listened_ms INTEGER NOT NULL DEFAULT 0,
    tracks_played INTEGER NOT NULL DEFAULT 0,
    top_genre TEXT,
    PRIMARY KEY (user_id, stat_date)
);

CREATE TABLE IF NOT EXISTS recommendations (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    bucket TEXT NOT NULL, -- 'daily_mix_1', 'discover_weekly', 'similar_artists', 'mood', etc.
    entity_type TEXT NOT NULL CHECK (entity_type IN ('track', 'album', 'artist', 'playlist')),
    entity_id TEXT NOT NULL,
    score REAL NOT NULL DEFAULT 0.0,
    reason TEXT NOT NULL DEFAULT '',
    generated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_recommendations_user_bucket ON recommendations(user_id, bucket, score DESC);

CREATE TABLE IF NOT EXISTS recommendation_exclusions (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('track', 'artist', 'genre')),
    entity_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (user_id, entity_type, entity_id)
);

-- ============================================================================
-- 6. LYRICS, EQUALIZER, DOWNLOADS, SETTINGS & SEARCH
-- ============================================================================

CREATE TABLE IF NOT EXISTS lyrics_metadata (
    track_id TEXT PRIMARY KEY NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    source TEXT NOT NULL DEFAULT 'embedded',
    is_synced INTEGER NOT NULL DEFAULT 0,
    is_instrumental INTEGER NOT NULL DEFAULT 0,
    plain_lyrics TEXT,
    synced_lrc TEXT,
    language TEXT,
    fetched_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS equalizer_presets (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_builtin INTEGER NOT NULL DEFAULT 0,
    bands_json TEXT NOT NULL, -- 10-band dB gains: [31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k]
    preamp_db REAL NOT NULL DEFAULT 0.0,
    bass_boost REAL NOT NULL DEFAULT 0.0,
    treble_boost REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS downloads (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('track', 'episode', 'audiobook')),
    entity_id TEXT NOT NULL,
    source_url TEXT NOT NULL,
    local_path TEXT NOT NULL,
    quality TEXT NOT NULL DEFAULT 'high',
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'downloading', 'paused', 'completed', 'failed', 'canceled')),
    bytes_downloaded INTEGER NOT NULL DEFAULT 0,
    total_bytes INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_downloads_user_status ON downloads(user_id, status);

CREATE TABLE IF NOT EXISTS user_settings (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (user_id, key)
);

CREATE TABLE IF NOT EXISTS search_history (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    query TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'all',
    searched_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_search_history_user ON search_history(user_id, searched_at DESC);

-- ============================================================================
-- 7. PODCASTS & AUDIOBOOKS (SEPARATED SPOKEN-WORD MODULE)
-- ============================================================================

CREATE TABLE IF NOT EXISTS podcast_subscriptions (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    feed_url TEXT NOT NULL,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    artwork_url TEXT,
    language TEXT,
    last_refreshed_at TEXT,
    subscribed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (user_id, feed_url)
);

CREATE TABLE IF NOT EXISTS podcast_episodes (
    id TEXT PRIMARY KEY NOT NULL,
    podcast_id TEXT NOT NULL REFERENCES podcast_subscriptions(id) ON DELETE CASCADE,
    guid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    audio_url TEXT NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    published_at TEXT,
    position_ms INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    local_path TEXT,
    UNIQUE (podcast_id, guid)
);
CREATE INDEX IF NOT EXISTS idx_podcast_episodes_pub ON podcast_episodes(podcast_id, published_at DESC);

CREATE TABLE IF NOT EXISTS audiobooks (
    id TEXT PRIMARY KEY NOT NULL,
    provider_id TEXT NOT NULL DEFAULT 'local',
    external_id TEXT,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    narrator TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    artwork_path TEXT,
    total_duration_ms INTEGER NOT NULL DEFAULT 0,
    current_chapter_index INTEGER NOT NULL DEFAULT 0,
    position_ms INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (provider_id, external_id)
);

CREATE TABLE IF NOT EXISTS audiobook_chapters (
    id TEXT PRIMARY KEY NOT NULL,
    audiobook_id TEXT NOT NULL REFERENCES audiobooks(id) ON DELETE CASCADE,
    chapter_index INTEGER NOT NULL,
    title TEXT NOT NULL,
    source_uri TEXT NOT NULL,
    start_ms INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_audiobook_chapters_order ON audiobook_chapters(audiobook_id, chapter_index);

CREATE TABLE IF NOT EXISTS bookmarks (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('audiobook', 'podcast_episode', 'track')),
    entity_id TEXT NOT NULL,
    position_ms INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_bookmarks_entity ON bookmarks(user_id, entity_type, entity_id);

-- ============================================================================
-- 8. FULL-TEXT SEARCH VIRTUAL TABLES (FTS5)
-- ============================================================================

CREATE VIRTUAL TABLE IF NOT EXISTS tracks_fts USING fts5(
    track_id UNINDEXED,
    title,
    artist_name,
    album_title,
    genre,
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE IF NOT EXISTS artists_fts USING fts5(
    artist_id UNINDEXED,
    name,
    biography,
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE IF NOT EXISTS albums_fts USING fts5(
    album_id UNINDEXED,
    title,
    genre,
    tokenize = 'unicode61 remove_diacritics 2'
);
