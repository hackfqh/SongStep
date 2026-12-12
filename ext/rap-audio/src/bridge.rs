use crate::{
    alignment,
    analysis::{self, Analysis},
    decode, engines,
    grid::Detection,
    output::{self, SharedTransport},
    project::Project,
    song, song_bridge, separation, ncm, drafts, preferences,
    transport::Transport,
};
use nsh_core::{
    file_dialog::{FileFilter, OpenDialog, SaveDialog},
    prelude::*,
};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
};

#[derive(Default)]
struct Metadata {
    analysis: Option<Analysis>,
    reference_waves: Value,
    project_path: Option<PathBuf>,
    pending: Option<Project>,
    pending_path: Option<PathBuf>,
    output: Option<output::AudioOutput>,
    draft_id: Option<String>,
    last_opened_at: Option<u64>,
    draft_label: Option<String>,
    material: Option<String>,
    variant: bool,
    dirty: bool,
    pending_draft: Option<drafts::Draft>,
}
static CHECKPOINT: Mutex<()> = Mutex::new(());

static TRANSPORT: OnceLock<SharedTransport> = OnceLock::new();
static META: OnceLock<Mutex<Metadata>> = OnceLock::new();
static ERROR: OnceLock<Arc<Mutex<Option<String>>>> = OnceLock::new();
fn transport() -> &'static SharedTransport {
    TRANSPORT.get_or_init(|| Arc::new(Mutex::new(None)))
}
fn meta() -> &'static Mutex<Metadata> {
    META.get_or_init(|| Mutex::new(Metadata::default()))
}
fn error() -> &'static Arc<Mutex<Option<String>>> {
    ERROR.get_or_init(|| Arc::new(Mutex::new(None)))
}

/// Local audio analysis, sample-clock playback and practice project storage.
#[module]
pub struct RapAudio;

#[module]
impl RapAudio {
    /// Explicit build-time diagnostic hook; normal app launches do nothing.
    #[allow(non_snake_case)]
    pub fn packageSmoke(){crate::package_probe::launch_if_requested();}

    /// Stops transport immediately when the owning window closes.
    pub fn stop() {
        separation::stop();
        if let Ok(mut guard) = transport().lock() {
            if let Some(t) = guard.as_mut() {
                t.pause();
            }
        }
    }

    /// Executes an audio or project operation. Audio processing runs off the UI thread.
    pub async fn request(route: String, body: String) -> Result<String, String> {
        let data: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
        if separation::active() && !["status","session","separationStatus","separationCancel","pause","draftList","draftCheckpoint","preferencesRead","preferencesReveal"].contains(&route.as_str()) {
            return Err("正在提取音轨，请等待完成或取消".into());
        }
        let engine = data["engine"].as_str().unwrap_or("fast").to_owned();
        if route != "alignLyrics" {
            engines::validate_engine(&engine)?;
        }
        let operation=route.clone();
        if ["openAudio","openSong","openProject","importPath","importOriginalPath","importSongPath","draftRestore","draftDuplicate"].contains(&route.as_str()) && transport().lock().map_err(|e|e.to_string())?.is_some(){
            // A failed checkpoint must leave the old session installed.
            checkpoint(None)?;
        }
        let from_project=operation=="openProject"||(operation=="importPath"&&data["path"].as_str().is_some_and(|p|p.to_lowercase().ends_with(".rapbeat")));
        let mut response = match route.as_str() {
            "preferencesPick"=>{
                let current=preferences::snapshot()?;
                let dialog=OpenDialog::folders().title("选择伴奏和人声保存文件夹").button_label("选择文件夹").directory(PathBuf::from(current["outputDirectory"].as_str().ok_or("保存路径无效")?));
                let selected=pick_paths(dialog).await.map_err(|e|e.to_string())?.and_then(|p|p.into_iter().next());
                if let Some(path)=selected{blocking(move||preferences::validate_directory(&path).map(|p|json!({"path":p}))).await.map_err(|e|e.to_string())??}else{Value::Null}
            },
            "openAudio" | "openSong" | "openTrack" | "openLyrics" | "relocate" | "openProject" => {
                let is_project = route == "openProject";
                let filter = if is_project {
                    FileFilter::new("SongStep 练习项目", ["rapbeat"])
                } else if route == "openLyrics" {
                    FileFilter::new("歌词文件", ["lrc", "txt"])
                } else {
                    FileFilter::new("音频", ["mp3", "wav", "flac", "ncm"])
                };
                let paths = pick_paths(OpenDialog::files().filter(filter))
                    .await
                    .map_err(|e| e.to_string())?;
                let Some(path) = paths.and_then(|p| p.into_iter().next()) else {
                    return Ok("null".into());
                };
                blocking(move || match route.as_str() {
                    "openProject" => open_project(&path),
                    "openSong" => open_material(&path, &engine, "song",data["forceNew"].as_bool().unwrap_or(false)),
                    "openTrack" => attach_track(&path, data["kind"].as_str().unwrap_or("original")),
                    "openLyrics" => import_lyrics(Some(&path), None, "本地歌词"),
                    "relocate" => {
                        let (pending, pending_path) = {
                            let m = meta().lock().map_err(|e| e.to_string())?;
                            (
                                m.pending.clone().ok_or("没有需要重新定位的项目")?,
                                m.pending_path.clone(),
                            )
                        };
                        install_with_engine(&path, Some(pending), pending_path, &engine)
                    }
                    _ => open_material(&path, &engine,"audio",data["forceNew"].as_bool().unwrap_or(false)),
                })
                .await
                .map_err(|e| e.to_string())??
            }
            "save" => {
                let project = current_project()?;
                let existing = meta()
                    .lock()
                    .map_err(|e| e.to_string())?
                    .project_path
                    .clone();
                let target = if let Some(path) = existing {
                    Some(path)
                } else {
                    pick_save_path(
                        SaveDialog::new()
                            .file_name("我的练习.rapbeat")
                            .filter(FileFilter::new("SongStep 练习项目", ["rapbeat"])),
                    )
                    .await
                    .map_err(|e| e.to_string())?
                };
                let Some(mut target) = target else {
                    return Ok("null".into());
                };
                if target.extension().is_none() {
                    target.set_extension("rapbeat");
                }
                blocking(move || {
                    project.validate()?;
                    let content = serde_json::to_vec_pretty(&project).map_err(|e| e.to_string())?;
                    let temp = target.with_extension(format!("rapbeat.{}.tmp", std::process::id()));
                    std::fs::write(&temp, content).map_err(|e| format!("保存失败：{e}"))?;
                    std::fs::rename(&temp, &target).map_err(|e| format!("保存失败：{e}"))?;
                    meta().lock().map_err(|e| e.to_string())?.project_path = Some(target.clone());
                    Ok::<Value, String>(json!({"saved": target.to_string_lossy()}))
                })
                .await
                .map_err(|e| e.to_string())??
            }
            _ => blocking(move || dispatch(&route, data))
                .await
                .map_err(|e| e.to_string())??,
        };
        if !response.is_null() && response.get("missingSource").is_none() {
            let new_session=["openAudio","openSong","openProject","importPath","importOriginalPath","importSongPath"].contains(&operation.as_str());
            let changed=new_session||["settings","track","reanalyze","alignLyrics","attachTrack","openTrack","importLyrics","openLyrics","relocate"].contains(&operation.as_str());
            if new_session && response["restoredDraft"]!=true { let mut m=meta().lock().map_err(|e|e.to_string())?;m.draft_id=Some(drafts::new_id());m.last_opened_at=Some(drafts::now());m.pending_draft=None;
                if from_project {m.draft_label=None;m.material=None;m.variant=false;}
            }
            if (changed && response["restoredDraft"]!=true)||operation=="save" {
                let relocated=if operation=="relocate" {meta().lock().map_err(|e|e.to_string())?.pending_draft.take()}else{None};
                if let Some(d)=relocated {
                    {let mut m=meta().lock().map_err(|e|e.to_string())?;m.draft_id=Some(d.id);m.draft_label=d.label;m.material=d.material;m.variant=d.variant;m.last_opened_at=Some(drafts::now());m.dirty=d.dirty;}
                    if let Some(t)=transport().lock().map_err(|e|e.to_string())?.as_mut(){t.seek(d.position);t.pause();}
                    response["position"]=json!(d.position);response["restoredDraft"]=json!(true);
                }else if operation=="relocate" {
                    // A pending ordinary project is a new recovery session;
                    // do not replace the draft of the previously open song.
                    {let mut m=meta().lock().map_err(|e|e.to_string())?;m.draft_id=Some(drafts::new_id());m.last_opened_at=Some(drafts::now());m.draft_label=None;m.material=None;m.variant=false;}
                }
                add_checkpoint(&mut response,Some(operation!="save"&&!from_project));
            }
        }
        serde_json::to_string(&response).map_err(|e| e.to_string())
    }
}

