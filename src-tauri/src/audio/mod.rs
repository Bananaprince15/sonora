pub mod decoder;
pub mod dsp;
pub mod engine;

use serde::{Deserialize, Serialize};

pub use decoder::{probe_audio_file, AudioProbeInfo};
pub use dsp::{builtin_eq_presets, DspProcessor, DspSettings, EqualizerPresetModel};
pub use engine::{list_audio_devices, AudioDeviceInfo, AudioEngine, PlaybackSnapshot};

/// Audio engine playback status contract.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackStatus {
    Stopped,
    Playing,
    Paused,
    Buffering,
}

/// Core playback configuration shared between UI and native DSP pipeline.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioPipelineConfig {
    pub volume: f32,
    pub muted: bool,
    pub playback_speed: f32,
    pub crossfade_ms: u32,
    pub gapless_enabled: bool,
    pub normalization_enabled: bool,
    pub mono_downmix: bool,
    pub balance: f32,
}

impl Default for AudioPipelineConfig {
    fn default() -> Self {
        Self {
            volume: 0.85,
            muted: false,
            playback_speed: 1.0,
            crossfade_ms: 0,
            gapless_enabled: true,
            normalization_enabled: true,
            mono_downmix: false,
            balance: 0.0,
        }
    }
}
