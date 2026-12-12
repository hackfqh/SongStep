use crate::project::Project;
use std::collections::HashMap;

pub struct AudioTrack {
    pub samples: Vec<f32>,
    pub channels: usize,
    pub sample_rate: u32,
}
impl AudioTrack {
    pub fn sample(&self, seconds: f64, channel: usize) -> f32 {
        if seconds < 0.0 {
            return 0.0;
        }
        let frame = seconds * self.sample_rate as f64;
        let index = frame.floor() as usize;
        let frames = self.samples.len() / self.channels;
        if index >= frames {
            return 0.0;
        }
        let ch = channel.min(self.channels - 1);
        let a = self.samples[index * self.channels + ch];
        let b = self.samples[(index + 1).min(frames - 1) * self.channels + ch];
        a + (b - a) * (frame - index as f64) as f32
    }
}

pub struct Transport {
    pub loop_count_in_allowed: bool,
    pub tracks: HashMap<String, AudioTrack>,
    pub active_track: String,
    pub samples: Vec<f32>,
    pub channels: usize,
    pub sample_rate: u32,
    pub project: Project,
    pub playing: bool,
    pub cursor: f64,
    pub pre_remaining: f64,
    pub pre_total: f64,
    last_beat: i64,
    click_age: f64,
    click_frequency: f64,
}