fn checkpoint(dirty:Option<bool>)->Result<Value,String>{
    let _serial=CHECKPOINT.lock().map_err(|e|e.to_string())?;
    let snapshot={
        let mut m=meta().lock().map_err(|e|e.to_string())?;
        let guard=transport().lock().map_err(|e|e.to_string())?;
        let t=guard.as_ref().ok_or("没有可保存的练习草稿")?;
        if let Some(value)=dirty{m.dirty=value;}
        let id=m.draft_id.get_or_insert_with(drafts::new_id).clone();
        let opened=*m.last_opened_at.get_or_insert_with(drafts::now);
        {let mut d=drafts::Draft::new(id,t.project.clone(),m.project_path.clone(),t.position(),m.dirty);d.last_opened_at=Some(opened);d.label=m.draft_label.clone();d.material=m.material.clone();d.variant=m.variant;d}
    };
    drafts::write(&drafts::root()?,&snapshot)?;
    Ok(serde_json::to_value(snapshot.summary()).map_err(|e|e.to_string())?)
}
fn add_checkpoint(response:&mut Value,dirty:Option<bool>){
    if let Ok(m)=meta().lock(){response["draftId"]=json!(m.draft_id);}
    match checkpoint(dirty){Ok(summary)=>{response["dirty"]=summary["dirty"].clone();response["draft"]=summary;},Err(e)=>{
        response["draftError"]=json!(format!("草稿未保存：{e}。请手动保存项目。"));
        if let Ok(m)=meta().lock(){response["dirty"]=json!(m.dirty);}
    }}
}
fn restore_draft(id:&str)->Result<Value,String>{
    let d=drafts::read(&drafts::root()?,id)?;
    let source=PathBuf::from(&d.project.source);
    if !source.is_file(){
        let mut m=meta().lock().map_err(|e|e.to_string())?;m.pending=Some(d.project.clone());m.pending_path=d.project_path.clone();m.pending_draft=Some(d);
        return Ok(json!({"missingSource":source}));
    }
    let mut response=install(&source,Some(d.project.clone()),d.project_path.clone())?;
    {let mut m=meta().lock().map_err(|e|e.to_string())?;m.draft_id=Some(d.id);m.draft_label=d.label;m.material=d.material;m.variant=d.variant;m.last_opened_at=Some(drafts::now());m.dirty=d.dirty;m.pending_draft=None;}
    if let Some(t)=transport().lock().map_err(|e|e.to_string())?.as_mut(){t.seek(d.position);t.pause();}
    response["position"]=json!(d.position);response["dirty"]=json!(d.dirty);response["restoredDraft"]=json!(true);
    add_checkpoint(&mut response,None);Ok(response)
}

