//! Local, bounded alignment worker. The audio callback is never held during inference.
use crate::{
    project::Project,
    song::{Alignment, WordTiming},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    fs::File,
    path::PathBuf,
    process::Stdio,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

#[derive(Deserialize)]
pub struct AlignedLine {
    pub index: usize,
    pub words: Option<Vec<WordTiming>>,
    pub alignment: Alignment,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultData {
    pub results: Vec<AlignedLine>,
    pub cached: bool,
    pub elapsed_seconds: f64,
}

pub fn infer(
    project: &Project,
    engine: &str,
    index: Option<usize>,
    available: &[String],
) -> Result<ResultData, String> {
    if !["auto", "chinese", "multilingual"].contains(&engine) {
        return Err("未知字词对齐方式".into());
    }
    let song = project.song.as_ref().ok_or("请先导入带时间歌词")?;
    let asset = reference(project, available)?;
    if song.lines.is_empty() || index.is_some_and(|i| i >= song.lines.len()) {
        return Err("请选择已有时间的歌词".into());
    }
    let lines: Vec<Value> = song
        .lines
        .iter()
        .enumerate()
        .filter(|(i, _)| index.is_none_or(|j| j == *i))
        .map(|(i, l)| json!({"index":i,"start":l.start,"end":l.end,"text":l.text}))
        .collect();
    let (python, worker, weights, site, nltk) = runtime()?;
    let cache=crate::platform::cache_root()?.join("words-v2");
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    let token = format!(
        "{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    );
    let input = cache.join(format!("input-{token}.json"));
    let out = cache.join(format!("out-{token}.json"));
    let log = cache.join(format!("log-{token}.txt"));
    let operation = || -> Result<ResultData, String> {
        std::fs::write(&input,serde_json::to_vec(&json!({"source":asset.source,"offset":asset.offset,"duration":project.duration,"lines":lines,"engine":engine})).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
        let mut cmd = crate::platform::python_command(&python);
        cmd.arg(worker)
            .arg("--input")
            .arg(&input)
            .arg("--weights")
            .arg(weights)
            .arg("--cache")
            .arg(&cache)
            .env("PYTHONNOUSERSITE", "1")
            .env("PYTHONDONTWRITEBYTECODE", "1")
            .env("HF_HUB_OFFLINE", "1")
            .env("TRANSFORMERS_OFFLINE", "1")
            .env("HF_HOME", cache.join("hf"))
            .env("NLTK_DATA", nltk)
            .env("NUMBA_CACHE_DIR", cache.join("numba"))
            .env("OMP_NUM_THREADS", "4")
            .env("OPENBLAS_NUM_THREADS", "1")
            .stdin(Stdio::null())
            .stdout(File::create(&out).map_err(|e| e.to_string())?)
            .stderr(File::create(&log).map_err(|e| e.to_string())?);
        if let Some(site) = site {
            cmd.env("PYTHONPATH", site);
        } else {
            cmd.env_remove("PYTHONPATH");
        }
        let started = Instant::now();
        let mut child = cmd.spawn().map_err(|e| format!("无法启动本机对齐：{e}"))?;
        let status = loop {
            match child.try_wait() {
                Ok(Some(s)) => break s,
                Ok(None) => {}
                Err(e) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(e.to_string());
                }
            }
            if started.elapsed() > Duration::from_secs(600) {
                let _ = child.kill();
                let _ = child.wait();
                return Err("字词对齐超过10分钟，已停止；原歌词保留，可只对齐本句重试".into());
            }
            std::thread::sleep(Duration::from_millis(80));
        };
        if !status.success() {
            let message = std::fs::read_to_string(&log).unwrap_or_default();
            return Err(format!(
                "字词对齐失败，原数据已保留：{}",
                message
                    .chars()
                    .rev()
                    .take(1200)
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect::<String>()
            ));
        }
        if std::fs::metadata(&out).map_err(|e| e.to_string())?.len() > 8_000_000 {
            return Err("字词结果过大".into());
        }
        let result: ResultData =
            serde_json::from_slice(&std::fs::read(&out).map_err(|e| e.to_string())?)
                .map_err(|e| format!("字词结果格式有误：{e}"))?;
        if !result.elapsed_seconds.is_finite()
            || result.elapsed_seconds < 0.0
            || result.results.len() != lines.len()
        {
            return Err("字词结果数量或耗时无效".into());
        }
        let expected: Vec<usize> = lines
            .iter()
            .map(|l| l["index"].as_u64().unwrap() as usize)
            .collect();
        for (row, want) in result.results.iter().zip(expected) {
            if row.index != want {
                return Err("字词结果索引不符".into());
            }
            let mut line = song.lines[row.index].clone();
            line.words = row.words.clone();
            line.alignment = Some(row.alignment.clone());
            line.validate_words()?;
        }
        Ok(result)
    };
    let result = operation();
    for path in [input, out, log] {
        let _ = std::fs::remove_file(path);
    }
    result
}

type Runtime = (PathBuf, PathBuf, PathBuf, Option<PathBuf>, PathBuf);
fn runtime()->Result<Runtime,String>{let r=crate::platform::model_runtime("align")?;Ok((r.python,r.worker,r.weights,r.site,r.nltk))}

fn reference<'a>(
    project: &'a Project,
    available: &[String],
) -> Result<&'a crate::song::AudioAsset, String> {
    let song = project.song.as_ref().ok_or("请先导入带时间歌词")?;
    if available.iter().any(|s| s == "vocal") {
        if let Some(asset) = &song.vocal {
            return Ok(asset);
        }
    }
    if available.iter().any(|s| s == "original") {
        if let Some(asset) = &song.original {
            return Ok(asset);
        }
    }
    Err("请先导入可用的提取人声或原唱，不能使用纯伴奏对齐歌词".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_vocal_does_not_shadow_available_original() {
        let mut p = Project::new("backing.wav".into(), 10., 120., 0.);
        p.song = Some(crate::song::Song {
            vocal: Some(crate::song::AudioAsset {
                source: "missing.wav".into(),
                offset: 0.,
            }),
            original: Some(crate::song::AudioAsset {
                source: "original.wav".into(),
                offset: 0.2,
            }),
            ..Default::default()
        });
        assert_eq!(
            reference(&p, &["original".into()]).unwrap().source,
            "original.wav"
        );
        assert_eq!(
            reference(&p, &["original".into(), "vocal".into()])
                .unwrap()
                .source,
            "missing.wav"
        );
        assert!(reference(&p, &[]).is_err());
    }
}
