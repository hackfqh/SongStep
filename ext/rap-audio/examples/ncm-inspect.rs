//! Read-only corpus experiment: `scripts/cargo run --example ncm-inspect -- SOURCE OUTPUT_ROOT`.
use std::path::Path;
fn main(){
    let args=std::env::args().collect::<Vec<_>>();
    let source=Path::new(args.get(1).expect("source NCM"));let root=Path::new(args.get(2).expect("output root"));
    let start=std::time::Instant::now();
    let path=rap_audio::ncm::convert_into(source,root).expect("NCM conversion");
    let audio=rap_audio::decode::decode(&path).expect("complete decode");
    println!("{}",serde_json::json!({"source":source,"converted":path,"sampleRate":audio.sample_rate,"frames":audio.mono.len(),"channels":audio.channels,"duration":audio.mono.len()as f64/audio.sample_rate as f64,"seconds":start.elapsed().as_secs_f64()}));
}