/// Reopening source material resumes its primary practice, even after separation changed source.
fn open_material(path:&Path,engine:&str,kind:&str,force:bool)->Result<Value,String>{
 if !force {
  let root=drafts::root()?;
  let mut found=drafts::find_material(&root,path)?;
  if found.is_none()&&ncm::is_ncm(path){
   // 0.9 stored only the stable decoded alias, including after separation.
   let converted=ncm::convert(path)?;
   found=drafts::find_legacy_material(&root,&converted)?;
  }
  if let Some(mut d)=found{
   if d.material.is_none(){d.material=Some(path.canonicalize().unwrap_or_else(|_|path.to_owned()).to_string_lossy().into());drafts::write(&root,&d)?;}
   return restore_draft(&d.id);
  }
 }
 let response=if kind=="song"{install_song(path,engine)?}else if kind=="discover"{
  if ncm::is_ncm(path){install_song(path,engine)?}else{let c=song::discover(path)?;
   if c.backing==path&&c.original.is_none()&&c.vocal.is_none()&&c.lyrics.is_none()&&c.warnings.is_empty(){install_with_engine(path,None,None,engine)?}else{install_song(path,engine)?}}
 }else{install_with_engine(path,None,None,engine)?};
 let mut m=meta().lock().map_err(|e|e.to_string())?;m.draft_label=None;m.variant=false;m.material=Some(path.canonicalize().unwrap_or_else(|_|path.to_owned()).to_string_lossy().into());Ok(response)
}
fn library_action(route:&str,data:&Value)->Result<Value,String>{
 let id=data["id"].as_str().ok_or("缺少练习标识")?;let root=drafts::root()?;
 match route{
  "draftRename"=>{let summary=drafts::rename(&root,id,data["title"].as_str().ok_or("请输入练习名称")?)?;
   let mut m=meta().lock().map_err(|e|e.to_string())?;if m.draft_id.as_deref()==Some(id){m.draft_label=Some(summary.title.clone());}
   Ok(json!({"draft":summary}))},
  "draftDuplicate"=>{
   let original=drafts::read(&root,id)?;
   if !Path::new(&original.project.source).is_file(){return Err("材料已移动，请先打开并重新定位后再另建练习".into());}
   let d=drafts::duplicate(&root,id)?;
   match restore_draft(&d.id){
    Ok(response) if response.get("missingSource").is_none()=>Ok(response),
    result=>{let _=drafts::remove(&root,&d.id);let mut m=meta().lock().map_err(|e|e.to_string())?;
     if m.pending_draft.as_ref().is_some_and(|p|p.id==d.id){m.pending_draft=None;m.pending=None;m.pending_path=None;}
     match result{Err(e)=>Err(e),_=>Err("材料已移动，请先重新定位".into())}
    }
   }
  },
  "draftRemove"=>{if meta().lock().map_err(|e|e.to_string())?.draft_id.as_deref()==Some(id){return Err("当前练习正在使用，请先切换到其他练习再移除".into());}drafts::remove(&root,id)?;
   let mut m=meta().lock().map_err(|e|e.to_string())?;
   let cleared=m.pending_draft.as_ref().is_some_and(|d|d.id==id);
   if cleared{m.pending_draft=None;m.pending=None;m.pending_path=None;}
   Ok(json!({"removed":id,"clearedPending":cleared}))},
  "draftReveal"=>{let d=drafts::read(&root,id)?;let path=d.project_path.filter(|p|p.is_file()).or_else(||d.material.map(PathBuf::from).filter(|p|p.is_file())).unwrap_or_else(||PathBuf::from(d.project.source));
   crate::platform::open_path(&path,true)?;Ok(json!({"revealed":path}))},
  _=>Err("未知列表操作".into())
 }
}

fn current_project() -> Result<Project, String> {
    transport()
        .lock()
        .map_err(|e| e.to_string())?
        .as_ref()
        .map(|t| t.project.clone())
        .ok_or("请先打开伴奏".into())
}

fn open_project(path: &Path) -> Result<Value, String> {
    let metadata = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if metadata.len() > 8_000_000 {
        return Err("练习项目文件过大".into());
    }
    let mut project: Project =
        serde_json::from_slice(&std::fs::read(path).map_err(|e| e.to_string())?)
            .map_err(|e| format!("练习项目格式有误：{e}"))?;
    project.validate()?;
    let source = PathBuf::from(&project.source);
    let source = if source.is_absolute() {
        source
    } else {
        path.parent().unwrap_or(Path::new(".")).join(source)
    };
    project.source = source.to_string_lossy().to_string();
    if let Some(song) = &mut project.song {
        for asset in [&mut song.original, &mut song.vocal].into_iter().flatten() {
            let p = PathBuf::from(&asset.source);
            if p.is_relative() {
                asset.source = path
                    .parent()
                    .unwrap_or(Path::new("."))
                    .join(p)
                    .to_string_lossy()
                    .into();
            }
        }
    }
    if !source.is_file() {
        let missing = project.source.clone();
        let mut m = meta().lock().map_err(|e| e.to_string())?;
        m.pending = Some(project);
        m.pending_path = Some(path.to_owned());
        m.pending_draft = None;
        return Ok(json!({ "missingSource": missing }));
    }
    install(&source, Some(project), Some(path.to_owned()))
}

fn install(
    path: &Path,
    saved: Option<Project>,
    project_path: Option<PathBuf>,
) -> Result<Value, String> {
    install_with_engine(path, saved, project_path, "fast")
}

