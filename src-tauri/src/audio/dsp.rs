use serde::{Deserialize, Serialize};
use std::f32::consts::PI;

pub const EQ_BAND_FREQUENCIES: [f32; 10] = [
    31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EqualizerPresetModel {
    pub id: String,
    pub name: String,
    pub is_builtin: bool,
    pub bands_db: [f32; 10],
    pub preamp_db: f32,
    pub bass_boost_db: f32,
    pub treble_boost_db: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DspSettings {
    pub eq_enabled: bool,
    pub preset_name: String,
    pub bands_db: [f32; 10],
    pub preamp_db: f32,
    pub bass_boost_db: f32,
    pub treble_boost_db: f32,
    pub balance: f32,
    pub mono_downmix: bool,
    pub normalization_enabled: bool,
    pub replaygain_db: f32,
    pub crossfade_ms: u32,
    pub gapless_enabled: bool,
}

impl Default for DspSettings {
    fn default() -> Self {
        Self {
            eq_enabled: false,
            preset_name: "Flat".into(),
            bands_db: [0.0; 10],
            preamp_db: 0.0,
            bass_boost_db: 0.0,
            treble_boost_db: 0.0,
            balance: 0.0,
            mono_downmix: false,
            normalization_enabled: true,
            replaygain_db: 0.0,
            crossfade_ms: 0,
            gapless_enabled: true,
        }
    }
}

/// Returns all 14 SONORA equalizer presets (13 curated profiles + Custom slot).
pub fn builtin_eq_presets() -> Vec<EqualizerPresetModel> {
    let defs: &[(&str, [f32; 10])] = &[
        ("Flat", [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]),
        ("Bass Booster", [6.0, 5.0, 4.0, 2.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]),
        ("Bass Reducer", [-5.0, -4.0, -3.0, -1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]),
        ("Treble Booster", [0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 2.0, 4.0, 5.0, 6.0]),
        ("Treble Reducer", [0.0, 0.0, 0.0, 0.0, 0.0, -1.0, -2.0, -3.0, -4.0, -5.0]),
        ("Vocal", [-2.0, -1.0, 0.0, 2.0, 4.0, 4.0, 2.0, 0.0, -1.0, -2.0]),
        ("Acoustic", [3.0, 2.0, 1.0, 1.0, 2.0, 1.0, 2.0, 3.0, 2.0, 1.0]),
        ("Classical", [4.0, 3.0, 2.0, 0.0, -1.0, -1.0, 0.0, 2.0, 3.0, 4.0]),
        ("Dance", [5.0, 4.0, 2.0, 0.0, 1.0, 2.0, 3.0, 3.0, 2.0, 1.0]),
        ("Electronic", [5.0, 4.0, 1.0, 0.0, -1.0, 1.0, 2.0, 4.0, 5.0, 4.0]),
        ("Hip-Hop", [5.0, 4.0, 2.0, 1.0, -1.0, 0.0, 1.0, 1.0, 2.0, 3.0]),
        ("Jazz", [3.0, 2.0, 1.0, 2.0, -1.0, -1.0, 0.0, 1.0, 2.0, 3.0]),
        ("Rock", [4.0, 3.0, 1.0, -1.0, -1.0, 1.0, 3.0, 4.0, 4.0, 3.0]),
        ("Custom", [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]),
    ];

    defs.iter()
        .map(|(name, bands)| EqualizerPresetModel {
            id: format!("builtin-{}", name.to_lowercase().replace(' ', "-")),
            name: (*name).into(),
            is_builtin: *name != "Custom",
            bands_db: *bands,
            preamp_db: 0.0,
            bass_boost_db: 0.0,
            treble_boost_db: 0.0,
        })
        .collect()
}

/// Stereo Direct Form II Transposed biquad filter (Robert Bristow-Johnson Audio EQ Cookbook).
#[derive(Debug, Clone)]
struct StereoBiquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1_l: f32,
    z2_l: f32,
    z1_r: f32,
    z2_r: f32,
}

impl StereoBiquad {
    fn bypass() -> Self {
        Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            z1_l: 0.0,
            z2_l: 0.0,
            z1_r: 0.0,
            z2_r: 0.0,
        }
    }

    fn set_peaking(&mut self, freq_hz: f32, sample_rate: f32, gain_db: f32, q: f32) {
        if gain_db.abs() < 0.05 || freq_hz >= sample_rate * 0.48 {
            self.b0 = 1.0;
            self.b1 = 0.0;
            self.b2 = 0.0;
            self.a1 = 0.0;
            self.a2 = 0.0;
            return;
        }
        let a = 10.0_f32.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * freq_hz / sample_rate;
        let cos_w0 = w0.cos();
        let alpha = w0.sin() / (2.0 * q);

        let b0 = 1.0 + alpha * a;
        let b1 = -2.0 * cos_w0;
        let b2 = 1.0 - alpha * a;
        let a0 = 1.0 + alpha / a;
        let a1 = -2.0 * cos_w0;
        let a2 = 1.0 - alpha / a;

        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = a1 / a0;
        self.a2 = a2 / a0;
    }

    fn set_low_shelf(&mut self, freq_hz: f32, sample_rate: f32, gain_db: f32) {
        if gain_db.abs() < 0.05 || freq_hz >= sample_rate * 0.45 {
            self.b0 = 1.0;
            self.b1 = 0.0;
            self.b2 = 0.0;
            self.a1 = 0.0;
            self.a2 = 0.0;
            return;
        }
        let a = 10.0_f32.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * freq_hz / sample_rate;
        let cos_w0 = w0.cos();
        let alpha = w0.sin() / 2.0 * ((a + 1.0 / a) * (1.0 / 0.7 - 1.0) + 2.0).max(0.01).sqrt();
        let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;

        let b0 = a * ((a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha);
        let b1 = 2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w0);
        let b2 = a * ((a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha);
        let a0 = (a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha;
        let a1 = -2.0 * ((a - 1.0) + (a + 1.0) * cos_w0);
        let a2 = (a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha;

        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = a1 / a0;
        self.a2 = a2 / a0;
    }

    fn set_high_shelf(&mut self, freq_hz: f32, sample_rate: f32, gain_db: f32) {
        if gain_db.abs() < 0.05 || freq_hz >= sample_rate * 0.45 {
            self.b0 = 1.0;
            self.b1 = 0.0;
            self.b2 = 0.0;
            self.a1 = 0.0;
            self.a2 = 0.0;
            return;
        }
        let a = 10.0_f32.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * freq_hz / sample_rate;
        let cos_w0 = w0.cos();
        let alpha = w0.sin() / 2.0 * ((a + 1.0 / a) * (1.0 / 0.7 - 1.0) + 2.0).max(0.01).sqrt();
        let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;

        let b0 = a * ((a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha);
        let b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0);
        let b2 = a * ((a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha);
        let a0 = (a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha;
        let a1 = 2.0 * ((a - 1.0) - (a + 1.0) * cos_w0);
        let a2 = (a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha;

        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = a1 / a0;
        self.a2 = a2 / a0;
    }

    #[inline]
    fn process_stereo(&mut self, l: f32, r: f32) -> (f32, f32) {
        let out_l = self.b0 * l + self.z1_l;
        self.z1_l = self.b1 * l - self.a1 * out_l + self.z2_l;
        self.z2_l = self.b2 * l - self.a2 * out_l;

        let out_r = self.b0 * r + self.z1_r;
        self.z1_r = self.b1 * r - self.a1 * out_r + self.z2_r;
        self.z2_r = self.b2 * r - self.a2 * out_r;

        (out_l, out_r)
    }

    fn reset_state(&mut self) {
        self.z1_l = 0.0;
        self.z2_l = 0.0;
        self.z1_r = 0.0;
        self.z2_r = 0.0;
    }
}

/// Real-time stereo DSP processor applied directly to PCM frames before audio output.
#[derive(Debug, Clone)]
pub struct DspProcessor {
    sample_rate: f32,
    settings: DspSettings,
    bands: [StereoBiquad; 10],
    bass_shelf: StereoBiquad,
    treble_shelf: StereoBiquad,
}

impl DspProcessor {
    pub fn new(sample_rate: u32, settings: DspSettings) -> Self {
        let mut proc = Self {
            sample_rate: sample_rate.max(8000) as f32,
            settings,
            bands: std::array::from_fn(|_| StereoBiquad::bypass()),
            bass_shelf: StereoBiquad::bypass(),
            treble_shelf: StereoBiquad::bypass(),
        };
        proc.recompute_filters();
        proc
    }

    pub fn update_settings(&mut self, settings: DspSettings) {
        self.settings = settings;
        self.recompute_filters();
    }

    pub fn set_sample_rate(&mut self, sample_rate: u32) {
        let sr = sample_rate.max(8000) as f32;
        if (sr - self.sample_rate).abs() > 1.0 {
            self.sample_rate = sr;
            self.recompute_filters();
        }
    }

    pub fn reset_states(&mut self) {
        for b in &mut self.bands {
            b.reset_state();
        }
        self.bass_shelf.reset_state();
        self.treble_shelf.reset_state();
    }

    fn recompute_filters(&mut self) {
        for (i, freq) in EQ_BAND_FREQUENCIES.iter().enumerate() {
            let db = self.settings.bands_db[i].clamp(-12.0, 12.0);
            self.bands[i].set_peaking(*freq, self.sample_rate, db, 1.41);
        }
        self.bass_shelf.set_low_shelf(110.0, self.sample_rate, self.settings.bass_boost_db.clamp(-12.0, 12.0));
        self.treble_shelf.set_high_shelf(6000.0, self.sample_rate, self.settings.treble_boost_db.clamp(-12.0, 12.0));
    }

    /// Processes interleaved stereo f32 frames in-place.
    pub fn process_interleaved(&mut self, samples: &mut [f32], volume: f32, muted: bool, fade_gain: f32) {
        if muted || volume <= 0.0001 || fade_gain <= 0.0001 {
            samples.fill(0.0);
            return;
        }

        let preamp_gain = if self.settings.eq_enabled {
            10.0_f32.powf(self.settings.preamp_db.clamp(-12.0, 12.0) / 20.0)
        } else {
            1.0
        };

        let rg_gain = if self.settings.normalization_enabled {
            10.0_f32.powf(self.settings.replaygain_db.clamp(-18.0, 12.0) / 20.0)
        } else {
            1.0
        };

        let balance = self.settings.balance.clamp(-1.0, 1.0);
        let gain_l = if balance > 0.0 { 1.0 - balance } else { 1.0 };
        let gain_r = if balance < 0.0 { 1.0 + balance } else { 1.0 };
        let master = volume.clamp(0.0, 1.0) * fade_gain.clamp(0.0, 1.0) * preamp_gain * rg_gain;

        for frame in samples.chunks_exact_mut(2) {
            let mut l = frame[0];
            let mut r = frame[1];

            if self.settings.eq_enabled {
                for band in &mut self.bands {
                    (l, r) = band.process_stereo(l, r);
                }
                (l, r) = self.bass_shelf.process_stereo(l, r);
                (l, r) = self.treble_shelf.process_stereo(l, r);
            }

            if self.settings.mono_downmix {
                let mono = 0.5 * (l + r);
                l = mono;
                r = mono;
            }

            l = (l * master * gain_l).tanh();
            r = (r * master * gain_r).tanh();

            frame[0] = l;
            frame[1] = r;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rms(buf: &[f32]) -> f32 {
        let sum: f32 = buf.iter().map(|x| x * x).sum();
        (sum / buf.len().max(1) as f32).sqrt()
    }

    #[test]
    fn eq_boost_increases_target_frequency_energy() {
        let sr = 44_100;
        let mut flat_buf = vec![0.0_f32; sr * 2];
        for i in 0..sr {
            let s = 0.1 * (2.0 * PI * 1000.0 * (i as f32) / (sr as f32)).sin();
            flat_buf[i * 2] = s;
            flat_buf[i * 2 + 1] = s;
        }
        let mut boosted_buf = flat_buf.clone();

        let mut flat_dsp = DspProcessor::new(sr as u32, DspSettings { eq_enabled: true, ..Default::default() });
        flat_dsp.process_interleaved(&mut flat_buf, 1.0, false, 1.0);

        let mut boost_settings = DspSettings { eq_enabled: true, ..Default::default() };
        boost_settings.bands_db[5] = 12.0; // 1 kHz band
        let mut boost_dsp = DspProcessor::new(sr as u32, boost_settings);
        boost_dsp.process_interleaved(&mut boosted_buf, 1.0, false, 1.0);

        assert!(rms(&boosted_buf) > rms(&flat_buf) * 2.5);
    }

    #[test]
    fn mono_and_balance_transform_stereo_channels_accurately() {
        let mut mono_dsp = DspProcessor::new(
            48_000,
            DspSettings {
                mono_downmix: true,
                normalization_enabled: false,
                ..Default::default()
            },
        );
        let mut buf = [0.6_f32, 0.0_f32];
        mono_dsp.process_interleaved(&mut buf, 1.0, false, 1.0);
        assert!((buf[0] - buf[1]).abs() < 1e-5);
        assert!(buf[0] > 0.25);

        let mut right_only = DspProcessor::new(
            48_000,
            DspSettings {
                balance: 1.0,
                normalization_enabled: false,
                ..Default::default()
            },
        );
        let mut stereo = [0.5_f32, 0.5_f32];
        right_only.process_interleaved(&mut stereo, 1.0, false, 1.0);
        assert!(stereo[0].abs() < 1e-5);
        assert!(stereo[1] > 0.4);
    }

    #[test]
    fn mute_zeroes_output() {
        let mut dsp = DspProcessor::new(48_000, DspSettings::default());
        let mut buf = [0.5_f32, -0.5, 0.3, -0.3];
        dsp.process_interleaved(&mut buf, 0.9, true, 1.0);
        assert!(buf.iter().all(|&s| s == 0.0));
    }

    #[test]
    fn provides_all_14_equalizer_presets() {
        let presets = builtin_eq_presets();
        assert_eq!(presets.len(), 14);
        assert!(presets.iter().any(|p| p.name == "Flat"));
        assert!(presets.iter().any(|p| p.name == "Electronic"));
        assert!(presets.iter().any(|p| p.name == "Custom"));
    }
}
