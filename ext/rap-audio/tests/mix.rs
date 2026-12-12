use rap_audio::{
    project::Project,
    song::{AudioAsset, Song},
    transport::{AudioTrack, Transport},
};
fn mixer() -> Transport {
    let mut t = Transport::new(vec![0.4; 100], 1, 100);
    t.project.volume = 1.;
    t.project.song = Some(Song {
        vocal: Some(AudioAsset {
            source: "v.wav".into(),
            offset: 0.1,
        }),
        ..Default::default()
    });
    t.tracks.insert(
        "vocal".into(),
        AudioTrack {
            samples: (0..200).map(|i| i as f32 / 200.).collect(),
            channels: 1,
            sample_rate: 200,
        },
    );
    t
}
#[test]
fn mix_sums_offset_tracks_and_independent_gains_without_moving_clock() {
    let mut t = mixer();
    t.seek(0.2);
    t.set_track("mix").unwrap();
    assert_eq!(t.position(), 0.2);
    t.play(false);
    let sample = t.render_frame(100)[0];
    assert!((sample - (0.4 * 0.8 + 0.3 * 0.25)).abs() < 0.00001);
    t.project.mix.vocal_muted = true;
    let p = t.position();
    assert!((t.render_frame(100)[0] - 0.32).abs() < 0.00001);
    assert!(t.position() > p);
    t.project.mix.vocal_muted = false;
    t.project.mix.backing_muted = true;
    t.project.volume = 0.5;
    assert!((t.render_frame(100)[0] - (0.32 * 0.25 * 0.5)).abs() < 0.00001);
    t.project.mix.backing_muted = false;
    t.set_track("vocal").unwrap();
    assert!(!t.project.mix.enabled);
    t.project.mix.vocal_muted = true;
    t.seek(0.2);
    assert!((t.render_frame(100)[0] - 0.15).abs() < 0.00001);
    t.set_track("mix").unwrap();
    assert_eq!(t.project.mix.vocal_volume, 0.25);
}
#[test]
fn mix_loops_both_tracks_and_count_in_holds_master_position() {
    let mut t = mixer();
    t.project.mix.backing_volume = 0.;
    t.project.mix.vocal_volume = 1.;
    t.set_track("mix").unwrap();
    t.project.loop_enabled = true;
    t.project.loop_start = 0.2;
    t.project.loop_end = 0.3;
    t.project.click_volume = 0.;
    t.project.bpm = 120.;
    t.seek(0.3);
    t.play(false);
    assert!((t.render_frame(100)[0] - 0.3).abs() < 0.00001);
    t.seek(0.2);
    t.play(true);
    for _ in 0..200 {
        assert_eq!(t.render_frame(100), [0., 0.]);
    }
    assert!((t.position() - 0.2).abs() < 0.00001);
    assert!((t.render_frame(100)[0] - 0.3).abs() < 0.00001);
}
#[test]
fn mix_interpolates_fractional_frames_with_three_different_sample_rates() {
    let mut t = mixer();
    t.samples = (0..100).map(|i| i as f32 / 100.).collect();
    let vocal = t.tracks.get_mut("vocal").unwrap();
    vocal.sample_rate = 150;
    vocal.samples = (0..150).map(|i| i as f32 / 150.).collect();
    t.project.song.as_mut().unwrap().vocal.as_mut().unwrap().offset = 0.003;
    t.project.mix.backing_volume = 0.6;
    t.project.mix.vocal_volume = 0.4;
    t.project.volume = 0.7;
    t.seek(0.203);
    t.set_track("mix").unwrap();
    t.play(false);
    for frame in 0..8 {
        let time = 0.203 + frame as f64 / 120.;
        let expected = (time * 0.6 + (time + 0.003) * 0.4) * 0.7;
        for sample in t.render_frame(120) {
            assert!((sample as f64 - expected).abs() < 0.00001);
        }
        assert!((t.position() - (time + 1. / 120.)).abs() < 0.0000001);
    }
}
#[test]
fn legacy_projects_keep_solo_defaults_and_mix_validates_round_trip() {
    let p = Project::new("beat.wav".into(), 10., 120., 0.);
    let mut v = serde_json::to_value(&p).unwrap();
    v.as_object_mut().unwrap().remove("mix");
    let mut old: Project = serde_json::from_value(v).unwrap();
    assert!(!old.mix.enabled);
    assert_eq!(old.volume, 0.8);
    assert_eq!(old.mix.vocal_volume, 0.25);
    old.mix.enabled = true;
    old.mix.vocal_muted = true;
    old.mix.backing_volume = 0.65;
    let restored: Project = serde_json::from_slice(&serde_json::to_vec(&old).unwrap()).unwrap();
    assert!(restored.mix.enabled && restored.mix.vocal_muted);
    assert_eq!(restored.mix.backing_volume, 0.65);
    old.mix.vocal_volume = f32::NAN;
    assert!(old.validate().is_err());
    old.mix.vocal_volume = 1.1;
    assert!(old.validate().is_err());
}
#[test]
fn missing_vocal_rejects_mix_without_mutating_transport() {
    let mut t = Transport::new(vec![0.2; 100], 1, 100);
    t.seek(0.3);
    assert!(t.set_track("mix").is_err());
    assert_eq!(t.active_track, "backing");
    assert_eq!(t.position(), 0.3);
}

#[test]
fn full_mix_is_bounded_and_track_mutes_do_not_mute_metronome() {
    let mut t = mixer();
    t.samples.fill(1.0);
    t.tracks.get_mut("vocal").unwrap().samples.fill(1.0);
    t.project.mix.backing_volume = 1.0;
    t.project.mix.vocal_volume = 1.0;
    t.set_track("mix").unwrap();
    t.play(false);
    assert_eq!(t.render_frame(48000), [1.0, 1.0]);
    t.project.mix.backing_muted = true;
    t.project.mix.vocal_muted = true;
    t.project.click_volume = 0.5;
    t.seek(0.0);
    t.project.metronome = true;
    let energy = (0..300)
        .map(|_| t.render_frame(48000)[0].abs())
        .sum::<f32>();
    assert!(energy > 0.1);
}
