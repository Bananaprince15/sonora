use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::{DateTime, Utc};
use lofty::config::WriteOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::MimeType;
use lofty::prelude::Accessor;
use lofty::probe::Probe;
use lofty::tag::{ItemKey, TagExt};
#[cfg(not(target_os = "android"))]
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use walkdir::WalkDir;

use crate::audio::probe_audio_file;
use crate::database::{Database, UpsertLocalTrackInput};
use crate::security::{is_supported_audio_file, validate_safe_path};
use crate::utils::{SonoraError, SonoraResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub folder_id: Option<String>,
    pub folder_path: String,
    pub scanned_files: usize,
    pub indexed_tracks: usize,
    pub skipped_files: usize,
    pub missing_files: usize,
}

/// Computes a fast, deterministic content hash from file length + first 64 KB + last 64 KB
/// for duplicate track detection across large music libraries.
pub fn compute_audio_fingerprint(path: &Path) -> SonoraResult<(i64, String)> {
    let meta = fs::metadata(path)?;
    let len = meta.len();
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    hasher.update(len.to_le_bytes());

    let mut buf = vec![0u8; 65_536];
    let n = file.read(&mut buf)?;
    hasher.update(&buf[..n]);

    if len > 131_072 {
        use std::io::{Seek, SeekFrom};
        let _ = file.seek(SeekFrom::End(-65_536));
        let m = file.read(&mut buf)?;
        hasher.update(&buf[..m]);
    }

    Ok((len as i64, hex::encode(hasher.finalize())))
}

/// Scans a single audio file using Lofty + Symphonia fallback, extracts embedded artwork and `.lrc` sidecars.
pub fn scan_single_audio_file(
    db: &Database,
    artwork_dir: &Path,
    folder_id: Option<&str>,
    path: &Path,
) -> SonoraResult<String> {
    if !is_supported_audio_file(path) {
        return Err(SonoraError::Validation("Not a supported audio file".into()));
    }

    let (file_size_bytes, file_hash) = compute_audio_fingerprint(path)?;
    let modified_at = fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .map(|t| DateTime::<Utc>::from(t).to_rfc3339());

    let fallback_title = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled Track")
        .to_string();

    let mut title = fallback_title;
    let mut artist_name = String::from("Unknown Artist");
    let mut album_title = String::from("Unknown Album");
    let mut track_number: Option<i64> = None;
    let mut disc_number: i64 = 1;
    let mut release_year: Option<i64> = None;
    let mut genre: Option<String> = None;
    let mut duration_ms: i64 = 0;
    let mut sample_rate: Option<i64> = None;
    let mut bit_depth: Option<i64> = None;
    let mut bitrate_kbps: Option<i64> = None;
    let mut codec: Option<String> = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    let mut replaygain_track_db: Option<f64> = None;
    let mut artwork_path: Option<String> = None;
    let mut embedded_lyrics: Option<String> = None;

    if let Ok(tagged) = Probe::open(path).and_then(|p| p.read()) {
        let props = tagged.properties();
        duration_ms = props.duration().as_millis() as i64;
        sample_rate = props.sample_rate().map(i64::from);
        bit_depth = props.bit_depth().map(i64::from);
        bitrate_kbps = props.audio_bitrate().map(i64::from);

        if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
            if let Some(t) = tag.title() {
                if !t.trim().is_empty() {
                    title = t.trim().to_string();
                }
            }
            if let Some(a) = tag.artist() {
                if !a.trim().is_empty() {
                    artist_name = a.trim().to_string();
                }
            }
            if let Some(al) = tag.album() {
                if !al.trim().is_empty() {
                    album_title = al.trim().to_string();
                }
            }
            track_number = tag.track().map(i64::from);
            if let Some(d) = tag.disk() {
                disc_number = i64::from(d);
            }
            release_year = tag.year().map(i64::from);
            genre = tag.genre().map(|g| g.trim().to_string()).filter(|g| !g.is_empty());

            if let Some(lyr) = tag.get_string(&ItemKey::Lyrics) {
                if !lyr.trim().is_empty() {
                    embedded_lyrics = Some(lyr.to_string());
                }
            }
            if let Some(rg) = tag.get_string(&ItemKey::ReplayGainTrackGain) {
                let cleaned = rg.trim().trim_end_matches("dB").trim_end_matches("db").trim();
                replaygain_track_db = cleaned.parse::<f64>().ok();
            }

            // Extract embedded cover artwork safely into SONORA's local artwork cache
            if let Some(pic) = tag.pictures().first() {
                if !pic.data().is_empty() {
                    let ext = match pic.mime_type() {
                        Some(MimeType::Png) => "png",
                        _ => "jpg",
                    };
                    let mut art_hasher = Sha256::new();
                    art_hasher.update(pic.data());
                    let art_hash = hex::encode(art_hasher.finalize());
                    if fs::create_dir_all(artwork_dir).is_ok() {
                        let out_path = artwork_dir.join(format!("{art_hash}.{ext}"));
                        if !out_path.exists() {
                            let _ = fs::write(&out_path, pic.data());
                        }
                        if out_path.exists() {
                            artwork_path = Some(out_path.display().to_string());
                        }
                    }
                }
            }
        }
    }

    // Fallback probe via Symphonia if Lofty couldn't obtain duration/sample rate (e.g. raw WAV)
    if duration_ms == 0 || sample_rate.is_none() {
        if let Ok(info) = probe_audio_file(path) {
            if duration_ms == 0 {
                duration_ms = info.duration_ms as i64;
            }
            if sample_rate.is_none() {
                sample_rate = Some(i64::from(info.sample_rate));
            }
            if bit_depth.is_none() {
                bit_depth = info.bit_depth.map(i64::from);
            }
            if bitrate_kbps.is_none() {
                bitrate_kbps = info.bitrate_kbps.map(i64::from);
            }
            codec = Some(info.codec);
        }
    }

    // Check for sidecar `.lrc` synchronized lyrics next to the audio file
    let lrc_path = path.with_extension("lrc");
    let synced_lrc = if lrc_path.is_file() {
        fs::read_to_string(&lrc_path).ok().filter(|s| !s.trim().is_empty())
    } else {
        None
    };

    db.upsert_local_track(&UpsertLocalTrackInput {
        folder_id: folder_id.map(str::to_string),
        file_path: path.display().to_string(),
        file_size_bytes,
        file_hash,
        modified_at,
        title,
        artist_name,
        album_title,
        track_number,
        disc_number,
        duration_ms,
        release_year,
        genre,
        sample_rate,
        bit_depth,
        bitrate_kbps,
        codec,
        replaygain_track_db,
        artwork_path,
        embedded_lyrics,
        synced_lrc,
    })
}

