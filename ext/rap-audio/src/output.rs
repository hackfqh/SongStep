use crate::transport::Transport;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::sync::{Arc, Mutex, mpsc, atomic::{AtomicBool, Ordering}};

pub type SharedTransport = Arc<Mutex<Option<Transport>>>;

pub struct AudioOutput { stop:mpsc::SyncSender<()>, done:mpsc::Receiver<()>, active:Arc<AtomicBool> }
impl Drop for AudioOutput {fn drop(&mut self){self.active.store(false,Ordering::Release);let _=self.stop.try_send(());let _=self.done.recv_timeout(std::time::Duration::from_secs(2));}}

#[derive(serde::Serialize)]
pub struct DeviceInfo{pub name:String,pub selectable:bool}
pub fn devices()->Result<serde_json::Value,String>{
 let host=cpal::default_host();let default=host.default_output_device().and_then(|d|d.name().ok());
 let names=host.output_devices().map_err(|e|e.to_string())?.filter_map(|d|d.name().ok()).collect::<Vec<_>>();
 let mut unique=names.clone();unique.sort();unique.dedup();
 let devices=unique.into_iter().map(|name|{let selectable=names.iter().filter(|n|**n==name).count()==1;DeviceInfo{name,selectable}}).collect::<Vec<_>>();
 Ok(serde_json::json!({"defaultName":default,"devices":devices}))
}
fn resolve_name<'a>(names:&'a[String],selected:&str)->Result<usize,String>{
 let matches=names.iter().enumerate().filter(|(_,n)|n.as_str()==selected).map(|(i,_)|i).collect::<Vec<_>>();
 match matches.as_slice(){[i]=>Ok(*i),[]=>Err(format!("输出设备不可用：{selected}，请重新连接或选择其他设备")),_=>Err(format!("存在同名输出设备：{selected}，请在系统中重命名后重新选择"))}
}
fn device(selected:Option<&str>)->Result<cpal::Device,String>{
 let host=cpal::default_host();
 if let Some(name)=selected{
  let all=host.output_devices().map_err(|e|e.to_string())?.collect::<Vec<_>>();
  let names=all.iter().map(|d|d.name().unwrap_or_default()).collect::<Vec<_>>();
  let index=resolve_name(&names,name)?;Ok(all[index].clone())
 }else{host.default_output_device().ok_or("没有找到音频输出设备".into())}
}
pub fn start(transport:SharedTransport,error:Arc<Mutex<Option<String>>>,selected:Option<String>)->Result<AudioOutput,String>{
 let (tx,rx)=mpsc::sync_channel(1);let (stop,stopped)=mpsc::sync_channel(1);let (done,finished)=mpsc::sync_channel(1);
 let active=Arc::new(AtomicBool::new(true));let worker_active=active.clone();
 std::thread::spawn(move||{
  let active=worker_active;
  let mut built=build(transport.clone(),error.clone(),selected.as_deref(),active.clone());
  if !active.load(Ordering::Acquire){return;}
  if let Ok((stream,_))=&built{if let Err(e)=stream.play(){built=Err(format!("无法启动音频设备：{e}"));}}
  if !active.load(Ordering::Acquire){return;}
  let result=built.as_ref().map(|_|()).map_err(Clone::clone);
  if tx.send(result).is_ok(){
   if let Ok((mut stream,mut name))=built{
    loop{
     match stopped.recv_timeout(std::time::Duration::from_millis(400)){Ok(_)|Err(mpsc::RecvTimeoutError::Disconnected)=>break,Err(mpsc::RecvTimeoutError::Timeout)=>{}}
     if !active.load(Ordering::Acquire){break;}
     let current=device(selected.as_deref()).and_then(|d|d.name().map_err(|e|e.to_string()));
     let failed=match current{
      Err(e)=>Some(e),
      Ok(next)if selected.is_none()&&next!=name=>{
       drop(stream);
       match build(transport.clone(),error.clone(),None,active.clone()).and_then(|(s,n)|{if !active.load(Ordering::Acquire){return Err("音频输出已取消".into());}s.play().map(|_|(s,n)).map_err(|e|e.to_string())}){
        Ok((s,n))=>{stream=s;name=n;continue;},Err(e)=>{if active.load(Ordering::Acquire){signal_failure(&transport,&error,e);}break;}
       }
      },_=>None
     };
     if let Some(e)=failed{if active.load(Ordering::Acquire){signal_failure(&transport,&error,e);}break;}
    }
   }
  }
  let _=done.send(());
 });
 match rx.recv_timeout(std::time::Duration::from_secs(8)){
  Ok(Ok(()))=>Ok(AudioOutput{stop,done:finished,active}),
  Ok(Err(e))=>{active.store(false,Ordering::Release);Err(e)},Err(_)=>{active.store(false,Ordering::Release);let _=stop.try_send(());Err("音频设备启动超时".into())}
 }
}
fn signal_failure(transport:&SharedTransport,error:&Arc<Mutex<Option<String>>>,message:String){
 if let Ok(mut t)=transport.lock(){if let Some(t)=t.as_mut(){t.pause();}}
 if let Ok(mut e)=error.lock(){*e=Some(message);}
}
fn build(transport:SharedTransport,error:Arc<Mutex<Option<String>>>,selected:Option<&str>,active:Arc<AtomicBool>)->Result<(cpal::Stream,String),String>{
 let device=device(selected)?;let name=device.name().map_err(|e|e.to_string())?;
 let config=device.default_output_config().map_err(|e|e.to_string())?;let format=config.sample_format();let config:cpal::StreamConfig=config.into();let channels=config.channels as usize;let rate=config.sample_rate.0;
 let failed_transport=transport.clone();
 let error_active=active.clone();
 let stream_error=move|e|{if error_active.load(Ordering::Acquire){signal_failure(&failed_transport,&error,format!("音频设备错误：{e}"));}};
 let result=match format{
  cpal::SampleFormat::F32=>device.build_output_stream(&config,move|data:&mut[f32],_|render(data,channels,rate,&transport,&active,|x|x),stream_error,None),
  cpal::SampleFormat::I16=>device.build_output_stream(&config,move|data:&mut[i16],_|render(data,channels,rate,&transport,&active,|x|(x*i16::MAX as f32)as i16),stream_error,None),
  cpal::SampleFormat::U16=>device.build_output_stream(&config,move|data:&mut[u16],_|render(data,channels,rate,&transport,&active,|x|((x+1.)*0.5*u16::MAX as f32)as u16),stream_error,None),
  _=>return Err("音频输出设备的采样格式暂不支持".into())
 };result.map(|s|(s,name)).map_err(|e|format!("无法连接音频设备：{e}"))
}
pub fn test_tone(selected:Option<String>)->Result<(),String>{
 let samples=(0..19200).map(|i|{let t=i as f32/48000.;let envelope=(t/0.02).min(1.)*((0.4-t)/0.04).clamp(0.,1.);(t*440.*std::f32::consts::TAU).sin()*0.10*envelope}).collect::<Vec<_>>();
 let mut t=Transport::new(samples,1,48000);t.project.volume=1.;t.play(false);
 let error=Arc::new(Mutex::new(None));let output=start(Arc::new(Mutex::new(Some(t))),error.clone(),selected)?;
 std::thread::sleep(std::time::Duration::from_millis(500));drop(output);
 let failure=error.lock().map_err(|e|e.to_string())?.take();if let Some(e)=failure{return Err(e);}Ok(())
}
#[cfg(test)]mod tests{
 use super::*;
 #[test]fn disposed_output_cannot_render_or_advance_a_delayed_callback(){
  let mut song=Transport::new(vec![0.5;48000],1,48000);song.project.volume=1.;song.play(false);
  let transport=Arc::new(Mutex::new(Some(song)));
  let (stop,_stopped)=mpsc::sync_channel(1);let (_done,finished)=mpsc::sync_channel(1);
  let active=Arc::new(AtomicBool::new(true));let output=AudioOutput{stop,done:finished,active:active.clone()};
  // Model a driver worker that cannot finish within Drop's bounded wait.
  drop(output);
  let mut data=[1.;128];render(&mut data,2,48000,&transport,&active,|x|x);
  assert!(data.iter().all(|s|*s==0.),"disposed stream still produces audio");
  assert_eq!(transport.lock().unwrap().as_ref().unwrap().position(),0.);
 }
 #[test]fn explicit_resolution_never_falls_back_or_uses_duplicate_index(){
  let names=vec!["扬声器".into(),"USB耳机".into(),"USB耳机".into()];
  assert_eq!(resolve_name(&names,"扬声器").unwrap(),0);assert!(resolve_name(&names,"USB耳机").unwrap_err().contains("同名"));assert!(resolve_name(&names,"已拔出耳机").unwrap_err().contains("不可用"));
 }
}

fn render<T: Copy>(
    data: &mut [T],
    channels: usize,
    rate: u32,
    transport: &SharedTransport,
    active: &AtomicBool,
    convert: impl Fn(f32) -> T,
) {
    if let Ok(mut guard) = transport.lock() {
        for frame in data.chunks_mut(channels) {
            let sample = if active.load(Ordering::Acquire){guard.as_mut().map(|t|t.render_frame(rate)).unwrap_or([0.;2])}else{[0.;2]};
            for (ch, value) in frame.iter_mut().enumerate() {
                *value = convert(sample[ch.min(1)]);
            }
        }
    } else {
        data.fill(convert(0.0));
    }
}
