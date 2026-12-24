use std::collections::HashMap;

use tauri::State;

use crate::database::{
    AlbumRecord, ArtistRecord, LocalFolderRecord, PersistedPlaybackState, PlaylistRecord,
    SearchResults, SmartRuleRecord, TrackRecord, UpsertLocalTrackInput,
};
use crate::security::validate_safe_path;
use crate::services::scanner::{edit_local_track_tags, scan_music_folder, ScanReport};
use crate::services::AppState;
use crate::utils::SonoraResult;

#[tauri::command]
pub fn library_import_external_tracks(
    state: State<'_, AppState>,
    folder_label: String,
    tracks: Vec<UpsertLocalTrackInput>,
    authoritative_uri_prefix: Option<String>,
) -> SonoraResult<(LocalFolderRecord, ScanReport)> {
    let total = tracks.len();
    let (folder, indexed, missing) = state.db.import_external_tracks(
        &folder_label,
        &tracks,
        authoritative_uri_prefix.as_deref(),
    )?;
    let report = ScanReport {
        folder_id: Some(folder.id.clone()),
        folder_path: folder.path.clone(),
        scanned_files: total,
        indexed_tracks: indexed,
        skipped_files: total.saturating_sub(indexed),
        missing_files: missing,
    };
    Ok((folder, report))
}

#[tauri::command]
pub fn library_add_folder(
    state: State<'_, AppState>,
    path: String,
    auto_scan: Option<bool>,
) -> SonoraResult<(LocalFolderRecord, ScanReport)> {
    let valid_path = validate_safe_path(&path)?;
    let auto = auto_scan.unwrap_or(true);
    let folder = state.db.add_local_folder(&valid_path.display().to_string(), auto)?;
    if auto {
        let _ = state.folder_watcher.watch_folder(&valid_path);
    }
    let report = scan_music_folder(&state.db, &state.artwork_dir, Some(&folder.id), &valid_path)?;
    Ok((folder, report))
}

#[tauri::command]
pub fn library_remove_folder(state: State<'_, AppState>, folder_id: String) -> SonoraResult<()> {
    state.db.remove_local_folder(&folder_id)
}

#[tauri::command]
pub fn library_list_folders(state: State<'_, AppState>) -> SonoraResult<Vec<LocalFolderRecord>> {
    state.db.list_local_folders()
}

#[tauri::command]
pub fn library_rescan_all(state: State<'_, AppState>) -> SonoraResult<Vec<ScanReport>> {
    let folders = state.db.list_local_folders()?;
    let mut reports = Vec::new();
    for f in folders {
        let p = std::path::PathBuf::from(&f.path);
        if p.is_dir() {
            if let Ok(rep) = scan_music_folder(&state.db, &state.artwork_dir, Some(&f.id), &p) {
                reports.push(rep);
            }
        }
    }
    let _ = state.db.verify_local_files_presence();
    Ok(reports)
}

