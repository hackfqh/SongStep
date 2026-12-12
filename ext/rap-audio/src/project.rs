use crate::grid::{BeatGrid, Detection, default_engine};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Marker {
    pub time: f64,
    pub label: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct MixSettings {
    pub enabled: bool,
    pub backing_volume: f32,
    pub vocal_volume: f32,
    pub backing_muted: bool,
    pub vocal_muted: bool,
}
impl Default for MixSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            backing_volume: 0.8,
            vocal_volume: 0.25,
            backing_muted: false,
            vocal_muted: false,
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    #[serde(default = "default_source_kind")]
    pub source_kind: String,
    #[serde(default = "default_separation_engine")]
    pub separation_engine: String,
    #[serde(default)]
    pub separation: Option<serde_json::Value>,
    #[serde(default)]
    pub mix: MixSettings,
    #[serde(default)]
    pub song: Option<crate::song::Song>,
    pub version: u32,
    #[serde(default = "default_engine")]
    pub engine: String,
    #[serde(default)]
    pub grid: Option<BeatGrid>,
    #[serde(default)]
    pub detection: Option<Detection>,
    pub source: String,
    pub duration: f64,
    pub bpm: f64,
    pub offset: f64,
    pub loop_start: f64,
    pub loop_end: f64,
    pub loop_enabled: bool,
    pub metronome: bool,
    pub count_in: bool,
    pub count_each_loop: bool,
    pub volume: f32,
    pub click_volume: f32,
    pub markers: Vec<Marker>,
}

impl Project {
    pub fn new(source: String, duration: f64, bpm: f64, offset: f64) -> Self {
        Self {
            source_kind: default_source_kind(),
            separation_engine: default_separation_engine(),
            separation: None,
            mix: MixSettings::default(),
            version: 1,
            song: None,
            engine: default_engine(),
            grid: None,
            detection: None,
            source,
            duration,
            bpm,
            offset,
            loop_start: 0.0,
            loop_end: duration,
            loop_enabled: false,
            metronome: false,
            count_in: true,
            count_each_loop: false,
            volume: 0.8,
            click_volume: 0.35,
            markers: vec![],
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        if !["backing", "original"].contains(&self.source_kind.as_str())
            || !["melband", "bsroformer"].contains(&self.separation_engine.as_str()) {
            return Err("音频类型或分离模型无效".into());
        }
        if self.source_kind == "original" && self.mix.enabled {
            return Err("请先提取伴奏和人声再开启混音".into());
        }
        if let Some(song) = &self.song {
            song.validate(self.duration)?;
        }
        if self.version != 1 {
            return Err("练习项目版本不受支持".into());
        }
        if !["fast", "small", "full"].contains(&self.engine.as_str()) {
            return Err("未知分析方式".into());
        }
        if let Some(grid) = &self.grid {
            grid.validate(self.duration)?;
        }
        if let Some(detection) = &self.detection {
            detection.validate(self.duration)?;
        }
        if self.source.trim().is_empty() {
            return Err("项目缺少伴奏路径".into());
        }
        if !self.duration.is_finite() || self.duration <= 0.0 || self.duration > 1200.0 {
            return Err("伴奏时长应在 0–20 分钟之间".into());
        }
        if !self.bpm.is_finite() || !(30.0..=300.0).contains(&self.bpm) {
            return Err("BPM 应在 30–300 之间".into());
        }
        if !self.offset.is_finite() || !(0.0..=self.duration).contains(&self.offset) {
            return Err("第一拍位置超出伴奏范围".into());
        }
        if !self.loop_start.is_finite()
            || !self.loop_end.is_finite()
            || self.loop_start < 0.0
            || self.loop_end > self.duration + 0.001
            || self.loop_end - self.loop_start < 0.01
        {
            return Err("循环结束位置必须晚于起点且位于伴奏内".into());
        }
        if !self.mix.backing_volume.is_finite()
            || !self.mix.vocal_volume.is_finite()
            || !(0.0..=1.0).contains(&self.mix.backing_volume)
            || !(0.0..=1.0).contains(&self.mix.vocal_volume)
        {
            return Err("分轨音量应在0–100%之间".into());
        }
        if !self.volume.is_finite()
            || !self.click_volume.is_finite()
            || !(0.0..=1.0).contains(&self.volume)
            || !(0.0..=1.0).contains(&self.click_volume)
        {
            return Err("音量应在 0–100% 之间".into());
        }
        if self.markers.len() > 500
            || self.markers.iter().any(|m| {
                !m.time.is_finite()
                    || m.time < 0.0
                    || m.time > self.duration
                    || m.label.trim().is_empty()
                    || m.label.chars().count() > 80
            })
        {
            return Err("进词标记的位置或文字无效".into());
        }
        Ok(())
    }
}
fn default_source_kind() -> String { "backing".into() }
fn default_separation_engine() -> String { "melband".into() }
