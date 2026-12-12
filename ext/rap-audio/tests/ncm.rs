use rap_audio::{ncm,decode};
use std::{path::PathBuf,fs};
fn temp(name:&str)->PathBuf {
    let p=std::env::temp_dir().join(format!("rap-ncm-{}-{name}",std::process::id()));
    let _=fs::remove_dir_all(&p);fs::create_dir_all(&p).unwrap();p
}
#[test]
fn known_container_preserves_exact_flac_bytes_and_repairs_corrupt_cache() {
    let dir=temp("roundtrip");let source=dir.join("song.ncm");
    let original=include_bytes!("../../../tests/fixtures/synthetic.ncm");fs::write(&source,original).unwrap();
    let path=ncm::convert_into(&source,&dir.join("cache")).unwrap();
    assert_eq!(path.extension().unwrap(),"flac");
    assert_eq!(fs::read(&path).unwrap(),include_bytes!("../../../tests/fixtures/ncm-expected.flac"));
    let audio=decode::decode(&path).unwrap();assert_eq!(audio.sample_rate,48000);assert_eq!(audio.mono.len(),60001);
    let same=ncm::convert_into(&source,&dir.join("cache")).unwrap();assert_eq!(same,path);
    fs::write(&path,b"broken").unwrap();
    assert_eq!(ncm::convert_into(&source,&dir.join("cache")).unwrap(),path);
    assert_eq!(fs::read(&path).unwrap(),include_bytes!("../../../tests/fixtures/ncm-expected.flac"));
    assert_eq!(fs::read(&source).unwrap(),original);
    fs::remove_dir_all(dir).unwrap();
}
#[test]
fn absent_metadata_and_empty_artwork_are_supported() {
    let dir=temp("no-meta");let original=include_bytes!("../../../tests/fixtures/synthetic.ncm");
    let mut data=original[..62].to_vec();data.extend_from_slice(&[0;17]);data.extend_from_slice(&original[129..]);
    let source=dir.join("plain.ncm");fs::write(&source,data).unwrap();
    let path=ncm::convert_into(&source,&dir.join("cache")).unwrap();
    assert_eq!(fs::read(path).unwrap(),include_bytes!("../../../tests/fixtures/ncm-expected.flac"));
    fs::remove_dir_all(dir).unwrap();
}
#[test]
fn malformed_lengths_keys_and_truncation_fail_without_publishing() {
    let dir=temp("malformed");let source=dir.join("bad.ncm");let cache=dir.join("cache");
    let valid=include_bytes!("../../../tests/fixtures/synthetic.ncm");
    for size in [0,8,10,13,14,40,100,129,10000,valid.len()-1] {
        fs::write(&source,&valid[..size]).unwrap();assert!(ncm::convert_into(&source,&cache).is_err(),"{size}");
    }
    let mut huge=valid.to_vec();huge[10..14].copy_from_slice(&u32::MAX.to_le_bytes());
    fs::write(&source,huge).unwrap();assert!(ncm::convert_into(&source,&cache).is_err());
    let mut wrong=valid.to_vec();wrong[15]^=1;
    fs::write(&source,wrong).unwrap();assert!(ncm::convert_into(&source,&cache).is_err());
    if cache.exists(){assert!(fs::read_dir(&cache).unwrap().all(|e|e.unwrap().file_name()==".locks"));}
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn concurrent_imports_share_complete_cache_without_abandoned_stages() {
    let dir=temp("parallel");let source=dir.join("song.ncm");let cache=dir.join("cache");
    fs::write(&source,include_bytes!("../../../tests/fixtures/synthetic.ncm")).unwrap();
    let barrier=std::sync::Arc::new(std::sync::Barrier::new(16));
    let threads:Vec<_>=(0..16).map(|_|{
        let (source,cache,barrier)=(source.clone(),cache.clone(),barrier.clone());
        std::thread::spawn(move||{barrier.wait();ncm::convert_into(&source,&cache)})
    }).collect();
    let results:Vec<_>=threads.into_iter().map(|t|t.join().unwrap()).collect();
    assert!(results.iter().all(Result::is_ok),"{results:?}");
    let path=results[0].as_ref().unwrap();
    assert!(results.iter().all(|r|r.as_ref().unwrap()==path));
    assert_eq!(fs::read(path).unwrap(),include_bytes!("../../../tests/fixtures/ncm-expected.flac"));
    assert!(!fs::read_dir(&cache).unwrap().any(|e|{
        let name=e.unwrap().file_name().to_string_lossy().into_owned();
        name.starts_with(".import-")||name.starts_with(".old-")
    }));
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn mp3_payload_checks_declared_frames_and_partial_tail() {
    let dir=temp("mp3");let source=dir.join("song.ncm");let cache=dir.join("cache");
    let valid=include_bytes!("../../../tests/fixtures/synthetic-mp3.ncm");
    fs::write(&source,valid).unwrap();
    let path=ncm::convert_into(&source,&cache).unwrap();
    assert_eq!(fs::read(&path).unwrap(),include_bytes!("../../../tests/fixtures/synthetic.mp3"));
    // 79 container bytes + 417-byte Xing frame + 626-byte first audio frame.
    for size in [1122,valid.len()/2,valid.len()-1] {
        fs::write(&source,&valid[..size]).unwrap();
        assert!(ncm::convert_into(&source,&cache).is_err(),"truncated MP3 at {size}");
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn mp3_without_frame_count_accepts_complete_stream_but_rejects_half_frame() {
    let dir=temp("mp3-no-count");let path=dir.join("audio.mp3");
    // Remove the 417-byte Xing frame: a legal untagged VBR stream whose duration
    // Symphonia can only estimate. Do not compare that estimate with decoded PCM.
    let bytes=&include_bytes!("../../../tests/fixtures/synthetic.mp3")[417..];
    fs::write(&path,bytes).unwrap();assert!(decode::decode_complete(&path).is_ok());
    fs::write(&path,&bytes[..bytes.len()-1]).unwrap();assert!(decode::decode_complete(&path).is_err());
    fs::remove_dir_all(dir).unwrap();
}
