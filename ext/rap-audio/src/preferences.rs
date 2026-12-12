//! Application preferences, independent of project/draft and model storage.
use serde::{Deserialize,Serialize};
use std::{fs::{self,OpenOptions},io::Write,path::{Path,PathBuf}};
#[derive(Clone,Default,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Preferences{pub output_directory:Option<PathBuf>,#[serde(default)]pub output_device:Option<String>}
pub fn data_root()->Result<PathBuf,String>{crate::platform::data_root()}
pub fn config_root()->Result<PathBuf,String>{Ok(std::env::var_os("RAP_SETTINGS_DIR").map(PathBuf::from).unwrap_or(data_root()?))}
pub fn default_output()->Result<PathBuf,String>{Ok(data_root()?.join("separated"))}
pub fn load(root:&Path)->Result<Preferences,String>{
 let bytes=match fs::read(root.join("settings.json")){Ok(b)=>b,Err(e)if e.kind()==std::io::ErrorKind::NotFound=>return Ok(Preferences::default()),Err(e)=>return Err(format!("无法读取设置：{e}"))};
 if bytes.len()>16384{return Err("设置文件过大".into());}
 let p:Preferences=serde_json::from_slice(&bytes).map_err(|e|format!("设置文件有误：{e}"))?;
 if p.output_directory.as_ref().is_some_and(|p|!p.is_absolute()){return Err("保存路径必须是完整路径".into());}Ok(p)
}
pub fn validate_directory(path:&Path)->Result<PathBuf,String>{
 if !path.is_absolute()||!path.is_dir(){return Err("保存文件夹不存在，请重新选择已连接磁盘上的文件夹".into());}
 let canonical=fs::canonicalize(path).map_err(|e|format!("无法访问保存文件夹：{e}"))?;
 let probe=canonical.join(format!(".rap-write-check-{}",crate::drafts::new_id()));
 let result=(||{let mut f=OpenOptions::new().write(true).create_new(true).open(&probe).map_err(|e|format!("保存文件夹不可写：{e}"))?;f.write_all(b"check").and_then(|_|f.sync_all()).map_err(|e|format!("保存文件夹写入失败：{e}"))})();
 let _=fs::remove_file(probe);result?;Ok(canonical)
}
pub fn save(root:&Path,p:&Preferences)->Result<(),String>{save_with_default(root,p,&default_output()?)}
pub fn save_with_default(root:&Path,p:&Preferences,default:&Path)->Result<(),String>{
 if p.output_directory.is_none(){fs::create_dir_all(default).map_err(|e|format!("无法创建默认保存目录：{e}"))?;validate_directory(default)?;}
 let p=Preferences{output_directory:p.output_directory.as_deref().map(validate_directory).transpose()?,output_device:p.output_device.clone()};
 fs::create_dir_all(root).map_err(|e|format!("无法创建设置目录：{e}"))?;
 let temp=root.join(format!(".settings-{}.tmp",crate::drafts::new_id()));
 let result=(||{let mut f=OpenOptions::new().write(true).create_new(true).open(&temp).map_err(|e|e.to_string())?;f.write_all(&serde_json::to_vec_pretty(&p).map_err(|e|e.to_string())?).and_then(|_|f.sync_all()).map_err(|e|e.to_string())?;fs::rename(&temp,root.join("settings.json")).map_err(|e|format!("设置保存失败：{e}"))})();
 let _=fs::remove_file(temp);result
}
pub fn output_directory()->Result<PathBuf,String>{
 resolve_output(&config_root()?,&default_output()?)
}
pub fn resolve_output(root:&Path,default:&Path)->Result<PathBuf,String>{
 let p=load(root)?;
 if let Some(path)=p.output_directory{validate_directory(&path)}else{fs::create_dir_all(default).map_err(|e|format!("无法创建默认保存目录：{e}"))?;validate_directory(default)}
}
pub fn snapshot()->Result<serde_json::Value,String>{let p=load(&config_root()?)?;let default=default_output()?;Ok(serde_json::json!({"outputDirectory":p.output_directory.as_ref().unwrap_or(&default),"customDirectory":p.output_directory,"outputDevice":p.output_device,"defaultDirectory":default}))}
