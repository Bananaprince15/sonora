#[cfg(not(target_os = "android"))]
mod imp {
    use std::sync::Mutex;
    use std::time::Duration;

    use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, PlatformConfig};
    use tauri::{AppHandle, Emitter, Manager};

    use crate::services::AppState;

    /// Cross-platform Desktop OS Media Controls bridge:
    /// - Windows 11: WinRT System Media Transport Controls (SMTC) bound to the main window HWND.
    /// - Linux: MPRIS D-Bus media player interface.
    /// - macOS: MPNowPlayingInfoCenter / MPRemoteCommandCenter.
    pub struct OsMediaController {
        controls: Mutex<Option<MediaControls>>,
    }

    impl Default for OsMediaController {
        fn default() -> Self {
            Self {
                controls: Mutex::new(None),
            }
        }
    }

    impl OsMediaController {
        pub fn new() -> Self {
            Self::default()
        }

        pub fn attach(&self, app_handle: &AppHandle, hwnd_ptr: Option<*mut std::ffi::c_void>) {
            let config = PlatformConfig {
                dbus_name: "app.sonora.desktop",
                display_name: "SONORA",
                hwnd: hwnd_ptr,
            };

            let mut controls = match MediaControls::new(config) {
                Ok(c) => c,
                Err(err) => {
                    tracing::info!("OS media controls unavailable in current environment: {err:?}");
                    return;
                }
            };

            let handle = app_handle.clone();
            if let Err(err) = controls.attach(move |event: MediaControlEvent| {
                let state = handle.state::<AppState>();
                match event {
                    MediaControlEvent::Play => {
                        let _ = state.audio_engine.resume();
                        let _ = handle.emit("sonora://media-action", "play");
                    }
                    MediaControlEvent::Pause => {
                        let _ = state.audio_engine.pause();
                        let _ = handle.emit("sonora://media-action", "pause");
                    }
                    MediaControlEvent::Toggle => {
                        let snap = state.audio_engine.snapshot();
                        if snap.status == crate::audio::PlaybackStatus::Playing {
                            let _ = state.audio_engine.pause();
                        } else {
                            let _ = state.audio_engine.resume();
                        }
                        let _ = handle.emit("sonora://media-action", "toggle");
                    }
                    MediaControlEvent::Next => {
                        let _ = handle.emit("sonora://media-action", "next");
                    }
                    MediaControlEvent::Previous => {
                        let _ = handle.emit("sonora://media-action", "previous");
                    }
                    MediaControlEvent::Stop => {
                        let _ = state.audio_engine.stop();
                        let _ = handle.emit("sonora://media-action", "stop");
                    }
                    _ => {}
                }
            }) {
                tracing::warn!("Failed to attach OS media controls callback: {err:?}");
                return;
            }

            if let Ok(mut slot) = self.controls.lock() {
                *slot = Some(controls);
            }
        }

        pub fn update_now_playing(
            &self,
            title: &str,
            artist: &str,
            album: &str,
            duration_ms: u64,
            is_playing: bool,
        ) {
            let Ok(mut slot) = self.controls.lock() else {
                return;
            };
            let Some(controls) = slot.as_mut() else {
                return;
            };

            let _ = controls.set_metadata(MediaMetadata {
                title: Some(title),
                artist: Some(artist),
                album: Some(album),
                duration: if duration_ms > 0 {
                    Some(Duration::from_millis(duration_ms))
                } else {
                    None
                },
                cover_url: None,
            });

            let playback = if is_playing {
                MediaPlayback::Playing { progress: None }
            } else {
                MediaPlayback::Paused { progress: None }
            };
            let _ = controls.set_playback(playback);
        }

        pub fn set_stopped(&self) {
            if let Ok(mut slot) = self.controls.lock() {
                if let Some(controls) = slot.as_mut() {
                    let _ = controls.set_playback(MediaPlayback::Stopped);
                }
            }
        }
    }
}

#[cfg(target_os = "android")]
mod imp {
    use tauri::AppHandle;

    /// On Android, MediaSession, lock-screen controls, notification controls, and Bluetooth AVRCP
    /// are managed natively by Kotlin's `SonoraPlaybackService` (AndroidX Media3 `MediaSessionService`).
    #[derive(Default)]
    pub struct OsMediaController;

    impl OsMediaController {
        pub fn new() -> Self {
            Self
        }

        pub fn attach(&self, _app_handle: &AppHandle, _hwnd_ptr: Option<*mut std::ffi::c_void>) {}

        pub fn update_now_playing(
            &self,
            _title: &str,
            _artist: &str,
            _album: &str,
            _duration_ms: u64,
            _is_playing: bool,
        ) {
        }

        pub fn set_stopped(&self) {}
    }
}

pub use imp::OsMediaController;
