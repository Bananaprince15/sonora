use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[cfg(not(target_os = "android"))]
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::{Deserialize, Serialize};

#[cfg(not(target_os = "android"))]
type NativeOutputStream = cpal::Stream;

#[cfg(target_os = "android")]
struct AndroidManagedOutput;

#[cfg(target_os = "android")]
type NativeOutputStream = AndroidManagedOutput;

use crate::audio::decoder::SymphoniaDecoder;
use crate::audio::dsp::{DspProcessor, DspSettings};
use crate::audio::PlaybackStatus;
use crate::utils::{SonoraError, SonoraResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackSnapshot {
    pub status: PlaybackStatus,
    pub current_path: Option<String>,
    pub position_ms: u64,
    pub duration_ms: u64,
    pub volume: f32,
    pub muted: bool,
    pub playback_speed: f32,
    pub selected_device_id: String,
    pub sample_rate: Option<u32>,
    pub channels: Option<u16>,
    pub codec: Option<String>,
    pub output_active: bool,
    pub output_note: String,
    pub dsp: DspSettings,
    pub track_ended_seq: u64,
}

impl Default for PlaybackSnapshot {
    fn default() -> Self {
        Self {
            status: PlaybackStatus::Stopped,
            current_path: None,
            position_ms: 0,
            duration_ms: 0,
            volume: 0.85,
            muted: false,
            playback_speed: 1.0,
            selected_device_id: "default".into(),
            sample_rate: None,
            channels: None,
            codec: None,
            output_active: false,
            output_note: "Idle".into(),
            dsp: DspSettings::default(),
            track_ended_seq: 0,
        }
    }
}

enum EngineCommand {
    PlayFile {
        path: PathBuf,
        replaygain_db: f32,
        reply: mpsc::Sender<SonoraResult<PlaybackSnapshot>>,
    },
    PreloadNext {
        path: PathBuf,
    },
    Pause(mpsc::Sender<PlaybackSnapshot>),
    Resume(mpsc::Sender<PlaybackSnapshot>),
    Stop(mpsc::Sender<PlaybackSnapshot>),
    Seek {
        position_ms: u64,
        reply: mpsc::Sender<SonoraResult<u64>>,
    },
    SetVolume(f32, mpsc::Sender<PlaybackSnapshot>),
    SetMuted(bool, mpsc::Sender<PlaybackSnapshot>),
    SetSpeed(f32, mpsc::Sender<PlaybackSnapshot>),
    SetDsp(DspSettings, mpsc::Sender<PlaybackSnapshot>),
    SetDevice(String, mpsc::Sender<PlaybackSnapshot>),
    Shutdown(mpsc::Sender<()>),
}

struct SharedRing {
    samples: VecDeque<f32>,
    dsp: DspProcessor,
    volume: f32,
    muted: bool,
    playing: bool,
    fade_gain: f32,
    fade_target: f32,
    playback_speed: f32,
    source_sample_rate: f32,
    output_sample_rate: f32,
    resample_phase: f32,
    last_l: f32,
    last_r: f32,
    frames_consumed_src: f64,
}

impl SharedRing {
    fn new(output_sr: u32, dsp_settings: DspSettings) -> Self {
        Self {
            samples: VecDeque::with_capacity(output_sr as usize * 4),
            dsp: DspProcessor::new(output_sr, dsp_settings),
            volume: 0.85,
            muted: false,
            playing: false,
            fade_gain: 0.0,
            fade_target: 1.0,
            playback_speed: 1.0,
            source_sample_rate: output_sr as f32,
            output_sample_rate: output_sr as f32,
            resample_phase: 0.0,
            last_l: 0.0,
            last_r: 0.0,
            frames_consumed_src: 0.0,
        }
    }

    fn clear_buffer(&mut self) {
        self.samples.clear();
        self.resample_phase = 0.0;
        self.last_l = 0.0;
        self.last_r = 0.0;
        self.dsp.reset_states();
    }

    /// Pulls `output_frames` stereo frames with speed/sample-rate linear interpolation + DSP.
    fn render_stereo(&mut self, out: &mut [f32]) {
        if !self.playing {
            out.fill(0.0);
            return;
        }

        let step = (self.source_sample_rate / self.output_sample_rate.max(8000.0))
            * self.playback_speed.clamp(0.5, 2.0);
        let fade_step = 1.0 / (self.output_sample_rate * 0.035).max(1.0); // 35ms smooth click-free fade

        for frame in out.chunks_exact_mut(2) {
            // Smooth fade envelope to avoid clicks on pause/resume/seek
            if (self.fade_gain - self.fade_target).abs() > fade_step {
                if self.fade_gain < self.fade_target {
                    self.fade_gain += fade_step;
                } else {
                    self.fade_gain -= fade_step;
                }
            } else {
                self.fade_gain = self.fade_target;
            }

            while self.resample_phase >= 1.0 && self.samples.len() >= 2 {
                self.last_l = self.samples.pop_front().unwrap_or(0.0);
                self.last_r = self.samples.pop_front().unwrap_or(0.0);
                self.resample_phase -= 1.0;
                self.frames_consumed_src += 1.0;
            }

            if self.samples.len() >= 2 {
                let next_l = self.samples[0];
                let next_r = self.samples[1];
                let t = self.resample_phase;
                frame[0] = self.last_l + (next_l - self.last_l) * t;
                frame[1] = self.last_r + (next_r - self.last_r) * t;
                self.resample_phase += step;
            } else {
                frame[0] = 0.0;
                frame[1] = 0.0;
            }
        }

        self.dsp
            .process_interleaved(out, self.volume, self.muted, self.fade_gain);
    }
}

fn headless_audio_enabled() -> bool {
    std::env::var("SONORA_HEADLESS_AUDIO")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

/// Enumerates real OS audio output devices via CPAL on desktop or Media3 output on Android.
#[cfg(not(target_os = "android"))]
pub fn list_audio_devices() -> Vec<AudioDeviceInfo> {
    let mut devices = vec![AudioDeviceInfo {
        id: "default".into(),
        name: "System Default Output".into(),
        is_default: true,
    }];

    if headless_audio_enabled() {
        return devices;
    }

    let host = cpal::default_host();
    let default_name = host
        .default_output_device()
        .and_then(|d| d.name().ok())
        .unwrap_or_default();

    if let Ok(iter) = host.output_devices() {
        for (idx, dev) in iter.enumerate() {
            if let Ok(name) = dev.name() {
                devices.push(AudioDeviceInfo {
                    id: format!("cpal:{idx}:{name}"),
                    name: name.clone(),
                    is_default: !default_name.is_empty() && name == default_name,
                });
            }
        }
    }

    devices
}

#[cfg(target_os = "android")]
pub fn list_audio_devices() -> Vec<AudioDeviceInfo> {
    vec![AudioDeviceInfo {
        id: "default".into(),
        name: "Android Media3 Audio Output (Speaker / Bluetooth)".into(),
        is_default: true,
    }]
}

#[cfg(target_os = "android")]
fn try_build_cpal_stream(
    _device_id: &str,
    _ring: Arc<Mutex<SharedRing>>,
) -> Result<(NativeOutputStream, u32, String), String> {
    let _ = headless_audio_enabled();
    Err("Delegated to Android Media3 Foreground Service".into())
}

#[cfg(not(target_os = "android"))]
fn try_build_cpal_stream(
    device_id: &str,
    ring: Arc<Mutex<SharedRing>>,
) -> Result<(NativeOutputStream, u32, String), String> {
    if headless_audio_enabled() {
        return Err("Headless audio mode enabled".into());
    }

    let host = cpal::default_host();
    let device = if device_id == "default" {
        host.default_output_device()
            .ok_or_else(|| "No default OS audio output device detected".to_string())?
    } else {
        let target_name = device_id.splitn(3, ':').nth(2).unwrap_or(device_id);
        host.output_devices()
            .map_err(|e| format!("Failed to enumerate output devices: {e}"))?
            .find(|d| d.name().ok().as_deref() == Some(target_name))
            .or_else(|| host.default_output_device())
            .ok_or_else(|| format!("Audio device '{device_id}' unavailable"))?
    };

    let dev_name = device.name().unwrap_or_else(|_| "CPAL Output".into());
    let supported = device
        .default_output_config()
        .map_err(|e| format!("No supported output config on '{dev_name}': {e}"))?;

    let sample_rate = supported.sample_rate().0;
    let out_channels = supported.channels() as usize;
    let stream_config: cpal::StreamConfig = supported.clone().into();

    if let Ok(mut guard) = ring.lock() {
        guard.output_sample_rate = sample_rate as f32;
        guard.dsp.set_sample_rate(sample_rate);
    }

    let err_fn = |err| {
        tracing::warn!("CPAL audio output stream error: {err}");
    };

    let stream = match supported.sample_format() {
        cpal::SampleFormat::F32 => {
            let ring_cb = Arc::clone(&ring);
            device.build_output_stream(
                &stream_config,
                move |data: &mut [f32], _| {
                    let frames = data.len() / out_channels.max(1);
                    let mut stereo = vec![0.0_f32; frames * 2];
                    if let Ok(mut r) = ring_cb.lock() {
                        r.render_stereo(&mut stereo);
                    }
                    for f in 0..frames {
                        let l = stereo[f * 2];
                        let r = stereo[f * 2 + 1];
                        for c in 0..out_channels {
                            data[f * out_channels + c] = if c == 0 { l } else if c == 1 { r } else { 0.5 * (l + r) };
                        }
                    }
                },
                err_fn,
                None,
            )
        }
        cpal::SampleFormat::I16 => {
            let ring_cb = Arc::clone(&ring);
            device.build_output_stream(
                &stream_config,
                move |data: &mut [i16], _| {
                    let frames = data.len() / out_channels.max(1);
                    let mut stereo = vec![0.0_f32; frames * 2];
                    if let Ok(mut r) = ring_cb.lock() {
                        r.render_stereo(&mut stereo);
                    }
                    for f in 0..frames {
                        let l = (stereo[f * 2].clamp(-1.0, 1.0) * 32767.0) as i16;
                        let r = (stereo[f * 2 + 1].clamp(-1.0, 1.0) * 32767.0) as i16;
                        for c in 0..out_channels {
                            data[f * out_channels + c] = if c == 0 { l } else { r };
                        }
                    }
                },
                err_fn,
                None,
            )
        }
        cpal::SampleFormat::I32 => {
            let ring_cb = Arc::clone(&ring);
            device.build_output_stream(
                &stream_config,
                move |data: &mut [i32], _| {
                    let frames = data.len() / out_channels.max(1);
                    let mut stereo = vec![0.0_f32; frames * 2];
                    if let Ok(mut r) = ring_cb.lock() {
                        r.render_stereo(&mut stereo);
                    }
                    for f in 0..frames {
                        let l = (stereo[f * 2].clamp(-1.0, 1.0) * (i32::MAX as f32)) as i32;
                        let r = (stereo[f * 2 + 1].clamp(-1.0, 1.0) * (i32::MAX as f32)) as i32;
                        for c in 0..out_channels {
                            data[f * out_channels + c] = if c == 0 { l } else { r };
                        }
                    }
                },
                err_fn,
                None,
            )
        }
        cpal::SampleFormat::U16 => {
            let ring_cb = Arc::clone(&ring);
            device.build_output_stream(
                &stream_config,
                move |data: &mut [u16], _| {
                    let frames = data.len() / out_channels.max(1);
                    let mut stereo = vec![0.0_f32; frames * 2];
                    if let Ok(mut r) = ring_cb.lock() {
                        r.render_stereo(&mut stereo);
                    }
                    for f in 0..frames {
                        let l = ((stereo[f * 2].clamp(-1.0, 1.0) * 0.5 + 0.5) * (u16::MAX as f32)) as u16;
                        let r = ((stereo[f * 2 + 1].clamp(-1.0, 1.0) * 0.5 + 0.5) * (u16::MAX as f32)) as u16;
                        for c in 0..out_channels {
                            data[f * out_channels + c] = if c == 0 { l } else { r };
                        }
                    }
                },
                err_fn,
                None,
            )
        }
        other => return Err(format!("Unsupported CPAL sample format: {other:?}")),
    }
    .map_err(|e| format!("Failed to open CPAL stream: {e}"))?;

    stream
        .play()
        .map_err(|e| format!("Failed to start CPAL stream: {e}"))?;

    Ok((stream, sample_rate, dev_name))
}

/// Single-instance desktop audio engine managing decoding, DSP, crossfade, gapless, and CPAL output.
pub struct AudioEngine {
    tx: mpsc::Sender<EngineCommand>,
    snapshot: Arc<Mutex<PlaybackSnapshot>>,
    worker: Mutex<Option<thread::JoinHandle<()>>>,
}

impl Drop for AudioEngine {
    fn drop(&mut self) {
        let (reply_tx, reply_rx) = mpsc::channel();
        if self.tx.send(EngineCommand::Shutdown(reply_tx)).is_ok() {
            let _ = reply_rx.recv_timeout(Duration::from_secs(2));
        }
        if let Ok(mut slot) = self.worker.lock() {
            if let Some(handle) = slot.take() {
                let _ = handle.join();
            }
        }
    }
}

impl AudioEngine {
    pub fn spawn() -> Self {
        let (tx, rx) = mpsc::channel::<EngineCommand>();
        let snapshot = Arc::new(Mutex::new(PlaybackSnapshot::default()));
        let snap_worker = Arc::clone(&snapshot);

        let handle = thread::Builder::new()
            .name("sonora-audio-engine".into())
            .spawn(move || run_engine_loop(rx, snap_worker))
            .expect("failed to spawn SONORA audio engine thread");

        Self {
            tx,
            snapshot,
            worker: Mutex::new(Some(handle)),
        }
    }

    pub fn snapshot(&self) -> PlaybackSnapshot {
        self.snapshot.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn play_file(&self, path: PathBuf, replaygain_db: f32) -> SonoraResult<PlaybackSnapshot> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.tx
            .send(EngineCommand::PlayFile {
                path,
                replaygain_db,
                reply: reply_tx,
            })
            .map_err(|_| SonoraError::Audio("Audio engine thread stopped".into()))?;

        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| SonoraError::Audio("Audio engine timed out opening file".into()))?
    }

    pub fn preload_next(&self, path: PathBuf) -> SonoraResult<()> {
        self.tx
            .send(EngineCommand::PreloadNext { path })
            .map_err(|_| SonoraError::Audio("Audio engine unavailable".into()))
    }

    fn send_sync_snapshot(
        &self,
        make_cmd: impl FnOnce(mpsc::Sender<PlaybackSnapshot>) -> EngineCommand,
    ) -> SonoraResult<PlaybackSnapshot> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.tx
            .send(make_cmd(reply_tx))
            .map_err(|_| SonoraError::Audio("Audio engine unavailable".into()))?;
        reply_rx
            .recv_timeout(Duration::from_secs(3))
            .map_err(|_| SonoraError::Audio("Audio engine command timed out".into()))
    }

    pub fn pause(&self) -> SonoraResult<PlaybackSnapshot> {
        self.send_sync_snapshot(EngineCommand::Pause)
    }

    pub fn resume(&self) -> SonoraResult<PlaybackSnapshot> {
        self.send_sync_snapshot(EngineCommand::Resume)
    }

    pub fn stop(&self) -> SonoraResult<PlaybackSnapshot> {
        self.send_sync_snapshot(EngineCommand::Stop)
    }

    pub fn seek(&self, position_ms: u64) -> SonoraResult<u64> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.tx
            .send(EngineCommand::Seek {
                position_ms,
                reply: reply_tx,
            })
            .map_err(|_| SonoraError::Audio("Audio engine unavailable".into()))?;
        reply_rx
            .recv_timeout(Duration::from_secs(3))
            .map_err(|_| SonoraError::Audio("Seek timed out".into()))?
    }

    pub fn set_volume(&self, volume: f32) -> SonoraResult<PlaybackSnapshot> {
        let v = volume.clamp(0.0, 1.0);
        self.send_sync_snapshot(|reply| EngineCommand::SetVolume(v, reply))
    }

    pub fn set_muted(&self, muted: bool) -> SonoraResult<PlaybackSnapshot> {
        self.send_sync_snapshot(|reply| EngineCommand::SetMuted(muted, reply))
    }

    pub fn set_speed(&self, speed: f32) -> SonoraResult<PlaybackSnapshot> {
        let s = speed.clamp(0.5, 2.0);
        self.send_sync_snapshot(|reply| EngineCommand::SetSpeed(s, reply))
    }

    pub fn set_dsp(&self, dsp: DspSettings) -> SonoraResult<PlaybackSnapshot> {
        self.send_sync_snapshot(|reply| EngineCommand::SetDsp(dsp, reply))
    }

    pub fn set_device(&self, device_id: String) -> SonoraResult<PlaybackSnapshot> {
        self.send_sync_snapshot(|reply| EngineCommand::SetDevice(device_id, reply))
    }
}

