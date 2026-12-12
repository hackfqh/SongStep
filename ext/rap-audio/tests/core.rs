use rap_audio::{analysis, project::Project, transport::Transport};

fn clicks(bpm: f64, offset: f64, duration: f64, rate: u32) -> Vec<f32> {
    let mut audio = vec![0.0; (duration * rate as f64) as usize];
    let mut beat = 0;
    loop {
        let start = ((offset + beat as f64 * 60.0 / bpm) * rate as f64) as usize;
        if start >= audio.len() {
            break;
        }
        for j in 0..(rate / 50) as usize {
            if start + j < audio.len() {
                audio[start + j] = (j as f32 * 1.73).sin()
                    * (-(j as f32) / (rate as f32 * 0.004)).exp()
                    * if beat % 4 == 0 { 1.0 } else { 0.6 };
            }
        }
        beat += 1;
    }
    audio
}

#[test]
fn analyzes_click_tempos_and_offset() {
    for bpm in [72.0, 90.0, 120.0, 150.0] {
        let result = analysis::analyze(&clicks(bpm, 0.23, 24.0, 16000), 16000);
        assert!((result.bpm - bpm).abs() < 1.5, "{bpm}: {}", result.bpm);
        assert!(
            (result.offset - 0.23).abs() < 0.05,
            "{bpm}: offset {}",
            result.offset
        );
        assert!(result.confidence > 0.3);
        assert!(!result.waveform.is_empty());
    }
}

#[test]
fn silence_and_short_input_are_uncertain() {
    for audio in [vec![], vec![0.0; 16000 * 8], vec![0.8; 20]] {
        let result = analysis::analyze(&audio, 16000);
        assert_eq!(result.confidence, 0.0);
    }
}

#[test]
fn rejects_invalid_project_settings() {
    let mut p = Project::new("song.wav".into(), 10.0, 90.0, 0.0);
    p.bpm = f64::NAN;
    assert!(p.validate().is_err());
    p.bpm = 90.0;
    p.loop_start = 8.0;
    p.loop_end = 2.0;
    assert!(p.validate().is_err());
    p.loop_start = 0.0;
    p.loop_end = 10.0;
    p.version = 99;
    assert!(p.validate().is_err());
}

#[test]
fn loops_at_audio_frame_boundary_without_dropping_samples() {
    let mut t = Transport::new(vec![0.1, 0.2, 0.3, 0.4], 1, 4);
    t.project.volume = 1.0;
    t.project.loop_start = 0.25;
    t.project.loop_end = 0.75;
    t.project.loop_enabled = true;
    t.play(false);
    let output: Vec<f32> = (0..6).map(|_| t.render_frame(4)[0]).collect();
    assert_eq!(output, vec![0.2, 0.3, 0.2, 0.3, 0.2, 0.3]);
}

#[test]
fn pause_and_seek_and_count_in_preserve_sample_clock() {
    let mut t = Transport::new(vec![0.2; 1000], 1, 100);
    t.project.bpm = 120.0;
    t.seek(3.0);
    t.play(true);
    for _ in 0..200 {
        t.render_frame(100);
    }
    assert!((t.position() - 3.0).abs() < 0.001);
    t.render_frame(100);
    assert!((t.position() - 3.01).abs() < 0.001);
    t.pause();
    for _ in 0..30 {
        assert_eq!(t.render_frame(100)[0], 0.0);
    }
    assert!((t.position() - 3.01).abs() < 0.001);
    t.seek(200.0);
    assert!((t.position() - 10.0).abs() < 0.001);
}

#[test]
fn project_round_trip_preserves_markers() {
    let mut p = Project::new("/missing/song.wav".into(), 20.0, 90.0, 0.23);
    p.markers.push(rap_audio::project::Marker {
        time: 4.23,
        label: "第一句".into(),
    });
    let restored: Project = serde_json::from_str(&serde_json::to_string(&p).unwrap()).unwrap();
    restored.validate().unwrap();
    assert_eq!(restored.markers[0].label, "第一句");
    assert_eq!(restored.source, "/missing/song.wav");
}

#[test]
fn decodes_real_wav_and_rejects_corrupt_audio() {
    let file = std::env::temp_dir().join(format!("rap-beat-test-{}.wav", std::process::id()));
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 16000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(&file, spec).unwrap();
    for _ in 0..16000 {
        writer.write_sample(16384_i16).unwrap();
        writer.write_sample(-8192_i16).unwrap();
    }
    writer.finalize().unwrap();
    let audio = rap_audio::decode::decode(&file).unwrap();
    assert_eq!(audio.channels, 2);
    assert_eq!(audio.mono.len(), 16000);
    assert!((audio.mono[0] - 0.125).abs() < 0.001);
    std::fs::write(&file, b"broken wav").unwrap();
    assert!(rap_audio::decode::decode(&file).is_err());
    std::fs::remove_file(file).unwrap();
}

