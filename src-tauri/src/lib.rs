pub mod audio;
pub mod commands;
pub mod database;
pub mod models;
pub mod providers;
pub mod security;
pub mod services;
pub mod utils;

use serde::{Deserialize, Serialize};
use services::AppState;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PersistedWindowState {
    width: u32,
    height: u32,
    x: i32,
    y: i32,
}

fn load_window_state(data_dir: &std::path::Path) -> Option<PersistedWindowState> {
    let raw = std::fs::read_to_string(data_dir.join("window_state.json")).ok()?;
    serde_json::from_str(&raw).ok()
}

fn save_window_state(data_dir: &std::path::Path, state: &PersistedWindowState) {
    let _ = std::fs::create_dir_all(data_dir);
    if let Ok(json) = serde_json::to_string_pretty(state) {
        let _ = std::fs::write(data_dir.join("window_state.json"), json);
    }
}

#[cfg(target_os = "windows")]
fn extract_native_hwnd(window: &tauri::WebviewWindow) -> Option<*mut std::ffi::c_void> {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    let handle = window.window_handle().ok()?;
    match handle.as_raw() {
        RawWindowHandle::Win32(win32) => Some(win32.hwnd.get() as *mut std::ffi::c_void),
        _ => None,
    }
}

#[cfg(not(target_os = "windows"))]
fn extract_native_hwnd(_window: &tauri::WebviewWindow) -> Option<*mut std::ffi::c_void> {
    None
}

fn write_crash_log(data_dir: &std::path::Path, message: &str) {
    let _ = std::fs::create_dir_all(data_dir);
    let log_path = data_dir.join("crash.log");
    let entry = format!("[{}] {}\n", chrono::Utc::now().to_rfc3339(), message);
    let _ = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .and_then(|mut f| std::io::Write::write_all(&mut f, entry.as_bytes()));
}

fn is_valid_window_pos(x: i32, y: i32) -> bool {
    x > -4000 && y > -4000 && x < 12000 && y < 12000
}