fn run_engine_loop(rx: mpsc::Receiver<EngineCommand>, snapshot: Arc<Mutex<PlaybackSnapshot>>) {
    let ring = Arc::new(Mutex::new(SharedRing::new(44_100, DspSettings::default())));
    let mut cpal_stream: Option<NativeOutputStream> = None;
    let mut selected_device = String::from("default");
    let mut active_decoder: Option<SymphoniaDecoder> = None;
    let mut next_decoder: Option<(PathBuf, SymphoniaDecoder)> = None;
    let mut track_base_ms: u64 = 0;
    let mut packet_scratch: Vec<f32> = Vec::with_capacity(8192);
    let mut last_tick = Instant::now();
    let mut eof_reached = false;

    let ensure_output = |dev_id: &str,
                         stream_slot: &mut Option<NativeOutputStream>,
                         ring_ref: &Arc<Mutex<SharedRing>>,
                         snap_ref: &Arc<Mutex<PlaybackSnapshot>>| {
        if stream_slot.is_some() {
            return;
        }
        match try_build_cpal_stream(dev_id, Arc::clone(ring_ref)) {
            Ok((stream, _sr, name)) => {
                *stream_slot = Some(stream);
                if let Ok(mut s) = snap_ref.lock() {
                    s.output_active = true;
                    s.output_note = format!("CPAL active: {name}");
                }
            }
            Err(reason) => {
                if let Ok(mut s) = snap_ref.lock() {
                    s.output_active = false;
                    s.output_note = format!("Virtual software clock ({reason})");
                }
            }
        }
    };

    'engine: loop {
        loop {
            let cmd = match rx.try_recv() {
                Ok(cmd) => cmd,
                Err(mpsc::TryRecvError::Empty) => break,
                Err(mpsc::TryRecvError::Disconnected) => break 'engine,
            };
            match cmd {
                EngineCommand::PlayFile {
                    path,
                    replaygain_db,
                    reply,
                } => {
                    match SymphoniaDecoder::open(&path) {
                        Ok(dec) => {
                            let info = dec.info.clone();
                            ensure_output(&selected_device, &mut cpal_stream, &ring, &snapshot);

                            if let Ok(mut r) = ring.lock() {
                                // Crossfade support: if crossfade > 0 and audio is currently playing,
                                // blend head of incoming track smoothly instead of hard-clearing.
                                let crossfade_ms = snapshot
                                    .lock()
                                    .map(|s| s.dsp.crossfade_ms)
                                    .unwrap_or(0);
                                if crossfade_ms == 0 || !r.playing {
                                    r.clear_buffer();
                                } else {
                                    let keep_samples = ((r.output_sample_rate as u64 * u64::from(crossfade_ms)) / 1000) as usize * 2;
                                    while r.samples.len() > keep_samples {
                                        r.samples.pop_back();
                                    }
                                    // Linear fade-out on remaining tail
                                    let len = r.samples.len().max(1);
                                    for (i, sample) in r.samples.iter_mut().enumerate() {
                                        let g = 1.0 - (i as f32 / len as f32);
                                        *sample *= g;
                                    }
                                }
                                r.source_sample_rate = info.sample_rate as f32;
                                r.frames_consumed_src = 0.0;
                                r.playing = true;
                                r.fade_gain = 0.0;
                                r.fade_target = 1.0;
                                let mut dsp_cfg = snapshot.lock().map(|s| s.dsp.clone()).unwrap_or_default();
                                dsp_cfg.replaygain_db = replaygain_db;
                                r.dsp.update_settings(dsp_cfg.clone());
                            }

                            active_decoder = Some(dec);
                            eof_reached = false;
                            track_base_ms = 0;

                            let snap_out = if let Ok(mut s) = snapshot.lock() {
                                s.status = PlaybackStatus::Playing;
                                s.current_path = Some(path.display().to_string());
                                s.position_ms = 0;
                                s.duration_ms = info.duration_ms;
                                s.sample_rate = Some(info.sample_rate);
                                s.channels = Some(info.channels);
                                s.codec = Some(info.codec);
                                s.dsp.replaygain_db = replaygain_db;
                                s.clone()
                            } else {
                                PlaybackSnapshot::default()
                            };
                            let _ = reply.send(Ok(snap_out));
                        }
                        Err(err) => {
                            let _ = reply.send(Err(err));
                        }
                    }
                }
                EngineCommand::PreloadNext { path } => {
                    if let Ok(dec) = SymphoniaDecoder::open(&path) {
                        next_decoder = Some((path, dec));
                    }
                }
                EngineCommand::Pause(reply) => {
                    if let Ok(mut r) = ring.lock() {
                        r.playing = false;
                        r.fade_target = 0.0;
                    }
                    let snap = if let Ok(mut s) = snapshot.lock() {
                        if s.status == PlaybackStatus::Playing {
                            s.status = PlaybackStatus::Paused;
                        }
                        s.clone()
                    } else {
                        PlaybackSnapshot::default()
                    };
                    let _ = reply.send(snap);
                }
                EngineCommand::Resume(reply) => {
                    if active_decoder.is_some() {
                        ensure_output(&selected_device, &mut cpal_stream, &ring, &snapshot);
                        if let Ok(mut r) = ring.lock() {
                            r.playing = true;
                            r.fade_gain = 0.0;
                            r.fade_target = 1.0;
                        }
                        if let Ok(mut s) = snapshot.lock() {
                            s.status = PlaybackStatus::Playing;
                        }
                    }
                    let snap = snapshot.lock().map(|s| s.clone()).unwrap_or_default();
                    let _ = reply.send(snap);
                }
                EngineCommand::Stop(reply) => {
                    active_decoder = None;
                    eof_reached = false;
                    track_base_ms = 0;
                    if let Ok(mut r) = ring.lock() {
                        r.playing = false;
                        r.clear_buffer();
                        r.frames_consumed_src = 0.0;
                    }
                    let snap = if let Ok(mut s) = snapshot.lock() {
                        s.status = PlaybackStatus::Stopped;
                        s.position_ms = 0;
                        s.clone()
                    } else {
                        PlaybackSnapshot::default()
                    };
                    let _ = reply.send(snap);
                }
                EngineCommand::Seek { position_ms, reply } => {
                    if let Some(dec) = active_decoder.as_mut() {
                        match dec.seek_ms(position_ms) {
                            Ok(new_pos) => {
                                eof_reached = false;
                                track_base_ms = new_pos;
                                if let Ok(mut r) = ring.lock() {
                                    r.clear_buffer();
                                    r.frames_consumed_src = 0.0;
                                    r.fade_gain = 0.0;
                                    r.fade_target = 1.0;
                                }
                                if let Ok(mut s) = snapshot.lock() {
                                    s.position_ms = new_pos;
                                }
                                let _ = reply.send(Ok(new_pos));
                            }
                            Err(e) => {
                                let _ = reply.send(Err(e));
                            }
                        }
                    } else {
                        let _ = reply.send(Err(SonoraError::Audio("No active track to seek".into())));
                    }
                }
                EngineCommand::SetVolume(vol, reply) => {
                    if let Ok(mut r) = ring.lock() {
                        r.volume = vol;
                    }
                    let snap = if let Ok(mut s) = snapshot.lock() {
                        s.volume = vol;
                        s.clone()
                    } else {
                        PlaybackSnapshot::default()
                    };
                    let _ = reply.send(snap);
                }
                EngineCommand::SetMuted(muted, reply) => {
                    if let Ok(mut r) = ring.lock() {
                        r.muted = muted;
                    }
                    let snap = if let Ok(mut s) = snapshot.lock() {
                        s.muted = muted;
                        s.clone()
                    } else {
                        PlaybackSnapshot::default()
                    };
                    let _ = reply.send(snap);
                }
                EngineCommand::SetSpeed(speed, reply) => {
                    if let Ok(mut r) = ring.lock() {
                        r.playback_speed = speed;
                    }
                    let snap = if let Ok(mut s) = snapshot.lock() {
                        s.playback_speed = speed;
                        s.clone()
                    } else {
                        PlaybackSnapshot::default()
                    };
                    let _ = reply.send(snap);
                }
                EngineCommand::SetDsp(dsp, reply) => {
                    if let Ok(mut r) = ring.lock() {
                        r.dsp.update_settings(dsp.clone());
                    }
                    let snap = if let Ok(mut s) = snapshot.lock() {
                        s.dsp = dsp;
                        s.clone()
                    } else {
                        PlaybackSnapshot::default()
                    };
                    let _ = reply.send(snap);
                }
                EngineCommand::SetDevice(dev_id, reply) => {
                    selected_device = dev_id.clone();
                    cpal_stream = None;
                    ensure_output(&selected_device, &mut cpal_stream, &ring, &snapshot);
                    let snap = if let Ok(mut s) = snapshot.lock() {
                        s.selected_device_id = dev_id;
                        s.clone()
                    } else {
                        PlaybackSnapshot::default()
                    };
                    let _ = reply.send(snap);
                }
                EngineCommand::Shutdown(reply) => {
                    if let Ok(mut r) = ring.lock() {
                        r.playing = false;
                        r.clear_buffer();
                    }
                    drop(cpal_stream.take());
                    drop(active_decoder.take());
                    drop(next_decoder.take());
                    let _ = reply.send(());
                    break 'engine;
                }
            }
        }

        // Fill ring buffer from Symphonia decoder while playing
        let is_playing = snapshot
            .lock()
            .map(|s| s.status == PlaybackStatus::Playing)
            .unwrap_or(false);

        if is_playing {
            let need_samples = ring
                .lock()
                .map(|r| r.samples.len() < 44_100 * 2)
                .unwrap_or(false);

            if need_samples && !eof_reached {
                if let Some(dec) = active_decoder.as_mut() {
                    packet_scratch.clear();
                    match dec.next_stereo_packet(&mut packet_scratch) {
                        Ok(true) => {
                            if let Ok(mut r) = ring.lock() {
                                r.samples.extend(packet_scratch.iter().copied());
                            }
                        }
                        Ok(false) => {
                            // Gapless transition if a next track was preloaded and gapless is enabled
                            let gapless = snapshot.lock().map(|s| s.dsp.gapless_enabled).unwrap_or(true);
                            if gapless {
                                if let Some((next_path, next_dec)) = next_decoder.take() {
                                    let info = next_dec.info.clone();
                                    active_decoder = Some(next_dec);
                                    track_base_ms = 0;
                                    if let Ok(mut r) = ring.lock() {
                                        r.source_sample_rate = info.sample_rate as f32;
                                        r.frames_consumed_src = 0.0;
                                    }
                                    if let Ok(mut s) = snapshot.lock() {
                                        s.current_path = Some(next_path.display().to_string());
                                        s.duration_ms = info.duration_ms;
                                        s.position_ms = 0;
                                        s.sample_rate = Some(info.sample_rate);
                                        s.channels = Some(info.channels);
                                        s.codec = Some(info.codec);
                                        s.track_ended_seq += 1;
                                    }
                                } else {
                                    eof_reached = true;
                                }
                            } else {
                                eof_reached = true;
                            }
                        }
                        Err(err) => {
                            tracing::error!("Decode error: {err}");
                            eof_reached = true;
                        }
                    }
                }
            }

            // If no hardware CPAL stream exists (e.g., headless Linux VM), drain at real-time pace
            let dt = last_tick.elapsed();
            if cpal_stream.is_none() && dt >= Duration::from_millis(15) {
                let frames = ((44_100.0 * dt.as_secs_f32()) as usize).clamp(64, 4096);
                let mut sink = vec![0.0_f32; frames * 2];
                if let Ok(mut r) = ring.lock() {
                    r.render_stereo(&mut sink);
                }
                last_tick = Instant::now();
            } else if cpal_stream.is_some() {
                last_tick = Instant::now();
            }

            // Update live position and handle natural end-of-track
            if let Ok(r) = ring.lock() {
                let elapsed_ms = ((r.frames_consumed_src * 1000.0) / f64::from(r.source_sample_rate.max(1.0))) as u64;
                let pos = track_base_ms.saturating_add(elapsed_ms);
                let drained = eof_reached && r.samples.len() < 4;
                drop(r);

                if let Ok(mut s) = snapshot.lock() {
                    s.position_ms = if s.duration_ms > 0 {
                        pos.min(s.duration_ms)
                    } else {
                        pos
                    };
                    if drained {
                        s.status = PlaybackStatus::Stopped;
                        s.track_ended_seq += 1;
                        active_decoder = None;
                        eof_reached = false;
                    }
                }
            }
        } else {
            last_tick = Instant::now();
        }

        thread::sleep(Duration::from_millis(12));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio::decoder::tests::write_test_wav;

    #[test]
    fn single_engine_plays_pauses_resumes_seeks_and_stops_real_audio() {
        let dir = tempfile::tempdir().unwrap();
        let wav = dir.path().join("engine_test.wav");
        write_test_wav(&wav, 3.0, 523.25);

        let engine = AudioEngine::spawn();
        let snap = engine.play_file(wav, 0.0).unwrap();
        assert_eq!(snap.status, PlaybackStatus::Playing);
        assert_eq!(snap.sample_rate, Some(44_100));
        assert_eq!(snap.channels, Some(2));

        thread::sleep(Duration::from_millis(120));
        let mid = engine.snapshot();
        assert!(mid.position_ms > 0, "Expected playback position to advance");

        let seeked = engine.seek(1500).unwrap();
        assert!((seeked as i64 - 1500).abs() < 60);

        let paused = engine.pause().unwrap();
        assert_eq!(paused.status, PlaybackStatus::Paused);

        let resumed = engine.resume().unwrap();
        assert_eq!(resumed.status, PlaybackStatus::Playing);

        let stopped = engine.stop().unwrap();
        assert_eq!(stopped.status, PlaybackStatus::Stopped);
        assert_eq!(stopped.position_ms, 0);
    }

    #[test]
    fn enumerates_at_least_default_output_device() {
        let devices = list_audio_devices();
        assert!(!devices.is_empty());
        assert_eq!(devices[0].id, "default");
    }
}
