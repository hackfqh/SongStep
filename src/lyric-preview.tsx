import {computed,Scroll,Text,View} from "nsh";
import {activeLyric,type LyricLine} from "./lyrics";
import {beatAt,colors as c,type Project,type Playback} from "./model";
import {TimedLyric} from "./word-alignment";

export function lyricPreview(lines:LyricLine[],position:number,project:Project,countRemaining:number){
 const current=lines[activeLyric(lines,position)]||null;
 const next=lines.find(l=>l.start>position)||null;
 const phase=lines.length===0?"empty":current?"current":next?(position<lines[0].start?"waiting":"gap"):"ended";
 const pre=Math.max(0,countRemaining);
 return {current,next,phase,seconds:next?Math.max(0,next.start-position)+pre:0,
  beats:next?Math.max(0,beatAt(project,next.start)-beatAt(project,position))+pre*project.bpm/60:0};
}
export function LyricPreview(props:{lines:()=>LyricLine[];project:()=>Project;playback:()=>Playback;target:()=>string|undefined}){
 const state=computed(()=>lyricPreview(props.lines(),props.playback().position,props.project(),props.playback().countRemaining));
 const caption={color:c.muted,fontSize:12};
 return <Scroll testID="lyric-preview" style={{backgroundColor:c.panel,borderRadius:12,maxHeight:240,flexShrink:0}}><View style={{padding:16,gap:8}}>
  <View testID="lyric-preview-stack" style={{flexDirection:"column",alignItems:"stretch",gap:12}}>
   <View testID="current-lyric" style={{minWidth:0,gap:6}}>
    <Text style={{...caption,color:c.amber}}>{props.playback().countRemaining>0?`预备拍 · 剩余 ${props.playback().countRemaining.toFixed(1)} 秒`:state().current?"当前句":state().phase==="gap"?"间奏":state().phase==="waiting"?"等待开口":state().phase==="ended"?"本段歌词结束":"还没有带时间歌词"}</Text>
    {state().current?<TimedLyric line={state().current!} position={props.playback().position}/>:<Text style={{color:c.muted,fontSize:18}}>{state().phase==="empty"?"导入歌词后可预览当前句和下一句":state().phase==="ended"?"可回到前面继续练习":"准备好，跟着节拍进入下一句"}</Text>}
   </View>
   <View testID="next-lyric" style={{minWidth:0,gap:4}}>
    <Text style={{...caption,color:state().next?c.amber:c.muted}}>{state().next?`下一句 · 还有 ${state().seconds.toFixed(1)} 秒 · 约 ${state().beats.toFixed(1)} 拍`:"没有下一句"}</Text>
    {state().next&&<Text testID="next-lyric-text" style={{color:c.text,fontSize:16,fontWeight:"500"}}>{state().next!.text}</Text>}
   </View>
  </View>
  <Text testID="lyric-target-caption" style={caption}>{props.target()?`练习目标：${props.target()}`:"点击下方歌词选句"}</Text>
 </View></Scroll>;
}
