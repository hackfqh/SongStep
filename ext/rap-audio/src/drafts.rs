//! Validated recovery snapshots. Never writes the user's .rapbeat project.
use crate::project::Project;
use serde::{Serialize,Deserialize};
use std::{fs::{self,File,OpenOptions},io::Write,path::{Path,PathBuf},time::{SystemTime,UNIX_EPOCH}};
const LIMIT:u64=8_000_000;
pub fn now()->u64{SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64}
pub fn new_id()->String{format!("{}-{}",std::process::id(),SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos())}
#[derive(Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Draft {pub version:u8,pub id:String,pub updated_at:u64,#[serde(default)]pub last_opened_at:Option<u64>,pub project:Project,pub project_path:Option<PathBuf>,pub position:f64,pub dirty:bool,#[serde(default)]pub label:Option<String>,#[serde(default)]pub material:Option<String>,#[serde(default)]pub variant:bool}
impl Draft {
 pub fn new(id:String,project:Project,project_path:Option<PathBuf>,position:f64,dirty:bool)->Self{Self{version:1,id,updated_at:now(),last_opened_at:Some(now()),project,project_path,position,dirty,label:None,material:None,variant:false}}
 fn validate(&self)->Result<(),String>{
  valid_id(&self.id)?;if self.version!=1{return Err("草稿版本不受支持".into());}self.project.validate()?;
  if !self.position.is_finite()||self.position<0.||self.position>self.project.duration{return Err("草稿播放位置无效".into());}Ok(())
 }
 pub fn summary(&self)->Summary{
  let song=self.project.song.as_ref();
  Summary{id:self.id.clone(),title:self.label.clone().filter(|s|!s.trim().is_empty()).or_else(||song.map(|s|s.title.clone()).filter(|s|!s.is_empty())).unwrap_or_else(||Path::new(&self.project.source).file_name().unwrap_or_default().to_string_lossy().into()),artist:song.map(|s|s.artist.clone()).unwrap_or_default(),duration:self.project.duration,position:self.position,backing:self.project.source_kind!="original",vocal:song.is_some_and(|s|s.vocal.is_some()),lyrics:song.is_some_and(|s|!s.lines.is_empty()),missing:!Path::new(&self.project.source).is_file(),updated_at:self.updated_at,last_opened_at:self.last_opened_at.unwrap_or(self.updated_at),dirty:self.dirty}
 }
}
#[derive(Clone,Serialize)]
#[serde(rename_all="camelCase")]
pub struct Summary{pub id:String,pub title:String,pub artist:String,pub duration:f64,pub position:f64,pub backing:bool,pub vocal:bool,pub lyrics:bool,pub missing:bool,pub updated_at:u64,pub last_opened_at:u64,pub dirty:bool}
#[derive(Serialize)]
pub struct Listing{pub entries:Vec<Summary>,pub invalid:usize}
pub fn root()->Result<PathBuf,String>{
 // Explicit environment override also lets native regression runs isolate drafts.
 if let Some(path)=std::env::var_os("RAP_DRAFT_DIR"){return Ok(PathBuf::from(path));}
 Ok(crate::platform::data_root()?.join("drafts"))
}
fn valid_id(id:&str)->Result<(),String>{if id.is_empty()||id.len()>100||!id.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'){Err("草稿标识无效".into())}else{Ok(())}}
pub fn read(root:&Path,id:&str)->Result<Draft,String>{
 valid_id(id)?;let path=root.join(format!("{id}.json"));let meta=fs::symlink_metadata(&path).map_err(|e|e.to_string())?;
 if !meta.is_file()||meta.len()>LIMIT{return Err("草稿文件过大或类型无效".into());}
 let d:Draft=serde_json::from_slice(&fs::read(path).map_err(|e|e.to_string())?).map_err(|e|format!("草稿格式有误：{e}"))?;
 d.validate()?;if d.id!=id{return Err("草稿标识不匹配".into());}Ok(d)
}
pub fn write(root:&Path,draft:&Draft)->Result<(),String>{
 draft.validate()?;let bytes=serde_json::to_vec_pretty(draft).map_err(|e|e.to_string())?;if bytes.len()as u64>LIMIT{return Err("草稿超过8MB限制".into());}
 fs::create_dir_all(root).map_err(|e|format!("无法创建草稿目录：{e}"))?;
 let lock=OpenOptions::new().create(true).truncate(false).read(true).write(true).open(root.join(".lock")).map_err(|e|e.to_string())?;
 lock.lock().map_err(|e|e.to_string())?;
 let temp=root.join(format!(".{}.tmp",new_id()));
 let result=(||{let mut file=File::create(&temp).map_err(|e|e.to_string())?;file.write_all(&bytes).map_err(|e|e.to_string())?;file.sync_all().map_err(|e|e.to_string())?;fs::rename(&temp,root.join(format!("{}.json",draft.id))).map_err(|e|e.to_string())})();
 let _=fs::remove_file(temp);result
}
pub fn list(root:&Path)->Result<Listing,String>{
 if !root.exists(){return Ok(Listing{entries:vec![],invalid:0});}
 let mut entries=vec![];let mut invalid=0;
 for entry in fs::read_dir(root).map_err(|e|e.to_string())?{
  let entry=entry.map_err(|e|e.to_string())?;let path=entry.path();if path.extension().is_none_or(|s|s!="json"){continue;}
  match path.file_stem().and_then(|s|s.to_str()).ok_or("id").and_then(|id|read(root,id).map_err(|_|"draft")){Ok(d)=>entries.push(d.summary()),Err(_)=>invalid+=1}
 }
 entries.sort_by_key(|d|std::cmp::Reverse(d.updated_at));Ok(Listing{entries,invalid})
}

/// Paths are compared canonically when present; absent media can still match a saved alias.
fn same_path(a:&Path,b:&Path)->bool{a.canonicalize().unwrap_or_else(|_|a.to_path_buf())==b.canonicalize().unwrap_or_else(|_|b.to_path_buf())}
pub fn find_material(root:&Path,path:&Path)->Result<Option<Draft>,String>{find(root,path,false)}
pub fn find_legacy_material(root:&Path,path:&Path)->Result<Option<Draft>,String>{find(root,path,true)}
fn find(root:&Path,path:&Path,legacy_only:bool)->Result<Option<Draft>,String>{
 for summary in list(root)?.entries{
  let d=read(root,&summary.id)?;
  if d.variant||(legacy_only&&d.material.is_some()){continue;}
  let song=d.project.song.as_ref();
  let sources=[d.material.as_deref(),Some(d.project.source.as_str()),song.and_then(|s|s.original.as_ref()).map(|s|s.source.as_str())];
  if sources.into_iter().flatten().any(|p|same_path(Path::new(p),path)){return Ok(Some(d));}
 }Ok(None)
}
pub fn rename(root:&Path,id:&str,label:&str)->Result<Summary,String>{
 let label=label.trim();if label.is_empty()||label.chars().count()>100{return Err("练习名称应为1–100个字符".into());}
 let mut d=read(root,id)?;d.label=Some(label.into());write(root,&d)?;Ok(d.summary())
}
pub fn duplicate(root:&Path,id:&str)->Result<Draft,String>{
 let mut d=read(root,id)?;d.label=Some(format!("{} · 副本",d.summary().title));d.id=new_id();d.updated_at=now();d.last_opened_at=Some(now());d.project_path=None;d.dirty=true;d.variant=true;write(root,&d)?;Ok(d)
}
pub fn remove(root:&Path,id:&str)->Result<(),String>{
 read(root,id)?;fs::remove_file(root.join(format!("{id}.json"))).map_err(|e|e.to_string())
}
