use tauri::State;

use crate::audio::EqualizerPresetModel;
use crate::database::{LyricsRecord, TrackRecord};
use crate::providers::{
    add_bookmark, fetch_global_trending_tracks, fetch_lyrics_lrclib, fetch_radio_stations,
    list_audiobooks, list_bookmarks, list_podcast_episodes, list_podcasts, parse_lrc_lines,
    resolve_youtube_video_candidates, save_custom_lyrics, search_global_music,
    search_jamendo_tracks, search_opensubsonic_tracks, subscribe_podcast_rss,
    update_episode_progress, AudiobookRecord, BookmarkRecord, LyricLine, OnlineTrackRecord,
    PodcastEpisodeRecord, PodcastSubscriptionRecord, RadioStationRecord, SubsonicTrackRecord,
    YouTubeVideoMatch,
};
use crate::services::downloads::{DownloadRecord, StorageUsageReport};
use crate::services::recommendations::{
    add_recommendation_exclusion, generate_recommendations, HomeRecommendations,
};
use crate::services::AppState;
use crate::utils::SonoraResult;

#[tauri::command]
pub fn queue_save(state: State<'_, AppState>, track_ids: Vec<String>) -> SonoraResult<()> {
    state.db.save_queue(&state.current_user_id(), &track_ids)
}

#[tauri::command]
pub fn queue_load(state: State<'_, AppState>) -> SonoraResult<Vec<TrackRecord>> {
    state.db.load_queue(&state.current_user_id())
}

#[tauri::command]
pub fn lyrics_get(state: State<'_, AppState>, track_id: String) -> SonoraResult<Option<LyricsRecord>> {
    state.db.get_lyrics(&track_id)
}

#[tauri::command]
pub async fn lyrics_fetch_online(
    state: State<'_, AppState>,
    track_id: String,
    title: String,
    artist: String,
    album: String,
    duration_secs: u64,
) -> SonoraResult<Option<LyricsRecord>> {
    fetch_lyrics_lrclib(&state.db, &track_id, &title, &artist, &album, duration_secs).await
}

#[tauri::command]
pub fn lyrics_parse_lrc(lrc: String) -> SonoraResult<Vec<LyricLine>> {
    Ok(parse_lrc_lines(&lrc))
}

#[tauri::command]
pub fn lyrics_save_custom(
    state: State<'_, AppState>,
    track_id: String,
    text: String,
    source: Option<String>,
) -> SonoraResult<LyricsRecord> {
    save_custom_lyrics(&state.db, &track_id, &text, source.as_deref().unwrap_or("custom"))
}

#[tauri::command]
pub fn eq_list_presets(state: State<'_, AppState>) -> SonoraResult<Vec<EqualizerPresetModel>> {
    state.db.list_eq_presets(&state.current_user_id())
}

#[tauri::command]
pub fn eq_save_custom_preset(
    state: State<'_, AppState>,
    name: String,
    bands_db: [f32; 10],
    preamp_db: f32,
    bass_boost_db: f32,
    treble_boost_db: f32,
) -> SonoraResult<EqualizerPresetModel> {
    state.db.save_custom_eq_preset(
        &state.current_user_id(),
        &name,
        bands_db,
        preamp_db,
        bass_boost_db,
        treble_boost_db,
    )
}

#[tauri::command]
pub async fn podcast_subscribe(
    state: State<'_, AppState>,
    feed_url: String,
) -> SonoraResult<PodcastSubscriptionRecord> {
    let uid = state.current_user_id();
    subscribe_podcast_rss(&state.db, &uid, &feed_url).await
}

#[tauri::command]
pub fn podcast_list(state: State<'_, AppState>) -> SonoraResult<Vec<PodcastSubscriptionRecord>> {
    list_podcasts(&state.db, &state.current_user_id())
}

#[tauri::command]
pub fn podcast_episodes(
    state: State<'_, AppState>,
    podcast_id: String,
) -> SonoraResult<Vec<PodcastEpisodeRecord>> {
    list_podcast_episodes(&state.db, &podcast_id)
}

#[tauri::command]
pub fn podcast_update_progress(
    state: State<'_, AppState>,
    episode_id: String,
    position_ms: i64,
    completed: bool,
) -> SonoraResult<()> {
    update_episode_progress(&state.db, &episode_id, position_ms, completed)
}

#[tauri::command]
pub fn audiobooks_list(state: State<'_, AppState>) -> SonoraResult<Vec<AudiobookRecord>> {
    list_audiobooks(&state.db)
}