impl Transport {
    pub fn new(samples: Vec<f32>, channels: usize, sample_rate: u32) -> Self {
        let duration = samples.len() as f64 / channels as f64 / sample_rate as f64;
        Self {
            loop_count_in_allowed: true,
            tracks: HashMap::new(),
            active_track: "backing".into(),
            samples,
            channels,
            sample_rate,
            project: Project::new(String::new(), duration, 90.0, 0.0),
            playing: false,
            cursor: 0.0,
            pre_remaining: 0.0,
            pre_total: 0.0,
            last_beat: i64::MIN,
            click_age: 1.0,
            click_frequency: 1600.0,
        }
    }
    pub fn set_track(&mut self, kind: &str) -> Result<(), String> {
        if kind == "mix" && !self.tracks.contains_key("vocal") {
            return Err("请先导入可用的提取人声音轨，再启用伴奏＋人声".into());
        }
        if kind != "backing" && kind != "mix" && !self.tracks.contains_key(kind) {
            return Err("该音轨尚未导入或文件缺失".into());
        }
        self.active_track = kind.into();
        self.project.mix.enabled = kind == "mix";
        Ok(())
    }
    /// Restore persisted mix mode, or recover safely when a reference disappeared.
    pub fn reconcile_mode(&mut self) {
        if self.project.mix.enabled && self.tracks.contains_key("vocal") {
            self.active_track = "mix".into();
        } else {
            self.project.mix.enabled = false;
            if self.active_track == "mix"
                || (self.active_track != "backing" && !self.tracks.contains_key(&self.active_track))
            {
                self.active_track = "backing".into();
            }
        }
    }
    fn reference_sample(&self, kind: &str, channel: usize) -> f32 {
        let offset = self
            .project
            .song
            .as_ref()
            .and_then(|s| {
                if kind == "original" {
                    s.original.as_ref()
                } else {
                    s.vocal.as_ref()
                }
            })
            .map(|a| a.offset)
            .unwrap_or(0.0);
        self.tracks
            .get(kind)
            .map(|t| t.sample(self.position() + offset, channel))
            .unwrap_or(0.0)
    }
    pub fn position(&self) -> f64 {
        self.cursor / self.sample_rate as f64
    }
    pub fn seek(&mut self, seconds: f64) {
        self.cursor = seconds.clamp(0.0, self.project.duration) * self.sample_rate as f64;
        self.pre_remaining = 0.0;
        self.last_beat = i64::MIN;
        self.click_age = 1.0;
    }
    pub fn play(&mut self, count: bool) {
        if self.project.loop_enabled
            && (self.position() < self.project.loop_start
                || self.position() >= self.project.loop_end)
        {
            self.seek(self.project.loop_start);
        } else if self.position() >= self.project.duration {
            self.seek(0.0);
        }
        self.playing = true;
        self.last_beat = i64::MIN;
        if count {
            self.start_count_in();
        }
    }
    pub fn pause(&mut self) {
        self.playing = false;
        self.pre_remaining = 0.0;
        self.click_age = 1.0;
    }
    fn start_count_in(&mut self) {
        self.pre_total = 240.0 / self.project.bpm;
        self.pre_remaining = self.pre_total;
        self.last_beat = i64::MIN;
    }
    fn trigger_click(&mut self, beat: i64) {
        self.click_age = 0.0;
        self.click_frequency = if beat.rem_euclid(4) == 0 {
            1800.0
        } else {
            1100.0
        };
    }
    pub fn render_frame(&mut self, output_rate: u32) -> [f32; 2] {
        if !self.playing {
            return [0.0, 0.0];
        }
        let dt = 1.0 / output_rate as f64;
        let mut output = [0.0_f32; 2];
        let period = 60.0 / self.project.bpm;
        if self.pre_remaining > dt * 0.1 {
            let beat = ((self.pre_total - self.pre_remaining + dt * 0.1) / period).floor() as i64;
            if beat != self.last_beat {
                self.trigger_click(beat);
                self.last_beat = beat;
            }
            self.pre_remaining = (self.pre_remaining - dt).max(0.0);
            if self.pre_remaining == 0.0 {
                self.last_beat = i64::MIN;
            }
        } else {
            if self.project.loop_enabled && self.position() >= self.project.loop_end - dt * 0.1 {
                self.cursor = self.project.loop_start * self.sample_rate as f64;
                self.last_beat = i64::MIN;
                if self.project.count_each_loop && self.loop_count_in_allowed {
                    self.start_count_in();
                    return self.render_frame(output_rate);
                }
            }
            if self.position() >= self.project.duration {
                self.playing = false;
                return output;
            }
            if let Some(grid) = &self.project.grid {
                let index = grid
                    .beats
                    .partition_point(|v| *v <= self.position() + dt * 0.1);
                let previous = index.checked_sub(1);
                let beat = previous.map(|i| i as i64).unwrap_or(-1);
                if self.project.metronome && beat != self.last_beat {
                    if let Some(i) = previous {
                        if (self.position() - grid.beats[i]).abs() < dt * 2.0 {
                            let accent = if grid.is_downbeat(i) { 0 } else { 1 };
                            self.trigger_click(accent);
                        }
                    }
                }
                self.last_beat = beat;
            } else {
                let beat_float = (self.position() - self.project.offset) / period;
                let beat = (beat_float + dt * 0.1 / period).floor() as i64;
                if self.project.metronome
                    && beat != self.last_beat
                    && beat_float >= -dt
                    && beat_float - (beat as f64) < dt / period * 2.0
                {
                    self.trigger_click(beat);
                }
                self.last_beat = beat;
            }
            let index = self.cursor.floor() as usize;
            let fraction = (self.cursor - index as f64) as f32;
            let frames = self.samples.len() / self.channels;
            for (channel, sample) in output.iter_mut().enumerate() {
                let ch = channel.min(self.channels - 1);
                let a = self
                    .samples
                    .get(index * self.channels + ch)
                    .copied()
                    .unwrap_or(0.0);
                let b = self
                    .samples
                    .get((index + 1).min(frames - 1) * self.channels + ch)
                    .copied()
                    .unwrap_or(a);
                let backing = a + (b - a) * fraction;
                *sample = match self.active_track.as_str() {
                    "mix" => {
                        let mix = &self.project.mix;
                        let backing_gain = if mix.backing_muted {
                            0.0
                        } else {
                            mix.backing_volume
                        };
                        let vocal_gain = if mix.vocal_muted {
                            0.0
                        } else {
                            mix.vocal_volume
                        };
                        (backing * backing_gain
                            + self.reference_sample("vocal", channel) * vocal_gain)
                            * self.project.volume
                    }
                    "backing" => backing * self.project.volume,
                    kind => self.reference_sample(kind, channel) * self.project.volume,
                };
            }
            self.cursor = (self.cursor + self.sample_rate as f64 / output_rate as f64)
                .min(self.project.duration * self.sample_rate as f64);
        }
        if self.click_age < 0.025 {
            let click = ((self.click_age * self.click_frequency * std::f64::consts::TAU).sin()
                * (-self.click_age * 180.0).exp()) as f32
                * self.project.click_volume;
            output[0] += click;
            output[1] += click;
            self.click_age += dt;
        }
        for sample in &mut output {
            *sample = sample.clamp(-1.0, 1.0);
        }
        output
    }
}
