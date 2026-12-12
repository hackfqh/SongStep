//! Bounded NCM import into persistent, validated standard audio.
//! Container layout reference: ncmdump 0.1.1 (nondanee/Nzix, MIT).
use aes::{Aes128, cipher::{Array, BlockCipherDecrypt, KeyInit}};
use sha2::{Digest,Sha256};
use serde_json::{Value,json};
use std::{fs::{self,File,OpenOptions},io::{Read,Write,Seek,SeekFrom},path::{Path,PathBuf},time::{SystemTime,UNIX_EPOCH}};

const MAX_FILE:u64=512*1024*1024;
pub fn is_ncm(path:&Path)->bool {
    path.extension().and_then(|s|s.to_str()).is_some_and(|s|s.eq_ignore_ascii_case("ncm"))
}
pub fn convert(source:&Path)->Result<PathBuf,String> {
    let root=crate::platform::data_root()?.join("imported-ncm");
    convert_into(source,&root)
}
fn hash(path:&Path)->Result<String,String> {
    let mut file=File::open(path).map_err(|e|e.to_string())?;
    let mut digest=Sha256::new();let mut buf=[0u8;65536];
    loop {let n=file.read(&mut buf).map_err(|e|e.to_string())?;if n==0{break;}digest.update(&buf[..n]);}
    Ok(digest.finalize().iter().map(|byte|format!("{byte:02x}")).collect())
}
fn cached(target:&Path,key:&str)->Option<PathBuf> {
    let file=target.join("import.json");if fs::metadata(&file).ok()?.len()>4096{return None;}
    let manifest:Value=serde_json::from_slice(&fs::read(file).ok()?).ok()?;
    if manifest["version"]!=3 || manifest["sourceSha256"]!=key{return None;}
    let name=manifest["file"].as_str()?;
    if !["original.mp3","original.flac"].contains(&name){return None;}
    let path=target.join(name);
    if fs::metadata(&path).ok()?.len()!=manifest["size"].as_u64()? || hash(&path).ok()?.as_str()!=manifest["sha256"].as_str()? {return None;}
    Some(path)
}
pub fn convert_into(source:&Path,root:&Path)->Result<PathBuf,String> {
    let size=fs::metadata(source).map_err(|e|format!("无法读取NCM：{e}"))?.len();
    if !(30..=MAX_FILE).contains(&size){return Err("NCM文件过短或超过512MB".into());}
    let source_hash=hash(source)?;let target=root.join(&source_hash);
    let locks=root.join(".locks");
    fs::create_dir_all(&locks).map_err(|e|format!("无法创建NCM材料目录：{e}"))?;
    // Keep the lock inode persistent: removing it would let new callers lock a
    // different file while another process is still waiting on the old one.
    let lock=OpenOptions::new().read(true).write(true).create(true).truncate(false)
        .open(locks.join(format!("{source_hash}.lock"))).map_err(|e|e.to_string())?;
    lock.lock().map_err(|e|format!("无法锁定NCM转换缓存：{e}"))?;
    if let Some(path)=cached(&target,&source_hash){return Ok(path);}
    let token=SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let stage=root.join(format!(".import-{}-{token}",std::process::id()));
    fs::create_dir(&stage).map_err(|e|e.to_string())?;
    let operation=||->Result<PathBuf,String>{
        let mut input=File::open(source).map_err(|e|e.to_string())?;
        let payload=stage.join("audio.part");
        let format=extract(&mut input,size,&payload)?;
        let name=format!("original.{format}");let path=stage.join(&name);
        fs::rename(&payload,&path).map_err(|e|e.to_string())?;
        let decoded=crate::decode::decode_complete(&path).map_err(|e|format!("NCM内部音频无法完整解码：{e}"))?;
        let duration=decoded.mono.len() as f64/decoded.sample_rate as f64;drop(decoded);
        if hash(source)?!=source_hash{return Err("NCM源文件在转换中改变，请重试".into());}
        let manifest=json!({"version":3,"sourceSha256":source_hash,"file":name,"size":fs::metadata(&path).map_err(|e|e.to_string())?.len(),"sha256":hash(&path)?,"duration":duration});
        fs::write(stage.join("import.json"),serde_json::to_vec_pretty(&manifest).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
        // Publish the validated file with a single atomic replacement. Never
        // move the parent: saved projects can keep opening the stable path.
        fs::create_dir_all(&target).map_err(|e|e.to_string())?;
        fs::rename(&path,target.join(&name)).map_err(|e|e.to_string())?;
        fs::rename(stage.join("import.json"),target.join("import.json")).map_err(|e|e.to_string())?;
        Ok(target.join(name))
    };
    let result=operation();let _=fs::remove_dir_all(&stage);result
}
fn read_exact(input:&mut File,n:usize)->Result<Vec<u8>,String>{
    let mut data=vec![0;n];input.read_exact(&mut data).map_err(|_|"NCM文件截断或结构不完整".to_string())?;Ok(data)
}
fn u32_at(input:&mut File)->Result<u64,String>{
    Ok(u32::from_le_bytes(read_exact(input,4)?.try_into().unwrap()) as u64)
}
fn extract(input:&mut File,size:u64,out:&Path)->Result<&'static str,String>{
    if read_exact(input,8)?!=b"CTENFDAM"{return Err("文件不是受支持的NCM格式".into());}
    read_exact(input,2)?;
    let n=u32_at(input)?;
    if !(16..=4096).contains(&n)||n%16!=0{return Err("NCM密钥区块长度无效".into());}
    let mut key=read_exact(input,n as usize)?;for byte in &mut key{*byte^=0x64;}
    let cipher=Aes128::new(&Array::from(*b"hzHRAmso5kInbaxW"));
    for chunk in key.chunks_exact_mut(16){
        let mut block=Array::from(<[u8;16]>::try_from(&*chunk).unwrap());cipher.decrypt_block(&mut block);chunk.copy_from_slice(&block);
    }
    let pad=*key.last().ok_or("NCM密钥为空")? as usize;
    if pad==0||pad>16||key[key.len()-pad..].iter().any(|&v|v as usize!=pad){return Err("NCM密钥校验失败，文件可能损坏或使用不支持的版本".into());}
    key.truncate(key.len()-pad);
    if !key.starts_with(b"neteasecloudmusic")||key.len()<=17{return Err("NCM密钥内容无效".into());}
    let seed=&key[17..];let mut box_=[0u8;256];for(i,v)in box_.iter_mut().enumerate(){*v=i as u8;}
    let mut j=0usize;
    for i in 0..256{j=(j+box_[i]as usize+seed[i%seed.len()]as usize)&255;box_.swap(i,j);}
    let mut stream=[0u8;256];
    for i in 0..256{stream[i]=box_[(box_[i]as usize+box_[(i+box_[i]as usize)&255]as usize)&255];}
    let meta=u32_at(input)?;
    let position=input.stream_position().map_err(|e|e.to_string())?;
    if meta>16*1024*1024||position+meta+13>=size{return Err("NCM元数据长度无效".into());}
    input.seek(SeekFrom::Current((meta+5)as i64)).map_err(|e|e.to_string())?;
    let space=u32_at(input)?;let image=u32_at(input)?;
    let position=input.stream_position().map_err(|e|e.to_string())?;
    if image>space||space>32*1024*1024||position+space>=size{return Err("NCM封面区块长度无效".into());}
    input.seek(SeekFrom::Current(space as i64)).map_err(|e|e.to_string())?;
    let mut output=File::create(out).map_err(|e|e.to_string())?;let mut offset=0usize;let mut format=None;
    let mut buf=[0u8;65536];
    loop{
        let n=input.read(&mut buf).map_err(|e|e.to_string())?;if n==0{break;}
        for(i,byte)in buf[..n].iter_mut().enumerate(){*byte^=stream[(offset+i+1)&255];}
        if offset==0{
            format=if buf[..n].starts_with(b"fLaC"){Some("flac")}else if buf[..n].starts_with(b"ID3")||n>=2&&buf[0]==0xff&&(buf[1]&0xe0)==0xe0{Some("mp3")}else{None};
            if format.is_none(){return Err("NCM内部音频不是支持的MP3或FLAC".into());}
        }
        output.write_all(&buf[..n]).map_err(|e|format!("NCM转换写入失败：{e}"))?;offset+=n;
    }
    output.sync_all().map_err(|e|e.to_string())?;
    format.ok_or("NCM中没有音频数据".into())
}
