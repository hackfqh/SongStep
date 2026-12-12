use std::{fs::File, io::{Read,Seek,SeekFrom}, path::Path};
use symphonia::core::{
    audio::SampleBuffer, codecs::DecoderOptions, errors::Error, formats::FormatOptions,
    io::MediaSourceStream, meta::MetadataOptions, probe::Hint,
};

pub struct Decoded {
    pub samples: Vec<f32>,
    pub mono: Vec<f32>,
    pub channels: usize,
    pub sample_rate: u32,
}

pub fn decode(path: &Path) -> Result<Decoded, String> {
    decode_limited(path, 120_000_000)
}
pub fn decode_limited(path: &Path, max_samples: usize) -> Result<Decoded, String> {
    decode_impl(path,max_samples,false)
}
/// Verify lossless payload completeness before publishing imported material.
/// Keep the existing MP3 playback clock (including encoder padding) unchanged.
pub fn decode_complete(path: &Path) -> Result<Decoded, String> {
    decode_impl(path,120_000_000,true)
}
fn decode_impl(path: &Path, max_samples: usize, verify: bool) -> Result<Decoded, String> {
    let mp3_frames=if verify && path.extension().is_some_and(|s|s.eq_ignore_ascii_case("mp3")) {
        validate_mp3(path)?
    } else {None};
    let file = File::open(path).map_err(|e| format!("无法打开伴奏：{e}"))?;
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|s| s.to_str()) {
        hint.with_extension(ext);
    }
    let probe = symphonia::default::get_probe()
        .format(
            &hint,
            MediaSourceStream::new(Box::new(file), Default::default()),
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|e| format!("无法识别音频格式：{e}"))?;
    let mut format = probe.format;
    let track = format.default_track().ok_or("音频没有可播放的轨道")?;
    let track_id = track.id;
    let expected_frames = if verify && track.codec_params.codec == symphonia::core::codecs::CODEC_TYPE_FLAC {
        track.codec_params.n_frames.filter(|&n|n>0)
    } else { None };
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions{verify})
        .map_err(|e| format!("无法解码伴奏：{e}"))?;
    let mut result = Decoded {
        samples: vec![],
        mono: vec![],
        channels: 0,
        sample_rate: 0,
    };
    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(Error::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(format!("音频读取失败：{e}")),
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = decoder
            .decode(&packet)
            .map_err(|e| format!("音频损坏或编码不受支持：{e}"))?;
        let spec = *decoded.spec();
        let channels = spec.channels.count();
        if channels == 0 || channels > 2 {
            return Err("第一版支持单声道或双声道伴奏".into());
        }
        if result.channels != 0 && (result.channels != channels || result.sample_rate != spec.rate)
        {
            return Err("音频中途改变了采样格式".into());
        }
        result.channels = channels;
        result.sample_rate = spec.rate;
        let mut samples = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        samples.copy_interleaved_ref(decoded);
        if result.samples.len().saturating_add(samples.samples().len()) > max_samples {
            return Err("多轨音频解码后合计超过 480 MB，请使用更短的素材".into());
        }
        for frame in samples.samples().chunks(channels) {
            let mut sum = 0.0;
            for &sample in frame {
                let value = if sample.is_finite() {
                    sample.clamp(-1.0, 1.0)
                } else {
                    0.0
                };
                sum += value;
                result.samples.push(value);
            }
            result.mono.push(sum / channels as f32);
        }
        if result.mono.len() as f64 / spec.rate as f64 > 1200.0
            || result.samples.len() > 120_000_000
        {
            return Err("第一版支持不超过 20 分钟、解码后不超过 480 MB 的伴奏".into());
        }
    }
    if result.mono.is_empty() {
        return Err("音频中没有可播放的采样".into());
    }
    if expected_frames.or(mp3_frames).is_some_and(|n| n != result.mono.len() as u64) {
        return Err("音频被截断，采样数量与文件声明不符".into());
    }
    if verify && decoder.finalize().verify_ok == Some(false) {
        return Err("音频完整性校验失败，文件可能损坏或截断".into());
    }
    Ok(result)
}

