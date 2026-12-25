use std::collections::HashMap;

use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::audio::EqualizerPresetModel;
use crate::database::db::Database;
use crate::security::sanitize_text_input;
use crate::utils::{SonoraError, SonoraResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackRecord {
    pub id: String,
    pub provider_id: String,
    pub external_id: Option<String>,
    pub album_id: Option<String>,
    pub artist_id: Option<String>,
    pub title: String,
    pub artist_name: String,
    pub album_title: String,
    pub track_number: Option<i64>,
    pub disc_number: i64,
    pub duration_ms: i64,
    pub release_year: Option<i64>,
    pub genre: Option<String>,
    pub mood: Option<String>,
    pub sample_rate: Option<i64>,
    pub bit_depth: Option<i64>,
    pub bitrate_kbps: Option<i64>,
    pub codec: Option<String>,
    pub replaygain_track_db: Option<f64>,
    pub play_count: i64,
    pub skip_count: i64,
    pub rating: i64,
    pub artwork_path: Option<String>,
    pub source_uri: String,
    pub date_added: String,
    pub liked: bool,
    pub is_missing: bool,
    pub is_duplicate: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumRecord {
    pub id: String,
    pub provider_id: String,
    pub artist_id: Option<String>,
    pub artist_name: String,
    pub title: String,
    pub album_type: String,
    pub release_date: Option<String>,
    pub release_year: Option<i64>,
    pub genre: Option<String>,
    pub artwork_path: Option<String>,
    pub total_tracks: i64,
    pub total_duration_ms: i64,
    pub saved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistRecord {
    pub id: String,
    pub provider_id: String,
    pub name: String,
    pub biography: String,
    pub artwork_path: Option<String>,
    pub monthly_listeners: Option<i64>,
    pub track_count: i64,
    pub album_count: i64,
    pub followed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFolderRecord {
    pub id: String,
    pub path: String,
    pub auto_scan: bool,
    pub last_scanned_at: Option<String>,
    pub track_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistRecord {
    pub id: String,
    pub folder_id: Option<String>,
    pub name: String,
    pub description: String,
    pub artwork_path: Option<String>,
    pub is_public: bool,
    pub is_collaborative: bool,
    pub is_smart: bool,
    pub smart_match_all: bool,
    pub track_count: i64,
    pub total_duration_ms: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartRuleRecord {
    pub id: String,
    pub field: String,
    pub operator: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistFolderRecord {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedPlaybackState {
    pub current_track_id: Option<String>,
    pub position_ms: i64,
    pub volume: f64,
    pub muted: bool,
    pub shuffle: bool,
    pub repeat_mode: String,
    pub playback_speed: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResults {
    pub query: String,
    pub tracks: Vec<TrackRecord>,
    pub albums: Vec<AlbumRecord>,
    pub artists: Vec<ArtistRecord>,
    pub playlists: Vec<PlaylistRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsRecord {
    pub track_id: String,
    pub source: String,
    pub is_synced: bool,
    pub is_instrumental: bool,
    pub plain_lyrics: Option<String>,
    pub synced_lrc: Option<String>,
    pub language: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalTrackInput {
    pub folder_id: Option<String>,
    pub file_path: String,
    pub file_size_bytes: i64,
    #[serde(default)]
    pub file_hash: String,
    pub modified_at: Option<String>,
    pub title: String,
    pub artist_name: String,
    pub album_title: String,
    pub track_number: Option<i64>,
    #[serde(default = "default_disc_number")]
    pub disc_number: i64,
    pub duration_ms: i64,
    pub release_year: Option<i64>,
    pub genre: Option<String>,
    pub sample_rate: Option<i64>,
    pub bit_depth: Option<i64>,
    pub bitrate_kbps: Option<i64>,
    pub codec: Option<String>,
    pub replaygain_track_db: Option<f64>,
    pub artwork_path: Option<String>,
    pub embedded_lyrics: Option<String>,
    pub synced_lrc: Option<String>,
}

fn default_disc_number() -> i64 {
    1
}

fn map_track_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<TrackRecord> {
    Ok(TrackRecord {
        id: row.get("id")?,
        provider_id: row.get("provider_id")?,
        external_id: row.get("external_id")?,
        album_id: row.get("album_id")?,
        artist_id: row.get("artist_id")?,
        title: row.get("title")?,
        artist_name: row.get("artist_name")?,
        album_title: row.get("album_title")?,
        track_number: row.get("track_number")?,
        disc_number: row.get("disc_number")?,
        duration_ms: row.get("duration_ms")?,
        release_year: row.get("release_year")?,
        genre: row.get("genre")?,
        mood: row.get("mood")?,
        sample_rate: row.get("sample_rate")?,
        bit_depth: row.get("bit_depth")?,
        bitrate_kbps: row.get("bitrate_kbps")?,
        codec: row.get("codec")?,
        replaygain_track_db: row.get("replaygain_track_db")?,
        play_count: row.get("play_count")?,
        skip_count: row.get("skip_count")?,
        rating: row.get("rating")?,
        artwork_path: row.get("artwork_path")?,
        source_uri: row.get("source_uri")?,
        date_added: row.get("date_added")?,
        liked: row.get::<_, i64>("liked")? != 0,
        is_missing: row.get::<_, i64>("is_missing")? != 0,
        is_duplicate: row.get::<_, i64>("is_duplicate")? != 0,
    })
}

const TRACK_SELECT_SQL: &str = "
    SELECT t.*,
           CASE WHEN ls.track_id IS NOT NULL THEN 1 ELSE 0 END AS liked,
           COALESCE(lf.is_missing, 0) AS is_missing,
           COALESCE(lf.is_duplicate, 0) AS is_duplicate
    FROM tracks t
    LEFT JOIN liked_songs ls ON ls.track_id = t.id AND ls.user_id = ?1
    LEFT JOIN local_files lf ON lf.track_id = t.id
";

impl Database {
    // =========================================================================
    // LOCAL FOLDERS & TRACK UPSERT
    // =========================================================================

    pub fn add_local_folder(&self, path: &str, auto_scan: bool) -> SonoraResult<LocalFolderRecord> {
        let conn = self.conn()?;
        let id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO local_folders (id, path, auto_scan)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(path) DO UPDATE SET auto_scan = excluded.auto_scan",
            params![id, path, if auto_scan { 1 } else { 0 }],
        )
        .map_err(|e| SonoraError::Database(format!("Failed to add folder: {e}")))?;

        conn.query_row(
            "SELECT id, path, auto_scan, last_scanned_at, track_count FROM local_folders WHERE path = ?1",
            params![path],
            |r| {
                Ok(LocalFolderRecord {
                    id: r.get(0)?,
                    path: r.get(1)?,
                    auto_scan: r.get::<_, i64>(2)? != 0,
                    last_scanned_at: r.get(3)?,
                    track_count: r.get(4)?,
                })
            },
        )
        .map_err(|e| SonoraError::Database(e.to_string()))
    }

    pub fn remove_local_folder(&self, folder_id: &str) -> SonoraResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM local_folders WHERE id = ?1", params![folder_id])
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn list_local_folders(&self) -> SonoraResult<Vec<LocalFolderRecord>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT id, path, auto_scan, last_scanned_at, track_count FROM local_folders ORDER BY created_at ASC")
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(LocalFolderRecord {
                    id: r.get(0)?,
                    path: r.get(1)?,
                    auto_scan: r.get::<_, i64>(2)? != 0,
                    last_scanned_at: r.get(3)?,
                    track_count: r.get(4)?,
                })
            })
            .map_err(|e| SonoraError::Database(e.to_string()))?;

        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn update_folder_scan_stats(&self, folder_id: &str, track_count: i64) -> SonoraResult<()> {
        let conn = self.conn()?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE local_folders SET last_scanned_at = ?1, track_count = ?2 WHERE id = ?3",
            params![now, track_count, folder_id],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn upsert_local_track(&self, input: &UpsertLocalTrackInput) -> SonoraResult<String> {
        let mut conn = self.conn()?;
        let tx = conn
            .transaction()
            .map_err(|e| SonoraError::Database(e.to_string()))?;

        // 1. Upsert Artist
        let artist_ext = input.artist_name.to_lowercase();
        let artist_id: String = match tx
            .query_row(
                "SELECT id FROM artists WHERE provider_id = 'local' AND external_id = ?1",
                params![artist_ext],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| SonoraError::Database(e.to_string()))?
        {
            Some(existing) => existing,
            None => {
                let new_id = Uuid::new_v4().to_string();
                tx.execute(
                    "INSERT INTO artists (id, provider_id, external_id, name, sort_name, artwork_path)
                     VALUES (?1, 'local', ?2, ?3, ?4, ?5)",
                    params![new_id, artist_ext, input.artist_name, input.artist_name, input.artwork_path],
                )
                .map_err(|e| SonoraError::Database(e.to_string()))?;
                tx.execute(
                    "INSERT INTO artists_fts (artist_id, name, biography) VALUES (?1, ?2, '')",
                    params![new_id, input.artist_name],
                )
                .map_err(|e| SonoraError::Database(e.to_string()))?;
                new_id
            }
        };

        // 2. Upsert Album
        let album_ext = format!("{}::{}", artist_ext, input.album_title.to_lowercase());
        let album_id: String = match tx
            .query_row(
                "SELECT id FROM albums WHERE provider_id = 'local' AND external_id = ?1",
                params![album_ext],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| SonoraError::Database(e.to_string()))?
        {
            Some(existing) => {
                if input.artwork_path.is_some() {
                    tx.execute(
                        "UPDATE albums SET artwork_path = COALESCE(artwork_path, ?1) WHERE id = ?2",
                        params![input.artwork_path, existing],
                    )
                    .map_err(|e| SonoraError::Database(e.to_string()))?;
                }
                existing
            }
            None => {
                let new_id = Uuid::new_v4().to_string();
                tx.execute(
                    "INSERT INTO albums (id, provider_id, external_id, artist_id, title, release_year, genre, artwork_path)
                     VALUES (?1, 'local', ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        new_id,
                        album_ext,
                        artist_id,
                        input.album_title,
                        input.release_year,
                        input.genre,
                        input.artwork_path
                    ],
                )
                .map_err(|e| SonoraError::Database(e.to_string()))?;
                tx.execute(
                    "INSERT INTO albums_fts (album_id, title, genre) VALUES (?1, ?2, ?3)",
                    params![new_id, input.album_title, input.genre.as_deref().unwrap_or("")],
                )
                .map_err(|e| SonoraError::Database(e.to_string()))?;
                new_id
            }
        };

        // 3. Upsert Track + Local File
        let existing_track_id: Option<String> = tx
            .query_row(
                "SELECT track_id FROM local_files WHERE file_path = ?1",
                params![input.file_path],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| SonoraError::Database(e.to_string()))?;

        let track_id = existing_track_id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let is_duplicate: i64 = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM local_files WHERE file_hash = ?1 AND file_path <> ?2)",
                params![input.file_hash, input.file_path],
                |r| r.get(0),
            )
            .unwrap_or(0);

        tx.execute(
            "INSERT INTO tracks (
                id, provider_id, external_id, album_id, artist_id, title, artist_name, album_title,
                track_number, disc_number, duration_ms, release_year, genre, sample_rate, bit_depth,
                bitrate_kbps, codec, replaygain_track_db, artwork_path, source_uri
             ) VALUES (?1, 'local', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)
             ON CONFLICT(id) DO UPDATE SET
                album_id = excluded.album_id,
                artist_id = excluded.artist_id,
                title = excluded.title,
                artist_name = excluded.artist_name,
                album_title = excluded.album_title,
                track_number = excluded.track_number,
                disc_number = excluded.disc_number,
                duration_ms = excluded.duration_ms,
                release_year = excluded.release_year,
                genre = excluded.genre,
                sample_rate = excluded.sample_rate,
                bit_depth = excluded.bit_depth,
                bitrate_kbps = excluded.bitrate_kbps,
                codec = excluded.codec,
                replaygain_track_db = excluded.replaygain_track_db,
                artwork_path = COALESCE(excluded.artwork_path, tracks.artwork_path),
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
            params![
                track_id,
                input.file_path,
                album_id,
                artist_id,
                input.title,
                input.artist_name,
                input.album_title,
                input.track_number,
                input.disc_number,
                input.duration_ms,
                input.release_year,
                input.genre,
                input.sample_rate,
                input.bit_depth,
                input.bitrate_kbps,
                input.codec,
                input.replaygain_track_db,
                input.artwork_path,
                input.file_path
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;

        // Sync FTS5 row
        tx.execute("DELETE FROM tracks_fts WHERE track_id = ?1", params![track_id])
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        tx.execute(
            "INSERT INTO tracks_fts (track_id, title, artist_name, album_title, genre)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                track_id,
                input.title,
                input.artist_name,
                input.album_title,
                input.genre.as_deref().unwrap_or("")
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;

        let lf_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO local_files (id, track_id, folder_id, file_path, file_size_bytes, file_hash, modified_at, is_missing, is_duplicate)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8)
             ON CONFLICT(file_path) DO UPDATE SET
                folder_id = excluded.folder_id,
                file_size_bytes = excluded.file_size_bytes,
                file_hash = excluded.file_hash,
                modified_at = excluded.modified_at,
                is_missing = 0,
                is_duplicate = excluded.is_duplicate,
                last_verified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
            params![
                lf_id,
                track_id,
                input.folder_id,
                input.file_path,
                input.file_size_bytes,
                input.file_hash,
                input.modified_at,
                is_duplicate
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;

        // Optional genre table entry
        if let Some(ref g) = input.genre {
            if !g.trim().is_empty() {
                let genre_id = Uuid::new_v4().to_string();
                tx.execute(
                    "INSERT OR IGNORE INTO genres (id, name) VALUES (?1, ?2)",
                    params![genre_id, g.trim()],
                )
                .map_err(|e| SonoraError::Database(e.to_string()))?;
                if let Ok(gid) = tx.query_row(
                    "SELECT id FROM genres WHERE name = ?1 COLLATE NOCASE",
                    params![g.trim()],
                    |r| r.get::<_, String>(0),
                ) {
                    let _ = tx.execute(
                        "INSERT OR IGNORE INTO track_genres (track_id, genre_id) VALUES (?1, ?2)",
                        params![track_id, gid],
                    );
                }
            }
        }

        // Optional embedded / sidecar lyrics cache
        if input.embedded_lyrics.is_some() || input.synced_lrc.is_some() {
            tx.execute(
                "INSERT INTO lyrics_metadata (track_id, source, is_synced, plain_lyrics, synced_lrc)
                 VALUES (?1, 'local', ?2, ?3, ?4)
                 ON CONFLICT(track_id) DO UPDATE SET
                    is_synced = excluded.is_synced,
                    plain_lyrics = COALESCE(excluded.plain_lyrics, lyrics_metadata.plain_lyrics),
                    synced_lrc = COALESCE(excluded.synced_lrc, lyrics_metadata.synced_lrc)",
                params![
                    track_id,
                    if input.synced_lrc.is_some() { 1 } else { 0 },
                    input.embedded_lyrics,
                    input.synced_lrc
                ],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        }

        // Recompute album aggregate counters
        tx.execute(
            "UPDATE albums SET
                total_tracks = (SELECT COUNT(*) FROM tracks WHERE album_id = ?1),
                total_duration_ms = (SELECT COALESCE(SUM(duration_ms), 0) FROM tracks WHERE album_id = ?1)
             WHERE id = ?1",
            params![album_id],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;

        tx.commit().map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(track_id)
    }

    pub fn verify_local_files_presence(&self) -> SonoraResult<(usize, usize)> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT id, file_path FROM local_files")
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let pairs: Vec<(String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| SonoraError::Database(e.to_string()))?
            .filter_map(Result::ok)
            .collect();
        drop(stmt);

        let mut present = 0;
        let mut missing = 0;
        for (id, path) in pairs {
            if path.starts_with("content://")
                || path.starts_with("http://")
                || path.starts_with("https://")
            {
                present += 1;
                continue;
            }
            let exists = std::path::Path::new(&path).is_file();
            if exists {
                present += 1;
            } else {
                missing += 1;
            }
            conn.execute(
                "UPDATE local_files SET is_missing = ?1 WHERE id = ?2",
                params![if exists { 0 } else { 1 }, id],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        }
        Ok((present, missing))
    }

    /// Batch-imports external/Android MediaStore or Storage Access Framework tracks into SQLite,
    /// computing deterministic duplicate fingerprints and reconciling removed MediaStore URIs.
    pub fn import_external_tracks(
        &self,
        folder_label: &str,
        tracks: &[UpsertLocalTrackInput],
        authoritative_uri_prefix: Option<&str>,
    ) -> SonoraResult<(LocalFolderRecord, usize, usize)> {
        let folder = self.add_local_folder(folder_label, true)?;
        let mut indexed = 0usize;
        let mut active_uris = std::collections::HashSet::with_capacity(tracks.len());

        for raw in tracks {
            let mut item = raw.clone();
            item.folder_id = Some(folder.id.clone());
            if item.file_hash.trim().is_empty() {
                item.file_hash = format!(
                    "meta:{}:{}:{}:{}",
                    item.title.trim().to_lowercase(),
                    item.artist_name.trim().to_lowercase(),
                    item.duration_ms / 1000,
                    item.file_size_bytes
                );
            }
            active_uris.insert(item.file_path.clone());
            if self.upsert_local_track(&item).is_ok() {
                indexed += 1;
            }
        }

        let _ = self.update_folder_scan_stats(&folder.id, indexed as i64);

        let mut missing_count = 0usize;
        if let Some(prefix) = authoritative_uri_prefix {
            let conn = self.conn()?;
            let mut stmt = conn
                .prepare("SELECT id, file_path FROM local_files WHERE file_path LIKE ?1")
                .map_err(|e| SonoraError::Database(e.to_string()))?;
            let pattern = format!("{prefix}%");
            let existing: Vec<(String, String)> = stmt
                .query_map(params![pattern], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(|e| SonoraError::Database(e.to_string()))?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);

            for (lf_id, uri) in existing {
                let is_missing = !active_uris.contains(&uri);
                if is_missing {
                    missing_count += 1;
                }
                let _ = conn.execute(
                    "UPDATE local_files SET is_missing = ?1 WHERE id = ?2",
                    params![if is_missing { 1 } else { 0 }, lf_id],
                );
            }
        }

        let updated_folder = self
            .list_local_folders()?
            .into_iter()
            .find(|f| f.id == folder.id)
            .unwrap_or(folder);

        Ok((updated_folder, indexed, missing_count))
    }

    // =========================================================================
    // TRACKS, ALBUMS, ARTISTS QUERIES
    // =========================================================================

    pub fn list_tracks(
        &self,
        user_id: &str,
        sort_by: &str,
        only_liked: bool,
        only_local: bool,
        limit: i64,
        offset: i64,
    ) -> SonoraResult<Vec<TrackRecord>> {
        let conn = self.conn()?;
        let order_clause = match sort_by {
            "artist" => "t.artist_name COLLATE NOCASE ASC, t.album_title COLLATE NOCASE ASC, t.track_number ASC",
            "album" => "t.album_title COLLATE NOCASE ASC, t.disc_number ASC, t.track_number ASC",
            "duration" => "t.duration_ms DESC",
            "play_count" => "t.play_count DESC, t.title COLLATE NOCASE ASC",
            "date_added" => "t.date_added DESC",
            _ => "t.title COLLATE NOCASE ASC",
        };
        let mut filters = Vec::new();
        if only_liked {
            filters.push("ls.track_id IS NOT NULL");
        }
        if only_local {
            filters.push("t.provider_id = 'local'");
        }
        let where_clause = if filters.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", filters.join(" AND "))
        };
        let sql = format!(
            "{TRACK_SELECT_SQL} {where_clause} ORDER BY {order_clause} LIMIT ?2 OFFSET ?3"
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id, limit.clamp(1, 2000), offset.max(0)], map_track_row)
            .map_err(|e| SonoraError::Database(e.to_string()))?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn get_track(&self, user_id: &str, track_id: &str) -> SonoraResult<Option<TrackRecord>> {
        let conn = self.conn()?;
        let sql = format!("{TRACK_SELECT_SQL} WHERE t.id = ?2");
        conn.query_row(&sql, params![user_id, track_id], map_track_row)
            .optional()
            .map_err(|e| SonoraError::Database(e.to_string()))
    }

    pub fn update_track_tags_db(
        &self,
        track_id: &str,
        title: &str,
        artist_name: &str,
        album_title: &str,
        genre: Option<&str>,
        release_year: Option<i64>,
    ) -> SonoraResult<()> {
        let clean_title = sanitize_text_input(title, 256)?;
        let clean_artist = sanitize_text_input(artist_name, 256)?;
        let clean_album = sanitize_text_input(album_title, 256)?;
        let conn = self.conn()?;
        conn.execute(
            "UPDATE tracks SET title = ?1, artist_name = ?2, album_title = ?3, genre = ?4, release_year = ?5,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?6",
            params![clean_title, clean_artist, clean_album, genre, release_year, track_id],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        conn.execute("DELETE FROM tracks_fts WHERE track_id = ?1", params![track_id])
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        conn.execute(
            "INSERT INTO tracks_fts (track_id, title, artist_name, album_title, genre) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![track_id, clean_title, clean_artist, clean_album, genre.unwrap_or("")],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn toggle_like_track(&self, user_id: &str, track_id: &str) -> SonoraResult<bool> {
        let conn = self.conn()?;
        let exists: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM liked_songs WHERE user_id = ?1 AND track_id = ?2)",
                params![user_id, track_id],
                |r| r.get(0),
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;

        if exists {
            conn.execute(
                "DELETE FROM liked_songs WHERE user_id = ?1 AND track_id = ?2",
                params![user_id, track_id],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
            Ok(false)
        } else {
            conn.execute(
                "INSERT INTO liked_songs (user_id, track_id) VALUES (?1, ?2)",
                params![user_id, track_id],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
            Ok(true)
        }
    }

    pub fn list_albums(&self, user_id: &str) -> SonoraResult<Vec<AlbumRecord>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT a.id, a.provider_id, a.artist_id, COALESCE(ar.name, 'Unknown Artist') AS artist_name,
                        a.title, a.album_type, a.release_date, a.release_year, a.genre, a.artwork_path,
                        a.total_tracks, a.total_duration_ms,
                        CASE WHEN sa.album_id IS NOT NULL THEN 1 ELSE 0 END AS saved
                 FROM albums a
                 LEFT JOIN artists ar ON ar.id = a.artist_id
                 LEFT JOIN saved_albums sa ON sa.album_id = a.id AND sa.user_id = ?1
                 ORDER BY a.title COLLATE NOCASE ASC",
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id], |r| {
                Ok(AlbumRecord {
                    id: r.get(0)?,
                    provider_id: r.get(1)?,
                    artist_id: r.get(2)?,
                    artist_name: r.get(3)?,
                    title: r.get(4)?,
                    album_type: r.get(5)?,
                    release_date: r.get(6)?,
                    release_year: r.get(7)?,
                    genre: r.get(8)?,
                    artwork_path: r.get(9)?,
                    total_tracks: r.get(10)?,
                    total_duration_ms: r.get(11)?,
                    saved: r.get::<_, i64>(12)? != 0,
                })
            })
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn get_album_tracks(&self, user_id: &str, album_id: &str) -> SonoraResult<Vec<TrackRecord>> {
        let conn = self.conn()?;
        let sql = format!(
            "{TRACK_SELECT_SQL} WHERE t.album_id = ?2 ORDER BY t.disc_number ASC, t.track_number ASC, t.title COLLATE NOCASE ASC"
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id, album_id], map_track_row)
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn toggle_save_album(&self, user_id: &str, album_id: &str) -> SonoraResult<bool> {
        let conn = self.conn()?;
        let exists: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM saved_albums WHERE user_id = ?1 AND album_id = ?2)",
                params![user_id, album_id],
                |r| r.get(0),
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        if exists {
            conn.execute(
                "DELETE FROM saved_albums WHERE user_id = ?1 AND album_id = ?2",
                params![user_id, album_id],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
            Ok(false)
        } else {
            conn.execute(
                "INSERT INTO saved_albums (user_id, album_id) VALUES (?1, ?2)",
                params![user_id, album_id],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
            Ok(true)
        }
    }

    pub fn list_artists(&self, user_id: &str) -> SonoraResult<Vec<ArtistRecord>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT ar.id, ar.provider_id, ar.name, ar.biography, ar.artwork_path, ar.monthly_listeners,
                        (SELECT COUNT(*) FROM tracks t WHERE t.artist_id = ar.id) AS track_count,
                        (SELECT COUNT(*) FROM albums al WHERE al.artist_id = ar.id) AS album_count,
                        CASE WHEN fa.artist_id IS NOT NULL THEN 1 ELSE 0 END AS followed
                 FROM artists ar
                 LEFT JOIN followed_artists fa ON fa.artist_id = ar.id AND fa.user_id = ?1
                 ORDER BY ar.name COLLATE NOCASE ASC",
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id], |r| {
                Ok(ArtistRecord {
                    id: r.get(0)?,
                    provider_id: r.get(1)?,
                    name: r.get(2)?,
                    biography: r.get(3)?,
                    artwork_path: r.get(4)?,
                    monthly_listeners: r.get(5)?,
                    track_count: r.get(6)?,
                    album_count: r.get(7)?,
                    followed: r.get::<_, i64>(8)? != 0,
                })
            })
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn get_artist_tracks(&self, user_id: &str, artist_id: &str) -> SonoraResult<Vec<TrackRecord>> {
        let conn = self.conn()?;
        let sql = format!(
            "{TRACK_SELECT_SQL} WHERE t.artist_id = ?2 ORDER BY t.play_count DESC, t.title COLLATE NOCASE ASC"
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id, artist_id], map_track_row)
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn toggle_follow_artist(&self, user_id: &str, artist_id: &str) -> SonoraResult<bool> {
        let conn = self.conn()?;
        let exists: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM followed_artists WHERE user_id = ?1 AND artist_id = ?2)",
                params![user_id, artist_id],
                |r| r.get(0),
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        if exists {
            conn.execute(
                "DELETE FROM followed_artists WHERE user_id = ?1 AND artist_id = ?2",
                params![user_id, artist_id],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
            Ok(false)
        } else {
            conn.execute(
                "INSERT INTO followed_artists (user_id, artist_id) VALUES (?1, ?2)",
                params![user_id, artist_id],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
            Ok(true)
        }
    }

    // =========================================================================
    // PLAYLISTS, FOLDERS, SMART PLAYLISTS & M3U IMPORT/EXPORT
    // =========================================================================

    pub fn create_playlist(
        &self,
        user_id: &str,
        name: &str,
        description: &str,
        is_public: bool,
        is_smart: bool,
        folder_id: Option<&str>,
    ) -> SonoraResult<PlaylistRecord> {
        let clean_name = sanitize_text_input(name, 120)?;
        if clean_name.is_empty() {
            return Err(SonoraError::Validation("Playlist name cannot be empty".into()));
        }
        let clean_desc = sanitize_text_input(description, 600)?;
        let id = Uuid::new_v4().to_string();
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO playlists (id, user_id, folder_id, name, description, is_public, is_smart)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                id,
                user_id,
                folder_id,
                clean_name,
                clean_desc,
                if is_public { 1 } else { 0 },
                if is_smart { 1 } else { 0 }
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        drop(conn);
        self.get_playlist(user_id, &id)?
            .ok_or_else(|| SonoraError::Internal("Created playlist not found".into()))
    }

    pub fn get_playlist(&self, user_id: &str, playlist_id: &str) -> SonoraResult<Option<PlaylistRecord>> {
        let conn = self.conn()?;
        conn.query_row(
            "SELECT p.id, p.folder_id, p.name, p.description, p.artwork_path,
                    p.is_public, p.is_collaborative, p.is_smart, p.smart_match_all,
                    (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count,
                    (SELECT COALESCE(SUM(t.duration_ms), 0) FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id = p.id) AS total_duration_ms,
                    p.created_at, p.updated_at
             FROM playlists p
             WHERE p.id = ?1 AND p.user_id = ?2",
            params![playlist_id, user_id],
            |r| {
                Ok(PlaylistRecord {
                    id: r.get(0)?,
                    folder_id: r.get(1)?,
                    name: r.get(2)?,
                    description: r.get(3)?,
                    artwork_path: r.get(4)?,
                    is_public: r.get::<_, i64>(5)? != 0,
                    is_collaborative: r.get::<_, i64>(6)? != 0,
                    is_smart: r.get::<_, i64>(7)? != 0,
                    smart_match_all: r.get::<_, i64>(8)? != 0,
                    track_count: r.get(9)?,
                    total_duration_ms: r.get(10)?,
                    created_at: r.get(11)?,
                    updated_at: r.get(12)?,
                })
            },
        )
        .optional()
        .map_err(|e| SonoraError::Database(e.to_string()))
    }

    pub fn list_playlists(&self, user_id: &str) -> SonoraResult<Vec<PlaylistRecord>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT p.id, p.folder_id, p.name, p.description, p.artwork_path,
                        p.is_public, p.is_collaborative, p.is_smart, p.smart_match_all,
                        (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count,
                        (SELECT COALESCE(SUM(t.duration_ms), 0) FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id = p.id) AS total_duration_ms,
                        p.created_at, p.updated_at
                 FROM playlists p
                 WHERE p.user_id = ?1
                 ORDER BY p.updated_at DESC",
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id], |r| {
                Ok(PlaylistRecord {
                    id: r.get(0)?,
                    folder_id: r.get(1)?,
                    name: r.get(2)?,
                    description: r.get(3)?,
                    artwork_path: r.get(4)?,
                    is_public: r.get::<_, i64>(5)? != 0,
                    is_collaborative: r.get::<_, i64>(6)? != 0,
                    is_smart: r.get::<_, i64>(7)? != 0,
                    smart_match_all: r.get::<_, i64>(8)? != 0,
                    track_count: r.get(9)?,
                    total_duration_ms: r.get(10)?,
                    created_at: r.get(11)?,
                    updated_at: r.get(12)?,
                })
            })
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn update_playlist(
        &self,
        user_id: &str,
        playlist_id: &str,
        name: &str,
        description: &str,
        is_public: bool,
        is_collaborative: bool,
    ) -> SonoraResult<()> {
        let clean_name = sanitize_text_input(name, 120)?;
        if clean_name.is_empty() {
            return Err(SonoraError::Validation("Playlist name cannot be empty".into()));
        }
        let clean_desc = sanitize_text_input(description, 600)?;
        let conn = self.conn()?;
        conn.execute(
            "UPDATE playlists SET name = ?1, description = ?2, is_public = ?3, is_collaborative = ?4,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?5 AND user_id = ?6",
            params![
                clean_name,
                clean_desc,
                if is_public { 1 } else { 0 },
                if is_collaborative { 1 } else { 0 },
                playlist_id,
                user_id
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn delete_playlist(&self, user_id: &str, playlist_id: &str) -> SonoraResult<()> {
        let conn = self.conn()?;
        conn.execute(
            "DELETE FROM playlists WHERE id = ?1 AND user_id = ?2",
            params![playlist_id, user_id],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn duplicate_playlist(&self, user_id: &str, playlist_id: &str) -> SonoraResult<PlaylistRecord> {
        let src = self
            .get_playlist(user_id, playlist_id)?
            .ok_or_else(|| SonoraError::NotFound("Playlist not found".into()))?;
        let copy = self.create_playlist(
            user_id,
            &format!("{} (Copy)", src.name),
            &src.description,
            src.is_public,
            src.is_smart,
            src.folder_id.as_deref(),
        )?;

        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT track_id, position FROM playlist_tracks WHERE playlist_id = ?1 ORDER BY position ASC")
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let items: Vec<(String, i64)> = stmt
            .query_map(params![playlist_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| SonoraError::Database(e.to_string()))?
            .filter_map(Result::ok)
            .collect();
        drop(stmt);

        for (tid, pos) in items {
            conn.execute(
                "INSERT INTO playlist_tracks (id, playlist_id, track_id, added_by_user_id, position)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![Uuid::new_v4().to_string(), copy.id, tid, user_id, pos],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        }
        drop(conn);
        self.get_playlist(user_id, &copy.id)?
            .ok_or_else(|| SonoraError::Internal("Duplicated playlist missing".into()))
    }

    pub fn add_track_to_playlist(
        &self,
        user_id: &str,
        playlist_id: &str,
        track_id: &str,
    ) -> SonoraResult<()> {
        let conn = self.conn()?;
        let next_pos: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM playlist_tracks WHERE playlist_id = ?1",
                params![playlist_id],
                |r| r.get(0),
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        conn.execute(
            "INSERT INTO playlist_tracks (id, playlist_id, track_id, added_by_user_id, position)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![Uuid::new_v4().to_string(), playlist_id, track_id, user_id, next_pos],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        conn.execute(
            "UPDATE playlists SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?1",
            params![playlist_id],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn remove_track_from_playlist(&self, playlist_id: &str, position: i64) -> SonoraResult<()> {
        let conn = self.conn()?;
        conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1 AND position = ?2",
            params![playlist_id, position],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        conn.execute(
            "UPDATE playlist_tracks SET position = position - 1 WHERE playlist_id = ?1 AND position > ?2",
            params![playlist_id, position],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn reorder_playlist_track(
        &self,
        playlist_id: &str,
        from_pos: i64,
        to_pos: i64,
    ) -> SonoraResult<()> {
        if from_pos == to_pos {
            return Ok(());
        }
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut ids: Vec<String> = {
            let mut stmt = tx
                .prepare("SELECT id FROM playlist_tracks WHERE playlist_id = ?1 ORDER BY position ASC")
                .map_err(|e| SonoraError::Database(e.to_string()))?;
            let collected: Vec<String> = stmt
                .query_map(params![playlist_id], |r| r.get(0))
                .map_err(|e| SonoraError::Database(e.to_string()))?
                .filter_map(Result::ok)
                .collect();
            collected
        };
        let from_idx = from_pos as usize;
        let to_idx = to_pos as usize;
        if from_idx >= ids.len() || to_idx >= ids.len() {
            return Err(SonoraError::Validation("Playlist reorder position out of bounds".into()));
        }
        let moved = ids.remove(from_idx);
        ids.insert(to_idx, moved);
        for (pos, row_id) in ids.iter().enumerate() {
            tx.execute(
                "UPDATE playlist_tracks SET position = ?1 WHERE id = ?2",
                params![pos as i64, row_id],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        }
        tx.commit().map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn set_smart_playlist_rules(
        &self,
        playlist_id: &str,
        match_all: bool,
        rules: &[SmartRuleRecord],
    ) -> SonoraResult<()> {
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(|e| SonoraError::Database(e.to_string()))?;
        tx.execute(
            "UPDATE playlists SET is_smart = 1, smart_match_all = ?1 WHERE id = ?2",
            params![if match_all { 1 } else { 0 }, playlist_id],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        tx.execute("DELETE FROM smart_playlist_rules WHERE playlist_id = ?1", params![playlist_id])
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        for r in rules {
            tx.execute(
                "INSERT INTO smart_playlist_rules (id, playlist_id, field, operator, value) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![Uuid::new_v4().to_string(), playlist_id, r.field, r.operator, r.value],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        }
        tx.commit().map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn list_smart_playlist_rules(&self, playlist_id: &str) -> SonoraResult<Vec<SmartRuleRecord>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT id, field, operator, value FROM smart_playlist_rules WHERE playlist_id = ?1")
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![playlist_id], |r| {
                Ok(SmartRuleRecord {
                    id: r.get(0)?,
                    field: r.get(1)?,
                    operator: r.get(2)?,
                    value: r.get(3)?,
                })
            })
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn get_playlist_tracks(&self, user_id: &str, playlist_id: &str) -> SonoraResult<Vec<TrackRecord>> {
        let pl = self
            .get_playlist(user_id, playlist_id)?
            .ok_or_else(|| SonoraError::NotFound("Playlist not found".into()))?;

        if pl.is_smart {
            let rules = self.list_smart_playlist_rules(playlist_id)?;
            let all_tracks = self.list_tracks(user_id, "date_added", false, false, 2000, 0)?;
            if rules.is_empty() {
                return Ok(all_tracks);
            }
            let matched = all_tracks
                .into_iter()
                .filter(|t| {
                    let check = |r: &SmartRuleRecord| -> bool {
                        let v_low = r.value.to_lowercase();
                        match r.field.as_str() {
                            "genre" => match_str(t.genre.as_deref().unwrap_or(""), &r.operator, &v_low),
                            "artist" => match_str(&t.artist_name, &r.operator, &v_low),
                            "album" => match_str(&t.album_title, &r.operator, &v_low),
                            "release_year" => match_num(t.release_year.unwrap_or(0), &r.operator, r.value.parse().unwrap_or(0)),
                            "play_count" => match_num(t.play_count, &r.operator, r.value.parse().unwrap_or(0)),
                            "rating" => match_num(t.rating, &r.operator, r.value.parse().unwrap_or(0)),
                            "duration_ms" => match_num(t.duration_ms, &r.operator, r.value.parse().unwrap_or(0)),
                            "liked" => {
                                let want = v_low == "true" || v_low == "1";
                                if r.operator == "neq" { t.liked != want } else { t.liked == want }
                            }
                            _ => true,
                        }
                    };
                    if pl.smart_match_all {
                        rules.iter().all(check)
                    } else {
                        rules.iter().any(check)
                    }
                })
                .collect();
            return Ok(matched);
        }

        let conn = self.conn()?;
        let sql = format!(
            "SELECT t.*,
                    CASE WHEN ls.track_id IS NOT NULL THEN 1 ELSE 0 END AS liked,
                    COALESCE(lf.is_missing, 0) AS is_missing,
                    COALESCE(lf.is_duplicate, 0) AS is_duplicate
             FROM playlist_tracks pt
             JOIN tracks t ON t.id = pt.track_id
             LEFT JOIN liked_songs ls ON ls.track_id = t.id AND ls.user_id = ?1
             LEFT JOIN local_files lf ON lf.track_id = t.id
             WHERE pt.playlist_id = ?2
             ORDER BY pt.position ASC"
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id, playlist_id], map_track_row)
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn export_playlist_m3u(&self, user_id: &str, playlist_id: &str) -> SonoraResult<String> {
        let pl = self
            .get_playlist(user_id, playlist_id)?
            .ok_or_else(|| SonoraError::NotFound("Playlist not found".into()))?;
        let tracks = self.get_playlist_tracks(user_id, playlist_id)?;
        let mut out = format!("#EXTM3U\n#PLAYLIST:{}\n", pl.name);
        for t in tracks {
            let secs = t.duration_ms / 1000;
            out.push_str(&format!("#EXTINF:{},{} - {}\n{}\n", secs, t.artist_name, t.title, t.source_uri));
        }
        Ok(out)
    }

    pub fn import_playlist_m3u(
        &self,
        user_id: &str,
        name: &str,
        m3u_content: &str,
    ) -> SonoraResult<(PlaylistRecord, usize)> {
        let pl = self.create_playlist(user_id, name, "Imported from M3U", false, false, None)?;
        let mut imported = 0usize;
        for line in m3u_content.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            let track_id: Option<String> = {
                let conn = self.conn()?;
                conn.query_row(
                    "SELECT id FROM tracks WHERE source_uri = ?1 LIMIT 1",
                    params![trimmed],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| SonoraError::Database(e.to_string()))?
            };
            if let Some(tid) = track_id {
                self.add_track_to_playlist(user_id, &pl.id, &tid)?;
                imported += 1;
            }
        }
        let refreshed = self.get_playlist(user_id, &pl.id)?.unwrap_or(pl);
        Ok((refreshed, imported))
    }

    // =========================================================================
    // GLOBAL SEARCH (FTS5 + FUZZY TYPO TOLERANCE + HISTORY)
    // =========================================================================

    pub fn search_catalog(&self, user_id: &str, query: &str, limit: usize) -> SonoraResult<SearchResults> {
        let clean = sanitize_text_input(query, 160)?;
        if clean.is_empty() {
            return Ok(SearchResults {
                query: clean,
                tracks: vec![],
                albums: vec![],
                artists: vec![],
                playlists: vec![],
            });
        }

        // Record search history
        {
            let conn = self.conn()?;
            let _ = conn.execute(
                "INSERT INTO search_history (id, user_id, query) VALUES (?1, ?2, ?3)",
                params![Uuid::new_v4().to_string(), user_id, clean],
            );
        }

        let lower = clean.to_lowercase();
        let all_tracks = self.list_tracks(user_id, "play_count", false, false, 2000, 0)?;
        let mut scored_tracks: Vec<(i32, TrackRecord)> = all_tracks
            .into_iter()
            .filter_map(|t| {
                let hay = format!(
                    "{} {} {} {}",
                    t.title,
                    t.artist_name,
                    t.album_title,
                    t.genre.as_deref().unwrap_or("")
                )
                .to_lowercase();
                let score = fuzzy_match_score(&hay, &lower);
                if score > 0 {
                    Some((score, t))
                } else {
                    None
                }
            })
            .collect();
        scored_tracks.sort_by(|a, b| b.0.cmp(&a.0));
        let tracks: Vec<TrackRecord> = scored_tracks.into_iter().take(limit).map(|(_, t)| t).collect();

        let albums: Vec<AlbumRecord> = self
            .list_albums(user_id)?
            .into_iter()
            .filter(|a| fuzzy_match_score(&format!("{} {}", a.title, a.artist_name).to_lowercase(), &lower) > 0)
            .take(limit)
            .collect();

        let artists: Vec<ArtistRecord> = self
            .list_artists(user_id)?
            .into_iter()
            .filter(|a| fuzzy_match_score(&a.name.to_lowercase(), &lower) > 0)
            .take(limit)
            .collect();

        let playlists: Vec<PlaylistRecord> = self
            .list_playlists(user_id)?
            .into_iter()
            .filter(|p| fuzzy_match_score(&format!("{} {}", p.name, p.description).to_lowercase(), &lower) > 0)
            .take(limit)
            .collect();

        Ok(SearchResults {
            query: clean,
            tracks,
            albums,
            artists,
            playlists,
        })
    }

    pub fn list_search_history(&self, user_id: &str) -> SonoraResult<Vec<String>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT query FROM search_history WHERE user_id = ?1
                 GROUP BY query ORDER BY MAX(searched_at) DESC LIMIT 12",
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id], |r| r.get(0))
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(rows.filter_map(Result::ok).collect())
    }

    pub fn clear_search_history(&self, user_id: &str) -> SonoraResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM search_history WHERE user_id = ?1", params![user_id])
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    // =========================================================================
    // PLAYBACK STATE, HISTORY, QUEUE, LYRICS, EQ PRESETS & SETTINGS
    // =========================================================================

    pub fn save_playback_state(&self, user_id: &str, state: &PersistedPlaybackState) -> SonoraResult<()> {
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO playback_state (user_id, current_track_id, position_ms, volume, muted, shuffle, repeat_mode, playback_speed, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             ON CONFLICT(user_id) DO UPDATE SET
                current_track_id = excluded.current_track_id,
                position_ms = excluded.position_ms,
                volume = excluded.volume,
                muted = excluded.muted,
                shuffle = excluded.shuffle,
                repeat_mode = excluded.repeat_mode,
                playback_speed = excluded.playback_speed,
                updated_at = excluded.updated_at",
            params![
                user_id,
                state.current_track_id,
                state.position_ms,
                state.volume,
                if state.muted { 1 } else { 0 },
                if state.shuffle { 1 } else { 0 },
                state.repeat_mode,
                state.playback_speed
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn load_playback_state(&self, user_id: &str) -> SonoraResult<PersistedPlaybackState> {
        let conn = self.conn()?;
        conn.query_row(
            "SELECT current_track_id, position_ms, volume, muted, shuffle, repeat_mode, playback_speed
             FROM playback_state WHERE user_id = ?1",
            params![user_id],
            |r| {
                Ok(PersistedPlaybackState {
                    current_track_id: r.get(0)?,
                    position_ms: r.get(1)?,
                    volume: r.get(2)?,
                    muted: r.get::<_, i64>(3)? != 0,
                    shuffle: r.get::<_, i64>(4)? != 0,
                    repeat_mode: r.get(5)?,
                    playback_speed: r.get(6)?,
                })
            },
        )
        .map_err(|e| SonoraError::Database(e.to_string()))
    }

    pub fn record_play_event(
        &self,
        user_id: &str,
        track_id: &str,
        listened_ms: i64,
        completed: bool,
        skipped: bool,
    ) -> SonoraResult<()> {
        let conn = self.conn()?;
        let hour = chrono::Local::now().format("%H").to_string().parse::<i64>().unwrap_or(0);
        let today = Utc::now().format("%Y-%m-%d").to_string();

        conn.execute(
            "INSERT INTO playback_history (id, user_id, track_id, listened_ms, completed, skipped, hour_of_day)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                Uuid::new_v4().to_string(),
                user_id,
                track_id,
                listened_ms,
                if completed { 1 } else { 0 },
                if skipped { 1 } else { 0 },
                hour
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;

        if skipped {
            let _ = conn.execute(
                "UPDATE tracks SET skip_count = skip_count + 1 WHERE id = ?1",
                params![track_id],
            );
        } else {
            let _ = conn.execute(
                "UPDATE tracks SET play_count = play_count + 1 WHERE id = ?1",
                params![track_id],
            );
        }

        let _ = conn.execute(
            "INSERT INTO listening_stats (user_id, stat_date, total_listened_ms, tracks_played)
             VALUES (?1, ?2, ?3, 1)
             ON CONFLICT(user_id, stat_date) DO UPDATE SET
                total_listened_ms = total_listened_ms + excluded.total_listened_ms,
                tracks_played = tracks_played + 1",
            params![user_id, today, listened_ms.max(0)],
        );
        Ok(())
    }

    pub fn list_recently_played(&self, user_id: &str, limit: i64) -> SonoraResult<Vec<TrackRecord>> {
        let conn = self.conn()?;
        let sql = "
            SELECT t.*,
                   CASE WHEN ls.track_id IS NOT NULL THEN 1 ELSE 0 END AS liked,
                   COALESCE(lf.is_missing, 0) AS is_missing,
                   COALESCE(lf.is_duplicate, 0) AS is_duplicate
            FROM (
                SELECT track_id, MAX(played_at) AS last_played
                FROM playback_history
                WHERE user_id = ?1
                GROUP BY track_id
                ORDER BY last_played DESC
                LIMIT ?2
            ) recent
            JOIN tracks t ON t.id = recent.track_id
            LEFT JOIN liked_songs ls ON ls.track_id = t.id AND ls.user_id = ?1
            LEFT JOIN local_files lf ON lf.track_id = t.id
            ORDER BY recent.last_played DESC
        ";
        let mut stmt = conn.prepare(sql).map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id, limit.clamp(1, 200)], map_track_row)
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn clear_listening_history(&self, user_id: &str) -> SonoraResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM playback_history WHERE user_id = ?1", params![user_id])
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn save_queue(&self, user_id: &str, track_ids: &[String]) -> SonoraResult<()> {
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(|e| SonoraError::Database(e.to_string()))?;
        tx.execute("DELETE FROM queue_items WHERE user_id = ?1", params![user_id])
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        for (pos, tid) in track_ids.iter().enumerate() {
            tx.execute(
                "INSERT INTO queue_items (id, user_id, track_id, position) VALUES (?1, ?2, ?3, ?4)",
                params![Uuid::new_v4().to_string(), user_id, tid, pos as i64],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        }
        tx.commit().map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn load_queue(&self, user_id: &str) -> SonoraResult<Vec<TrackRecord>> {
        let conn = self.conn()?;
        let sql = "
            SELECT t.*,
                   CASE WHEN ls.track_id IS NOT NULL THEN 1 ELSE 0 END AS liked,
                   COALESCE(lf.is_missing, 0) AS is_missing,
                   COALESCE(lf.is_duplicate, 0) AS is_duplicate
            FROM queue_items q
            JOIN tracks t ON t.id = q.track_id
            LEFT JOIN liked_songs ls ON ls.track_id = t.id AND ls.user_id = ?1
            LEFT JOIN local_files lf ON lf.track_id = t.id
            WHERE q.user_id = ?1
            ORDER BY q.position ASC
        ";
        let mut stmt = conn.prepare(sql).map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id], map_track_row)
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn get_lyrics(&self, track_id: &str) -> SonoraResult<Option<LyricsRecord>> {
        let conn = self.conn()?;
        let row_mapper = |r: &rusqlite::Row<'_>| {
            Ok(LyricsRecord {
                track_id: r.get(0)?,
                source: r.get(1)?,
                is_synced: r.get::<_, i64>(2)? != 0,
                is_instrumental: r.get::<_, i64>(3)? != 0,
                plain_lyrics: r.get(4)?,
                synced_lrc: r.get(5)?,
                language: r.get(6)?,
            })
        };

        if let Some(found) = conn
            .query_row(
                "SELECT track_id, source, is_synced, is_instrumental, plain_lyrics, synced_lrc, language
                 FROM lyrics_metadata WHERE track_id = ?1",
                params![track_id],
                row_mapper,
            )
            .optional()
            .map_err(|e| SonoraError::Database(e.to_string()))?
        {
            return Ok(Some(found));
        }

        conn.query_row(
            "SELECT track_id, source, is_synced, is_instrumental, plain_lyrics, synced_lrc, language
             FROM external_lyrics_cache WHERE track_id = ?1",
            params![track_id],
            row_mapper,
        )
        .optional()
        .map_err(|e| SonoraError::Database(e.to_string()))
    }

    pub fn save_lyrics(&self, rec: &LyricsRecord) -> SonoraResult<()> {
        let conn = self.conn()?;
        let exists_in_tracks: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM tracks WHERE id = ?1)",
                params![rec.track_id],
                |r| r.get(0),
            )
            .unwrap_or(false);

        let table = if exists_in_tracks {
            "lyrics_metadata"
        } else {
            "external_lyrics_cache"
        };

        let sql = format!(
            "INSERT INTO {table} (track_id, source, is_synced, is_instrumental, plain_lyrics, synced_lrc, language)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(track_id) DO UPDATE SET
                source = excluded.source,
                is_synced = excluded.is_synced,
                is_instrumental = excluded.is_instrumental,
                plain_lyrics = excluded.plain_lyrics,
                synced_lrc = excluded.synced_lrc,
                language = excluded.language,
                fetched_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
        );

        conn.execute(
            &sql,
            params![
                rec.track_id,
                rec.source,
                if rec.is_synced { 1 } else { 0 },
                if rec.is_instrumental { 1 } else { 0 },
                rec.plain_lyrics,
                rec.synced_lrc,
                rec.language
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn list_eq_presets(&self, user_id: &str) -> SonoraResult<Vec<EqualizerPresetModel>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, is_builtin, bands_json, preamp_db, bass_boost, treble_boost
                 FROM equalizer_presets WHERE user_id IS NULL OR user_id = ?1 ORDER BY is_builtin DESC, name ASC",
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id], |r| {
                let json: String = r.get(3)?;
                let parsed: Vec<f32> = serde_json::from_str(&json).unwrap_or_else(|_| vec![0.0; 10]);
                let mut bands = [0.0_f32; 10];
                for (i, v) in parsed.iter().take(10).enumerate() {
                    bands[i] = *v;
                }
                Ok(EqualizerPresetModel {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    is_builtin: r.get::<_, i64>(2)? != 0,
                    bands_db: bands,
                    preamp_db: r.get(4)?,
                    bass_boost_db: r.get(5)?,
                    treble_boost_db: r.get(6)?,
                })
            })
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn save_custom_eq_preset(
        &self,
        user_id: &str,
        name: &str,
        bands_db: [f32; 10],
        preamp_db: f32,
        bass_boost_db: f32,
        treble_boost_db: f32,
    ) -> SonoraResult<EqualizerPresetModel> {
        let clean = sanitize_text_input(name, 60)?;
        if clean.is_empty() {
            return Err(SonoraError::Validation("Preset name cannot be empty".into()));
        }
        let id = Uuid::new_v4().to_string();
        let json = serde_json::to_string(&bands_db).unwrap_or_else(|_| "[0,0,0,0,0,0,0,0,0,0]".into());
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO equalizer_presets (id, user_id, name, is_builtin, bands_json, preamp_db, bass_boost, treble_boost)
             VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, ?7)",
            params![id, user_id, clean, json, preamp_db, bass_boost_db, treble_boost_db],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(EqualizerPresetModel {
            id,
            name: clean,
            is_builtin: false,
            bands_db,
            preamp_db,
            bass_boost_db,
            treble_boost_db,
        })
    }

    pub fn get_all_settings(&self, user_id: &str) -> SonoraResult<HashMap<String, serde_json::Value>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT key, value_json FROM user_settings WHERE user_id = ?1")
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut map = HashMap::new();
        for pair in rows.flatten() {
            if let Ok(val) = serde_json::from_str(&pair.1) {
                map.insert(pair.0, val);
            }
        }
        Ok(map)
    }

    pub fn set_setting(&self, user_id: &str, key: &str, value: &serde_json::Value) -> SonoraResult<()> {
        let clean_key = sanitize_text_input(key, 80)?;
        let json = serde_json::to_string(value)
            .map_err(|e| SonoraError::Validation(format!("Invalid setting value: {e}")))?;
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO user_settings (user_id, key, value_json, updated_at)
             VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             ON CONFLICT(user_id, key) DO UPDATE SET
                value_json = excluded.value_json,
                updated_at = excluded.updated_at",
            params![user_id, clean_key, json],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn reset_settings(&self, user_id: &str) -> SonoraResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM user_settings WHERE user_id = ?1", params![user_id])
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }
}

fn match_str(actual: &str, op: &str, target_lower: &str) -> bool {
    let act = actual.to_lowercase();
    match op {
        "eq" => act == target_lower,
        "neq" => act != target_lower,
        "contains" => act.contains(target_lower),
        _ => act.contains(target_lower),
    }
}

fn match_num(actual: i64, op: &str, target: i64) -> bool {
    match op {
        "eq" => actual == target,
        "neq" => actual != target,
        "gt" => actual > target,
        "gte" => actual >= target,
        "lt" => actual < target,
        "lte" => actual <= target,
        _ => false,
    }
}

/// Scores exact, prefix, substring, and typo-tolerant (Levenshtein <= 2) matches.
pub fn fuzzy_match_score(haystack_lower: &str, query_lower: &str) -> i32 {
    if haystack_lower == query_lower {
        return 100;
    }
    if haystack_lower.starts_with(query_lower) {
        return 85;
    }
    if haystack_lower.contains(query_lower) {
        return 70;
    }
    let words: Vec<&str> = haystack_lower.split_whitespace().collect();
    let q_words: Vec<&str> = query_lower.split_whitespace().collect();
    if q_words.is_empty() {
        return 0;
    }
    let mut matched = 0;
    for qw in &q_words {
        let best_word = words.iter().any(|w| {
            w.contains(qw) || (qw.len() >= 3 && levenshtein(w, qw) <= if qw.len() >= 6 { 2 } else { 1 })
        });
        if best_word {
            matched += 1;
        }
    }
    if matched == q_words.len() {
        return 45;
    }
    0
}

fn levenshtein(a: &str, b: &str) -> usize {
    let a_chars: Vec<char> = a.chars().collect();
    let b_chars: Vec<char> = b.chars().collect();
    let n = a_chars.len();
    let m = b_chars.len();
    let mut dp = vec![vec![0usize; m + 1]; n + 1];
    for i in 0..=n {
        dp[i][0] = i;
    }
    for j in 0..=m {
        dp[0][j] = j;
    }
    for i in 1..=n {
        for j in 1..=m {
            let cost = usize::from(a_chars[i - 1] != b_chars[j - 1]);
            let mut val = (dp[i - 1][j] + 1)
                .min(dp[i][j - 1] + 1)
                .min(dp[i - 1][j - 1] + cost);
            if i > 1
                && j > 1
                && a_chars[i - 1] == b_chars[j - 2]
                && a_chars[i - 2] == b_chars[j - 1]
            {
                val = val.min(dp[i - 2][j - 2] + 1);
            }
            dp[i][j] = val;
        }
    }
    dp[n][m]
}
