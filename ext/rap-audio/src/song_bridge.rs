//! Staged reference loading: no live transport mutation before all validation succeeds.
use crate::{
    analysis, decode,
    project::Project,
    song::{self, AudioAsset},
    transport::AudioTrack,
};
use serde_json::{Value, json};
use std::{collections::HashMap, path::Path};

pub struct References {
    pub tracks: HashMap<String, AudioTrack>,
    pub waves: Value,
    pub warnings: Vec<String>,
}
pub fn prepare(project: &Project, base_samples: usize, strict: bool) -> Result<References, String> {
    let mut result = References {
        tracks: HashMap::new(),
        waves: json!({}),
        warnings: vec![],
    };
    let mut total = base_samples;
    if let Some(song) = &project.song {
        for (kind, asset) in [("original", &song.original), ("vocal", &song.vocal)] {
            let Some(asset) = asset else { continue };
            let load = || -> Result<_, String> {
                let audio = decode::decode_limited(
                    Path::new(&asset.source),
                    120_000_000usize.saturating_sub(total),
                )?;
                let duration = audio.mono.len() as f64 / audio.sample_rate as f64;
                if (duration - project.duration).abs() > 0.25 {
                    return Err(
                        "音轨时长与伴奏相差超过 0.25 秒，请选择同版本、保留完整时长的文件".into(),
                    );
                }
                if total + audio.samples.len() > 120_000_000 {
                    return Err("多轨音频解码后合计超过 480 MB，请使用更短的素材".into());
                }
                let wave = analysis::analyze(&audio.mono, audio.sample_rate).waveform;
                Ok((
                    AudioTrack {
                        samples: audio.samples,
                        channels: audio.channels,
                        sample_rate: audio.sample_rate,
                    },
                    wave,
                ))
            };
            match load() {
                Ok((track, wave)) => {
                    total += track.samples.len();
                    result.tracks.insert(kind.into(), track);
                    result.waves[kind] = json!(wave);
                }
                Err(e) if !strict => result.warnings.push(format!(
                    "{}无法载入，仍可使用伴奏：{e}",
                    if kind == "original" {
                        "原唱"
                    } else {
                        "人声"
                    }
                )),
                Err(e) => return Err(e),
            }
        }
    }
    Ok(result)
}
pub fn read_lyrics(path: &Path, duration: f64) -> Result<song::ParsedLyrics, String> {
    if std::fs::metadata(path).map_err(|e| e.to_string())?.len() > 200_000 {
        return Err("歌词文件过大".into());
    }
    let text = std::fs::read_to_string(path).map_err(|_| "歌词需为 UTF-8 编码的 LRC/TXT 文件")?;
    song::parse_lyrics(&text, duration)
}
pub fn asset(path: &Path) -> Result<AudioAsset, String> {
    let converted;
    let path=if crate::ncm::is_ncm(path){converted=crate::ncm::convert(path)?;&converted}else{path};
    let path = std::fs::canonicalize(path).map_err(|e| e.to_string())?;
    Ok(AudioAsset {
        source: path.to_string_lossy().into(),
        offset: 0.0,
    })
}
