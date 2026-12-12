use rap_audio::platform::{self,System};
use std::path::{Path,PathBuf};
#[test]fn directories_preserve_mac_and_work_without_home_on_windows(){
 let home=Some(Path::new("/Users/test"));
 assert_eq!(platform::directories(System::Mac,home,None).unwrap(),(PathBuf::from("/Users/test/Library/Application Support/dev.rapbeat.practice"),PathBuf::from("/Users/test/Library/Caches/dev.rapbeat.practice")));
 assert_eq!(platform::directories(System::Windows,None,Some(Path::new("C:/Users/中文/AppData/Local"))).unwrap().0,PathBuf::from("C:/Users/中文/AppData/Local/Rap Beat"));
 assert_eq!(platform::directories(System::Windows,Some(Path::new("C:/Users/test")),None).unwrap().0,PathBuf::from("C:/Users/test/AppData/Local/Rap Beat"));
 assert!(platform::directories(System::Windows,None,None).is_err());
}
#[test]fn packaged_and_development_interpreters_resolve_per_system(){
 assert_eq!(platform::resources_for(System::Mac,Path::new("/Apps/Rap Beat.app/Contents/MacOS/RapBeat")).unwrap(),PathBuf::from("/Apps/Rap Beat.app/Contents/Resources"));
 assert_eq!(platform::resources_for(System::Windows,Path::new("C:/Program Files/Rap Beat/Rap Beat.exe")).unwrap(),PathBuf::from("C:/Program Files/Rap Beat/resources"));
 assert_eq!(platform::python_in(System::Windows,Path::new("runtime"),false),PathBuf::from("runtime/python/python.exe"));
 assert_eq!(platform::python_in(System::Windows,Path::new("venv"),true),PathBuf::from("venv/Scripts/python.exe"));
 assert_eq!(platform::python_in(System::Mac,Path::new("runtime"),false),PathBuf::from("runtime/python/bin/python3.11"));
 let root=std::env::temp_dir().join(format!("rap-runtime-{}",std::process::id()));let _=std::fs::remove_dir_all(&root);std::fs::create_dir_all(root.join("resources")).unwrap();
 assert!(platform::resolve_runtime(System::Windows,&root.join("resources"),&root,"beat").unwrap_err().contains("运行环境"));
 std::fs::remove_dir_all(root).unwrap();
}
#[test]fn python_children_force_utf8(){let cmd=platform::python_command(Path::new("python"));let env=cmd.get_envs().collect::<Vec<_>>();assert!(env.iter().any(|(k,v)|*k=="PYTHONUTF8"&&*v==Some(std::ffi::OsStr::new("1"))));}
#[test]fn installed_missing_resources_cannot_fall_back_to_checkout(){
 let root=std::env::temp_dir().join(format!("rap-installed-{}",std::process::id()));let _=std::fs::remove_dir_all(&root);let env=root.join(".tools/beat-python");std::fs::create_dir_all(env.join("Scripts")).unwrap();std::fs::write(env.join("Scripts/python.exe"),b"python").unwrap();
 assert!(platform::resolve_runtime(System::Windows,&root.join("missing-resources"),&root,"beat").is_err());
 std::fs::remove_dir_all(root).unwrap();
}
