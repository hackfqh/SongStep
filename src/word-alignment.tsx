import { computed, Text, View, Scroll, type Signal } from "nsh";
import { Action } from "./ui";
import { colors as c, type Project } from "./model";
import type { LyricLine,WordTiming } from "./lyrics";
const row={flexDirection:"row" as const,alignItems:"center" as const,gap:6};
const caption={color:c.muted,fontSize:12};
export type AlignEngine="auto"|"chinese"|"multilingual";
export function WordControls(props:{lines:()=>LyricLine[];line:()=>LyricLine|undefined;index:()=>number;selected:Signal<number>;engine:Signal<AlignEngine>;busy:()=>string;available:()=>boolean;seek:(t:number)=>void;align:(engine:AlignEngine,index?:number)=>void;update:(patch:(p:Project)=>Partial<Project>)=>void;error:(e:unknown)=>void}){
 const unit=()=>props.line()?.words?.[props.selected()];
 const summary=computed(()=>{
  const lines=props.lines(),ready=lines.filter(l=>!!l.words?.length),fallback=lines.filter(l=>l.alignment?.status==="fallback").length;
  return {total:lines.length,ready:ready.length,fallback,processed:ready.length+fallback,
   unprocessed:lines.length-ready.length-fallback,pending:ready.filter(l=>l.words!.some(w=>!w.confirmed)).length};
 });
 function updateWord(patch:Partial<WordTiming>){
  const index=props.index(),wordIndex=props.selected();
  if(!unit())return;
  const current=props.line()!,words=current.words!,updated={...unit()!,...patch};
  if(updated.start<current.start||updated.end>current.end||updated.end<=updated.start||(wordIndex>0&&updated.start<words[wordIndex-1].end)||(wordIndex<words.length-1&&updated.end>words[wordIndex+1].start)){props.error("调整后字词超出本句或与相邻字词重叠");return;}
  props.update(p=>({song:{...p.song!,lines:p.song!.lines.map((line,i)=>i===index?{...line,words:line.words!.map((w,j)=>j===wordIndex?{...w,...patch}:w)}:line)}}));
 }
 return <View style={{gap:8,borderTopWidth:1,borderColor:c.line,paddingTop:10}}>
  <Text style={{color:c.text,fontSize:14,fontWeight:"600"}}>字词对齐 · 实验功能</Text>
  <Text style={caption}>中文逐字；多语可能合并字词。自动结果均需试听，低分字词用橙色提示。</Text>
  <View style={{...row,flexWrap:"wrap"}}>{([["auto","自动选择"],["chinese","中文逐字"],["multilingual","多语字词"]] as const).map(([id,label])=><Action label={label} small active={props.engine()===id} disabled={!!props.busy()} onPress={()=>props.engine.set(id)}/>)}</View>
  <Action label="自动对齐本句" small disabled={!props.line()||!props.available()||!!props.busy()} onPress={()=>{props.selected.set(-1);props.align(props.engine(),props.index());}}/>
  <Action label={summary().processed?"重新对齐全部歌词":"对齐全部歌词"} small disabled={!summary().total||!props.available()||!!props.busy()} onPress={()=>{props.selected.set(-1);props.align(props.engine());}}/>
  <Text style={{...caption,color:summary().fallback?c.amber:summary().ready?c.green:c.muted}}>{!summary().total?"尚未导入带时间歌词":!summary().processed?`尚未进行字词对齐 · 共 ${summary().total} 句`:`已生成字词时间 ${summary().ready}/${summary().total} 句 · 回退 ${summary().fallback} 句 · 未处理 ${summary().unprocessed} 句`}</Text>
  {!!summary().ready&&<Text style={caption}>{summary().pending?`其中 ${summary().pending} 句字词待试听确认`:"所有已生成的字词时间均已确认"}</Text>}
  {!props.available()&&<Text style={{...caption,color:c.amber}}>先导入提取人声或原唱，再进行字词对齐。</Text>}
  {props.line()?.alignment&&<Text style={{...caption,color:c.amber}}>{props.line()!.alignment!.status==="fallback"?"本句回退：":"字词待确认："}{props.line()!.alignment!.reason}</Text>}
  {!!props.line()?.words?.length&&<>
   <Scroll style={{height:128,backgroundColor:c.bg,borderRadius:6}}><View style={{...row,flexWrap:"wrap",padding:6}}>{props.line()!.words!.map((word,i)=><Action label={`字词 ${i+1}：${word.text.trim()}`} small active={props.selected()===i} onPress={()=>{props.selected.set(i);props.seek(word.start);}}/>)}</View></Scroll>
   {unit()&&<>
    <Text style={{...caption,color:unit()!.score<.25?c.amber:c.text}}>{unit()!.text} · {unit()!.start.toFixed(3)}–{unit()!.end.toFixed(3)} 秒 · {unit()!.confirmed?"已确认字词":"待试听确认"}</Text>
    <View style={row}><Action label="字词提前 20ms" small disabled={!!props.busy()} onPress={()=>updateWord({start:Number((unit()!.start-.02).toFixed(6)),end:Number((unit()!.end-.02).toFixed(6)),confirmed:false})}/><Action label="字词延后 20ms" small disabled={!!props.busy()} onPress={()=>updateWord({start:Number((unit()!.start+.02).toFixed(6)),end:Number((unit()!.end+.02).toFixed(6)),confirmed:false})}/></View>
    <Action label="确认这个字词" small disabled={!!props.busy()} onPress={()=>updateWord({confirmed:true})}/>
   </>}
   <Action label="清除本句字词时间" small disabled={!!props.busy()} onPress={()=>{const index=props.index();props.update(p=>({song:{...p.song!,lines:p.song!.lines.map((l,i)=>i===index?{...l,words:null,alignment:null}:l)}}));props.selected.set(-1);}}/>
  </>}
 </View>;
}
export function TimedLyric(props:{line:LyricLine;position:number}){
 return props.line.words?.length?<View style={{...row,flexWrap:"wrap",gap:0}}>{props.line.words.map(w=><Text style={{fontSize:23,fontWeight:"600",marginRight:/\s$/.test(w.text)?6:0,color:props.position>=w.start&&props.position<w.end?c.green:w.score<.25?c.amber:props.position>=w.end?"#839c70":c.text,backgroundColor:props.position>=w.start&&props.position<w.end?"#34452c":"transparent"}}>{w.text}</Text>)}</View>:<Text style={{color:c.green,fontSize:23,fontWeight:"600"}}>{props.line.text}</Text>;
}
