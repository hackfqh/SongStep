use rap_audio::project::Project;
use rap_audio::song::{discover, parse_lyrics};

#[test]
fn lrc_handles_offsets_repeated_stamps_metadata_and_blank_endings() {
    let parsed = parse_lyrics("\u{feff}[ar:测试]\n[offset:100]\n[00:03.00][00:01.00]甲\n[00:01.00]乙\n[00:04.00]\n[00:08.00]丙", 12.0).unwrap();
    assert_eq!(parsed.lines.len(), 3);
    assert_eq!(parsed.lines[0].start, 1.1);
    assert_eq!(parsed.lines[0].text, "甲 / 乙");
    assert_eq!(parsed.lines[1].end, 4.1);
    assert_eq!(parsed.lines[2].end, 12.0);
    assert!(!parsed.lines[0].confirmed);
}
#[test]
fn lyrics_reject_out_of_range_and_keep_plain_text_as_unplaced_draft() {
    assert!(parse_lyrics("[01:00.00]越界", 12.0).is_err());
    assert!(parse_lyrics("[00:01.00]正常\n[01:00.00]越界", 12.0).is_err());
    let parsed = parse_lyrics("第一句\n第二句", 12.0).unwrap();
    assert!(parsed.lines.is_empty());
    assert_eq!(parsed.draft, "第一句\n第二句");
    assert!(parse_lyrics("[offset:no]\n[00:01]甲", 12.0).is_err());
}
#[test]
fn song_data_validates_ranges_without_changing_legacy_projects() {
    let mut p = Project::new("a.wav".into(), 12.0, 120.0, 0.0);
    let original = serde_json::to_value(&p).unwrap();
    let mut legacy = original.clone();
    legacy.as_object_mut().unwrap().remove("song");
    assert!(
        serde_json::from_value::<Project>(legacy)
            .unwrap()
            .song
            .is_none()
    );
    let mut song = rap_audio::song::Song::default();
    song.lines = parse_lyrics("[00:01]甲\n[00:03]乙", 12.0).unwrap().lines;
    p.song = Some(song);
    assert!(p.validate().is_ok());
    p.song.as_mut().unwrap().lines[0].end = 20.0;
    assert!(p.validate().is_err());
}
#[test]
fn discovery_normalizes_nbsp_and_refuses_ambiguous_originals() {
    let root = std::env::temp_dir().join(format!("rap-discover-{}", std::process::id()));
    let dir = root.join("On The Way - Artist");
    std::fs::create_dir_all(&dir).unwrap();
    let backing = dir.join("On The Way_带和声伴奏.wav");
    for p in [
        &backing,
        &dir.join("On The Way_去和声人声.wav"),
        &root.join("Artist - On\u{a0}The\u{a0}Way.mp3"),
        &root.join("Artist - On The Way.lrc"),
    ] {
        std::fs::write(p, b"").unwrap();
    }
    let result = discover(&backing).unwrap();
    assert!(result.original.is_some());
    assert!(result.vocal.is_some());
    assert!(result.lyrics.is_some());
    std::fs::write(root.join("Other - On The Way.mp3"), b"").unwrap();
    let result = discover(&backing).unwrap();
    assert!(result.original.is_none());
    assert!(!result.warnings.is_empty());
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn switching_reference_tracks_uses_master_clock_and_offsets_across_sample_rates() {
    use rap_audio::transport::{AudioTrack, Transport};
    let mut t = Transport::new(vec![0.2; 100], 1, 100);
    t.project.volume = 1.0;
    t.project.song = Some(rap_audio::song::Song {
        vocal: Some(rap_audio::song::AudioAsset {
            source: "v.wav".into(),
            offset: 0.1,
        }),
        ..Default::default()
    });
    t.tracks.insert(
        "vocal".into(),
        AudioTrack {
            samples: (0..200).map(|i| i as f32 / 200.0).collect(),
            channels: 1,
            sample_rate: 200,
        },
    );
    t.seek(0.25);
    t.play(false);
    assert!((t.render_frame(100)[0] - 0.2).abs() < 0.001);
    let before = t.position();
    t.set_track("vocal").unwrap();
    assert_eq!(t.position(), before);
    assert!((t.render_frame(100)[0] - 0.36).abs() < 0.001);
    assert!(t.set_track("original").is_err());
    assert_eq!(t.active_track, "vocal");
    t.project.loop_enabled = true;
    t.project.loop_start = 0.25;
    t.project.loop_end = 0.3;
    for _ in 0..10 {
        let _ = t.render_frame(100);
    }
    assert!(t.position() >= 0.25 && t.position() <= 0.3);
}

#[test]
fn decoding_enforces_remaining_multi_track_budget() {
    let path =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/pulse-120.wav");
    assert!(rap_audio::decode::decode_limited(&path, 100).is_err());
    assert!(rap_audio::decode::decode_limited(&path, 1_000_000).is_ok());
}

#[test]
fn overlapping_lyric_edits_are_rejected() {
    let mut song = rap_audio::song::Song::default();
    song.lines = parse_lyrics("[00:01]甲\n[00:02]乙", 10.0).unwrap().lines;
    song.lines[0].end = 3.0;
    assert!(song.validate(10.0).is_err());
}
#[test]
fn unsafe_phrase_skips_loop_count_in_without_erasing_preference() {
    let mut t = rap_audio::transport::Transport::new(vec![0.1; 1000], 1, 100);
    t.project.bpm = 120.0;
    t.project.loop_enabled = true;
    t.project.loop_start = 0.1;
    t.project.loop_end = 0.2;
    t.project.count_each_loop = true;
    t.loop_count_in_allowed = false;
    t.seek(0.19);
    t.play(false);
    for _ in 0..4 {
        t.render_frame(100);
    }
    assert_eq!(t.pre_remaining, 0.0);
    assert!(t.project.count_each_loop);
    t.loop_count_in_allowed = true;
    t.seek(0.19);
    for _ in 0..4 {
        t.render_frame(100);
    }
    assert!(t.pre_remaining > 0.0);
}

#[test]
fn word_times_validate_text_coverage_and_boundaries_and_survive_round_trip() {
    let mut value = serde_json::to_value(
        parse_lyrics("[00:01]甲乙\n[00:03]丙", 10.0).unwrap().lines[0].clone(),
    )
    .unwrap();
    value["words"] = serde_json::json!([
        {"text":"甲","start":1.1,"end":1.4,"score":0.9,"confirmed":false},
        {"text":"乙","start":1.5,"end":2.0,"score":0.8,"confirmed":false}]);
    value["alignment"] = serde_json::json!({"engine":"chinese","status":"ready","reason":"待确认"});
    let mut song = rap_audio::song::Song::default();
    song.lines = vec![serde_json::from_value(value.clone()).unwrap()];
    assert!(song.validate(10.0).is_ok());
    let restored: rap_audio::song::Song =
        serde_json::from_slice(&serde_json::to_vec(&song).unwrap()).unwrap();
    assert_eq!(restored.lines[0].words.as_ref().unwrap()[0].start, 1.1);
    for (key, bad) in [
        ("start", serde_json::json!(0.0)),
        ("text", serde_json::json!("错")),
        ("score", serde_json::json!(2.0)),
    ] {
        let mut bad_value = value.clone();
        bad_value["words"][0][key] = bad;
        song.lines = vec![serde_json::from_value(bad_value).unwrap()];
        assert!(song.validate(10.0).is_err());
    }
}
#[test]
fn changed_lyrics_and_reference_offsets_invalidate_words_but_uniform_shift_can_preserve() {
    use rap_audio::song::{Song, reconcile_alignment};
    let mut song = Song::default();
    song.lines = parse_lyrics("[00:01]甲", 10.0).unwrap().lines;
    song.lines[0].words = Some(vec![rap_audio::song::WordTiming {
        text: "甲".into(),
        start: 1.2,
        end: 1.5,
        score: 0.8,
        confirmed: true,
    }]);
    song.lines[0].alignment = Some(rap_audio::song::Alignment {
        engine: "chinese".into(),
        status: "ready".into(),
        reason: "参考".into(),
    });
    let mut edited = song.clone();
    edited.lines[0].text = "乙".into();
    reconcile_alignment(Some(&song), Some(&mut edited));
    assert!(edited.lines[0].words.is_none());
    let mut shifted = song.clone();
    shifted.lines[0].start += 0.1;
    shifted.lines[0].end += 0.1;
    let w = &mut shifted.lines[0].words.as_mut().unwrap()[0];
    w.start += 0.1;
    w.end += 0.1;
    w.confirmed = false;
    reconcile_alignment(Some(&song), Some(&mut shifted));
    assert!(shifted.lines[0].words.is_some());
    let mut attached = song.clone();
    attached.vocal = Some(rap_audio::song::AudioAsset {
        source: "new.wav".into(),
        offset: 0.0,
    });
    reconcile_alignment(Some(&song), Some(&mut attached));
    assert!(attached.lines[0].words.is_none());
}
