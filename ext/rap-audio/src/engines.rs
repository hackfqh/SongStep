use crate::{
    analysis::Analysis,
    grid::{BeatGrid, Detection},
};
use serde::Deserialize;
use std::{
    fs::File,
    path::{Path, PathBuf},
    process::Stdio,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

pub fn validate_engine(engine: &str) -> Result<(), String> {
    if ["fast", "small", "full"].contains(&engine) {
        Ok(())
    } else {
        Err("未知分析方式".into())
    }
}

pub fn detect(path: &Path, engine: &str, fast: &Analysis) -> Result<Detection, String> {
    validate_engine(engine)?;
    if engine == "fast" {
        return Ok(Detection {
            engine: engine.into(),
            bpm: fast.bpm,
            offset: fast.offset,
            grid: None,
            elapsed_seconds: 0.0,
            cached: false,
        });
    }
    let started = Instant::now();
    let runtime = runtime()?;
    let cache = cache_dir()?;
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    let token = format!(
        "{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    );
    let stdout_path = cache.join(format!("worker-{token}.json"));
    let stderr_path = cache.join(format!("worker-{token}.log"));
    let operation = || -> Result<Detection, String> {
        let mut command = crate::platform::python_command(&runtime.python);
        command
            .arg(&runtime.worker)
            .arg("--source")
            .arg(path)
            .arg("--model")
            .arg(engine)
            .arg("--weights")
            .arg(&runtime.weights)
            .arg("--cache")
            .arg(&cache)
            .env("PYTHONNOUSERSITE", "1")
            .env("PYTHONDONTWRITEBYTECODE", "1")
            .env("OMP_NUM_THREADS", "4")
            .env("OPENBLAS_NUM_THREADS", "1")
            .stdin(Stdio::null())
            .stdout(File::create(&stdout_path).map_err(|e| e.to_string())?)
            .stderr(File::create(&stderr_path).map_err(|e| e.to_string())?);
        if let Some(site) = runtime.site {
            command.env("PYTHONPATH", site);
        } else {
            command.env_remove("PYTHONPATH");
        }
        let mut child = command
            .spawn()
            .map_err(|e| format!("无法启动本地模型分析：{e}"))?;
        let status = loop {
            if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
                break status;
            }
            if started.elapsed() > Duration::from_secs(300) {
                let _ = child.kill();
                let _ = child.wait();
                return Err("模型分析超过 5 分钟，已停止。可选择快速分析重试。".into());
            }
            std::thread::sleep(Duration::from_millis(80));
        };
        if !status.success() {
            let error = std::fs::read_to_string(&stderr_path).unwrap_or_default();
            return Err(format!(
                "本地模型分析失败：{}",
                error.chars().take(1600).collect::<String>()
            ));
        }
        if std::fs::metadata(&stdout_path)
            .map_err(|e| e.to_string())?
            .len()
            > 4_000_000
        {
            return Err("模型返回结果过大".into());
        }
        let result: WorkerResult =
            serde_json::from_slice(&std::fs::read(&stdout_path).map_err(|e| e.to_string())?)
                .map_err(|e| format!("模型返回格式有误：{e}"))?;
        let detection = Detection {
            engine: engine.into(),
            bpm: result.bpm,
            offset: result.offset,
            grid: Some(BeatGrid {
                beats: result.beats,
                downbeats: result.downbeats,
            }),
            elapsed_seconds: started.elapsed().as_secs_f64(),
            cached: result.cached,
        };
        detection.validate(result.duration)?;
        Ok(detection)
    };
    let result = operation();
    let _ = std::fs::remove_file(stdout_path);
    let _ = std::fs::remove_file(stderr_path);
    result
}

#[derive(Deserialize)]
struct WorkerResult {
    bpm: f64,
    offset: f64,
    duration: f64,
    beats: Vec<f64>,
    downbeats: Vec<f64>,
    cached: bool,
}
struct Runtime {
    python: PathBuf,
    worker: PathBuf,
    weights: PathBuf,
    site: Option<PathBuf>,
}

fn runtime() -> Result<Runtime,String>{
 let r=crate::platform::model_runtime("beat")?;
 Ok(Runtime{python:r.python,worker:r.worker,weights:r.weights,site:r.site})
}
fn cache_dir()->Result<PathBuf,String>{Ok(crate::platform::cache_root()?.join("beat-this-v1"))}
