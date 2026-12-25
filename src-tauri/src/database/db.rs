use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};

use rusqlite::{params, Connection};

use crate::audio::builtin_eq_presets;
use crate::database::{INITIAL_MIGRATION_SQL, SCHEMA_VERSION};
use crate::utils::{SonoraError, SonoraResult};

pub const GUEST_USER_ID: &str = "guest";

/// Thread-safe SQLite 3 connection wrapper managing WAL mode, migrations, and transactions.
#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
}

impl Database {
    pub fn open(path: &Path) -> SonoraResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)
            .map_err(|e| SonoraError::Database(format!("Failed to open SQLite DB: {e}")))?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        db.configure_and_migrate()?;
        Ok(db)
    }

    pub fn open_in_memory() -> SonoraResult<Self> {
        let conn = Connection::open_in_memory()
            .map_err(|e| SonoraError::Database(format!("Failed to open in-memory SQLite DB: {e}")))?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        db.configure_and_migrate()?;
        Ok(db)
    }

    pub fn conn(&self) -> SonoraResult<MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| SonoraError::Database("SQLite connection mutex poisoned".into()))
    }

    fn configure_and_migrate(&self) -> SonoraResult<()> {
        let conn = self.conn()?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA foreign_keys = ON;
             PRAGMA synchronous = NORMAL;
             PRAGMA busy_timeout = 5000;",
        )
        .map_err(|e| SonoraError::Database(format!("PRAGMA setup failed: {e}")))?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS _sonora_migrations (
                version TEXT PRIMARY KEY NOT NULL,
                applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            )",
            [],
        )
        .map_err(|e| SonoraError::Database(format!("Migration table creation failed: {e}")))?;

        let already_applied: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM _sonora_migrations WHERE version = ?1)",
                params![SCHEMA_VERSION],
                |row| row.get(0),
            )
            .map_err(|e| SonoraError::Database(format!("Migration check failed: {e}")))?;

        if !already_applied {
            conn.execute_batch(INITIAL_MIGRATION_SQL)
                .map_err(|e| SonoraError::Database(format!("Schema migration failed: {e}")))?;
            conn.execute(
                "INSERT INTO _sonora_migrations (version) VALUES (?1)",
                params![SCHEMA_VERSION],
            )
            .map_err(|e| SonoraError::Database(format!("Migration record insert failed: {e}")))?;
        }

        // Idempotent cache table for online streaming tracks (Audius, YouTube, Jamendo, Catalog)
        // whose track_id is not a foreign key in the local `tracks` table.
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS external_lyrics_cache (
                track_id TEXT PRIMARY KEY NOT NULL,
                source TEXT NOT NULL DEFAULT 'lrclib',
                is_synced INTEGER NOT NULL DEFAULT 0,
                is_instrumental INTEGER NOT NULL DEFAULT 0,
                plain_lyrics TEXT,
                synced_lrc TEXT,
                language TEXT,
                fetched_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );",
        )
        .map_err(|e| SonoraError::Database(format!("External lyrics cache setup failed: {e}")))?;

        // Seed default offline Guest account so local playback & library work without registration.
        conn.execute(
            "INSERT OR IGNORE INTO users (id, username, display_name, is_guest)
             VALUES (?1, 'guest', 'Guest Listener', 1)",
            params![GUEST_USER_ID],
        )
        .map_err(|e| SonoraError::Database(format!("Guest seed failed: {e}")))?;

        // Seed default playback state for guest.
        conn.execute(
            "INSERT OR IGNORE INTO playback_state (user_id) VALUES (?1)",
            params![GUEST_USER_ID],
        )
        .map_err(|e| SonoraError::Database(format!("Playback state seed failed: {e}")))?;

        // Seed built-in equalizer presets.
        for preset in builtin_eq_presets() {
            let bands_json = serde_json::to_string(&preset.bands_db)
                .unwrap_or_else(|_| "[0,0,0,0,0,0,0,0,0,0]".into());
            conn.execute(
                "INSERT OR IGNORE INTO equalizer_presets
                 (id, user_id, name, is_builtin, bands_json, preamp_db, bass_boost, treble_boost)
                 VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    preset.id,
                    preset.name,
                    if preset.is_builtin { 1 } else { 0 },
                    bands_json,
                    preset.preamp_db,
                    preset.bass_boost_db,
                    preset.treble_boost_db,
                ],
            )
            .map_err(|e| SonoraError::Database(format!("EQ preset seed failed: {e}")))?;
        }

        Ok(())
    }
}
