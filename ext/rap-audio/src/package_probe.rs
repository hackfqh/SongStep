//! Explicit release-package diagnostic, activated only by RAP_PACKAGE_SMOKE.
use serde_json::{Value,json};
pub fn run()->Result<Value,String>{
 let mut runtimes=Vec::new();
 for kind in ["beat","align","separate"]{
  let r=crate::platform::model_runtime(kind)?;
  let modules=match kind{"beat"=>"import torch,soundfile,beat_this","align"=>"import torch,stable_whisper,whisperx",_=>"import torch,audio_separator,soundfile"};
  let mut cmd=crate::platform::python_command(&r.python);cmd.args(["-c",modules]).env("PYTHONNOUSERSITE","1").env("PYTHONDONTWRITEBYTECODE","1");if let Some(site)=&r.site{cmd.env("PYTHONPATH",site);}else{cmd.env_remove("PYTHONPATH");}
  let output=cmd.output().map_err(|e|e.to_string())?;if !output.status.success(){return Err(format!("{kind}: {}",String::from_utf8_lossy(&output.stderr)));}
  runtimes.push(json!({"kind":kind,"python":r.python,"worker":r.worker,"site":r.site}));
 }
 // A real decoder + fast analyzer + model route, without an audio device.
 let root=crate::platform::cache_root()?.join(format!("package-probe-{}",crate::drafts::new_id()));std::fs::create_dir_all(&root).map_err(|e|e.to_string())?;
 let result=(||{
  let path=root.join("probe.wav");std::fs::write(&path,include_bytes!("../../../tests/fixtures/pulse-120.wav")).map_err(|e|e.to_string())?;
  let audio=crate::decode::decode(&path)?;let fast=crate::analysis::analyze(&audio.mono,audio.sample_rate);let model=crate::engines::detect(&path,"small",&fast)?;
  let preferences=crate::preferences::snapshot()?;let drafts=crate::drafts::list(&crate::drafts::root()?)?;
  Ok(json!({"ok":true,"system":std::env::consts::OS,"runtimes":runtimes,"fastBpm":fast.bpm,"modelBpm":model.bpm,"preferences":preferences,"draftCount":drafts.entries.len()}))
 })();let _=std::fs::remove_dir_all(&root);result
}
pub fn launch_if_requested(){
 let Some(path)=std::env::var_os("RAP_PACKAGE_SMOKE")else{return;};
 let result=run();let ok=result.is_ok();let report=match result{Ok(v)=>v,Err(e)=>json!({"ok":false,"error":e})};
 let written=std::fs::write(path,serde_json::to_vec_pretty(&report).unwrap()).is_ok();
 std::process::exit(if ok&&written{0}else{1});
}
