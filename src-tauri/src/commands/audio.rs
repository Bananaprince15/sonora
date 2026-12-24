use tauri::State;

use crate::audio::{
    builtin_eq_presets, list_audio_devices, probe_audio_file, AudioDeviceInfo, AudioProbeInfo,
    DspSettings, EqualizerPresetModel, PlaybackSnapshot,
};
use crate::security::validate_audio_file_path;
use crate::services::AppState;
use crate::utils::SonoraResult;

#[tauri::command]
pub fn audio_play_file(
    state: State<'_, AppState>,
    path: String,
    replaygain_db: Option<f32>,
) -> SonoraResult<PlaybackSnapshot> {
    let valid = validate_audio_file_path(&path)?;
    state.audio_engine.play_file(valid, replaygain_db.unwrap_or(0.0))
}

#[tauri::command]
pub fn audio_preload_next(state: State<'_, AppState>, path: String) -> SonoraResult<()> {
    let valid = validate_audio_file_path(&path)?;
    state.audio_engine.preload_next(valid)
}

#[tauri::command]
pub fn audio_pause(state: State<'_, AppState>) -> SonoraResult<PlaybackSnapshot> {
    state.audio_engine.pause()
}

#[tauri::command]
pub fn audio_resume(state: State<'_, AppState>) -> SonoraResult<PlaybackSnapshot> {
    state.audio_engine.resume()
}

#[tauri::command]
pub fn audio_stop(state: State<'_, AppState>) -> SonoraResult<PlaybackSnapshot> {
    state.audio_engine.stop()
}

#[tauri::command]
pub fn audio_seek(state: State<'_, AppState>, position_ms: u64) -> SonoraResult<u64> {
    state.audio_engine.seek(position_ms)
}

#[tauri::command]
pub fn audio_set_volume(state: State<'_, AppState>, volume: f32) -> SonoraResult<PlaybackSnapshot> {
    state.audio_engine.set_volume(volume)
}

#[tauri::command]
pub fn audio_set_muted(state: State<'_, AppState>, muted: bool) -> SonoraResult<PlaybackSnapshot> {
    state.audio_engine.set_muted(muted)
}

#[tauri::command]
pub fn audio_set_speed(state: State<'_, AppState>, speed: f32) -> SonoraResult<PlaybackSnapshot> {
    state.audio_engine.set_speed(speed)
}

#[tauri::command]
pub fn audio_get_state(state: State<'_, AppState>) -> SonoraResult<PlaybackSnapshot> {
    Ok(state.audio_engine.snapshot())
}

#[tauri::command]
pub fn audio_list_devices() -> SonoraResult<Vec<AudioDeviceInfo>> {
    Ok(list_audio_devices())
}

#[tauri::command]
pub fn audio_set_device(
    state: State<'_, AppState>,
    device_id: String,
) -> SonoraResult<PlaybackSnapshot> {
    state.audio_engine.set_device(device_id)
}

#[tauri::command]
pub fn audio_set_dsp(
    state: State<'_, AppState>,
    dsp: DspSettings,
) -> SonoraResult<PlaybackSnapshot> {
    state.audio_engine.set_dsp(dsp)
}

#[tauri::command]
pub fn audio_get_eq_presets() -> SonoraResult<Vec<EqualizerPresetModel>> {
    Ok(builtin_eq_presets())
}

#[tauri::command]
pub fn audio_probe_file(path: String) -> SonoraResult<AudioProbeInfo> {
    let valid = validate_audio_file_path(&path)?;
    probe_audio_file(&valid)
}
