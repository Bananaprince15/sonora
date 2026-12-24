pub mod auth;
pub mod downloads;
pub mod os_media;
pub mod recommendations;
pub mod scanner;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use chrono::Utc;

use crate::audio::{AudioEngine, AudioPipelineConfig};
use crate::database::{Database, DatabaseConfig, GUEST_USER_ID, SCHEMA_VERSION};
use crate::models::{AppInfo, SubsystemStage, SubsystemStatus, SystemHealth};
use crate::providers::{default_provider_registry, ProviderDescriptor};
use crate::services::downloads::DownloadManager;
use crate::services::os_media::OsMediaController;
use crate::services::scanner::FolderWatcherService;
use crate::utils::resolve_data_dir;

/// Shared application state managed by Tauri across all 10 phases.
pub struct AppState {
    pub started_instant: Instant,
    pub started_at_iso: String,
    pub data_dir: PathBuf,
    pub artwork_dir: PathBuf,
    pub db_config: DatabaseConfig,
    pub db: Database,
    pub audio_defaults: AudioPipelineConfig,
    pub audio_engine: Arc<AudioEngine>,
    pub folder_watcher: FolderWatcherService,
    pub download_manager: DownloadManager,
    pub os_media: OsMediaController,
    pub active_user_id: Mutex<String>,
    pub providers: Vec<ProviderDescriptor>,
}

impl AppState {
    pub fn initialize() -> Self {
        let data_dir = resolve_data_dir().unwrap_or_else(|_| PathBuf::from("./.sonora"));
        Self::initialize_with_data_dir(data_dir)
    }

    pub fn initialize_with_data_dir(data_dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&data_dir);
        let artwork_dir = data_dir.join("artwork");
        let download_dir = data_dir.join("downloads");
        let db_config = DatabaseConfig::from_data_dir(&data_dir);

        let db = Database::open(&db_config.database_path)
            .unwrap_or_else(|err| {
                tracing::error!("Falling back to in-memory SQLite DB: {err}");
                Database::open_in_memory().expect("in-memory SQLite failed")
            });

        let folder_watcher = FolderWatcherService::start(db.clone(), artwork_dir.clone());
        if let Ok(folders) = db.list_local_folders() {
            for f in folders {
                if f.auto_scan {
                    let _ = folder_watcher.watch_folder(std::path::Path::new(&f.path));
                }
            }
        }

        let audio_engine = Arc::new(AudioEngine::spawn());
        let download_manager = DownloadManager::new(download_dir);

        Self {
            started_instant: Instant::now(),
            started_at_iso: Utc::now().to_rfc3339(),
            data_dir,
            artwork_dir,
            db_config,
            db,
            audio_defaults: AudioPipelineConfig::default(),
            audio_engine,
            folder_watcher,
            download_manager,
            os_media: OsMediaController::new(),
            active_user_id: Mutex::new(GUEST_USER_ID.into()),
            providers: default_provider_registry(),
        }
    }

    pub fn current_user_id(&self) -> String {
        self.active_user_id
            .lock()
            .map(|g| g.clone())
            .unwrap_or_else(|_| GUEST_USER_ID.into())
    }

    pub fn set_current_user_id(&self, user_id: String) {
        if let Ok(mut g) = self.active_user_id.lock() {
            *g = user_id;
        }
    }

    pub fn app_info(&self) -> AppInfo {
        AppInfo {
            name: "SONORA".into(),
            version: env!("CARGO_PKG_VERSION").into(),
            platform: std::env::consts::OS.into(),
            arch: std::env::consts::ARCH.into(),
            data_dir: self.data_dir.display().to_string(),
            schema_version: SCHEMA_VERSION.into(),
            current_phase: 10,
            started_at: self.started_at_iso.clone(),
        }
    }

    pub fn system_health(&self) -> SystemHealth {
        let audio_snap = self.audio_engine.snapshot();
        SystemHealth {
            status: "operational".into(),
            uptime_seconds: self.started_instant.elapsed().as_secs(),
            subsystems: vec![
                SubsystemStatus {
                    id: "core_runtime".into(),
                    name: "Tauri 2 Native Core & Security Boundary".into(),
                    stage: SubsystemStage::Active,
                    phase: 1,
                    detail: "Strict capabilities, CSP policy, path traversal guard, and structured IPC active.".into(),
                },
                SubsystemStatus {
                    id: "audio_engine".into(),
                    name: "Symphonia + CPAL + 10-Band DSP Audio Engine".into(),
                    stage: SubsystemStage::Active,
                    phase: 3,
                    detail: format!("Single-engine audio thread active ({}).", audio_snap.output_note),
                },
                SubsystemStatus {
                    id: "sqlite_database".into(),
                    name: "SQLite 3 WAL Database, FTS5 & Local Scanner".into(),
                    stage: SubsystemStage::Active,
                    phase: 4,
                    detail: format!("Persistent database active at {}.", self.db_config.database_path.display()),
                },
                SubsystemStatus {
                    id: "recommendations_downloads".into(),
                    name: "History Recommendations & Resumable Downloads".into(),
                    stage: SubsystemStage::Active,
                    phase: 8,
                    detail: "History-driven recommendation scorer and HTTP Range download manager active.".into(),
                },
                SubsystemStatus {
                    id: "accounts_auth".into(),
                    name: "Local Argon2id Accounts & Optional Sync".into(),
                    stage: SubsystemStage::Active,
                    phase: 9,
                    detail: "Guest mode + Argon2id local accounts active; cloud sync activates when user sets sync URL.".into(),
                },
            ],
        }
    }
}
