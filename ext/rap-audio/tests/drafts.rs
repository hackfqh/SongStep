use rap_audio::{drafts::{self,Draft},project::Project};
use std::{fs,path::PathBuf};
fn root(name:&str)->PathBuf{let p=std::env::temp_dir().join(format!("rap-drafts-{}-{name}",std::process::id()));let _=fs::remove_dir_all(&p);fs::create_dir_all(&p).unwrap();p}
fn draft()->Draft{Draft::new("session-one".into(),Project::new("/song.wav".into(),12.,120.,0.),Some("/practice.rapbeat".into()),3.25,true)}
#[test]
fn complete_snapshot_roundtrips_and_does_not_write_user_project(){
 let root=root("roundtrip");let mut d=draft();d.project.mix.vocal_volume=0.15;d.project.markers.push(rap_audio::project::Marker{time:2.,label:"entry".into()});
 drafts::write(&root,&d).unwrap();let read=drafts::read(&root,&d.id).unwrap();assert_eq!(read.position,3.25);assert!(read.dirty);assert_eq!(read.project.mix.vocal_volume,0.15);assert_eq!(read.project_path,d.project_path);
 d.dirty=false;drafts::write(&root,&d).unwrap();assert!(!drafts::read(&root,&d.id).unwrap().dirty);assert_eq!(drafts::list(&root).unwrap().entries.len(),1);
 assert_eq!(fs::read_dir(&root).unwrap().filter_map(Result::ok).filter(|e|e.path().extension().is_some_and(|s|s=="tmp")).count(),0);fs::remove_dir_all(root).unwrap();
}
#[test]
fn corrupt_entries_are_reported_without_hiding_good_drafts_and_bad_write_keeps_old(){
 let root=root("invalid");let mut d=draft();drafts::write(&root,&d).unwrap();fs::write(root.join("bad.json"),b"broken").unwrap();
 let list=drafts::list(&root).unwrap();assert_eq!(list.entries.len(),1);assert_eq!(list.invalid,1);
 d.position=f64::NAN;assert!(drafts::write(&root,&d).is_err());assert_eq!(drafts::read(&root,"session-one").unwrap().position,3.25);
 for id in ["../outside","/tmp/file","", "a/b"]{assert!(drafts::read(&root,id).is_err());}
 fs::remove_dir_all(root).unwrap();
}
#[test]
fn library_keeps_all_entries_and_manages_independent_variants_without_deleting_audio(){
 let root=root("library");let audio=root.join("song.wav");fs::write(&audio,b"audio").unwrap();
 for i in 0..15{let mut d=draft();d.id=format!("entry-{i}");d.project.source=audio.to_string_lossy().into();d.updated_at=i;drafts::write(&root,&d).unwrap();}
 let listing=drafts::list(&root).unwrap();assert_eq!(listing.entries.len(),15);assert_eq!(listing.entries[0].duration,12.);assert_eq!(listing.entries[0].position,3.25);
 let renamed=drafts::rename(&root,"entry-14","  回首练习  ").unwrap();assert_eq!(renamed.title,"回首练习");
 assert!(drafts::rename(&root,"entry-14","  ").is_err());
 let copy=drafts::duplicate(&root,"entry-14").unwrap();assert_ne!(copy.id,"entry-14");assert!(copy.project_path.is_none());assert!(copy.dirty);assert!(copy.variant);assert_eq!(copy.summary().title,"回首练习 · 副本");
 assert_eq!(drafts::find_material(&root,&audio).unwrap().unwrap().id,"entry-14");
 drafts::remove(&root,&copy.id).unwrap();assert!(drafts::read(&root,&copy.id).is_err());assert_eq!(fs::read(audio).unwrap(),b"audio");
 assert!(drafts::remove(&root,"../song").is_err());fs::remove_dir_all(root).unwrap();
}
#[test]
fn legacy_snapshots_load_and_material_alias_survives_changed_source(){
 let root=root("legacy");let mut d=draft();let mut v=serde_json::to_value(&d).unwrap();for key in ["label","material","variant"]{v.as_object_mut().unwrap().remove(key);}
 fs::write(root.join("session-one.json"),serde_json::to_vec(&v).unwrap()).unwrap();assert_eq!(drafts::read(&root,&d.id).unwrap().summary().title,"song.wav");
 d.material=Some("/original.ncm".into());d.project.source="/separated/backing.wav".into();drafts::write(&root,&d).unwrap();
 assert_eq!(drafts::find_material(&root,std::path::Path::new("/original.ncm")).unwrap().unwrap().id,d.id);fs::remove_dir_all(root).unwrap();
}
#[test]
fn open_date_roundtrips_independently_of_save_date_and_legacy_uses_previous_update(){
 let root=root("opened");let mut d=draft();d.last_opened_at=Some(100);d.updated_at=900;drafts::write(&root,&d).unwrap();
 let saved=drafts::read(&root,&d.id).unwrap();assert_eq!(saved.summary().last_opened_at,100);
 let mut v=serde_json::to_value(&d).unwrap();v.as_object_mut().unwrap().remove("lastOpenedAt");fs::write(root.join("session-one.json"),serde_json::to_vec(&v).unwrap()).unwrap();
 assert_eq!(drafts::read(&root,&d.id).unwrap().summary().last_opened_at,900);
 drafts::rename(&root,&d.id,"旧项目").unwrap();assert_eq!(drafts::read(&root,&d.id).unwrap().summary().last_opened_at,900);fs::remove_dir_all(root).unwrap();
}
