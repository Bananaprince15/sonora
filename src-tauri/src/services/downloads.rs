use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};

use futures_util::StreamExt;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::database::Database;
use crate::utils::{SonoraError, SonoraResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRecord {
    pub id: String,
    pub entity_type: String,
    pub entity_id: String,
    pub source_url: String,
    pub local_path: String,
    pub quality: String,
    pub status: String,
    pub bytes_downloaded: i64,
    pub total_bytes: i64,
    pub error_message: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageUsageReport {
    pub download_dir: String,
    pub completed_count: usize,
    pub total_bytes: u64,
}

/// Manages resumable offline downloads strictly for permitted non-DRM content
/// (RSS podcast enclosures, LibriVox public-domain audiobooks, user-owned servers).
pub struct DownloadManager {
    download_dir: PathBuf,
    cancel_flags: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    pause_flags: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
}

impl DownloadManager {
    pub fn new(download_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&download_dir);
        Self {
            download_dir,
            cancel_flags: Arc::new(Mutex::new(HashMap::new())),
            pause_flags: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn list_downloads(&self, db: &Database, user_id: &str) -> SonoraResult<Vec<DownloadRecord>> {
        let conn = db.conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, entity_type, entity_id, source_url, local_path, quality, status,
                        bytes_downloaded, total_bytes, error_message, created_at
                 FROM downloads WHERE user_id = ?1 ORDER BY created_at DESC",
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id], |r| {
                Ok(DownloadRecord {
                    id: r.get(0)?,
                    entity_type: r.get(1)?,
                    entity_id: r.get(2)?,
                    source_url: r.get(3)?,
                    local_path: r.get(4)?,
                    quality: r.get(5)?,
                    status: r.get(6)?,
                    bytes_downloaded: r.get(7)?,
                    total_bytes: r.get(8)?,
                    error_message: r.get(9)?,
                    created_at: r.get(10)?,
                })
            })
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| SonoraError::Database(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn enqueue_and_start(
        &self,
        db: Database,
        user_id: String,
        entity_type: String,
        entity_id: String,
        source_url: String,
        quality: String,
    ) -> SonoraResult<DownloadRecord> {
        if !matches!(entity_type.as_str(), "track" | "episode" | "audiobook") {
            return Err(SonoraError::Validation("Invalid download entity type".into()));
        }
        if !source_url.starts_with("https://") && !source_url.starts_with("http://") {
            return Err(SonoraError::Validation(
                "Downloads require an HTTP(S) URL for a permitted source".into(),
            ));
        }

        let id = Uuid::new_v4().to_string();
        let ext = source_url
            .split('?')
            .next()
            .and_then(|u| Path::new(u).extension().and_then(|e| e.to_str()))
            .filter(|e| e.len() <= 5 && e.chars().all(|c| c.is_ascii_alphanumeric()))
            .unwrap_or("mp3");
        let _ = fs::create_dir_all(&self.download_dir);
        let local_path = self.download_dir.join(format!("{id}.{ext}"));
        let local_path_str = local_path.display().to_string();

        {
            let conn = db.conn()?;
            conn.execute(
                "INSERT INTO downloads (id, user_id, entity_type, entity_id, source_url, local_path, quality, status)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'queued')",
                params![id, user_id, entity_type, entity_id, source_url, local_path_str, quality],
            )
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        }

        self.spawn_worker(db.clone(), id.clone(), source_url.clone(), local_path);

        self.list_downloads(&db, &user_id)?
            .into_iter()
            .find(|d| d.id == id)
            .ok_or_else(|| SonoraError::Internal("Download record missing".into()))
    }

    pub fn pause_download(&self, db: &Database, download_id: &str) -> SonoraResult<()> {
        if let Ok(flags) = self.pause_flags.lock() {
            if let Some(flag) = flags.get(download_id) {
                flag.store(true, Ordering::SeqCst);
            }
        }
        let conn = db.conn()?;
        conn.execute(
            "UPDATE downloads SET status = 'paused', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?1",
            params![download_id],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn resume_download(&self, db: Database, download_id: &str) -> SonoraResult<()> {
        let (url, path): (String, String) = {
            let conn = db.conn()?;
            conn.query_row(
                "SELECT source_url, local_path FROM downloads WHERE id = ?1",
                params![download_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|e| SonoraError::NotFound(format!("Download not found: {e}")))?
        };
        self.spawn_worker(db, download_id.to_string(), url, PathBuf::from(path));
        Ok(())
    }

    pub fn cancel_and_remove(&self, db: &Database, download_id: &str) -> SonoraResult<()> {
        if let Ok(flags) = self.cancel_flags.lock() {
            if let Some(flag) = flags.get(download_id) {
                flag.store(true, Ordering::SeqCst);
            }
        }
        let local_path: Option<String> = {
            let conn = db.conn()?;
            let path = conn
                .query_row(
                    "SELECT local_path FROM downloads WHERE id = ?1",
                    params![download_id],
                    |r| r.get(0),
                )
                .ok();
            conn.execute("DELETE FROM downloads WHERE id = ?1", params![download_id])
                .map_err(|e| SonoraError::Database(e.to_string()))?;
            path
        };
        if let Some(p) = local_path {
            let _ = fs::remove_file(p);
        }
        Ok(())
    }

    pub fn storage_usage(&self, db: &Database, user_id: &str) -> SonoraResult<StorageUsageReport> {
        let items = self.list_downloads(db, user_id)?;
        let mut total_bytes = 0u64;
        let mut completed_count = 0usize;
        for d in items {
            if d.status == "completed" {
                completed_count += 1;
            }
            if let Ok(meta) = fs::metadata(&d.local_path) {
                total_bytes += meta.len();
            }
        }
        Ok(StorageUsageReport {
            download_dir: self.download_dir.display().to_string(),
            completed_count,
            total_bytes,
        })
    }

    fn spawn_worker(&self, db: Database, id: String, url: String, local_path: PathBuf) {
        let cancel_flag = Arc::new(AtomicBool::new(false));
        let pause_flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut map) = self.cancel_flags.lock() {
            map.insert(id.clone(), Arc::clone(&cancel_flag));
        }
        if let Ok(mut map) = self.pause_flags.lock() {
            map.insert(id.clone(), Arc::clone(&pause_flag));
        }

        tokio::spawn(async move {
            let existing_bytes = fs::metadata(&local_path).map(|m| m.len()).unwrap_or(0);
            let client = reqwest::Client::new();
            let mut req = client.get(&url).header("User-Agent", "SONORA/0.1.0");
            if existing_bytes > 0 {
                req = req.header("Range", format!("bytes={existing_bytes}-"));
            }

            {
                if let Ok(conn) = db.conn() {
                    let _ = conn.execute(
                        "UPDATE downloads SET status = 'downloading', error_message = NULL WHERE id = ?1",
                        params![id],
                    );
                }
            }

            match req.send().await {
                Ok(resp) if resp.status().is_success() => {
                    let append = resp.status() == reqwest::StatusCode::PARTIAL_CONTENT;
                    let total = resp.content_length().unwrap_or(0) + if append { existing_bytes } else { 0 };
                    let mut downloaded = if append { existing_bytes } else { 0 };

                    let mut file_opts = OpenOptions::new();
                    file_opts.create(true).write(true);
                    if append {
                        file_opts.append(true);
                    } else {
                        file_opts.truncate(true);
                    }

                    let Ok(mut file) = file_opts.open(&local_path) else {
                        if let Ok(conn) = db.conn() {
                            let _ = conn.execute(
                                "UPDATE downloads SET status = 'failed', error_message = 'Cannot open target file' WHERE id = ?1",
                                params![id],
                            );
                        }
                        return;
                    };

                    let mut stream = resp.bytes_stream();
                    while let Some(chunk_res) = stream.next().await {
                        if cancel_flag.load(Ordering::SeqCst) {
                            let _ = fs::remove_file(&local_path);
                            return;
                        }
                        if pause_flag.load(Ordering::SeqCst) {
                            if let Ok(conn) = db.conn() {
                                let _ = conn.execute(
                                    "UPDATE downloads SET status = 'paused', bytes_downloaded = ?1, total_bytes = ?2 WHERE id = ?3",
                                    params![downloaded as i64, total as i64, id],
                                );
                            }
                            return;
                        }
                        match chunk_res {
                            Ok(bytes) => {
                                if file.write_all(&bytes).is_err() {
                                    break;
                                }
                                downloaded += bytes.len() as u64;
                                if let Ok(conn) = db.conn() {
                                    let _ = conn.execute(
                                        "UPDATE downloads SET bytes_downloaded = ?1, total_bytes = ?2 WHERE id = ?3",
                                        params![downloaded as i64, total as i64, id],
                                    );
                                }
                            }
                            Err(err) => {
                                if let Ok(conn) = db.conn() {
                                    let _ = conn.execute(
                                        "UPDATE downloads SET status = 'failed', error_message = ?1 WHERE id = ?2",
                                        params![err.to_string(), id],
                                    );
                                }
                                return;
                            }
                        }
                    }

                    if let Ok(conn) = db.conn() {
                        let _ = conn.execute(
                            "UPDATE downloads SET status = 'completed', bytes_downloaded = ?1, total_bytes = ?2 WHERE id = ?3",
                            params![downloaded as i64, total.max(downloaded) as i64, id],
                        );
                    }
                }
                Ok(resp) => {
                    if let Ok(conn) = db.conn() {
                        let _ = conn.execute(
                            "UPDATE downloads SET status = 'failed', error_message = ?1 WHERE id = ?2",
                            params![format!("HTTP {}", resp.status()), id],
                        );
                    }
                }
                Err(err) => {
                    if let Ok(conn) = db.conn() {
                        let _ = conn.execute(
                            "UPDATE downloads SET status = 'failed', error_message = ?1 WHERE id = ?2",
                            params![err.to_string(), id],
                        );
                    }
                }
            }
        });
    }
}
