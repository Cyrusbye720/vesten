use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, Stream, StreamConfig};
use std::io::Cursor;
use std::sync::{Arc, Mutex};

pub struct VoiceRecorder {
    stream: Option<Stream>,
    samples: Arc<Mutex<Vec<i16>>>,
    sample_rate: u32,
    channels: u16,
}

impl Default for VoiceRecorder {
    fn default() -> Self {
        Self {
            stream: None,
            samples: Arc::new(Mutex::new(Vec::new())),
            sample_rate: 16_000,
            channels: 1,
        }
    }
}

impl VoiceRecorder {
    pub fn is_recording(&self) -> bool {
        self.stream.is_some()
    }

    pub fn start(&mut self) -> Result<(), String> {
        self.cancel();
        let host = cpal::default_host();
        let device = host
            .default_input_device()
            .ok_or_else(|| "No microphone was found on this device.".to_string())?;
        let supported = device
            .default_input_config()
            .map_err(|_| "Could not access microphone settings.".to_string())?;
        let sample_rate = supported.sample_rate().0;
        let channels = supported.channels();
        let config: StreamConfig = supported.clone().into();
        let buf = Arc::new(Mutex::new(Vec::<i16>::with_capacity(
            (sample_rate as usize) * 15,
        )));
        let buf_cb = buf.clone();
        let err_fn = |_| {};
        let stream = match supported.sample_format() {
            SampleFormat::I16 => device.build_input_stream(
                &config,
                move |data: &[i16], _| {
                    if let Ok(mut guard) = buf_cb.lock() {
                        if channels <= 1 {
                            guard.extend_from_slice(data);
                        } else {
                            for chunk in data.chunks(channels as usize) {
                                let sum: i32 = chunk.iter().map(|s| *s as i32).sum();
                                guard.push((sum / chunk.len() as i32) as i16);
                            }
                        }
                    }
                },
                err_fn,
                None,
            ),
            SampleFormat::U16 => device.build_input_stream(
                &config,
                move |data: &[u16], _| {
                    if let Ok(mut guard) = buf_cb.lock() {
                        for chunk in data.chunks(channels.max(1) as usize) {
                            let sum: i32 = chunk
                                .iter()
                                .map(|s| (*s as i32) - (i16::MAX as i32))
                                .sum();
                            guard.push((sum / chunk.len() as i32).clamp(i16::MIN as i32, i16::MAX as i32) as i16);
                        }
                    }
                },
                err_fn,
                None,
            ),
            SampleFormat::F32 => device.build_input_stream(
                &config,
                move |data: &[f32], _| {
                    if let Ok(mut guard) = buf_cb.lock() {
                        for chunk in data.chunks(channels.max(1) as usize) {
                            let avg: f32 = chunk.iter().copied().sum::<f32>() / (chunk.len() as f32);
                            let sample = (avg.clamp(-1.0, 1.0) * (i16::MAX as f32)) as i16;
                            guard.push(sample);
                        }
                    }
                },
                err_fn,
                None,
            ),
            _ => return Err("Unsupported microphone audio format.".to_string()),
        }
        .map_err(|_| "Could not open microphone for recording.".to_string())?;
        stream
            .play()
            .map_err(|_| "Could not start microphone recording.".to_string())?;
        self.stream = Some(stream);
        self.samples = buf;
        self.sample_rate = sample_rate;
        self.channels = 1;
        Ok(())
    }

    pub fn stop(&mut self) -> Result<Vec<u8>, String> {
        let stream = self.stream.take();
        drop(stream);
        let raw_samples = self
            .samples
            .lock()
            .map(|mut g| std::mem::take(&mut *g))
            .unwrap_or_default();
        if raw_samples.len() < (self.sample_rate as usize / 2) {
            return Err("Voice note was too short.".to_string());
        }
        let target_rate = self.sample_rate.min(16_000).max(8_000);
        let step = (self.sample_rate as f32 / target_rate as f32).max(1.0);
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: target_rate,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut out = Cursor::new(Vec::<u8>::new());
        {
            let mut writer = hound::WavWriter::new(&mut out, spec)
                .map_err(|_| "Could not encode voice note.".to_string())?;
            let mut pos = 0.0f32;
            while (pos as usize) < raw_samples.len() {
                writer
                    .write_sample(raw_samples[pos as usize])
                    .map_err(|_| "Could not encode voice note.".to_string())?;
                pos += step;
            }
            writer
                .finalize()
                .map_err(|_| "Could not finish voice note.".to_string())?;
        }
        Ok(out.into_inner())
    }

    pub fn cancel(&mut self) {
        self.stream = None;
        if let Ok(mut g) = self.samples.lock() {
            g.clear();
        }
    }
}