/// Recursively scans a user-selected directory and indexes all supported audio files into SQLite.
pub fn scan_music_folder(
    db: &Database,
    artwork_dir: &Path,
    folder_id: Option<&str>,
    folder_path: &Path,
) -> SonoraResult<ScanReport> {
    if !folder_path.is_dir() {
        return Err(SonoraError::NotFound(format!(
            "Folder does not exist: {}",
            folder_path.display()
        )));
    }

    let mut scanned_files = 0usize;
    let mut indexed_tracks = 0usize;
    let mut skipped_files = 0usize;

    for entry in WalkDir::new(folder_path).follow_links(false).into_iter().flatten() {
        let p = entry.path();
        if !p.is_file() || !is_supported_audio_file(p) {
            continue;
        }
        scanned_files += 1;
        match scan_single_audio_file(db, artwork_dir, folder_id, p) {
            Ok(_) => indexed_tracks += 1,
            Err(err) => {
                tracing::warn!("Skipping malformed/unreadable file '{}': {err}", p.display());
                skipped_files += 1;
            }
        }
    }

    if let Some(fid) = folder_id {
        let _ = db.update_folder_scan_stats(fid, indexed_tracks as i64);
    }
    let (_present, missing_files) = db.verify_local_files_presence()?;

    Ok(ScanReport {
        folder_id: folder_id.map(str::to_string),
        folder_path: folder_path.display().to_string(),
        scanned_files,
        indexed_tracks,
        skipped_files,
        missing_files,
    })
}