fn install_with_engine(
    path: &Path,
    saved: Option<Project>,
    project_path: Option<PathBuf>,
    engine: &str,
) -> Result<Value, String> {
    if saved.is_none() && ncm::is_ncm(path) { return install_song(path,engine); }
    install_bundle(path, saved, project_path, engine, None)
}
fn install_song(path: &Path, engine: &str) -> Result<Value, String> {
    if ncm::is_ncm(path) {
        let converted=ncm::convert(path)?;
        let mut candidate=song::discover(path)?;
        let paired=if candidate.backing!=path { Some(candidate.backing.clone()) } else { None };
        candidate.backing=converted.clone();candidate.original=Some(converted.clone());
        candidate.artist=path.file_stem().and_then(|s|s.to_str()).and_then(|s|s.split_once(" - ")).map(|(artist,_)|artist.to_owned()).unwrap_or(candidate.artist);
        let mut response=install_bundle(&converted,None,None,engine,Some(candidate))?;
        let mut notice="NCM已转换为标准音频，原文件保持不变；可直接提取伴奏和人声。".to_owned();
        if let Some(paired)=paired { notice.push_str(&format!("同时发现配套伴奏：{}；可通过“打开伴奏”手动选择。",paired.display())); }
        response["importNotice"]=json!(notice);
        return Ok(response);
    }
    let candidate = song::discover(path)?;
    let backing = candidate.backing.clone();
    if backing == path
        && !path
            .file_stem()
            .and_then(|s| s.to_str())
            .is_some_and(|s| s.ends_with("_带和声伴奏"))
    {
        let mut original = candidate;
        original.original = Some(path.to_owned());
        return install_bundle(path, None, None, engine, Some(original));
    }
    install_bundle(&backing, None, None, engine, Some(candidate))
}
fn install_bundle(
    path: &Path,
    saved: Option<Project>,
    project_path: Option<PathBuf>,
    engine: &str,
    candidate: Option<song::Candidate>,
) -> Result<Value, String> {
    install_bundle_guarded(path,saved,project_path,engine,candidate,None)
}
fn install_bundle_guarded(
    path: &Path, saved: Option<Project>, project_path: Option<PathBuf>, engine: &str,
    candidate: Option<song::Candidate>, guard: Option<(&Project,&std::sync::atomic::AtomicBool)>,
) -> Result<Value,String> {
    let started = std::time::Instant::now();
    let decoded = decode::decode(path)?;
    let mut analysis = analysis::analyze(&decoded.mono, decoded.sample_rate);
    let is_new = saved.is_none();
    let duration = decoded.mono.len() as f64 / decoded.sample_rate as f64;
    let mut project = saved.unwrap_or_else(|| {
        Project::new(
            path.to_string_lossy().to_string(),
            duration,
            analysis.bpm,
            analysis.offset.min(duration),
        )
    });
    if (duration - project.duration).abs() > 0.25 {
        return Err("这个音频与项目中的时长不符，请选择原伴奏文件".into());
    }
    project.duration = duration;
    project.loop_end = project.loop_end.min(duration);
    project.source = std::fs::canonicalize(path)
        .unwrap_or_else(|_| path.to_owned())
        .to_string_lossy()
        .to_string();
    if is_new {
        let mut detection = engines::detect(path, engine, &analysis)?;
        detection.elapsed_seconds = started.elapsed().as_secs_f64();
        apply_detection(&mut project, detection);
    }
    let mut warnings = vec![];
    if let Some(candidate) = candidate {
        if is_new && candidate.original.as_deref() == Some(path) {
            project.source_kind = "original".into();
        }
        warnings.extend(candidate.warnings);
        let mut song = song::Song {
            title: candidate.title,
            artist: candidate.artist,
            original: candidate
                .original
                .as_deref()
                .map(song_bridge::asset)
                .transpose()?,
            vocal: candidate
                .vocal
                .as_deref()
                .map(song_bridge::asset)
                .transpose()?,
            ..Default::default()
        };
        if let Some(path) = candidate.lyrics {
            match song_bridge::read_lyrics(&path, duration) {
                Ok(parsed) => {
                    song.lines = parsed.lines;
                    song.draft = parsed.draft;
                    song.lyrics_source = path.to_string_lossy().into();
                }
                Err(e) => warnings.push(format!("歌词未导入：{e}")),
            }
        }
        project.song = Some(song);
    }
    project.validate()?;
    let references = song_bridge::prepare(&project, decoded.samples.len(), guard.is_some())?;
    warnings.extend(references.warnings);
    if let Some(detection) = &project.detection {
        analysis.bpm = detection.bpm;
        analysis.offset = detection.offset;
    }
    let mut t = Transport::new(decoded.samples, decoded.channels, decoded.sample_rate);
    t.project = project.clone();
    t.tracks = references.tracks;
    if t.project.mix.enabled && !t.tracks.contains_key("vocal") {
        warnings.push("提取人声不可用，已退出混音并改为伴奏播放；分轨音量与静音设置已保留".into());
    }
    t.reconcile_mode();
    if t.project.source_kind == "original" && t.tracks.contains_key("original") { t.active_track = "original".into(); }
    let project = t.project.clone();
    let response = json!({"project": project, "analysis": analysis, "projectPath": project_path,"referenceWaves":references.waves,"warnings":warnings,"track":t.active_track});
    // No session is replaced until decode, analysis and project validation finish.
    let apply = || {
        let mut m = meta().lock().map_err(|e| e.to_string())?;
        let mut transport = transport().lock().map_err(|e|e.to_string())?;
        if let Some((expected,_)) = guard {
            if transport.as_ref().map(|t|serde_json::to_value(&t.project).ok()) != Some(serde_json::to_value(expected).ok()) {
                return Err("当前工程已改变，提取结果未覆盖；可再次提取复用结果".into());
            }
        }
        *transport = Some(t);
        m.analysis = Some(analysis); m.reference_waves = references.waves;
        m.project_path = project_path; m.pending = None; m.pending_path = None;
        // Closing can race the background worker just after commit. The new
        // stems already differ from the saved project before checkpoint runs.
        if guard.is_some(){m.dirty=true;}
        Ok(response)
    };
    if let Some((_,cancel)) = guard { separation::commit(cancel,apply) } else { apply() }
}

