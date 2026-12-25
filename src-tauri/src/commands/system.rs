use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_updater::UpdaterExt;

use crate::models::{AppInfo, PathValidationReport, SystemHealth};
use crate::providers::ProviderDescriptor;
use crate::security::{is_supported_audio_file, validate_safe_path};
use crate::services::AppState;
use crate::utils::SonoraResult;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterCheckReport {
    pub status: String,
    pub current_version: String,
    pub available_version: Option<String>,
    pub message: String,
}

#[tauri::command]
pub fn get_app_info(state: State<'_, AppState>) -> SonoraResult<AppInfo> {
    Ok(state.app_info())
}

#[tauri::command]
pub fn get_system_health(state: State<'_, AppState>) -> SonoraResult<SystemHealth> {
    Ok(state.system_health())
}

#[tauri::command]
pub fn get_provider_registry(state: State<'_, AppState>) -> SonoraResult<Vec<ProviderDescriptor>> {
    Ok(state.providers.clone())
}

#[tauri::command]
pub fn validate_audio_path(path: String) -> SonoraResult<PathValidationReport> {
    if path.starts_with("content://")
        || path.starts_with("http://")
        || path.starts_with("https://")
        || path.starts_with("youtube://")
    {
        return Ok(PathValidationReport {
            normalized_path: path,
            is_supported_audio: true,
            exists_on_disk: true,
        });
    }
    let validated = validate_safe_path(&path)?;
    let is_supported_audio = is_supported_audio_file(&validated);
    let exists_on_disk = validated.is_file();

    Ok(PathValidationReport {
        normalized_path: validated.display().to_string(),
        is_supported_audio,
        exists_on_disk,
    })
}

#[tauri::command]
pub fn ping_backend() -> SonoraResult<String> {
    Ok("sonora-pong".into())
}

#[tauri::command]
pub fn os_media_update_metadata(
    state: State<'_, AppState>,
    title: String,
    artist: String,
    album: String,
    duration_ms: u64,
    is_playing: bool,
) -> SonoraResult<()> {
    state
        .os_media
        .update_now_playing(&title, &artist, &album, duration_ms, is_playing);
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn updater_check(app: AppHandle) -> SonoraResult<UpdaterCheckReport> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let updater = match app.updater() {
        Ok(u) => u,
        Err(_) => {
            return Ok(UpdaterCheckReport {
                status: "unconfigured".into(),
                current_version: current,
                available_version: None,
                message: "Automatic updates require a signed release build with plugins.updater.pubkey and endpoints configured.".into(),
            });
        }
    };

    match updater.check().await {
        Ok(Some(update)) => Ok(UpdaterCheckReport {
            status: "update_available".into(),
            current_version: current,
            available_version: Some(update.version),
            message: update.body.unwrap_or_else(|| "A signed SONORA update is available.".into()),
        }),
        Ok(None) => Ok(UpdaterCheckReport {
            status: "up_to_date".into(),
            current_version: current,
            available_version: None,
            message: "SONORA is up to date.".into(),
        }),
        Err(err) => Ok(UpdaterCheckReport {
            status: "unconfigured".into(),
            current_version: current,
            available_version: None,
            message: format!("Update check unavailable: {err}"),
        }),
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn updater_check(_app: AppHandle) -> SonoraResult<UpdaterCheckReport> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    Ok(UpdaterCheckReport {
        status: "up_to_date".into(),
        current_version: current,
        available_version: None,
        message: "SONORA Android updates are delivered via signed APK releases.".into(),
    })
}