#[tauri::command]
pub fn bookmark_add(
    state: State<'_, AppState>,
    entity_type: String,
    entity_id: String,
    position_ms: i64,
    note: String,
) -> SonoraResult<BookmarkRecord> {
    add_bookmark(
        &state.db,
        &state.current_user_id(),
        &entity_type,
        &entity_id,
        position_ms,
        &note,
    )
}

#[tauri::command]
pub fn bookmark_list(
    state: State<'_, AppState>,
    entity_type: String,
    entity_id: String,
) -> SonoraResult<Vec<BookmarkRecord>> {
    list_bookmarks(&state.db, &state.current_user_id(), &entity_type, &entity_id)
}

#[tauri::command]
pub fn download_start(
    state: State<'_, AppState>,
    entity_type: String,
    entity_id: String,
    source_url: String,
    quality: Option<String>,
) -> SonoraResult<DownloadRecord> {
    state.download_manager.enqueue_and_start(
        state.db.clone(),
        state.current_user_id(),
        entity_type,
        entity_id,
        source_url,
        quality.unwrap_or_else(|| "high".into()),
    )
}

#[tauri::command]
pub fn download_list(state: State<'_, AppState>) -> SonoraResult<Vec<DownloadRecord>> {
    state.download_manager.list_downloads(&state.db, &state.current_user_id())
}

#[tauri::command]
pub fn download_pause(state: State<'_, AppState>, download_id: String) -> SonoraResult<()> {
    state.download_manager.pause_download(&state.db, &download_id)
}

#[tauri::command]
pub fn download_resume(state: State<'_, AppState>, download_id: String) -> SonoraResult<()> {
    state.download_manager.resume_download(state.db.clone(), &download_id)
}

#[tauri::command]
pub fn download_remove(state: State<'_, AppState>, download_id: String) -> SonoraResult<()> {
    state.download_manager.cancel_and_remove(&state.db, &download_id)
}

#[tauri::command]
pub fn download_storage_usage(state: State<'_, AppState>) -> SonoraResult<StorageUsageReport> {
    state.download_manager.storage_usage(&state.db, &state.current_user_id())
}

#[tauri::command]
pub fn recommendations_home(state: State<'_, AppState>) -> SonoraResult<HomeRecommendations> {
    generate_recommendations(&state.db, &state.current_user_id())
}

#[tauri::command]
pub fn recommendations_exclude(
    state: State<'_, AppState>,
    entity_type: String,
    entity_id: String,
) -> SonoraResult<()> {
    add_recommendation_exclusion(&state.db, &state.current_user_id(), &entity_type, &entity_id)
}

#[tauri::command]
pub async fn radio_search_stations(
    query: Option<String>,
    tag: Option<String>,
    limit: Option<usize>,
) -> SonoraResult<Vec<RadioStationRecord>> {
    fetch_radio_stations(query.as_deref(), tag.as_deref(), limit.unwrap_or(30)).await
}

#[tauri::command]
pub async fn opensubsonic_search(
    server_url: String,
    username: String,
    password: String,
    query: String,
) -> SonoraResult<Vec<SubsonicTrackRecord>> {
    search_opensubsonic_tracks(&server_url, &username, &password, &query).await
}

#[tauri::command]
pub async fn global_trending_tracks(
    genre: Option<String>,
    limit: Option<usize>,
) -> SonoraResult<Vec<OnlineTrackRecord>> {
    fetch_global_trending_tracks(genre.as_deref(), limit.unwrap_or(24)).await
}

#[tauri::command]
pub async fn global_search_music(
    query: String,
    limit: Option<usize>,
) -> SonoraResult<Vec<OnlineTrackRecord>> {
    search_global_music(&query, limit.unwrap_or(18)).await
}

#[tauri::command]
pub async fn youtube_resolve_track(
    title: String,
    artist: String,
    api_key: Option<String>,
) -> SonoraResult<Option<YouTubeVideoMatch>> {
    let q = if artist.trim().is_empty() {
        title
    } else {
        format!("{} {} official audio", title.trim(), artist.trim())
    };
    resolve_youtube_video_candidates(&q, api_key.as_deref(), 4).await
}

#[tauri::command]
pub async fn jamendo_search_tracks(
    client_id: String,
    query: String,
    limit: Option<usize>,
) -> SonoraResult<Vec<OnlineTrackRecord>> {
    search_jamendo_tracks(&client_id, &query, limit.unwrap_or(20)).await
}