fn dispatch(route: &str, data: Value) -> Result<Value, String> {
    if route=="packageProbe"{return crate::package_probe::run();}
    if route=="audioDevices"{return output::devices();}
    if route=="audioTest"{
        let selected=data["device"].as_str().map(str::to_owned);
        {let mut m=meta().lock().map_err(|e|e.to_string())?;if let Some(t)=transport().lock().map_err(|e|e.to_string())?.as_mut(){t.pause();}m.output=None;}
        output::test_tone(selected)?;return Ok(json!({"tested":true}));
    }
    if route=="preferencesRead"{return preferences::snapshot();}
    if route=="preferencesSave"{
        let value=data.get("outputDirectory").ok_or("缺少保存位置参数")?;
        let path=if value.is_null(){None}else{Some(PathBuf::from(value.as_str().ok_or("保存位置格式无效")?))};
        let root=preferences::config_root()?;let previous=preferences::load(&root)?;
        let device=if let Some(v)=data.get("outputDevice"){if v.is_null(){None}else{Some(v.as_str().ok_or("输出设备格式无效")?.to_owned())}}else{previous.output_device.clone()};
        let next=preferences::Preferences{output_directory:path,output_device:device.clone()};
        if device!=previous.output_device{
            let mut m=meta().lock().map_err(|e|e.to_string())?;
            if let Some(t)=transport().lock().map_err(|e|e.to_string())?.as_mut(){t.pause();}
            let candidate=output::start(transport().clone(),error().clone(),device)?;
            preferences::save(&root,&next)?;
            m.output=None;m.output=Some(candidate);
        }else{preferences::save(&root,&next)?;}
        return preferences::snapshot();
    }
    if route=="preferencesReveal"{
        let snapshot=preferences::snapshot()?;
        let path=data["path"].as_str().or_else(||snapshot["outputDirectory"].as_str()).ok_or("保存路径无效")?;
        let path=PathBuf::from(path);
        if path==preferences::default_output()?{std::fs::create_dir_all(&path).map_err(|e|e.to_string())?;}
        if !path.is_absolute()||!path.is_dir(){return Err("保存文件夹不存在，请重新选择".into());}
        crate::platform::open_path(&path,false)?;return Ok(json!({"opened":path}));
    }
    if ["draftRename","draftDuplicate","draftRemove","draftReveal"].contains(&route){return library_action(route,&data);}
    if route=="draftList" {return serde_json::to_value(drafts::list(&drafts::root()?)?).map_err(|e|e.to_string());}
    if route=="draftCheckpoint" {return checkpoint(None).map(|summary|json!({"draft":summary}));}
    if route=="draftRestore" {return restore_draft(data["id"].as_str().ok_or("缺少草稿标识")?);}
    if route == "separationStatus" { return separation::status(data["id"].as_str().ok_or("缺少任务编号")?); }
    if route == "separationCancel" { return separation::cancel(Some(data["id"].as_str().ok_or("缺少任务编号")?)); }
    if route == "separationStart" {
        let snapshot = current_project()?;
        let model = data["model"].as_str().unwrap_or(&snapshot.separation_engine).to_owned();
        if !["melband","bsroformer"].contains(&model.as_str()) { return Err("未知分离模型".into()); }
        let original = snapshot.song.as_ref().and_then(|s|s.original.as_ref()).ok_or("请先导入原唱音频")?;
        if original.offset.abs() > 0.000001 { return Err("原唱偏移不为0，请先归零再提取以保持歌词同步".into()); }
        let source = PathBuf::from(&original.source);
        if !source.is_file() { return Err("原唱文件不存在，请重新选择原唱".into()); }
        let project_path = meta().lock().map_err(|e|e.to_string())?.project_path.clone();
        if let Some(t) = transport().lock().map_err(|e|e.to_string())?.as_mut() { t.pause(); }
        return separation::start(source,model.clone(),move |result,cancel| {
            let dir = Path::new(result["directory"].as_str().ok_or("结果目录无效")?);
            let backing = dir.join("backing.wav");
            let mut next = snapshot.clone(); next.source = backing.to_string_lossy().into(); next.source_kind = "backing".into();
            next.separation_engine = model; next.separation = Some(result.clone()); next.mix.enabled = true;
            next.song.as_mut().ok_or("缺少原唱信息")?.vocal = Some(song_bridge::asset(&dir.join("vocal.wav"))?);
            song::reconcile_alignment(snapshot.song.as_ref(),next.song.as_mut());
            let decoded = decode::decode(&backing)?;
            let raw = analysis::analyze(&decoded.mono,decoded.sample_rate);
            // Complete the cancellable extraction promptly. Accurate beat engines
            // remain available through the existing explicit reanalysis action.
            let detection = engines::detect(&backing,"fast",&raw)?;
            apply_detection(&mut next,detection); drop(decoded);
            let mut response=install_bundle_guarded(&backing,Some(next),project_path,"fast",None,Some((&snapshot,cancel)))?;
            add_checkpoint(&mut response,Some(true));Ok(response)
        });
    }
    if route == "alignLyrics" {
        return align_lyrics(&data);
    }
    if route == "importOriginalPath" {
        return open_material(Path::new(data["path"].as_str().ok_or("请选择原唱")?),data["engine"].as_str().unwrap_or("fast"),"song",data["forceNew"].as_bool().unwrap_or(false));
    }
    if route == "importSongPath" {
        let path = Path::new(data["path"].as_str().ok_or("请选择原唱或伴奏")?);
        let engine = data["engine"].as_str().unwrap_or("fast");
        return open_material(path,engine,"discover",data["forceNew"].as_bool().unwrap_or(false));
    }
    if route == "attachTrack" {
        return attach_track(
            Path::new(data["path"].as_str().ok_or("请选择音轨")?),
            data["kind"].as_str().unwrap_or("original"),
        );
    }
    if route == "importLyrics" {
        return import_lyrics(
            data["path"].as_str().map(Path::new),
            data["text"].as_str(),
            data["source"].as_str().unwrap_or("粘贴歌词"),
        );
    }
    if route == "session" {
        return session_response(vec![]);
    }
    if route == "track" {
        let mut guard = transport().lock().map_err(|e| e.to_string())?;
        let t = guard.as_mut().ok_or("请先打开伴奏")?;
        if t.project.source_kind == "original" && data["kind"] != "original" { return Err("请先提取伴奏和人声".into()); }
        t.set_track(data["kind"].as_str().ok_or("请选择音轨")?)?;
        return Ok(
            json!({"position":t.position(),"playing":t.playing,"countRemaining":t.pre_remaining,"track":t.active_track,"project":t.project}),
        );
    }
    if route == "importPath" {
        let path = data["path"].as_str().ok_or("没有收到文件路径")?;
        let path = Path::new(path);
        return if path
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|s| s.eq_ignore_ascii_case("rapbeat"))
        {
            open_project(path)
        } else {
            open_material(path,data["engine"].as_str().unwrap_or("fast"),"audio",data["forceNew"].as_bool().unwrap_or(false))
        };
    }
    if route == "reanalyze" {
        let engine = data["engine"].as_str().ok_or("请选择分析方式")?;
        engines::validate_engine(engine)?;
        let snapshot = current_project()?;
        let fast = meta()
            .lock()
            .map_err(|e| e.to_string())?
            .analysis
            .clone()
            .ok_or("请先打开伴奏")?;
        let started = std::time::Instant::now();
        let detection = if engine == "fast" {
            let audio = decode::decode(Path::new(&snapshot.source))?;
            let raw = analysis::analyze(&audio.mono, audio.sample_rate);
            let mut detection = engines::detect(Path::new(&snapshot.source), engine, &raw)?;
            detection.elapsed_seconds = started.elapsed().as_secs_f64();
            detection
        } else {
            engines::detect(Path::new(&snapshot.source), engine, &fast)?
        };
        detection.validate(snapshot.duration)?;
        let mut m = meta().lock().map_err(|e| e.to_string())?;
        let mut guard = transport().lock().map_err(|e| e.to_string())?;
        let t = guard.as_mut().ok_or("请先打开伴奏")?;
        if t.project.source != snapshot.source {
            return Err("伴奏已改变，请重新分析".into());
        }
        let position = t.position();
        apply_detection(&mut t.project, detection);
        t.seek(position);
        if let Some(a) = &mut m.analysis {
            a.bpm = t.project.bpm;
            a.offset = t.project.offset;
        }
        return Ok(
            json!({"project": t.project, "analysis": m.analysis, "projectPath": m.project_path,"referenceWaves":m.reference_waves}),
        );
    }
    if route == "status" {
        let output_error = error().lock().map_err(|e| e.to_string())?.take();
        if output_error.is_some() {
            meta().lock().map_err(|e| e.to_string())?.output = None;
        }
        let mut guard = transport().lock().map_err(|e| e.to_string())?;
        if output_error.is_some() {
            if let Some(t) = guard.as_mut() {
                t.pause();
            }
        }
        return Ok(match guard.as_ref() {
            Some(t) => json!({"position": t.position(), "playing": t.playing,
                "countRemaining": t.pre_remaining, "track":t.active_track,"error": output_error}),
            None => {
                json!({"position": 0, "playing": false, "countRemaining": 0, "error": output_error})
            }
        });
    }
    if route == "play" {
        let mut m = meta().lock().map_err(|e| e.to_string())?;
        if error().lock().map_err(|e| e.to_string())?.take().is_some() {
            m.output = None;
        }
        if m.output.is_none() {
            m.output = Some(output::start(transport().clone(), error().clone(),preferences::load(&preferences::config_root()?)?.output_device)?);
        }
    }
    let mut guard = transport().lock().map_err(|e| e.to_string())?;
    let t = guard.as_mut().ok_or("请先打开伴奏")?;
    match route {
        "play" => t.play(t.project.count_in),
        "practiceClock" => {
            t.loop_count_in_allowed = data["allow"].as_bool().ok_or("预备拍参数无效")?;
        }
        "pause" => t.pause(),
        "seek" => {
            let seconds = data["position"]
                .as_f64()
                .filter(|v| v.is_finite())
                .ok_or("播放位置无效")?;
            t.seek(seconds);
        }
        "settings" => {
            let mut project: Project = serde_json::from_value(data).map_err(|e| e.to_string())?;
            song::reconcile_alignment(t.project.song.as_ref(), project.song.as_mut());
            project.validate()?;
            if project.source != t.project.source
                || (project.duration - t.project.duration).abs() > 0.001
            {
                return Err("设置不属于当前伴奏".into());
            }
            let changed_clock = project.bpm != t.project.bpm
                || project.offset != t.project.offset
                || project.grid != t.project.grid;
            if project.mix.enabled && !t.tracks.contains_key("vocal") {
                return Err("请先导入可用的提取人声音轨".into());
            }
            t.project = project;
            t.reconcile_mode();
            if changed_clock {
                let position = t.position();
                t.seek(position);
            }
        }
        _ => return Err(format!("未知操作：{route}")),
    }
    Ok(
        json!({"position": t.position(), "playing": t.playing, "countRemaining": t.pre_remaining,"track":t.active_track,"project":t.project}),
    )
}

