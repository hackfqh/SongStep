use rap_audio::{analysis, decode};
use std::{path::Path, time::Instant};
fn main() {
    let path = std::env::args().nth(1).expect("audio path required");
    let start = Instant::now();
    let audio = decode::decode(Path::new(&path)).expect("decode failed");
    let decoded = start.elapsed().as_secs_f64();
    let mut result =
        serde_json::to_value(analysis::analyze(&audio.mono, audio.sample_rate)).unwrap();
    result.as_object_mut().unwrap().remove("waveform");
    result["duration"] = (audio.mono.len() as f64 / audio.sample_rate as f64).into();
    result["decodeSeconds"] = decoded.into();
    result["requestSeconds"] = start.elapsed().as_secs_f64().into();
    result["engine"] = "fast".into();
    println!("{result}");
}
