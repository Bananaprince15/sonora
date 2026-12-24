use std::fs::File;
use std::path::Path;

use serde::{Deserialize, Serialize};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{Decoder, DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::Time;

use crate::utils::{SonoraError, SonoraResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioProbeInfo {
    pub duration_ms: u64,
    pub sample_rate: u32,
    pub channels: u16,
    pub bit_depth: Option<u16>,
    pub codec: String,
    pub bitrate_kbps: Option<u32>,
}

/// Decodes MP3, FLAC, WAV, OGG/Vorbis, AAC, M4A, ALAC, and AIFF files via Symphonia
/// into interleaved stereo f32 PCM buffers with accurate millisecond seeking.
pub struct SymphoniaDecoder {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn Decoder>,
    track_id: u32,
    pub info: AudioProbeInfo,
    decoded_frames: u64,
}

impl SymphoniaDecoder {
    pub fn open(path: &Path) -> SonoraResult<Self> {
        let file = File::open(path).map_err(|e| {
            SonoraError::Audio(format!("Unable to open audio file '{}': {e}", path.display()))
        })?;
        let file_len = file.metadata().map(|m| m.len()).unwrap_or(0);

        let mss = MediaSourceStream::new(Box::new(file), Default::default());
        let mut hint = Hint::new();
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            hint.with_extension(ext);
        }

        let probed = symphonia::default::get_probe()
            .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
            .map_err(|e| SonoraError::Audio(format!("Failed to probe audio format: {e}")))?;

        let format = probed.format;
        let track = format
            .default_track()
            .filter(|t| t.codec_params.codec != CODEC_TYPE_NULL)
            .or_else(|| {
                format
                    .tracks()
                    .iter()
                    .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
            })
            .ok_or_else(|| SonoraError::Audio("No decodable audio track found".into()))?;

        let track_id = track.id;
        let params = track.codec_params.clone();
        let sample_rate = params.sample_rate.unwrap_or(44_100);
        let channels = params
            .channels
            .map(|c| c.count() as u16)
            .unwrap_or(2)
            .max(1);
        let bit_depth = params.bits_per_sample.map(|b| b as u16);

        let duration_ms = match (params.n_frames, params.time_base) {
            (Some(frames), Some(tb)) => {
                let t = tb.calc_time(frames);
                t.seconds * 1000 + (t.frac * 1000.0) as u64
            }
            (Some(frames), None) => (frames * 1000) / u64::from(sample_rate.max(1)),
            _ => 0,
        };

        let bitrate_kbps = if duration_ms > 0 && file_len > 0 {
            Some(((file_len * 8) / duration_ms) as u32)
        } else {
            None
        };

        let codec = format!("{:?}", params.codec)
            .trim_start_matches("CODEC_TYPE_")
            .to_lowercase();

        let decoder = symphonia::default::get_codecs()
            .make(&params, &DecoderOptions::default())
            .map_err(|e| SonoraError::Audio(format!("Unsupported audio codec: {e}")))?;

        Ok(Self {
            format,
            decoder,
            track_id,
            info: AudioProbeInfo {
                duration_ms,
                sample_rate,
                channels,
                bit_depth,
                codec,
                bitrate_kbps,
            },
            decoded_frames: 0,
        })
    }

    pub fn position_ms(&self) -> u64 {
        (self.decoded_frames * 1000) / u64::from(self.info.sample_rate.max(1))
    }

    pub fn seek_ms(&mut self, position_ms: u64) -> SonoraResult<u64> {
        let clamped_ms = if self.info.duration_ms > 0 {
            position_ms.min(self.info.duration_ms)
        } else {
            position_ms
        };
        let seconds = clamped_ms / 1000;
        let frac = (clamped_ms % 1000) as f64 / 1000.0;

        let seeked = self
            .format
            .seek(
                SeekMode::Accurate,
                SeekTo::Time {
                    time: Time::new(seconds, frac),
                    track_id: Some(self.track_id),
                },
            )
            .map_err(|e| SonoraError::Audio(format!("Seek failed: {e}")))?;

        self.decoder.reset();
        self.decoded_frames = (clamped_ms * u64::from(self.info.sample_rate)) / 1000;
        let _ = seeked;
        Ok(self.position_ms())
    }

    /// Decodes the next packet and appends interleaved stereo f32 samples to `out`.
    /// Returns `Ok(false)` at end-of-stream.
    pub fn next_stereo_packet(&mut self, out: &mut Vec<f32>) -> SonoraResult<bool> {
        loop {
            let packet = match self.format.next_packet() {
                Ok(pkt) => pkt,
                Err(SymphoniaError::IoError(err))
                    if err.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    return Ok(false);
                }
                Err(SymphoniaError::ResetRequired) => {
                    self.decoder.reset();
                    continue;
                }
                Err(err) => return Err(SonoraError::Audio(format!("Read error: {err}"))),
            };

            if packet.track_id() != self.track_id {
                continue;
            }

            let audio_buf = match self.decoder.decode(&packet) {
                Ok(buf) => buf,
                Err(SymphoniaError::DecodeError(_)) => continue,
                Err(err) => return Err(SonoraError::Audio(format!("Decode error: {err}"))),
            };

            let spec = *audio_buf.spec();
            let ch = spec.channels.count().max(1);
            let frames = audio_buf.frames();
            self.decoded_frames += frames as u64;

            let mut sample_buf = SampleBuffer::<f32>::new(audio_buf.capacity() as u64, spec);
            sample_buf.copy_interleaved_ref(audio_buf);
            let raw = sample_buf.samples();

            out.reserve(frames * 2);
            if ch == 1 {
                for &s in raw {
                    out.push(s);
                    out.push(s);
                }
            } else {
                for frame in raw.chunks_exact(ch) {
                    out.push(frame[0]);
                    out.push(frame[1]);
                }
            }
            return Ok(true);
        }
    }
}