#[test]
fn metronome_follows_seek_and_loop_clock() {
    let mut t = Transport::new(vec![0.0; 10000], 1, 1000);
    t.project.bpm = 120.0;
    t.project.metronome = true;
    t.project.count_in = false;
    t.play(false);
    let audio: Vec<f32> = (0..600).map(|_| t.render_frame(1000)[0]).collect();
    assert!(audio[1..20].iter().any(|x| x.abs() > 0.01));
    assert!(audio[100..490].iter().all(|x| *x == 0.0));
    assert!(audio[501..520].iter().any(|x| x.abs() > 0.01));
    t.seek(0.25);
    let audio: Vec<f32> = (0..100).map(|_| t.render_frame(1000)[0]).collect();
    assert!(audio.iter().all(|x| *x == 0.0));
}

#[test]
fn each_loop_count_in_holds_the_loop_start_before_resuming() {
    let mut t = Transport::new(vec![0.2; 1000], 1, 100);
    t.project.bpm = 120.0;
    t.project.loop_start = 1.0;
    t.project.loop_end = 2.0;
    t.project.loop_enabled = true;
    t.project.count_each_loop = true;
    t.project.click_volume = 0.0;
    t.play(false);
    for _ in 0..100 {
        t.render_frame(100);
    }
    // The next frame enters a two-second, four-beat count-in.
    for _ in 0..200 {
        assert_eq!(t.render_frame(100), [0.0, 0.0]);
    }
    assert!((t.position() - 1.0).abs() < 0.001);
    assert!(t.render_frame(100)[0] > 0.0);
    assert!((t.position() - 1.01).abs() < 0.001);
}

#[test]
fn nonuniform_grid_uses_actual_beats_and_downbeats() {
    use rap_audio::grid::BeatGrid;
    let grid = BeatGrid {
        beats: vec![0.2, 0.7, 1.23, 1.72, 2.25, 2.76],
        downbeats: vec![0.2, 2.25],
    };
    grid.validate(3.0).unwrap();
    assert!((grid.beat_at(1.23) - 2.0).abs() < 1e-9);
    assert!((grid.time_at(2.5) - 1.475).abs() < 1e-9);
    assert_eq!(grid.beat_in_bar(2.26), Some(0));
    assert_eq!(grid.bar_number(2.26), 2);
    assert!(grid.is_downbeat(4));
    assert_eq!(grid.bar_number(0.1), 0);
}

#[test]
fn rejects_bad_grid_and_reads_legacy_project_without_new_fields() {
    use rap_audio::grid::BeatGrid;
    for grid in [
        BeatGrid {
            beats: vec![0.3, 0.2],
            downbeats: vec![],
        },
        BeatGrid {
            beats: vec![0.2, 0.7],
            downbeats: vec![0.5],
        },
        BeatGrid {
            beats: vec![0.2, f64::NAN],
            downbeats: vec![],
        },
    ] {
        assert!(grid.validate(2.0).is_err());
    }
    let original = Project::new("a.wav".into(), 10.0, 90.0, 0.0);
    let mut value = serde_json::to_value(original).unwrap();
    for key in ["engine", "grid", "detection"] {
        value.as_object_mut().unwrap().remove(key);
    }
    let p: Project = serde_json::from_value(value).unwrap();
    p.validate().unwrap();
    assert_eq!(p.engine, "fast");
    assert!(p.grid.is_none());
}

#[test]
fn model_metronome_fires_at_nonuniform_beats_and_not_uniform_bpm() {
    use rap_audio::grid::BeatGrid;
    let mut t = Transport::new(vec![0.0; 2000], 1, 1000);
    t.project.bpm = 120.0;
    t.project.grid = Some(BeatGrid {
        beats: vec![0.2, 0.73, 1.21, 1.78],
        downbeats: vec![0.2],
    });
    t.project.metronome = true;
    t.play(false);
    let output: Vec<f32> = (0..900).map(|_| t.render_frame(1000)[0]).collect();
    assert!(output[201..220].iter().any(|x| x.abs() > 0.01));
    assert!(output[731..750].iter().any(|x| x.abs() > 0.01));
    assert!(output[490..520].iter().all(|x| *x == 0.0));
}