/// Writes edited metadata tags back to supported audio files on disk via Lofty (when filesystem-backed) and updates SQLite.
pub fn edit_local_track_tags(
    db: &Database,
    track_id: &str,
    file_path: &str,
    title: &str,
    artist: &str,
    album: &str,
    genre: Option<&str>,
    year: Option<i64>,
) -> SonoraResult<()> {
    if !file_path.starts_with("content://") && !file_path.starts_with("http://") && !file_path.starts_with("https://") {
        let safe_path = validate_safe_path(file_path)?;
        if safe_path.is_file() {
            if let Ok(mut tagged) = Probe::open(&safe_path).and_then(|p| p.read()) {
                let has_primary = tagged.primary_tag().is_some();
                let tag_opt = if has_primary {
                    tagged.primary_tag_mut()
                } else {
                    tagged.first_tag_mut()
                };
                if let Some(tag) = tag_opt {
                    tag.set_title(title.to_string());
                    tag.set_artist(artist.to_string());
                    tag.set_album(album.to_string());
                    if let Some(g) = genre {
                        tag.set_genre(g.to_string());
                    }
                    if let Some(y) = year.and_then(|v| u32::try_from(v).ok()) {
                        tag.set_year(y);
                    }
                    let _ = tag.save_to_path(&safe_path, WriteOptions::default());
                }
            }
        }
    }
    db.update_track_tags_db(track_id, title, artist, album, genre, year)
}

/// Background filesystem watcher automatically indexing newly dropped audio files in watched folders.
#[cfg(not(target_os = "android"))]
pub struct FolderWatcherService {
    watcher: Mutex<Option<RecommendedWatcher>>,
    watched_paths: Mutex<Vec<PathBuf>>,
}

#[cfg(not(target_os = "android"))]
impl FolderWatcherService {
    pub fn start(db: Database, artwork_dir: PathBuf) -> Self {
        let watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
            if let Ok(event) = res {
                for p in event.paths {
                    if p.is_file() && is_supported_audio_file(&p) {
                        let _ = scan_single_audio_file(&db, &artwork_dir, None, &p);
                    }
                }
            }
        })
        .ok();

        Self {
            watcher: Mutex::new(watcher),
            watched_paths: Mutex::new(Vec::new()),
        }
    }

    pub fn watch_folder(&self, path: &Path) -> SonoraResult<()> {
        if !path.is_dir() {
            return Ok(());
        }
        if let Ok(mut w_opt) = self.watcher.lock() {
            if let Some(w) = w_opt.as_mut() {
                let _ = w.watch(path, RecursiveMode::Recursive);
            }
        }
        if let Ok(mut list) = self.watched_paths.lock() {
            let pb = path.to_path_buf();
            if !list.contains(&pb) {
                list.push(pb);
            }
        }
        Ok(())
    }
}

#[cfg(target_os = "android")]
pub struct FolderWatcherService {
    _watched_paths: Mutex<Vec<PathBuf>>,
}

#[cfg(target_os = "android")]
impl FolderWatcherService {
    pub fn start(_db: Database, _artwork_dir: PathBuf) -> Self {
        Self {
            _watched_paths: Mutex::new(Vec::new()),
        }
    }

    pub fn watch_folder(&self, _path: &Path) -> SonoraResult<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio::decoder::tests::write_test_wav;
    use crate::database::GUEST_USER_ID;

    #[test]
    fn scans_local_folder_detects_sidecar_lrc_duplicates_and_missing_files() {
        let dir = tempfile::tempdir().unwrap();
        let music_dir = dir.path().join("music");
        let art_dir = dir.path().join("art");
        fs::create_dir_all(&music_dir).unwrap();

        let track1 = music_dir.join("01_Dawn.wav");
        let track2_dup = music_dir.join("01_Dawn_copy.wav");
        write_test_wav(&track1, 1.5, 440.0);
        fs::copy(&track1, &track2_dup).unwrap();
        fs::write(music_dir.join("01_Dawn.lrc"), "[00:00.50]First light appears\n").unwrap();

        let db = Database::open_in_memory().unwrap();
        let folder = db.add_local_folder(&music_dir.display().to_string(), true).unwrap();

        let report = scan_music_folder(&db, &art_dir, Some(&folder.id), &music_dir).unwrap();
        assert_eq!(report.scanned_files, 2);
        assert_eq!(report.indexed_tracks, 2);
        assert_eq!(report.missing_files, 0);

        let tracks = db.list_tracks(GUEST_USER_ID, "title", false, true, 50, 0).unwrap();
        assert_eq!(tracks.len(), 2);
        assert!(tracks.iter().any(|t| t.is_duplicate));

        let orig = tracks.iter().find(|t| t.source_uri.ends_with("01_Dawn.wav")).unwrap();
        let lyr = db.get_lyrics(&orig.id).unwrap().unwrap();
        assert!(lyr.is_synced);
        assert!(lyr.synced_lrc.unwrap().contains("First light appears"));

        // Delete one file and verify missing-file detection
        fs::remove_file(&track2_dup).unwrap();
        let (_present, missing) = db.verify_local_files_presence().unwrap();
        assert_eq!(missing, 1);
    }
}