pub fn probe_audio_file(path: &Path) -> SonoraResult<AudioProbeInfo> {
    let dec = SymphoniaDecoder::open(path)?;
    Ok(dec.info)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::Write;

    /// Generates a real 16-bit stereo 44.1 kHz PCM WAV file for testing Symphonia decoding & seeking.
    pub fn write_test_wav(path: &Path, duration_secs: f32, freq_hz: f32) {
        let sample_rate: u32 = 44_100;
        let channels: u16 = 2;
        let bits_per_sample: u16 = 16;
        let num_frames = (sample_rate as f32 * duration_secs) as u32;
        let data_bytes = num_frames * u32::from(channels) * u32::from(bits_per_sample / 8);

        let mut f = File::create(path).unwrap();
        f.write_all(b"RIFF").unwrap();
        f.write_all(&(36 + data_bytes).to_le_bytes()).unwrap();
        f.write_all(b"WAVE").unwrap();
        f.write_all(b"fmt ").unwrap();
        f.write_all(&16u32.to_le_bytes()).unwrap();
        f.write_all(&1u16.to_le_bytes()).unwrap(); // PCM
        f.write_all(&channels.to_le_bytes()).unwrap();
        f.write_all(&sample_rate.to_le_bytes()).unwrap();
        let byte_rate = sample_rate * u32::from(channels) * u32::from(bits_per_sample / 8);
        f.write_all(&byte_rate.to_le_bytes()).unwrap();
        let block_align = channels * (bits_per_sample / 8);
        f.write_all(&block_align.to_le_bytes()).unwrap();
        f.write_all(&bits_per_sample.to_le_bytes()).unwrap();
        f.write_all(b"data").unwrap();
        f.write_all(&data_bytes.to_le_bytes()).unwrap();

        for i in 0..num_frames {
            let sample = (0.4 * (2.0 * std::f32::consts::PI * freq_hz * i as f32 / sample_rate as f32).sin() * 32767.0) as i16;
            f.write_all(&sample.to_le_bytes()).unwrap();
            f.write_all(&sample.to_le_bytes()).unwrap();
        }
    }

    #[test]
    fn probes_decodes_and_seeks_real_wav_file() {
        let dir = tempfile::tempdir().unwrap();
        let wav = dir.path().join("tone.wav");
        write_test_wav(&wav, 2.0, 440.0);

        let mut dec = SymphoniaDecoder::open(&wav).unwrap();
        assert_eq!(dec.info.sample_rate, 44_100);
        assert_eq!(dec.info.channels, 2);
        assert!((dec.info.duration_ms as i64 - 2000).abs() < 50);

        let mut pcm = Vec::new();
        assert!(dec.next_stereo_packet(&mut pcm).unwrap());
        assert!(!pcm.is_empty());

        let seek_pos = dec.seek_ms(1000).unwrap();
        assert!((seek_pos as i64 - 1000).abs() < 50);
    }
}
