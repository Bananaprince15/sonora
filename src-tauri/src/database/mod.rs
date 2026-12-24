pub mod db;
pub mod repositories;

pub use db::{Database, GUEST_USER_ID};
pub use repositories::*;

use std::path::PathBuf;

/// Current SQLite migration revision bundled with SONORA.
pub const SCHEMA_VERSION: &str = "0001_initial_schema";

/// Bundled SQL schema text compiled into the binary for deterministic migrations.
pub const INITIAL_MIGRATION_SQL: &str = include_str!("../../../migrations/0001_initial_schema.sql");

/// Database configuration resolved at startup.
#[derive(Debug, Clone)]
pub struct DatabaseConfig {
    pub database_path: PathBuf,
    pub wal_mode: bool,
    pub foreign_keys: bool,
}

impl DatabaseConfig {
    pub fn from_data_dir(data_dir: &std::path::Path) -> Self {
        Self {
            database_path: data_dir.join("sonora.db"),
            wal_mode: true,
            foreign_keys: true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initial_migration_includes_all_required_core_tables() {
        let db = Database::open_in_memory().unwrap();
        let presets = db.list_eq_presets(GUEST_USER_ID).unwrap();
        assert_eq!(presets.len(), 14);
    }

    #[test]
    fn persists_tracks_likes_playlists_smart_rules_m3u_and_fuzzy_search() {
        let db = Database::open_in_memory().unwrap();
        let tid = db
            .upsert_local_track(&UpsertLocalTrackInput {
                folder_id: None,
                file_path: "/music/miles_kind_of_blue_01.flac".into(),
                file_size_bytes: 28_000_000,
                file_hash: "abc123".into(),
                modified_at: None,
                title: "So What".into(),
                artist_name: "Miles Davis".into(),
                album_title: "Kind of Blue".into(),
                track_number: Some(1),
                disc_number: 1,
                duration_ms: 562_000,
                release_year: Some(1959),
                genre: Some("Jazz".into()),
                sample_rate: Some(96_000),
                bit_depth: Some(24),
                bitrate_kbps: Some(2900),
                codec: Some("flac".into()),
                replaygain_track_db: Some(-3.2),
                artwork_path: None,
                embedded_lyrics: None,
                synced_lrc: None,
            })
            .unwrap();

        // Like persistence
        assert!(db.toggle_like_track(GUEST_USER_ID, &tid).unwrap());
        let liked = db.list_tracks(GUEST_USER_ID, "title", true, false, 50, 0).unwrap();
        assert_eq!(liked.len(), 1);
        assert_eq!(liked[0].title, "So What");

        // Typo-tolerant search ("Miels Davs")
        let search = db.search_catalog(GUEST_USER_ID, "Miels Davs", 10).unwrap();
        assert_eq!(search.tracks.len(), 1);
        assert_eq!(search.artists.len(), 1);

        // Manual playlist + M3U export + re-import
        let pl = db
            .create_playlist(GUEST_USER_ID, "Late Night Jazz", "Essential trumpet", false, false, None)
            .unwrap();
        db.add_track_to_playlist(GUEST_USER_ID, &pl.id, &tid).unwrap();
        let m3u = db.export_playlist_m3u(GUEST_USER_ID, &pl.id).unwrap();
        assert!(m3u.contains("#EXTM3U"));
        assert!(m3u.contains("Miles Davis - So What"));

        let (_imported_pl, count) = db
            .import_playlist_m3u(GUEST_USER_ID, "Reimported Jazz", &m3u)
            .unwrap();
        assert_eq!(count, 1);

        // Smart playlist rule evaluation
        let smart = db
            .create_playlist(GUEST_USER_ID, "Liked Jazz", "", false, true, None)
            .unwrap();
        db.set_smart_playlist_rules(
            &smart.id,
            true,
            &[
                SmartRuleRecord {
                    id: "r1".into(),
                    field: "genre".into(),
                    operator: "eq".into(),
                    value: "Jazz".into(),
                },
                SmartRuleRecord {
                    id: "r2".into(),
                    field: "liked".into(),
                    operator: "eq".into(),
                    value: "true".into(),
                },
            ],
        )
        .unwrap();
        let smart_tracks = db.get_playlist_tracks(GUEST_USER_ID, &smart.id).unwrap();
        assert_eq!(smart_tracks.len(), 1);

        // Settings persistence
        db.set_setting(GUEST_USER_ID, "theme", &serde_json::json!("light"))
            .unwrap();
        let settings = db.get_all_settings(GUEST_USER_ID).unwrap();
        assert_eq!(settings.get("theme"), Some(&serde_json::json!("light")));
    }
}
