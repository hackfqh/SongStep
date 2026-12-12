use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioAsset {
    pub source: String,
    pub offset: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct WordTiming {
    pub text: String,
    pub start: f64,
    pub end: f64,
    pub score: f64,
    #[serde(default)]
    pub confirmed: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Alignment {
    pub engine: String,
    pub status: String,
    pub reason: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LyricLine {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub words: Option<Vec<WordTiming>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alignment: Option<Alignment>,
    pub start: f64,
    pub end: f64,
    pub text: String,
    #[serde(default)]
    pub confirmed: bool,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Song {
    pub title: String,
    pub artist: String,
    pub original: Option<AudioAsset>,
    pub vocal: Option<AudioAsset>,
    pub lines: Vec<LyricLine>,
    pub draft: String,
    pub lyrics_source: String,
}
impl Song {
    pub fn validate(&self, duration: f64) -> Result<(), String> {
        if self.lines.iter().map(|l| l.text.len()).sum::<usize>() + self.draft.len() > 500_000 {
            return Err("歌词内容过大".into());
        }
        if self.title.chars().count() > 300
            || self.artist.chars().count() > 300
            || self.draft.len() > 200_000
            || self.lyrics_source.len() > 2000
            || self.lines.len() > 2000
        {
            return Err("歌词或歌曲信息过长".into());
        }
        for a in [&self.original, &self.vocal].into_iter().flatten() {
            if a.source.trim().is_empty() || !a.offset.is_finite() || a.offset.abs() > 5.0 {
                return Err("音轨路径或偏移无效（允许 ±5 秒）".into());
            }
        }
        if self
            .lines
            .iter()
            .filter_map(|l| l.words.as_ref())
            .map(Vec::len)
            .sum::<usize>()
            > 30_000
        {
            return Err("字词时间数据过多".into());
        }
        let mut previous = -1.0;
        for line in &self.lines {
            if !line.start.is_finite()
                || !line.end.is_finite()
                || line.start < 0.0
                || line.end > duration + 0.001
                || line.end <= line.start
                || line.start <= previous
                || line.text.trim().is_empty()
                || line.text.chars().count() > 2000
            {
                return Err("歌词时间范围或文字无效，请检查句首、句尾及顺序".into());
            }
            line.validate_words()?;
            previous = line.start;
        }
        if self
            .lines
            .windows(2)
            .any(|w| w[0].end > w[1].start + 0.000001)
        {
            return Err("歌词句子时间重叠，请缩短句尾".into());
        }
        Ok(())
    }
}
pub struct ParsedLyrics {
    pub lines: Vec<LyricLine>,
    pub draft: String,
}

pub fn parse_lyrics(text: &str, duration: f64) -> Result<ParsedLyrics, String> {
    if text.len() > 200_000 {
        return Err("歌词文件过大".into());
    }
    let text = text.trim_start_matches('\u{feff}');
    let mut offset = 0.0;
    for raw in text.lines() {
        let raw = raw.trim();
        if let Some(value) = raw
            .strip_prefix("[offset:")
            .and_then(|s| s.strip_suffix(']'))
        {
            offset = value
                .trim()
                .parse::<f64>()
                .map_err(|_| "LRC offset 格式无效")?
                / 1000.0;
            if !offset.is_finite() {
                return Err("LRC offset 无效".into());
            }
        }
    }
    let mut events: Vec<(f64, String)> = vec![];
    let mut draft = vec![];
    for raw in text.lines() {
        let mut rest = raw.trim();
        let mut stamps = vec![];
        while let Some(after) = rest.strip_prefix('[') {
            let Some((tag, tail)) = after.split_once(']') else {
                break;
            };
            if let Some((m, s)) = tag.split_once(':') {
                if let (Ok(m), Ok(s)) = (m.parse::<u32>(), s.parse::<f64>()) {
                    if !s.is_finite() || !(0.0..60.0).contains(&s) {
                        return Err("LRC 秒数无效".into());
                    }
                    stamps.push(m as f64 * 60.0 + s + offset);
                }
            }
            rest = tail.trim_start();
        }
        if stamps.is_empty() {
            if !rest.is_empty() {
                draft.push(rest.to_owned());
            }
        } else {
            for t in stamps {
                if t < 0.0 || t > duration + 0.05 || (!rest.is_empty() && t >= duration) {
                    return Err(format!("歌词时间 {t:.2} 秒超出音频范围，请检查版本或偏移"));
                }
                events.push((t.min(duration), rest.to_owned()));
            }
        }
    }
    events.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut merged: Vec<(f64, String)> = vec![];
    for (t, text) in events {
        if let Some(last) = merged.last_mut().filter(|l| (l.0 - t).abs() < 0.00001) {
            if !text.is_empty() && text != last.1 {
                if !last.1.is_empty() {
                    last.1.push_str(" / ");
                }
                last.1.push_str(&text);
            }
        } else {
            merged.push((t, text));
        }
    }
    let lines = merged
        .iter()
        .enumerate()
        .filter(|(_, l)| !l.1.is_empty())
        .map(|(i, (t, text))| LyricLine {
            start: *t,
            end: merged
                .get(i + 1)
                .map(|l| l.0)
                .unwrap_or((t + 8.0).min(duration)),
            text: text.clone(),
            confirmed: false,
            words: None,
            alignment: None,
        })
        .collect();
    let result = ParsedLyrics {
        lines,
        draft: draft.join("\n"),
    };
    let song = Song {
        lines: result.lines.clone(),
        draft: result.draft.clone(),
        ..Song::default()
    };
    song.validate(duration)?;
    if result.lines.is_empty() && result.draft.is_empty() {
        return Err("文件里没有歌词".into());
    }
    Ok(result)
}

pub struct Candidate {
    pub title: String,
    pub artist: String,
    pub backing: PathBuf,
    pub original: Option<PathBuf>,
    pub vocal: Option<PathBuf>,
    pub lyrics: Option<PathBuf>,
    pub warnings: Vec<String>,
}
fn normalized(value: &str) -> String {
    value
        .chars()
        .flat_map(char::to_lowercase)
        .filter(|c| c.is_alphanumeric())
        .collect()
}
fn title_of(path: &Path) -> String {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    let stem = stem
        .strip_suffix("_带和声伴奏")
        .or_else(|| stem.strip_suffix("_去和声人声"))
        .unwrap_or(stem);
    stem.rsplit_once(" - ")
        .map(|(_, title)| title)
        .unwrap_or(stem)
        .to_owned()
}
fn unique(paths: Vec<PathBuf>, label: &str, warnings: &mut Vec<String>) -> Option<PathBuf> {
    if paths.len() > 1 {
        warnings.push(format!("找到多个{label}，请手动选择"));
        None
    } else {
        paths.into_iter().next()
    }
}
pub fn discover(path: &Path) -> Result<Candidate, String> {
    let title = title_of(path);
    let target = normalized(&title);
    let parent = path.parent().unwrap_or(Path::new("."));
    let root = if path
        .file_stem()
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.ends_with("_带和声伴奏") || s.ends_with("_去和声人声"))
    {
        parent.parent().unwrap_or(parent)
    } else {
        parent
    };
    let mut files = vec![];
    for entry in std::fs::read_dir(root)
        .map_err(|e| e.to_string())?
        .take(500)
    {
        let p = entry.map_err(|e| e.to_string())?.path();
        if p.is_file() {
            files.push(p);
        } else if p.is_dir() && !p.is_symlink() {
            if let Ok(entries) = std::fs::read_dir(&p) {
                files.extend(
                    entries
                        .take(500)
                        .filter_map(Result::ok)
                        .map(|e| e.path())
                        .filter(|p| p.is_file()),
                );
            }
        }
    }
    let same: Vec<_> = files
        .into_iter()
        .filter(|p| normalized(&title_of(p)) == target)
        .collect();
    let mut warnings = vec![];
    let audio = |p: &&PathBuf| {
        p.extension()
            .and_then(|s| s.to_str())
            .is_some_and(|s| ["wav","mp3","flac","ncm"].iter().any(|ext|s.eq_ignore_ascii_case(ext)))
    };
    let suffix = |p: &PathBuf, s: &str| {
        p.file_stem()
            .and_then(|s| s.to_str())
            .is_some_and(|stem| stem.ends_with(s))
    };
    let backing = unique(
        same.iter()
            .filter(audio)
            .filter(|p| suffix(p, "_带和声伴奏"))
            .cloned()
            .collect(),
        "伴奏",
        &mut warnings,
    )
    .unwrap_or(path.to_owned());
    let original = unique(
        same.iter()
            .filter(audio)
            .filter(|p| !suffix(p, "_带和声伴奏") && !suffix(p, "_去和声人声"))
            .cloned()
            .collect(),
        "原唱",
        &mut warnings,
    );
    let vocal = unique(
        same.iter()
            .filter(audio)
            .filter(|p| suffix(p, "_去和声人声"))
            .cloned()
            .collect(),
        "人声",
        &mut warnings,
    );
    let lyrics = unique(
        same.iter()
            .filter(|p| {
                p.extension()
                    .and_then(|s| s.to_str())
                    .is_some_and(|s| s.eq_ignore_ascii_case("lrc"))
            })
            .cloned()
            .collect(),
        "歌词",
        &mut warnings,
    );
    let original = original.filter(|p| p != &backing);
    let artist = original
        .as_ref()
        .and_then(|p| {
            p.file_stem()?
                .to_str()?
                .split_once(" - ")
                .map(|v| v.0.to_owned())
        })
        .unwrap_or_default();
    Ok(Candidate {
        title,
        artist,
        backing,
        original,
        vocal,
        lyrics,
        warnings,
    })
}

impl LyricLine {
    pub fn clear_words(&mut self) {
        self.words = None;
        self.alignment = None;
    }
    pub fn validate_words(&self) -> Result<(), String> {
        if let Some(a) = &self.alignment {
            if !["chinese", "multilingual"].contains(&a.engine.as_str())
                || !["ready", "fallback"].contains(&a.status.as_str())
                || a.reason.len() > 2000
            {
                return Err("字词对齐状态无效".into());
            }
        }
        if let Some(words) = &self.words {
            if words.is_empty()
                || words.len() > 2000
                || self.alignment.as_ref().is_none_or(|a| a.status != "ready")
            {
                return Err("字词对齐数据无效".into());
            }
            if words.iter().map(|w| w.text.as_str()).collect::<String>() != self.text {
                return Err("字词与歌词不一致".into());
            }
            let mut end = self.start;
            for w in words {
                if !w.start.is_finite()
                    || !w.end.is_finite()
                    || !w.score.is_finite()
                    || !(0.0..=1.0).contains(&w.score)
                    || w.start < end - 0.000001
                    || w.end <= w.start
                    || w.end > self.end + 0.000001
                    || w.text.trim().is_empty()
                {
                    return Err("字词时间或分数无效".into());
                }
                end = w.end;
            }
        } else if self.alignment.as_ref().is_some_and(|a| a.status == "ready") {
            return Err("字词数据缺失".into());
        }
        Ok(())
    }
}
/// Unchanged timings may be hand-edited. Changed parent text/bounds invalidate
/// inference, except an explicitly applied uniform shift of the whole line.
pub fn reconcile_alignment(old: Option<&Song>, new: Option<&mut Song>) {
    let (Some(old), Some(new)) = (old, new) else {
        return;
    };
    if old.original != new.original || old.vocal != new.vocal {
        for l in &mut new.lines {
            l.clear_words();
        }
        return;
    }
    for (i, l) in new.lines.iter_mut().enumerate() {
        let Some(prior) = old.lines.get(i) else {
            l.clear_words();
            continue;
        };
        if l.text != prior.text {
            l.clear_words();
            continue;
        }
        let delta = l.start - prior.start;
        if delta.abs() < 0.000001 && (l.end - prior.end).abs() < 0.000001 {
            continue;
        }
        let shifted = (l.end - prior.end - delta).abs() < 0.000001
            && match (&prior.words, &l.words) {
                (Some(a), Some(b)) => {
                    a.len() == b.len()
                        && a.iter().zip(b).all(|(a, b)| {
                            a.text == b.text
                                && (b.start - a.start - delta).abs() < 0.000001
                                && (b.end - a.end - delta).abs() < 0.000001
                                && !b.confirmed
                        })
                }
                _ => false,
            };
        if !shifted {
            l.clear_words();
        }
    }
}
