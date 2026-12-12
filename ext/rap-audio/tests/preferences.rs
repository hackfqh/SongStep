use rap_audio::preferences::{self,Preferences};
use std::{fs,path::PathBuf};
fn save(root:&std::path::Path,p:&Preferences)->Result<(),String>{preferences::save_with_default(root,p,&root.join("default-output"))}
fn root(name:&str)->PathBuf{let p=std::env::temp_dir().join(format!("rap-preferences-{}-{name}",std::process::id()));let _=fs::remove_dir_all(&p);fs::create_dir_all(&p).unwrap();fs::canonicalize(p).unwrap()}
#[test]
fn chosen_destination_survives_restart_and_reset_leaves_audio_intact(){
 let root=root("roundtrip");let output=root.join("chosen audio");fs::create_dir(&output).unwrap();fs::write(output.join("backing.wav"),b"keep").unwrap();
 assert!(preferences::load(&root).unwrap().output_directory.is_none());
 save(&root,&Preferences{output_directory:Some(output.clone()),..Preferences::default()}).unwrap();assert_eq!(preferences::load(&root).unwrap().output_directory,Some(output.clone()));
 save(&root,&Preferences::default()).unwrap();assert!(preferences::load(&root).unwrap().output_directory.is_none());assert_eq!(fs::read(output.join("backing.wav")).unwrap(),b"keep");fs::remove_dir_all(root).unwrap();
}
#[test]
fn invalid_directory_or_failed_config_write_preserves_previous_settings(){
 let root=root("invalid");let dir=root.join("audio");fs::create_dir(&dir).unwrap();let p=Preferences{output_directory:Some(dir.clone()),..Preferences::default()};save(&root,&p).unwrap();
 for path in [root.join("absent"),root.join("settings.json"),PathBuf::from("relative")]{assert!(save(&root,&Preferences{output_directory:Some(path),..Preferences::default()}).is_err());assert_eq!(preferences::load(&root).unwrap().output_directory,Some(dir.clone()));}
 fs::rename(root.join("settings.json"),root.join("old.json")).unwrap();fs::create_dir(root.join("settings.json")).unwrap();assert!(save(&root,&Preferences::default()).is_err());assert_eq!(serde_json::from_slice::<Preferences>(&fs::read(root.join("old.json")).unwrap()).unwrap().output_directory,Some(dir));fs::remove_dir_all(root).unwrap();
}
#[test]
fn malformed_config_errors_instead_of_silently_using_default(){let root=root("malformed");fs::write(root.join("settings.json"),b"broken").unwrap();assert!(preferences::load(&root).is_err());fs::remove_dir_all(root).unwrap();}
#[test]
fn disconnected_custom_destination_never_falls_back_or_recreates_volume(){
 let root=root("disconnect");let custom=root.join("external");let fallback=root.join("default");fs::create_dir(&custom).unwrap();
 save(&root,&Preferences{output_directory:Some(custom.clone()),..Preferences::default()}).unwrap();
 assert_eq!(preferences::resolve_output(&root,&fallback).unwrap(),custom);
 fs::remove_dir(&custom).unwrap();assert!(preferences::resolve_output(&root,&fallback).is_err());assert!(!custom.exists());assert!(!fallback.exists());
 save(&root,&Preferences::default()).unwrap();assert_eq!(preferences::resolve_output(&root,&fallback).unwrap(),fallback);fs::remove_dir_all(root).unwrap();
}
#[test]
fn reset_validates_default_before_replacing_working_custom_setting(){
 let root=root("bad-default");let custom=root.join("audio");fs::create_dir(&custom).unwrap();let default=root.join("default-is-file");fs::write(&default,b"file").unwrap();
 preferences::save_with_default(&root,&Preferences{output_directory:Some(custom.clone()),..Preferences::default()},&default).unwrap();
 assert!(preferences::save_with_default(&root,&Preferences::default(),&default).is_err());assert_eq!(preferences::load(&root).unwrap().output_directory,Some(custom));fs::remove_dir_all(root).unwrap();
}
#[test]
fn output_device_roundtrip_and_old_settings_keep_system_default(){
 let root=root("device");fs::write(root.join("settings.json"),br#"{"outputDirectory":null}"#).unwrap();assert!(preferences::load(&root).unwrap().output_device.is_none());
 let p=Preferences{output_directory:None,output_device:Some("USB 声卡".into())};save(&root,&p).unwrap();assert_eq!(preferences::load(&root).unwrap().output_device.as_deref(),Some("USB 声卡"));
 save(&root,&Preferences::default()).unwrap();assert!(preferences::load(&root).unwrap().output_device.is_none());fs::remove_dir_all(root).unwrap();
}