/// Walk MPEG Layer III boundaries without decoding. This catches a partial
/// final frame even when the demuxer reports it as ordinary end-of-stream.
fn validate_mp3(path:&Path)->Result<Option<u64>,String> {
    let invalid=||"MP3帧不完整或使用不支持的结构，无法确认音频完整性".to_owned();
    let mut file=File::open(path).map_err(|e|e.to_string())?;
    let mut end=file.metadata().map_err(|e|e.to_string())?.len();
    let mut read_at=|position:u64,n:usize|->Result<Vec<u8>,String>{
        file.seek(SeekFrom::Start(position)).map_err(|e|e.to_string())?;
        let mut bytes=vec![0;n];file.read_exact(&mut bytes).map_err(|_|invalid())?;Ok(bytes)
    };
    // Standard trailing ID3v1 and APEv2 tags are outside the MPEG stream.
    if end>=128 && &read_at(end-128,3)?==b"TAG" {end-=128;}
    if end>=32 {
        let footer=read_at(end-32,32)?;
        if &footer[..8]==b"APETAGEX" {
            let size=u32::from_le_bytes(footer[12..16].try_into().unwrap()) as u64;
            if size<32||size>end{return Err(invalid());}end-=size;
            if end>=32 && &read_at(end-32,8)?==b"APETAGEX" {end-=32;}
        }
    }
    let mut position=0u64;
    if end>=10 {
        let header=read_at(0,10)?;
        if &header[..3]==b"ID3" {
            if header[6..10].iter().any(|b|b&0x80!=0){return Err(invalid());}
            let size=header[6..10].iter().fold(0u64,|n,b|(n<<7)|*b as u64);
            position=10+size+if header[3]==4&&header[5]&0x10!=0 {10}else{0};
            if position>=end{return Err(invalid());}
        }
    }
    let mut first=true;let mut declared=None;
    while position<end {
        if end-position<4{return Err(invalid());}
        let h=read_at(position,4)?;
        if h[0]!=0xff||h[1]&0xe0!=0xe0{return Err(invalid());}
        let version=(h[1]>>3)&3;let layer=(h[1]>>1)&3;
        let rate_index=(h[2]>>2)&3;let bitrate_index=(h[2]>>4) as usize;
        if version==1||layer!=1||rate_index==3||bitrate_index==0||bitrate_index==15{return Err(invalid());}
        let rate=[44100u64,48000,32000][rate_index as usize]/match version{3=>1,2=>2,_=>4};
        let kbps=if version==3 {[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320][bitrate_index]}else{[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160][bitrate_index]} as u64;
        let length=(if version==3 {144}else{72})*kbps*1000/rate+((h[2]>>1)&1) as u64;
        if length<4||length>end-position{return Err(invalid());}
        if first {
            let frame=read_at(position,length as usize)?;
            let mono=h[3]>>6==3;
            let side=if version==3 {if mono {17}else{32}}else if mono {9}else{17};
            let offset=4+side;
            if frame.len()>=offset+12 && [&b"Xing"[..],&b"Info"[..]].contains(&&frame[offset..offset+4]) {
                let flags=u32::from_be_bytes(frame[offset+4..offset+8].try_into().unwrap());
                if flags&1!=0 {declared=Some(u32::from_be_bytes(frame[offset+8..offset+12].try_into().unwrap()) as u64);}
            } else if frame.len()>=54 && &frame[36..40]==b"VBRI" {
                declared=Some(u32::from_be_bytes(frame[50..54].try_into().unwrap()) as u64);
            }
            declared=declared.map(|n|n*if version==3 {1152}else{576});
            first=false;
        }
        position+=length;
    }
    if first{return Err(invalid());}
    Ok(declared)
}
