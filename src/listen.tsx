import {Scroll,Text,View} from "nsh";
import {TrackPanel,type TrackPanelProps} from "./tracks";
import {Timeline} from "./timeline";
import {Action} from "./ui";
import {clock,colors as c} from "./model";
export function ListenPractice(props:TrackPanelProps&{seek:(time:number)=>void;loop:(start:number,end:number)=>void;sing:()=>void}){
 const song=()=>props.session().project.song;
 const kind=()=>props.playback().track||"backing";
 return <Scroll testID="listen-practice" style={{flex:1,minHeight:0}} contentStyle={{gap:16}}>
  <View style={{backgroundColor:c.panel,borderRadius:14,padding:20,gap:8}}>
   <Text style={{color:c.text,fontSize:22,fontWeight:"600"}}>{song()?.title||"歌曲试听"}</Text>
   <Text style={{color:c.muted,fontSize:13}}>{`${song()?.artist||"本机音频"} · ${clock(props.session().project.duration)}`}</Text>
   <Text style={{color:c.muted,fontSize:13}}>先听整首歌，再提取伴奏和人声；也可以选一段循环试听。</Text>
  </View>
  <TrackPanel {...props}/>
  <View style={{backgroundColor:c.panel,borderRadius:12,padding:16,gap:10}}>
   <Text style={{color:c.text,fontSize:14,fontWeight:"600"}}>全曲波形 · 上方拖选循环，下方点击定位</Text>
   <Timeline showBeats={()=>false} accessibilityLabel="歌曲时间轴，上方拖选循环，下方点击定位" height={160} project={()=>props.session().project} playback={props.playback} start={()=>0} span={()=>props.session().project.duration} division={()=>1}
    waveform={()=>props.session().referenceWaves?.[kind()]||props.session().analysis.waveform} waveOffset={()=>kind()==="original"?song()?.original?.offset||0:kind()==="vocal"?song()?.vocal?.offset||0:0} onSeek={props.seek} onLoop={props.loop}/>
  </View>
  <View style={{flexDirection:"row",alignItems:"center",flexWrap:"wrap",backgroundColor:c.panel,borderRadius:12,padding:16,gap:12}}>
   <View style={{flex:1,gap:5}}><Text style={{color:c.text,fontSize:15,fontWeight:"600"}}>{song()?.lines.length?"歌词已就绪":"准备跟唱歌词"}</Text><Text style={{color:c.muted,fontSize:12}}>{song()?.lines.length?`共 ${song()!.lines.length} 句，可按句试听和循环练习`:"有歌词的歌曲可导入 LRC 或搜索歌词；纯音乐也可直接试听、循环和练节奏。"}</Text></View>
   <Action label={song()?.lines.length?"开始跟唱":"添加歌词"} disabled={!!props.busy()} onPress={props.sing}/>
  </View>
 </Scroll>;
}