#[tauri::command]
pub fn library_list_tracks(
    state: State<'_, AppState>,
    sort_by: Option<String>,
    only_liked: Option<bool>,
    only_local: Option<bool>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> SonoraResult<Vec<TrackRecord>> {
    let uid = state.current_user_id();
    state.db.list_tracks(
        &uid,
        sort_by.as_deref().unwrap_or("title"),
        only_liked.unwrap_or(false),
        only_local.unwrap_or(false),
        limit.unwrap_or(500),
        offset.unwrap_or(0),
    )
}

#[tauri::command]
pub fn library_get_track(
    state: State<'_, AppState>,
    track_id: String,
) -> SonoraResult<Option<TrackRecord>> {
    state.db.get_track(&state.current_user_id(), &track_id)
}

#[tauri::command]
pub fn library_edit_track_tags(
    state: State<'_, AppState>,
    track_id: String,
    file_path: String,
    title: String,
    artist_name: String,
    album_title: String,
    genre: Option<String>,
    release_year: Option<i64>,
) -> SonoraResult<()> {
    edit_local_track_tags(
        &state.db,
        &track_id,
        &file_path,
        &title,
        &artist_name,
        &album_title,
        genre.as_deref(),
        release_year,
    )
}

#[tauri::command]
pub fn library_toggle_like_track(state: State<'_, AppState>, track_id: String) -> SonoraResult<bool> {
    state.db.toggle_like_track(&state.current_user_id(), &track_id)
}

#[tauri::command]
pub fn library_list_albums(state: State<'_, AppState>) -> SonoraResult<Vec<AlbumRecord>> {
    state.db.list_albums(&state.current_user_id())
}

#[tauri::command]
pub fn library_get_album_tracks(
    state: State<'_, AppState>,
    album_id: String,
) -> SonoraResult<Vec<TrackRecord>> {
    state.db.get_album_tracks(&state.current_user_id(), &album_id)
}

#[tauri::command]
pub fn library_toggle_save_album(state: State<'_, AppState>, album_id: String) -> SonoraResult<bool> {
    state.db.toggle_save_album(&state.current_user_id(), &album_id)
}

#[tauri::command]
pub fn library_list_artists(state: State<'_, AppState>) -> SonoraResult<Vec<ArtistRecord>> {
    state.db.list_artists(&state.current_user_id())
}

#[tauri::command]
pub fn library_get_artist_tracks(
    state: State<'_, AppState>,
    artist_id: String,
) -> SonoraResult<Vec<TrackRecord>> {
    state.db.get_artist_tracks(&state.current_user_id(), &artist_id)
}

#[tauri::command]
pub fn library_toggle_follow_artist(
    state: State<'_, AppState>,
    artist_id: String,
) -> SonoraResult<bool> {
    state.db.toggle_follow_artist(&state.current_user_id(), &artist_id)
}

#[tauri::command]
pub fn playlist_create(
    state: State<'_, AppState>,
    name: String,
    description: Option<String>,
    is_public: Option<bool>,
    is_smart: Option<bool>,
    folder_id: Option<String>,
) -> SonoraResult<PlaylistRecord> {
    state.db.create_playlist(
        &state.current_user_id(),
        &name,
        description.as_deref().unwrap_or(""),
        is_public.unwrap_or(false),
        is_smart.unwrap_or(false),
        folder_id.as_deref(),
    )
}

#[tauri::command]
pub fn playlist_list(state: State<'_, AppState>) -> SonoraResult<Vec<PlaylistRecord>> {
    state.db.list_playlists(&state.current_user_id())
}

#[tauri::command]
pub fn playlist_update(
    state: State<'_, AppState>,
    playlist_id: String,
    name: String,
    description: String,
    is_public: bool,
    is_collaborative: bool,
) -> SonoraResult<()> {
    state.db.update_playlist(
        &state.current_user_id(),
        &playlist_id,
        &name,
        &description,
        is_public,
        is_collaborative,
    )
}

#[tauri::command]
pub fn playlist_delete(state: State<'_, AppState>, playlist_id: String) -> SonoraResult<()> {
    state.db.delete_playlist(&state.current_user_id(), &playlist_id)
}

#[tauri::command]
pub fn playlist_duplicate(
    state: State<'_, AppState>,
    playlist_id: String,
) -> SonoraResult<PlaylistRecord> {
    state.db.duplicate_playlist(&state.current_user_id(), &playlist_id)
}

#[tauri::command]
pub fn playlist_get_tracks(
    state: State<'_, AppState>,
    playlist_id: String,
) -> SonoraResult<Vec<TrackRecord>> {
    state.db.get_playlist_tracks(&state.current_user_id(), &playlist_id)
}

#[tauri::command]
pub fn playlist_add_track(
    state: State<'_, AppState>,
    playlist_id: String,
    track_id: String,
) -> SonoraResult<()> {
    state.db.add_track_to_playlist(&state.current_user_id(), &playlist_id, &track_id)
}

#[tauri::command]
pub fn playlist_remove_track(
    state: State<'_, AppState>,
    playlist_id: String,
    position: i64,
) -> SonoraResult<()> {
    state.db.remove_track_from_playlist(&playlist_id, position)
}

#[tauri::command]
pub fn playlist_reorder_track(
    state: State<'_, AppState>,
    playlist_id: String,
    from_pos: i64,
    to_pos: i64,
) -> SonoraResult<()> {
    state.db.reorder_playlist_track(&playlist_id, from_pos, to_pos)
}

#[tauri::command]
pub fn playlist_set_smart_rules(
    state: State<'_, AppState>,
    playlist_id: String,
    match_all: bool,
    rules: Vec<SmartRuleRecord>,
) -> SonoraResult<()> {
    state.db.set_smart_playlist_rules(&playlist_id, match_all, &rules)
}

#[tauri::command]
pub fn playlist_get_smart_rules(
    state: State<'_, AppState>,
    playlist_id: String,
) -> SonoraResult<Vec<SmartRuleRecord>> {
    state.db.list_smart_playlist_rules(&playlist_id)
}

#[tauri::command]
pub fn playlist_export_m3u(state: State<'_, AppState>, playlist_id: String) -> SonoraResult<String> {
    state.db.export_playlist_m3u(&state.current_user_id(), &playlist_id)
}

#[tauri::command]
pub fn playlist_import_m3u(
    state: State<'_, AppState>,
    name: String,
    m3u_content: String,
) -> SonoraResult<(PlaylistRecord, usize)> {
    state.db.import_playlist_m3u(&state.current_user_id(), &name, &m3u_content)
}

#[tauri::command]
pub fn search_catalog(
    state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
) -> SonoraResult<SearchResults> {
    state.db.search_catalog(&state.current_user_id(), &query, limit.unwrap_or(40))
}

#[tauri::command]
pub fn search_history_list(state: State<'_, AppState>) -> SonoraResult<Vec<String>> {
    state.db.list_search_history(&state.current_user_id())
}

#[tauri::command]
pub fn search_history_clear(state: State<'_, AppState>) -> SonoraResult<()> {
    state.db.clear_search_history(&state.current_user_id())
}

#[tauri::command]
pub fn playback_save_state(
    state: State<'_, AppState>,
    persisted: PersistedPlaybackState,
) -> SonoraResult<()> {
    state.db.save_playback_state(&state.current_user_id(), &persisted)
}

#[tauri::command]
pub fn playback_load_state(state: State<'_, AppState>) -> SonoraResult<PersistedPlaybackState> {
    state.db.load_playback_state(&state.current_user_id())
}

#[tauri::command]
pub fn playback_record_event(
    state: State<'_, AppState>,
    track_id: String,
    listened_ms: i64,
    completed: bool,
    skipped: bool,
) -> SonoraResult<()> {
    state.db.record_play_event(
        &state.current_user_id(),
        &track_id,
        listened_ms,
        completed,
        skipped,
    )
}

#[tauri::command]
pub fn playback_recently_played(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> SonoraResult<Vec<TrackRecord>> {
    state.db.list_recently_played(&state.current_user_id(), limit.unwrap_or(50))
}

#[tauri::command]
pub fn playback_clear_history(state: State<'_, AppState>) -> SonoraResult<()> {
    state.db.clear_listening_history(&state.current_user_id())
}

#[tauri::command]
pub fn settings_get_all(
    state: State<'_, AppState>,
) -> SonoraResult<HashMap<String, serde_json::Value>> {
    state.db.get_all_settings(&state.current_user_id())
}

#[tauri::command]
pub fn settings_set(
    state: State<'_, AppState>,
    key: String,
    value: serde_json::Value,
) -> SonoraResult<()> {
    state.db.set_setting(&state.current_user_id(), &key, &value)
}

#[tauri::command]
pub fn settings_reset(state: State<'_, AppState>) -> SonoraResult<()> {
    state.db.reset_settings(&state.current_user_id())
}
