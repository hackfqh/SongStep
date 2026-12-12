//! Operating-system boundaries shared by every feature. No shell interpolation.
use std::{path::{Path,PathBuf},process::Command};
#[derive(Clone,Copy,Debug,PartialEq,Eq)]pub enum System{Mac,Windows,Unix}
pub fn system()->System{if cfg!(target_os="windows"){System::Windows}else if cfg!(target_os="macos"){System::Mac}else{System::Unix}}
pub fn directories(os:System,home:Option<&Path>,local:Option<&Path>)->Result<(PathBuf,PathBuf),String>{
 if os==System::Windows{
  let base=local.map(Path::to_path_buf).or_else(||home.map(|h|h.join("AppData/Local"))).ok_or("无法定位 Windows 用户数据目录")?.join("Rap Beat");
  return Ok((base.clone(),base.join("cache")));
 }
 let h=home.ok_or("无法定位用户数据目录")?;
 Ok(if os==System::Mac{(h.join("Library/Application Support/dev.rapbeat.practice"),h.join("Library/Caches/dev.rapbeat.practice"))}else{(h.join(".local/share/rap-beat"),h.join(".cache/rap-beat"))})
}
fn roots()->Result<(PathBuf,PathBuf),String>{let home=std::env::var_os(if system()==System::Windows{"USERPROFILE"}else{"HOME"}).map(PathBuf::from);let local=std::env::var_os("LOCALAPPDATA").map(PathBuf::from);directories(system(),home.as_deref(),local.as_deref())}
pub fn data_root()->Result<PathBuf,String>{Ok(roots()?.0)}
pub fn cache_root()->Result<PathBuf,String>{Ok(roots()?.1)}
pub fn resources_for(os:System,exe:&Path)->Result<PathBuf,String>{let parent=exe.parent().ok_or("程序目录无效")?;Ok(if os==System::Mac{parent.parent().ok_or("应用目录无效")?.join("Resources")}else{parent.join("resources")})}
pub fn python_in(os:System,root:&Path,development:bool)->PathBuf{root.join(if os==System::Windows{if development{"Scripts/python.exe"}else{"python/python.exe"}}else if development{"bin/python"}else{"python/bin/python3.11"})}
#[derive(Debug)]pub struct ModelRuntime{pub python:PathBuf,pub worker:PathBuf,pub weights:PathBuf,pub site:Option<PathBuf>,pub nltk:PathBuf}
pub fn resolve_runtime(os:System,resources:&Path,source:&Path,kind:&str)->Result<ModelRuntime,String>{resolve_runtime_mode(os,resources,source,kind,false)}
pub fn resolve_runtime_mode(os:System,resources:&Path,source:&Path,kind:&str,development:bool)->Result<ModelRuntime,String>{
 let (bundle,worker,env,models)=match kind{"beat"=>("beat-runtime","worker.py","beat-python","beat-models"),"align"=>("beat-runtime","align_worker.py","align-python","align-models"),"separate"=>("separation-runtime","separate_worker.py","separate-python","separate-models"),_=>return Err("未知模型运行环境".into())};
 let root=resources.join(bundle);
 if !development{
  let python=python_in(os,&root,false);
  if !python.is_file()||!root.join(worker).is_file()||!root.join("site-packages").is_dir(){return Err(format!("{kind} 运行环境缺失，请重新安装完整应用"));}
  let weights=if kind=="separate"{data_root()?.join("separation-models")}else{root.join(if kind=="align"{"alignment-models"}else{"models"})};
  return Ok(ModelRuntime{python,worker:root.join(worker),weights,site:Some(root.join("site-packages")),nltk:root.join("nltk-data")});
 }
 let python=python_in(os,&source.join(".tools").join(env),true);
 if !python.is_file(){return Err(format!("{kind} 运行环境尚未安装，请运行对应系统的 setup 脚本或安装完整应用"));}
 Ok(ModelRuntime{python,worker:source.join("analysis").join(worker),weights:source.join(".tools").join(models),site:None,nltk:source.join(".tools/nltk-data")})
}
pub fn model_runtime(kind:&str)->Result<ModelRuntime,String>{let exe=std::env::current_exe().map_err(|e|e.to_string())?;let resources=resources_for(system(),&exe)?;let source=Path::new(env!("CARGO_MANIFEST_DIR")).parent().and_then(Path::parent).ok_or("源码目录无效")?;resolve_runtime_mode(system(),&resources,source,kind,cfg!(debug_assertions))}
pub fn python_command(python:&Path)->Command{let mut cmd=Command::new(python);cmd.env_remove("PYTHONHOME");cmd.env("PYTHONUTF8","1").env("PYTHONIOENCODING","utf-8");
 #[cfg(target_os="windows")]{use std::os::windows::process::CommandExt;cmd.creation_flags(0x08000000);}
 cmd
}
pub fn open_path(path:&Path,reveal:bool)->Result<(),String>{
 if !path.exists(){return Err("文件或文件夹不存在，请重新定位".into());}
 #[cfg(target_os="macos")]{let mut cmd=Command::new("open");if reveal{cmd.arg("-R");}if !cmd.arg(path).status().map_err(|e|e.to_string())?.success(){return Err("无法打开文件位置".into());}}
 #[cfg(target_os="windows")]{let mut cmd=Command::new("explorer.exe");if reveal{cmd.arg(format!("/select,{}",path.display()));}else{cmd.arg(path);}cmd.spawn().map_err(|e|e.to_string())?;}
 #[cfg(not(any(target_os="macos",target_os="windows")))]{Command::new("xdg-open").arg(if reveal{path.parent().unwrap_or(path)}else{path}).spawn().map_err(|e|e.to_string())?;}
 Ok(())
}