fn apply_detection(project: &mut Project, detection: Detection) {
    project.engine = detection.engine.clone();
    project.bpm = detection.bpm;
    project.offset = detection.offset;
    project.grid = detection.grid.clone();
    project.detection = Some(detection);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn import_failure_relocation_and_device_error_preserve_consistent_session() {
        let dir = std::env::temp_dir().join(format!("rap-project-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let source = dir.join("beat.wav");
        std::fs::write(
            &source,
            include_bytes!("../../../tests/fixtures/pulse-120.wav"),
        )
        .unwrap();
        install(&source, None, None).unwrap();
        let original = current_project().unwrap();
        let mut saved = original.clone();
        saved.markers.push(crate::project::Marker {
            time: 2.2,
            label: "第一句".into(),
        });
        saved.source = dir.join("missing.wav").to_string_lossy().into();
        let project_path = dir.join("practice.rapbeat");
        std::fs::write(&project_path, serde_json::to_vec(&saved).unwrap()).unwrap();
        let response = open_project(&project_path).unwrap();
        assert!(response["missingSource"].is_string());
        assert_eq!(current_project().unwrap().source, original.source);
        let pending = meta().lock().unwrap().pending.clone().unwrap();
        install(&source, Some(pending), Some(project_path.clone())).unwrap();
        assert_eq!(current_project().unwrap().markers[0].label, "第一句");
        std::fs::write(&project_path, b"invalid project").unwrap();
        assert!(open_project(&project_path).is_err());
        assert_eq!(current_project().unwrap().markers.len(), 1);
        assert!(install(&dir.join("no-audio.wav"), None, None).is_err());
        assert_eq!(current_project().unwrap().markers.len(), 1);
        let mut invalid = current_project().unwrap();
        invalid.volume = 2.0;
        assert!(dispatch("settings", serde_json::to_value(invalid).unwrap()).is_err());
        let mut valid = current_project().unwrap();
        valid.volume = 0.3;
        dispatch("settings", serde_json::to_value(valid).unwrap()).unwrap();
        assert!((current_project().unwrap().volume - 0.3).abs() < 0.001);
        transport().lock().unwrap().as_mut().unwrap().play(false);
        *error().lock().unwrap() = Some("测试设备断开".into());
        let status = dispatch("status", json!({})).unwrap();
        assert_eq!(status["playing"], false);
        assert_eq!(status["error"], "测试设备断开");
        assert!(meta().lock().unwrap().output.is_none());
        let baseline = current_project().unwrap();
        let mut with_grid = baseline.clone();
        let grid = crate::grid::BeatGrid {
            beats: vec![0.2, 0.7, 1.21, 1.72, 2.23],
            downbeats: vec![0.2, 2.23],
        };
        with_grid.engine = "small".into();
        with_grid.grid = Some(grid.clone());
        with_grid.detection = Some(Detection {
            engine: "small".into(),
            bpm: 120.0,
            offset: 0.2,
            grid: Some(grid),
            elapsed_seconds: 1.0,
            cached: false,
        });
        std::fs::write(&project_path, serde_json::to_vec(&with_grid).unwrap()).unwrap();
        let restored = open_project(&project_path).unwrap();
        assert_eq!(restored["project"]["engine"], "small");
        assert_eq!(
            current_project().unwrap().grid.as_ref().unwrap().beats[2],
            1.21
        );
        assert_eq!(current_project().unwrap().markers.len(), 1);
        assert!(dispatch("reanalyze", json!({"engine": "unknown"})).is_err());
        assert_eq!(
            current_project().unwrap().grid.as_ref().unwrap().beats[2],
            1.21
        );
        let silent = dir.join("silent.wav");
        let mut wav = hound::WavWriter::create(
            &silent,
            hound::WavSpec {
                channels: 1,
                sample_rate: 16000,
                bits_per_sample: 16,
                sample_format: hound::SampleFormat::Int,
            },
        )
        .unwrap();
        for _ in 0..64000 {
            wav.write_sample(0_i16).unwrap();
        }
        wav.finalize().unwrap();
        assert!(install_with_engine(&silent, None, None, "small").is_err());
        assert_eq!(current_project().unwrap().source, baseline.source);
        assert_eq!(current_project().unwrap().markers.len(), 1);
        let mut follow = current_project().unwrap();
        follow.song = Some(song::Song {
            title: "测试".into(),
            original: Some(song_bridge::asset(&source).unwrap()),
            lines: song::parse_lyrics("[00:02.25]甲\n[00:04]乙", follow.duration)
                .unwrap()
                .lines,
            ..Default::default()
        });
        std::fs::write(&project_path, serde_json::to_vec(&follow).unwrap()).unwrap();
        let restored = open_project(&project_path).unwrap();
        assert!(restored["referenceWaves"]["original"].is_array());
        dispatch("track", json!({"kind":"original"})).unwrap();
        assert!(attach_track(&dir.join("missing.wav"), "original").is_err());
        assert_eq!(
            current_project().unwrap().song.unwrap().lines[0].start,
            2.25
        );
        let mut missing = follow.clone();
        missing
            .song
            .as_mut()
            .unwrap()
            .original
            .as_mut()
            .unwrap()
            .source = dir.join("missing.wav").to_string_lossy().into();
        std::fs::write(&project_path, serde_json::to_vec(&missing).unwrap()).unwrap();
        let restored = open_project(&project_path).unwrap();
        assert!(!restored["warnings"].as_array().unwrap().is_empty());
        assert_eq!(dispatch("status", json!({})).unwrap()["track"], "backing");
        assert_eq!(
            current_project().unwrap().song.unwrap().lines[0].start,
            2.25
        );
        assert!(import_lyrics(None, Some("[99:00]bad"), "测试").is_err());
        assert_eq!(
            current_project().unwrap().song.unwrap().lines[0].start,
            2.25
        );
        let lone = dir.join("Singer - Alone.mp3");
        std::fs::write(&lone, b"not decoded").unwrap();
        std::fs::write(dir.join("Singer - Alone.lrc"), b"[00:01]text").unwrap();
        assert!(install_song(&lone, "fast").is_err());
        assert_eq!(
            current_project().unwrap().song.unwrap().lines[0].start,
            2.25
        );
        let mut mixed = current_project().unwrap();
        mixed.song.as_mut().unwrap().vocal = Some(song_bridge::asset(&source).unwrap());
        mixed.mix.enabled = true;
        mixed.mix.vocal_volume = 0.2;
        mixed.mix.backing_volume = 0.7;
        mixed.mix.backing_muted = true;
        std::fs::write(&project_path, serde_json::to_vec(&mixed).unwrap()).unwrap();
        let restored = open_project(&project_path).unwrap();
        assert_eq!(restored["track"], "mix");
        assert_eq!(restored["project"]["mix"]["backingMuted"], true);
        assert_eq!(dispatch("status", json!({})).unwrap()["track"], "mix");
        let solo = dispatch("track", json!({"kind":"backing"})).unwrap();
        assert_eq!(solo["project"]["mix"]["enabled"], false);
        dispatch("track", json!({"kind":"mix"})).unwrap();
        let mut bad = current_project().unwrap();
        bad.mix.vocal_volume = 2.0;
        assert!(dispatch("settings", serde_json::to_value(bad).unwrap()).is_err());
        assert_eq!(current_project().unwrap().mix.vocal_volume, 0.2);
        mixed.song.as_mut().unwrap().vocal.as_mut().unwrap().source =
            dir.join("missing-vocal.wav").to_string_lossy().into();
        std::fs::write(&project_path, serde_json::to_vec(&mixed).unwrap()).unwrap();
        let restored = open_project(&project_path).unwrap();
        assert_eq!(restored["track"], "backing");
        assert_eq!(restored["project"]["mix"]["enabled"], false);
        assert_eq!(restored["project"]["mix"]["backingMuted"], true);
        assert!(!restored["warnings"].as_array().unwrap().is_empty());
        let raw = dir.join("Singer - Raw.wav");
        std::fs::copy(&source, &raw).unwrap();
        let original_only = install_song(&raw, "fast").unwrap();
        assert_eq!(original_only["project"]["sourceKind"], "original");
        assert_eq!(original_only["track"], "original");
        assert!(original_only["referenceWaves"]["original"].is_array());
        assert!(dispatch("track", json!({"kind":"backing"})).is_err());
        assert!(dispatch("separationStart", json!({"model":"unknown"})).is_err());
        let ncm_source=dir.join("Singer - Synthetic.ncm");
        std::fs::write(&ncm_source,include_bytes!("../../../tests/fixtures/synthetic.ncm")).unwrap();
        std::fs::write(ncm_source.with_extension("lrc"),"[00:00.001]测试\n[00:00.020]末句").unwrap();
        std::fs::copy(&source,dir.join("Synthetic_带和声伴奏.wav")).unwrap();
        let imported=install_song(&ncm_source,"fast").unwrap();
        assert_eq!(imported["project"]["sourceKind"],"original");
        assert_eq!(imported["track"],"original");
        assert_eq!(imported["project"]["song"]["lines"][0]["text"],"测试");
        assert!(imported["project"]["source"].as_str().unwrap().ends_with("original.flac"));
        assert!(imported["importNotice"].as_str().unwrap_or("").contains("Synthetic_带和声伴奏.wav"));
        assert!(!imported["warnings"].as_array().unwrap().iter().any(|v|v.as_str().unwrap_or("").contains("NCM已转换")));
        std::fs::write(&project_path,serde_json::to_vec(&current_project().unwrap()).unwrap()).unwrap();
        let reopened=open_project(&project_path).unwrap();
        assert_eq!(reopened["project"]["source"],imported["project"]["source"]);
        assert_eq!(reopened["project"]["song"]["lines"][0]["text"],"测试");
        assert_eq!(reopened["track"],"original");
        assert!(attach_track(&ncm_source,"original").unwrap()["referenceWaves"]["original"].is_array());
        let before=current_project().unwrap().source;
        let corrupt=dir.join("corrupt.ncm");std::fs::write(&corrupt,b"broken").unwrap();
        assert!(install_song(&corrupt,"fast").is_err());assert_eq!(current_project().unwrap().source,before);
        let mut missing_draft=current_project().unwrap();missing_draft.source=dir.join("draft-missing.wav").to_string_lossy().into();
        let d=drafts::Draft::new(drafts::new_id(),missing_draft,None,0.5,true);
        drafts::write(&drafts::root().unwrap(),&d).unwrap();
        let opened_before=drafts::read(&drafts::root().unwrap(),&d.id).unwrap().last_opened_at;
        assert!(restore_draft(&d.id).unwrap()["missingSource"].is_string());
        assert_eq!(drafts::read(&drafts::root().unwrap(),&d.id).unwrap().last_opened_at,opened_before);
        let mut another=current_project().unwrap();another.source=dir.join("other-missing.wav").to_string_lossy().into();
        std::fs::write(&project_path,serde_json::to_vec(&another).unwrap()).unwrap();
        assert!(open_project(&project_path).unwrap()["missingSource"].is_string());
        assert!(meta().lock().unwrap().pending_draft.is_none(),"ordinary project relocation must not borrow another draft identity");
        assert_eq!(drafts::read(&drafts::root().unwrap(),&d.id).unwrap().project.source,d.project.source);
        // Failed copies must not publish invisible records.
        let root=drafts::root().unwrap();let count=drafts::list(&root).unwrap().entries.len();
        assert!(library_action("draftDuplicate",&json!({"id":d.id})).is_err());
        assert_eq!(drafts::list(&root).unwrap().entries.len(),count);
        let mut broken=d.clone();broken.id=drafts::new_id();broken.project.source=dir.join("corrupt-copy.wav").to_string_lossy().into();std::fs::write(&broken.project.source,b"broken").unwrap();drafts::write(&root,&broken).unwrap();
        assert!(library_action("draftDuplicate",&json!({"id":broken.id})).is_err());assert_eq!(drafts::list(&root).unwrap().entries.len(),count+1);drafts::remove(&root,&broken.id).unwrap();
        // Removing a pending missing record clears relocation, so it cannot return.
        restore_draft(&d.id).unwrap();let removed=library_action("draftRemove",&json!({"id":d.id})).unwrap();assert_eq!(removed["clearedPending"],true);assert!(meta().lock().unwrap().pending.is_none());
        // 0.9 NCM drafts have the converted alias, but no material field.
        let mut legacy=drafts::Draft::new(drafts::new_id(),current_project().unwrap(),None,0.2,true);legacy.label=Some("旧NCM练习".into());drafts::write(&root,&legacy).unwrap();
        let reused=open_material(&ncm_source,"fast","audio",false).unwrap();assert_eq!(reused["restoredDraft"],true);assert_eq!(reused["draft"]["id"],legacy.id);assert!(drafts::read(&root,&legacy.id).unwrap().material.as_deref().unwrap().ends_with("Singer - Synthetic.ncm"));drafts::remove(&root,&legacy.id).unwrap();
        // Identity is a session fact even if the checkpoint cannot be serialized.
        let previous_id=meta().lock().unwrap().draft_id.replace("invalid/id".into());let mut response=json!({});add_checkpoint(&mut response,None);assert!(response["draftError"].is_string());assert_eq!(response["draftId"],"invalid/id");meta().lock().unwrap().draft_id=previous_id;

        std::fs::remove_dir_all(dir).unwrap();
    }
}

fn session_response(warnings: Vec<String>) -> Result<Value, String> {
    let m = meta().lock().map_err(|e| e.to_string())?;
    Ok(
        json!({"project":current_project()?,"analysis":m.analysis,"projectPath":m.project_path,"referenceWaves":m.reference_waves,"warnings":warnings,"draftId":m.draft_id,"track":transport().lock().map_err(|e|e.to_string())?.as_ref().map(|t|t.active_track.clone())}),
    )
}
fn attach_track(path: &Path, kind: &str) -> Result<Value, String> {
    if !["original", "vocal"].contains(&kind) {
        return Err("音轨类别无效".into());
    }
    let snapshot = current_project()?;
    let mut project = snapshot.clone();
    let song = project.song.get_or_insert_with(Default::default);
    let asset = Some(song_bridge::asset(path)?);
    if kind == "original" {
        song.original = asset;
    } else {
        song.vocal = asset;
    }
    project.validate()?;
    let size = transport()
        .lock()
        .map_err(|e| e.to_string())?
        .as_ref()
        .ok_or("请先打开伴奏")?
        .samples
        .len();
    song::reconcile_alignment(snapshot.song.as_ref(), project.song.as_mut());
    let references = song_bridge::prepare(&project, size, false)?;
    if !references.tracks.contains_key(kind) {
        return Err(references.warnings.join("；"));
    }
    let mut m = meta().lock().map_err(|e| e.to_string())?;
    let mut guard = transport().lock().map_err(|e| e.to_string())?;
    let t = guard.as_mut().ok_or("请先打开伴奏")?;
    if t.project.source != snapshot.source {
        return Err("当前伴奏已改变".into());
    }
    t.project = project;
    t.tracks = references.tracks;
    t.reconcile_mode();
    m.reference_waves = references.waves;
    drop(guard);
    drop(m);
    session_response(references.warnings)
}
fn import_lyrics(path: Option<&Path>, text: Option<&str>, source: &str) -> Result<Value, String> {
    let snapshot = current_project()?;
    let parsed = if let Some(path) = path {
        song_bridge::read_lyrics(path, snapshot.duration)?
    } else {
        song::parse_lyrics(text.ok_or("没有收到歌词")?, snapshot.duration)?
    };
    let mut guard = transport().lock().map_err(|e| e.to_string())?;
    let t = guard.as_mut().ok_or("请先打开伴奏")?;
    if t.project.source != snapshot.source {
        return Err("当前伴奏已改变".into());
    }
    let song = t.project.song.get_or_insert_with(Default::default);
    song.lines = parsed.lines;
    song.draft = parsed.draft;
    song.lyrics_source = path
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| source.to_owned());
    t.project.loop_enabled = false;
    t.pause();
    drop(guard);
    session_response(vec![])
}

fn align_lyrics(data: &Value) -> Result<Value, String> {
    let snapshot = current_project()?;
    let engine = data["engine"].as_str().unwrap_or("auto");
    let index = if data["index"].is_null() {
        None
    } else {
        Some(data["index"].as_u64().ok_or("歌词索引无效")? as usize)
    };
    let available = transport()
        .lock()
        .map_err(|e| e.to_string())?
        .as_ref()
        .ok_or("请先打开伴奏")?
        .tracks
        .keys()
        .cloned()
        .collect::<Vec<_>>();
    let result = alignment::infer(&snapshot, engine, index, &available)?;
    let mut guard = transport().lock().map_err(|e| e.to_string())?;
    let t = guard.as_mut().ok_or("请先打开伴奏")?;
    if t.project.source != snapshot.source
        || serde_json::to_value(&t.project.song).ok() != serde_json::to_value(&snapshot.song).ok()
    {
        return Err("歌词或音轨已改变，请重新对齐".into());
    }
    let mut next = t.project.clone();
    let song = next.song.as_mut().ok_or("缺少歌词")?;
    let mut ready = 0;
    let mut fallback = 0;
    let mut retained = 0;
    for row in result.results {
        let line = &mut song.lines[row.index];
        if row.alignment.status == "fallback" {
            fallback += 1;
            if line.words.is_some() {
                retained += 1;
                continue;
            }
        } else {
            ready += 1;
        }
        line.words = row.words;
        line.alignment = Some(row.alignment);
    }
    next.validate()?;
    t.project = next;
    t.pause();
    drop(guard);
    let mut response = session_response(vec![])?;
    response["alignmentSummary"] = json!(format!(
        "字词对齐：{ready}句生成待确认时间，{fallback}句回退（其中{retained}句保留已有字词）；{:.1}秒{}",
        result.elapsed_seconds,
        if result.cached {
            " · 使用本机缓存"
        } else {
            ""
        }
    ));
    Ok(response)
}
