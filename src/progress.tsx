import {Canvas,PanResponder,signal,effect,Text,View} from "nsh";
import {Input} from "nsh/base";
import {Action} from "./ui";
import {clamp,clock,colors as c} from "./model";
import {parseJumpTime,progressTime} from "./navigation";

const row={flexDirection:"row" as const,alignItems:"center" as const,gap:10};
interface ProgressProject {source:string;duration:number;loopEnabled:boolean;loopStart:number;loopEnd:number}
export function ProgressBar(props:{project:()=>ProgressProject;position:()=>number;disabled:()=>boolean;onSeek:(time:number)=>void}) {
 const width=signal(1),preview=signal<number|null>(null);
 let origin=0,source="",duration=0,active=false;
 const shown=()=>preview()!==null&&source===props.project().source&&!props.disabled()?preview()!:props.position();
 const cancel=()=>{active=false;preview.set(null);};
 effect(()=>{
  const p=props.project(),disabled=props.disabled();
  if(active&&(disabled||p.source!==source||p.duration!==duration))cancel();
 });
 const valid=()=>active&&!props.disabled()&&source===props.project().source&&duration===props.project().duration;
 const pan=PanResponder.create({
  onStartShouldSetPanResponder:()=>!props.disabled()&&props.project().duration>0,
  onPanResponderGrant:e=>{
   if(props.disabled())return;
   source=props.project().source;duration=props.project().duration;origin=e.locationX;active=true;
   preview.set(progressTime(origin,width(),duration));
  },
  onPanResponderMove:(_,g)=>{if(valid())preview.set(progressTime(origin+g.dx,width(),duration));else cancel();},
  onPanResponderRelease:(_,g)=>{
   if(!valid()){cancel();return;}
   const target=progressTime(origin+g.dx,width(),duration);cancel();props.onSeek(target);
  },
  onPanResponderTerminate:cancel,
  onPanResponderTerminationRequest:()=>true,
 });
 return <View style={{gap:1,opacity:props.disabled()?.45:1}}>
  <View style={{...row,justifyContent:"space-between"}}>
   <Text style={{color:c.muted,fontSize:11}}>全曲进度 · 点击或拖动定位</Text>
   <Text style={{color:preview()!==null?c.green:c.muted,fontSize:11}}>{preview()!==null&&source===props.project().source&&!props.disabled()?`定位到 ${clock(shown())}`:props.project().loopEnabled?"浅绿色区域为循环范围":""}</Text>
  </View>
  <View style={row}>
   <Text testID="song-current-time" style={{color:c.text,fontSize:14,fontFamily:"monospace",width:70}}>{clock(shown())}</Text>
   <View testID="song-progress" accessibilityLabel="全曲播放进度，点击或拖动跳转" disabled={props.disabled()} style={{flex:1,height:30}}
    onPress={e=>{if(!props.disabled())props.onSeek(progressTime(e.position.x,width(),props.project().duration));}}
    onLayout={({bounds})=>width.set(bounds.size.width)} {...pan.panHandlers}>
    <Canvas style={{pointerEvents:"none",width:"100%",height:30}} draw={(cx,size)=>{
     const p=props.project(),w=size.width,h=size.height,y=h/2;
     const x=(t:number)=>p.duration>0?clamp(t/p.duration,0,1)*w:0;
     cx.fillStyle=c.line;cx.fillRect(0,y-2,w,4);
     if(p.loopEnabled){cx.fillStyle="#344d32";cx.fillRect(x(p.loopStart),y-7,Math.max(1,x(p.loopEnd)-x(p.loopStart)),14);}
     const pointer=x(shown());cx.fillStyle=c.green;cx.fillRect(0,y-2,pointer,4);
     cx.beginPath();cx.arc(clamp(pointer,7,Math.max(7,w-7)),y,6,0,Math.PI*2);cx.fill();
    }}/>
   </View>
   <Text testID="song-total-time" style={{color:c.muted,fontSize:14,fontFamily:"monospace",width:70,textAlign:"right"}}>{clock(props.project().duration)}</Text>
  </View>
 </View>;
}
export function JumpToTime(props:{duration:()=>number;disabled:()=>boolean;onSeek:(time:number)=>void;onError:(message:string)=>void}) {
 const text=signal("");
 function submit(){
  if(props.disabled())return;
  try{props.onSeek(parseJumpTime(text(),props.duration()));}catch(e){props.onError(String(e).replace(/^Error: /,""));}
 }
 return <View style={{...row,gap:6}}>
  <Text style={{color:c.muted,fontSize:12}}>跳转到</Text>
  <Input testID="jump-time" accessibilityLabel="跳转时间，分秒" value={text()} disabled={props.disabled()} maxLength={12} placeholder="分:秒" onChange={({value})=>text.set(value)} onSubmit={submit}
   style={{width:94,backgroundColor:c.bg,color:c.text,borderWidth:1,borderColor:c.line,borderRadius:7,paddingHorizontal:8,paddingVertical:7,fontSize:13}}/>
  <Action label="跳转" small disabled={props.disabled()} onPress={submit}/>
 </View>;
}
