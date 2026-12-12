use rap_audio::project::Project;
#[test]
fn original_role_and_model_choice_survive_round_trip_and_legacy_defaults() {
    let old = Project::new("original.wav".into(), 10., 120., 0.);
    let mut json = serde_json::to_value(&old).unwrap();
    json.as_object_mut().unwrap().remove("sourceKind");
    json.as_object_mut().unwrap().remove("separationEngine");
    let mut p: Project = serde_json::from_value(json).unwrap();
    assert_eq!(p.source_kind, "backing");
    assert_eq!(p.separation_engine, "melband");
    p.source_kind = "original".into(); p.separation_engine = "bsroformer".into();
    p.validate().unwrap();
    let saved: Project = serde_json::from_slice(&serde_json::to_vec(&p).unwrap()).unwrap();
    assert_eq!(saved.source_kind, "original"); assert_eq!(saved.separation_engine, "bsroformer");
    p.separation_engine = "other".into(); assert!(p.validate().is_err());
    p.separation_engine = "melband".into(); p.source_kind = "other".into(); assert!(p.validate().is_err());
}
