use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BeatGrid {
    pub beats: Vec<f64>,
    pub downbeats: Vec<f64>,
}

impl BeatGrid {
    pub fn validate(&self, duration: f64) -> Result<(), String> {
        if self.beats.len() < 2 || self.beats.len() > 20000 {
            return Err("拍点数量无效".into());
        }
        for points in [&self.beats, &self.downbeats] {
            if points
                .iter()
                .any(|t| !t.is_finite() || *t < 0.0 || *t > duration)
                || points.windows(2).any(|w| w[1] <= w[0])
            {
                return Err("拍点必须按时间递增并处于伴奏范围内".into());
            }
        }
        if self.beats.windows(2).any(|w| w[1] - w[0] < 0.04)
            || self
                .downbeats
                .iter()
                .any(|t| self.beats.binary_search_by(|v| v.total_cmp(t)).is_err())
        {
            return Err("小节第一拍必须对应一个有效拍点".into());
        }
        Ok(())
    }
    pub fn index_at(&self, seconds: f64) -> usize {
        self.beats
            .partition_point(|v| *v <= seconds)
            .saturating_sub(1)
    }
    pub fn beat_at(&self, seconds: f64) -> f64 {
        let i = self.index_at(seconds).min(self.beats.len() - 2);
        i as f64 + (seconds - self.beats[i]) / (self.beats[i + 1] - self.beats[i])
    }
    pub fn time_at(&self, beat: f64) -> f64 {
        let i = (beat.floor().max(0.0) as usize).min(self.beats.len() - 2);
        self.beats[i] + (beat - i as f64) * (self.beats[i + 1] - self.beats[i])
    }
    pub fn bar_number(&self, seconds: f64) -> usize {
        self.downbeats.partition_point(|v| *v <= seconds)
    }
    pub fn beat_in_bar(&self, seconds: f64) -> Option<usize> {
        let bar = self.bar_number(seconds);
        if bar == 0 {
            return None;
        }
        let start = self
            .beats
            .binary_search_by(|v| v.total_cmp(&self.downbeats[bar - 1]))
            .ok()?;
        let value = self.index_at(seconds).saturating_sub(start);
        (value < 4).then_some(value)
    }
    pub fn is_downbeat(&self, index: usize) -> bool {
        self.downbeats
            .binary_search_by(|v| v.total_cmp(&self.beats[index]))
            .is_ok()
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Detection {
    pub engine: String,
    pub bpm: f64,
    pub offset: f64,
    pub grid: Option<BeatGrid>,
    pub elapsed_seconds: f64,
    pub cached: bool,
}

impl Detection {
    pub fn validate(&self, duration: f64) -> Result<(), String> {
        if !["fast", "small", "full"].contains(&self.engine.as_str())
            || !self.bpm.is_finite()
            || !(30.0..=300.0).contains(&self.bpm)
            || !self.offset.is_finite()
            || self.offset < 0.0
            || self.offset > duration
            || !self.elapsed_seconds.is_finite()
            || self.elapsed_seconds < 0.0
        {
            return Err("分析结果无效".into());
        }
        if let Some(grid) = &self.grid {
            grid.validate(duration)?;
        }
        Ok(())
    }
}
pub fn default_engine() -> String {
    "fast".into()
}