fn close_to_tray_enabled(state: &AppState) -> bool {
    let uid = state.current_user_id();
    state
        .db
        .get_all_settings(&uid)
        .ok()
        .and_then(|map| map.get("closeToTray").and_then(|v| v.as_bool()))
        .unwrap_or(false)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    utils::init_logging();
    let app_state = AppState::initialize();
    let data_dir_for_panic = app_state.data_dir.clone();
    let data_dir_for_error = app_state.data_dir.clone();
    let data_dir_for_window = app_state.data_dir.clone();

    std::panic::set_hook(Box::new(move |info| {
        write_crash_log(&data_dir_for_panic, &format!("PANIC: {info}"));
    }));

    let run_result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    let state = app.state::<AppState>();
                    match shortcut.key {
                        Code::MediaPlayPause => {
                            let snap = state.audio_engine.snapshot();
                            if snap.status == audio::PlaybackStatus::Playing {
                                let _ = state.audio_engine.pause();
                            } else {
                                let _ = state.audio_engine.resume();
                            }
                            let _ = app.emit("sonora://media-action", "toggle");
                        }
                        Code::MediaTrackNext => {
                            let _ = app.emit("sonora://media-action", "next");
                        }
                        Code::MediaTrackPrevious => {
                            let _ = app.emit("sonora://media-action", "previous");
                        }
                        Code::MediaStop => {
                            let _ = state.audio_engine.stop();
                            state.os_media.set_stopped();
                            let _ = app.emit("sonora://media-action", "stop");
                        }
                        _ => {}
                    }
                })
                .build(),
        )
        .manage(app_state)
        .setup(move |app| {
            // Register OS-level hardware media keys cleanly (ignore if another media app holds them)
            let media_keys = [
                Shortcut::new(None, Code::MediaPlayPause),
                Shortcut::new(None, Code::MediaTrackNext),
                Shortcut::new(None, Code::MediaTrackPrevious),
                Shortcut::new(None, Code::MediaStop),
            ];
            for key in media_keys {
                let _ = app.global_shortcut().register(key);
            }

            // Restore remembered window dimensions/position & wire Windows SMTC / Close-to-Tray
            if let Some(window) = app.get_webview_window("main") {
                let hwnd = extract_native_hwnd(&window);
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    app.state::<AppState>().os_media.attach(app.handle(), hwnd);
                }));

                if let Some(ws) = load_window_state(&data_dir_for_window) {
                    if ws.width >= 900 && ws.height >= 600 && is_valid_window_pos(ws.x, ws.y) {
                        let _ = window.set_size(PhysicalSize::new(ws.width, ws.height));
                        let _ = window.set_position(PhysicalPosition::new(ws.x, ws.y));
                    }
                }

                let _ = window.show();
                let _ = window.set_focus();

                let win_ref = window.clone();
                let dir_clone = data_dir_for_window.clone();
                let app_handle = app.handle().clone();
                window.on_window_event(move |event| {
                    match event {
                        WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
                            if let (Ok(size), Ok(pos)) = (win_ref.outer_size(), win_ref.outer_position()) {
                                if size.width >= 900 && size.height >= 600 && is_valid_window_pos(pos.x, pos.y) {
                                    save_window_state(
                                        &dir_clone,
                                        &PersistedWindowState {
                                            width: size.width,
                                            height: size.height,
                                            x: pos.x,
                                            y: pos.y,
                                        },
                                    );
                                }
                            }
                        }
                        WindowEvent::CloseRequested { api, .. } => {
                            if let (Ok(size), Ok(pos)) = (win_ref.outer_size(), win_ref.outer_position()) {
                                if size.width >= 900 && size.height >= 600 && is_valid_window_pos(pos.x, pos.y) {
                                    save_window_state(
                                        &dir_clone,
                                        &PersistedWindowState {
                                            width: size.width,
                                            height: size.height,
                                            x: pos.x,
                                            y: pos.y,
                                        },
                                    );
                                }
                            }
                            let state = app_handle.state::<AppState>();
                            if close_to_tray_enabled(&state) {
                                api.prevent_close();
                                let _ = win_ref.hide();
                            }
                        }
                        _ => {}
                    }
                });
            }

            // Build native System Tray with quick playback & window restore controls
            if let (Ok(show_item), Ok(play_pause_item), Ok(next_item), Ok(prev_item), Ok(quit_item)) = (
                MenuItem::with_id(app, "show", "Show SONORA", true, None::<&str>),
                MenuItem::with_id(app, "play_pause", "Play / Pause", true, None::<&str>),
                MenuItem::with_id(app, "next", "Next Track", true, None::<&str>),
                MenuItem::with_id(app, "prev", "Previous Track", true, None::<&str>),
                MenuItem::with_id(app, "quit", "Quit SONORA", true, None::<&str>),
            ) {
                if let Ok(menu) = Menu::with_items(
                    app,
                    &[&show_item, &play_pause_item, &next_item, &prev_item, &quit_item],
                ) {
                    let mut builder = TrayIconBuilder::new()
                        .menu(&menu)
                        .tooltip("SONORA Hi-Fi Audio Studio")
                        .on_tray_icon_event(|tray, event| {
                            if let TrayIconEvent::Click {
                                button: MouseButton::Left,
                                button_state: MouseButtonState::Up,
                                ..
                            } = event
                            {
                                let app_handle = tray.app_handle();
                                if let Some(w) = app_handle.get_webview_window("main") {
                                    let _ = w.show();
                                    let _ = w.unminimize();
                                    let _ = w.set_focus();
                                }
                            }
                        })
                        .on_menu_event(|app_handle, event| match event.id.as_ref() {
                            "show" => {
                                if let Some(w) = app_handle.get_webview_window("main") {
                                    let _ = w.show();
                                    let _ = w.unminimize();
                                    let _ = w.set_focus();
                                }
                            }
                            "play_pause" => {
                                let state = app_handle.state::<AppState>();
                                let snap = state.audio_engine.snapshot();
                                if snap.status == audio::PlaybackStatus::Playing {
                                    let _ = state.audio_engine.pause();
                                } else {
                                    let _ = state.audio_engine.resume();
                                }
                                let _ = app_handle.emit("sonora://media-action", "toggle");
                            }
                            "next" => {
                                let _ = app_handle.emit("sonora://media-action", "next");
                            }
                            "prev" => {
                                let _ = app_handle.emit("sonora://media-action", "previous");
                            }
                            "quit" => {
                                app_handle.exit(0);
                            }
                            _ => {}
                        });
                    if let Some(icon) = app.default_window_icon().cloned() {
                        builder = builder.icon(icon);
                    }
                    let _ = builder.build(app);
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // System, OS Media & Updater
            commands::system::get_app_info,
            commands::system::get_system_health,
            commands::system::get_provider_registry,
            commands::system::validate_audio_path,
            commands::system::ping_backend,
            commands::system::os_media_update_metadata,
            commands::system::updater_check,
            // Audio & DSP Engine
            commands::audio::audio_play_file,
            commands::audio::audio_preload_next,
            commands::audio::audio_pause,
            commands::audio::audio_resume,
            commands::audio::audio_stop,
            commands::audio::audio_seek,
            commands::audio::audio_set_volume,
            commands::audio::audio_set_muted,
            commands::audio::audio_set_speed,
            commands::audio::audio_get_state,
            commands::audio::audio_list_devices,
            commands::audio::audio_set_device,
            commands::audio::audio_set_dsp,
            commands::audio::audio_get_eq_presets,
            commands::audio::audio_probe_file,
            // Library, Local Scanner, Playlists, Search & Settings
            commands::library::library_add_folder,
            commands::library::library_remove_folder,
            commands::library::library_list_folders,
            commands::library::library_rescan_all,
            commands::library::library_list_tracks,
            commands::library::library_get_track,
            commands::library::library_edit_track_tags,
            commands::library::library_toggle_like_track,
            commands::library::library_list_albums,
            commands::library::library_get_album_tracks,
            commands::library::library_toggle_save_album,
            commands::library::library_list_artists,
            commands::library::library_get_artist_tracks,
            commands::library::library_toggle_follow_artist,
            commands::library::playlist_create,
            commands::library::playlist_list,
            commands::library::playlist_update,
            commands::library::playlist_delete,
            commands::library::playlist_duplicate,
            commands::library::playlist_get_tracks,
            commands::library::playlist_add_track,
            commands::library::playlist_remove_track,
            commands::library::playlist_reorder_track,
            commands::library::playlist_set_smart_rules,
            commands::library::playlist_get_smart_rules,
            commands::library::playlist_export_m3u,
            commands::library::playlist_import_m3u,
            commands::library::search_catalog,
            commands::library::search_history_list,
            commands::library::search_history_clear,
            commands::library::playback_save_state,
            commands::library::playback_load_state,
            commands::library::playback_record_event,
            commands::library::playback_recently_played,
            commands::library::playback_clear_history,
            commands::library::settings_get_all,
            commands::library::settings_set,
            commands::library::settings_reset,
            // Queue, Lyrics, EQ Presets, Podcasts, Audiobooks, Downloads & Recommendations
            commands::media::queue_save,
            commands::media::queue_load,
            commands::media::lyrics_get,
            commands::media::lyrics_fetch_online,
            commands::media::lyrics_parse_lrc,
            commands::media::eq_list_presets,
            commands::media::eq_save_custom_preset,
            commands::media::podcast_subscribe,
            commands::media::podcast_list,
            commands::media::podcast_episodes,
            commands::media::podcast_update_progress,
            commands::media::audiobooks_list,
            commands::media::bookmark_add,
            commands::media::bookmark_list,
            commands::media::download_start,
            commands::media::download_list,
            commands::media::download_pause,
            commands::media::download_resume,
            commands::media::download_remove,
            commands::media::download_storage_usage,
            commands::media::recommendations_home,
            commands::media::recommendations_exclude,
            // Accounts, Auth, Profile & Export
            commands::account::auth_current_user,
            commands::account::auth_register,
            commands::account::auth_login,
            commands::account::auth_logout,
            commands::account::auth_update_profile,
            commands::account::auth_delete_account,
            commands::account::library_export_json,
        ])
        .run(tauri::generate_context!());

    if let Err(err) = run_result {
        write_crash_log(&data_dir_for_error, &format!("TAURI RUN ERROR: {err}"));
        tracing::error!("Error while running SONORA desktop application: {err}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_state_initializes_full_backend_cleanly() {
        let state = AppState::initialize();
        let info = state.app_info();
        assert_eq!(info.name, "SONORA");
        assert_eq!(info.schema_version, database::SCHEMA_VERSION);

        let health = state.system_health();
        assert_eq!(health.status, "operational");
        assert!(health.subsystems.len() >= 5);
        assert_eq!(state.audio_engine.snapshot().status, audio::PlaybackStatus::Stopped);
        assert_eq!(state.current_user_id(), database::GUEST_USER_ID);
        assert!(!close_to_tray_enabled(&state));
    }

    #[test]
    fn tauri_conf_updater_plugin_config_deserializes_cleanly() {
        let raw = include_str!("../tauri.conf.json");
        let parsed: serde_json::Value = serde_json::from_str(raw).expect("valid tauri.conf.json");
        let updater_cfg = parsed
            .get("plugins")
            .and_then(|p| p.get("updater"))
            .cloned()
            .expect("plugins.updater must be defined in tauri.conf.json");
        let cfg: tauri_plugin_updater::Config =
            serde_json::from_value(updater_cfg).expect("plugins.updater must deserialize cleanly");
        assert!(cfg.endpoints.is_empty());
    }

    #[test]
    fn persists_and_restores_window_dimensions() {
        let dir = tempfile::tempdir().unwrap();
        let ws = PersistedWindowState {
            width: 1600,
            height: 980,
            x: 120,
            y: 80,
        };
        save_window_state(dir.path(), &ws);
        let loaded = load_window_state(dir.path()).unwrap();
        assert_eq!(loaded.width, 1600);
        assert_eq!(loaded.height, 980);
        assert_eq!(loaded.x, 120);
        assert_eq!(loaded.y, 80);
        assert!(is_valid_window_pos(loaded.x, loaded.y));
        assert!(!is_valid_window_pos(-32000, -32000));
    }
}
