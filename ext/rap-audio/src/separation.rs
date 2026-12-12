//! One supervised worker at a time; no transport lock is held during inference.
use serde_json::{Value, json};
use std::{fs::File, path::{Path, PathBuf}, process::{Child, Stdio}, sync::{Arc, Mutex, OnceLock, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};

struct Job { id: String, cancel: Arc<AtomicBool>, state: Value, active: bool, committed: bool }
static JOB: OnceLock<Mutex<Option<Job>>> = OnceLock::new();
static CHILD: OnceLock<Mutex<Option<Child>>> = OnceLock::new();
fn child_slot() -> &'static Mutex<Option<Child>> { CHILD.get_or_init(||Mutex::new(None)) }
fn job() -> &'static Mutex<Option<Job>> { JOB.get_or_init(|| Mutex::new(None)) }
pub fn stop() {
    let _ = cancel(None);
    if let Ok(mut slot) = child_slot().lock() {
        if let Some(child) = slot.as_mut() { let _ = child.kill(); let _ = child.wait(); }
        *slot = None;
    }
}
pub fn active() -> bool { job().lock().map(|j| j.as_ref().is_some_and(|j| j.active)).unwrap_or(true) }
pub fn cancel(id: Option<&str>) -> Result<Value, String> {
    let mut guard = job().lock().map_err(|e|e.to_string())?;
    let Some(j) = guard.as_mut() else { return Ok(json!({"phase":"idle"})); };
    if id.is_some_and(|id| id != j.id) { return Err("分离任务已改变".into()); }
    if j.active && !j.committed { j.cancel.store(true, Ordering::SeqCst); j.state["message"] = json!("正在取消提取…"); }
    Ok(j.state.clone())
}
pub fn status(id: &str) -> Result<Value, String> {
    let guard = job().lock().map_err(|e|e.to_string())?;
    let j = guard.as_ref().ok_or("没有分离任务")?;
    if j.id != id { return Err("分离任务已改变".into()); }
    Ok(j.state.clone())
}
pub fn start<F>(source: PathBuf, engine: String, complete: F) -> Result<Value, String>
where F: FnOnce(Value, &AtomicBool) -> Result<Value, String> + Send + 'static {
    if !["melband", "bsroformer"].contains(&engine.as_str()) { return Err("未知分离模型".into()); }
    let outputs = crate::preferences::output_directory()?;
    let id = format!("{}-{}", std::process::id(), SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos());
    let cancelled = Arc::new(AtomicBool::new(false));
    let initial = json!({"id":id,"phase":"preparing","message":"正在准备本地分离…","progress":0});
    {
        let mut guard = job().lock().map_err(|e|e.to_string())?;
        if guard.as_ref().is_some_and(|j|j.active) { return Err("已有分离任务，请等待或取消".into()); }
        *guard = Some(Job {id:id.clone(), cancel:cancelled.clone(), state:initial.clone(), active:true, committed:false});
    }
    let result = std::thread::Builder::new().name("rap-separation".into()).spawn(move || {
        let run = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let output = infer(&source, &engine, &id, &cancelled, &outputs)?;
            if cancelled.load(Ordering::SeqCst) { return Err("已取消提取".into()); }
            update(&id, json!({"phase":"installing","message":"正在载入伴奏和人声…","progress":1}));
            complete(output, &cancelled)
        })).unwrap_or_else(|_|Err("分离任务意外停止，原工程已保留".into()));
        if let Ok(mut guard) = job().lock() {
            if let Some(j) = guard.as_mut().filter(|j| j.id == id) {
                j.active = false;
                j.state = match run {
                    Ok(session) => json!({"id":id,"phase":"complete","message":"伴奏和人声已提取","progress":1,"session":session}),
                    Err(_) if cancelled.load(Ordering::SeqCst) => json!({"id":id,"phase":"cancelled","message":"已取消提取，原工程已保留","progress":0}),
                    Err(e) => json!({"id":id,"phase":"failed","message":e,"progress":0}),
                };
            }
        }
    });
    if let Err(e) = result { *job().lock().map_err(|e|e.to_string())? = None; return Err(format!("无法启动分离任务：{e}")); }
    Ok(initial)
}
fn update(id: &str, mut state: Value) {
    if let Ok(mut guard) = job().lock() {
        if let Some(j) = guard.as_mut().filter(|j|j.id == id) {
            if !j.cancel.load(Ordering::SeqCst) { state["id"] = json!(id); j.state = state; }
        }
    }
}
/// Serializes the final in-memory commit against cancellation, not the inference.
pub fn commit<F>(cancelled: &AtomicBool, apply: F) -> Result<Value,String>
where F: FnOnce() -> Result<Value,String> {
    let mut guard = job().lock().map_err(|e|e.to_string())?;
    let j = guard.as_mut().ok_or("分离任务已结束")?;
    if !std::ptr::eq(j.cancel.as_ref(),cancelled) || cancelled.load(Ordering::SeqCst) { return Err("已取消提取".into()); }
    let response = apply()?;
    j.committed = true;
    Ok(response)
}
fn data_root()->Result<PathBuf,String>{crate::platform::data_root()}
fn runtime()->Result<(PathBuf,PathBuf,PathBuf,Option<PathBuf>),String>{let r=crate::platform::model_runtime("separate")?;Ok((r.python,r.worker,r.weights,r.site))}
fn read_json(path: &Path, limit: u64) -> Result<Value,String> {
    use std::io::Read;
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(windows)] {
        use std::os::windows::fs::OpenOptionsExt;
        // Let the worker atomically replace progress while this snapshot is open.
        options.share_mode(0x1 | 0x2 | 0x4); // FILE_SHARE_READ | WRITE | DELETE
    }
    let file = options.open(path).map_err(|e|e.to_string())?;
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes).map_err(|e|e.to_string())?;
    if bytes.len() as u64 > limit { return Err("分离结果过大".into()); }
    serde_json::from_slice(&bytes).map_err(|e|e.to_string())
}
fn infer(source: &Path, engine: &str, id: &str, cancel: &AtomicBool, outputs:&Path) -> Result<Value,String> {
    let (python, worker, weights, site) = runtime()?;
    let root = data_root()?;
    let work = root.join("separation-jobs").join(id);
    // Recheck destination without creating a missing external mount.
    crate::preferences::validate_directory(outputs)?;
    let stage=outputs.join(format!(".rap-stage-{id}"));
    std::fs::create_dir_all(&work).map_err(|e|format!("无法创建分离目录：{e}"))?;
    let input = work.join("input.json"); let status = work.join("status.json"); let result = work.join("result.json");
    let operation = || -> Result<Value,String> {
        // Use the playback decoder's exact MP3 delay/padding and sample policy.
        // Python decoders differ; feeding a canonical WAV preserves old project clocks.
        let pcm = work.join("original.wav");
        let audio = crate::decode::decode(source)?;
        if cancel.load(Ordering::SeqCst) { return Err("已取消提取".into()); }
        let mut writer = hound::WavWriter::create(&pcm,hound::WavSpec{channels:audio.channels as u16,sample_rate:audio.sample_rate,bits_per_sample:32,sample_format:hound::SampleFormat::Float}).map_err(|e|e.to_string())?;
        for (i,sample) in audio.samples.iter().enumerate() {
            if i % 65536 == 0 && cancel.load(Ordering::SeqCst) { return Err("已取消提取".into()); }
            writer.write_sample(*sample).map_err(|e|e.to_string())?;
        }
        writer.finalize().map_err(|e|e.to_string())?; drop(audio);
        std::fs::write(&input,serde_json::to_vec(&json!({"source":pcm,"engine":engine,"weights":weights,"outputRoot":outputs,"stage":stage,"status":status,"result":result,"parentPid":std::process::id()})).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
        let mut cmd = crate::platform::python_command(&python);
        cmd.arg(worker).arg("--input").arg(&input)
            .env("PYTHONNOUSERSITE","1").env("PYTHONDONTWRITEBYTECODE","1")
            .env("NUMBA_CACHE_DIR",root.join("separation-cache/numba"))
            .env("MPLCONFIGDIR",root.join("separation-cache/matplotlib"))
            .env("HF_HOME",root.join("separation-cache/hf"))
            .env("OMP_NUM_THREADS","4").env("OPENBLAS_NUM_THREADS","1")
            .stdin(Stdio::null()).stdout(Stdio::null())
            .stderr(File::create(work.join("worker.log")).map_err(|e|e.to_string())?);
        if let Some(site) = site { cmd.env("PYTHONPATH",site); } else { cmd.env_remove("PYTHONPATH"); }
        {
            let mut slot = child_slot().lock().map_err(|e|e.to_string())?;
            if cancel.load(Ordering::SeqCst) { return Err("已取消提取".into()); }
            *slot = Some(cmd.spawn().map_err(|e|format!("无法启动本地分离：{e}"))?);
        }
        let started = Instant::now();
        let exit = loop {
            let mut slot = child_slot().lock().map_err(|e|e.to_string())?;
            let child = slot.as_mut().ok_or("已停止分离进程")?;
            if cancel.load(Ordering::SeqCst) || started.elapsed() > Duration::from_secs(7200) {
                let _ = child.kill(); let _ = child.wait();
                *slot = None;
                return Err(if cancel.load(Ordering::SeqCst) {"已取消提取"} else {"提取超过2小时，已停止；原工程保留"}.into());
            }
            match child.try_wait() {
                Ok(Some(exit)) => { *slot = None; break exit; },
                Ok(None) => {},
                Err(e) => { let _ = child.kill(); let _ = child.wait(); *slot=None; return Err(e.to_string()); }
            }
            drop(slot);
            if let Ok(state) = read_json(&status, 16_000) { update(id,state); }
            if std::fs::metadata(work.join("worker.log")).is_ok_and(|m|m.len()>8_000_000) {
                stop(); return Err("分离日志异常，已停止；原工程保留".into());
            }
            std::thread::sleep(Duration::from_millis(150));
        };
        if !exit.success() {
            let message = read_json(&status,16_000).ok().filter(|v|v["phase"]=="failed").and_then(|v|v["message"].as_str().map(str::to_owned)).unwrap_or_else(||"分离进程停止，可能内存不足；请关闭其他占用内存的应用后重试".into());
            return Err(message);
        }
        let value = read_json(&result,32_000)?;
        let dir = PathBuf::from(value["directory"].as_str().ok_or("分离结果缺少目录")?);
        let canonical = std::fs::canonicalize(&dir).map_err(|e|e.to_string())?;
        if canonical.parent() != Some(std::fs::canonicalize(&outputs).map_err(|e|e.to_string())?.as_path())
            || value["engine"] != engine || !canonical.join("backing.wav").is_file() || !canonical.join("vocal.wav").is_file() {
            return Err("分离结果路径或模型无效".into());
        }
        Ok(value)
    };
    let outcome = operation(); let _ = std::fs::remove_dir_all(&stage); let _ = std::fs::remove_dir_all(&work); outcome
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    fn progress_snapshot_recovers_after_windows_reader_releases_file() {
        use std::os::windows::fs::OpenOptionsExt;
        let root=std::env::temp_dir().join(format!("rap-progress-{}-{}",std::process::id(),SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir(&root).unwrap();
        let path=root.join("status.json");
        std::fs::write(&path,b"{\"phase\":\"downloading\"}").unwrap();
        let held=std::fs::OpenOptions::new().read(true).share_mode(0x1).open(&path).unwrap();
        let reader=std::thread::spawn(move || {std::thread::sleep(Duration::from_millis(180));drop(held);});
        // Exercise the actual worker retry against an OS-level deny-delete reader.
        let python=crate::platform::model_runtime("separate").unwrap().python;
        let code="import sys;from pathlib import Path;sys.path.insert(0,sys.argv[2]);from separate_worker import atomic_json;atomic_json(Path(sys.argv[1]),{'phase':'loading'})";
        let analysis=Path::new(env!("CARGO_MANIFEST_DIR")).join("../../analysis");
        let run=crate::platform::python_command(&python).args(["-c",code]).arg(&path).arg(analysis).output().unwrap();
        reader.join().unwrap();
        assert!(run.status.success(),"{}",String::from_utf8_lossy(&run.stderr));
        assert_eq!(read_json(&path,16000).unwrap()["phase"],"loading");
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn managed_job_rejects_invalid_model_and_stale_cancellation() {
        assert!(start(PathBuf::from("x"),"wrong".into(),|_,_|Ok(json!({}))).is_err());
        let mut guard = job().lock().unwrap();
        let cancelled = Arc::new(AtomicBool::new(false));
        *guard=Some(Job{id:"job".into(),cancel:cancelled.clone(),active:true,committed:false,state:json!({"phase":"separating"})});drop(guard);
        assert!(cancel(Some("old")).is_err()); assert!(!cancelled.load(Ordering::SeqCst));
        cancel(Some("job")).unwrap();assert!(cancelled.load(Ordering::SeqCst));
        assert!(commit(&cancelled,||panic!("cancelled task must never commit")).is_err());
        assert!(start(PathBuf::from("x"),"melband".into(),|_,_|Ok(json!({}))).is_err());
        cancelled.store(false,Ordering::SeqCst);
        commit(&cancelled,||Ok(json!({"committed":true}))).unwrap();
        cancel(Some("job")).unwrap();assert!(!cancelled.load(Ordering::SeqCst));
        *child_slot().lock().unwrap()=Some(crate::platform::python_command(&runtime().unwrap().0).args(["-c","import time; time.sleep(60)"]).spawn().unwrap());
        stop();assert!(child_slot().lock().unwrap().is_none());
        *job().lock().unwrap()=None;
    }
}
