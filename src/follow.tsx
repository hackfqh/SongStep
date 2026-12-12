import { computed, signal, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { Action, Toggle } from "./ui";
import { WordControls, type AlignEngine } from "./word-alignment";
import {LyricPreview} from "./lyric-preview";
import {TrackPanel} from "./tracks";
import { Timeline } from "./timeline";
import { activeLyric, phraseRange, searchLyrics, shiftLyrics, placeDraftLine, type Song, type LyricResult } from "./lyrics";
import { clock, colors as c, type Project, type Session, type Playback } from "./model";

const row={flexDirection:"row" as const,alignItems:"center" as const,gap:8};
const caption={color:c.muted,fontSize:12};
const field={backgroundColor:c.bg,color:c.text,borderColor:c.line,borderWidth:1,borderRadius:7,padding:8,fontSize:13};
const blank=():Song=>({title:"",artist:"",original:null,vocal:null,lines:[],draft:"",lyricsSource:""});
export function createFollowState(){return {
 showBeats:signal(false),separationExpanded:signal(false),wordSelected:signal(-1),alignEngine:signal<AlignEngine>("auto"),selected:signal(-1),edit:signal(false),draft:signal(""),title:signal(""),artist:signal(""),
 startText:signal(""),endText:signal(""),lineText:signal(""),searching:signal(false),results:signal<LyricResult[]>([]),searchMessage:signal(""),searchToken:0,
};}
interface Props {
 state:ReturnType<typeof createFollowState>;
 session:()=>Session; playback:()=>Playback; busy:()=>string;
 start:()=>number;span:()=>number;division:()=>number;
 bars:()=>number;setBars:(n:number)=>void;setDivision:(n:number)=>void;
 seek:(seconds:number)=>void;loop:(a:number,b:number)=>void;
 update:(patch:Partial<Project>|((p:Project)=>Partial<Project>))=>void;
 action:(route:string,body?:unknown)=>Promise<void>;
 rehearse:(kind:string,start:number,end:number,countIn:boolean,play:boolean)=>Promise<void>;
 error:(error:unknown)=>void;
}
export function FollowPractice(props:Props){
 const song=()=>props.session().project.song||blank();
 const {selected,edit,draft,title,artist,startText,endText,lineText,searching,results,searchMessage}=props.state;
 const showBeats=props.state.showBeats;
 const current=computed(()=>activeLyric(song().lines,props.playback().position));
 const target=()=>song().lines[selected()];
 function choose(i:number){
   props.state.wordSelected.set(-1);selected.set(i);const l=song().lines[i];if(!l)return;
   startText.set(l.start.toFixed(3));endText.set(l.end.toFixed(3));lineText.set(l.text);props.seek(l.start);
 }
 function setSong(patch:Partial<Song>){props.update(p=>({loopEnabled:false,song:{...(p.song||blank()),...patch}}));}
 function changeLine(patch:Partial<Song["lines"][number]>){
   const index=selected();if(!song().lines[index])return;
   props.update(p=>{const s=p.song||blank();const lines=s.lines.map(l=>({...l}));lines[index]={...lines[index],...patch};
     if(patch.start!==undefined&&index>0&&lines[index-1].end>patch.start)lines[index-1].end=patch.start;
     return {loopEnabled:false,song:{...s,lines}};});
   if(patch.start!==undefined)startText.set(patch.start.toFixed(3));if(patch.end!==undefined)endText.set(patch.end.toFixed(3));
 }
 function applyLine(){
   const start=Number(startText()),end=Number(endText());
   if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>props.session().project.duration||!lineText().trim()){props.error("请输入有效的句首、句尾和歌词");return;}
   changeLine({start,end,text:lineText().trim(),confirmed:false});
 }
 async function importText(text:string,source:string){
   selected.set(-1);await props.action("importLyrics",{text,source});
 }
 async function search(){
   if(searching()||props.busy())return;
   const token=++props.state.searchToken;searching.set(true);results.set([]);searchMessage.set("");
   try{const found=await searchLyrics(title(),artist());if(token===props.state.searchToken){results.set(found);searchMessage.set(found.length?"请选择同一演唱版本，时长相近也需试听确认":"未找到，可导入本地 LRC 或粘贴歌词");}}
   catch(e){if(token===props.state.searchToken)searchMessage.set(String(e));}
   finally{if(token===props.state.searchToken)searching.set(false);}
 }
 function run(kind:string,play:boolean){
   const l=target();if(!l)return;const r=phraseRange(props.session().project,l);
   void props.rehearse(kind,r.start,r.end,r.countIn,play);
 }

 return <View style={{flex:1,minHeight:0,overflow:"hidden",gap:12}}>
  <View style={{...row,justifyContent:"space-between",flexWrap:"wrap"}}>
   <View style={{gap:4,flex:1}}><Text style={{color:c.text,fontSize:20,fontWeight:"600"}}>跟唱练习</Text><Text style={caption}>先听原唱，再用伴奏练同一句 · LRC 时间请试听确认</Text></View>
   <Toggle label="显示拍线" checked={showBeats()} onPress={()=>showBeats.set(!showBeats())}/>
   <Action label="材料与歌词" small active={edit()} disabled={!!props.busy()} onPress={()=>edit.set(!edit())}/>
  </View>
  {showBeats()&&<View style={{...row,flexWrap:"wrap"}}>
   <Text style={caption}>节奏网格</Text>
   <Action label="−" small disabled={props.bars()>=16} onPress={()=>props.setBars(Math.min(16,props.bars()*2))}/><Text style={caption}>{props.bars()} 小节</Text><Action label="＋" small disabled={props.bars()<=1} onPress={()=>props.setBars(Math.max(1,props.bars()/2))}/>
   {[1,2,4].map(v=><Action label={v===1?"每拍":v===2?"半拍":"四分之一拍"} small active={props.division()===v} onPress={()=>props.setDivision(v)}/>)}
  </View>}
  <TrackPanel separationExpanded={props.state.separationExpanded} session={props.session} playback={props.playback} busy={props.busy} update={props.update} action={props.action}/>
  <View style={{...row,flex:1,alignItems:"stretch",gap:16}}>
   <Scroll testID="follow-left" style={{flex:1,minWidth:0}} contentStyle={{flexGrow:1,gap:10}}>
    <LyricPreview lines={()=>song().lines} project={()=>props.session().project} playback={props.playback} target={()=>target()?.text}/>
    <Timeline showBeats={showBeats} height={180} project={()=>props.session().project} playback={props.playback} start={props.start} span={props.span} division={props.division}
      waveform={()=>props.session().analysis.waveform} onSeek={props.seek} onLoop={props.loop}/>
    {(["original","vocal"]).map(kind=>props.session().referenceWaves?.[kind]&&(kind==="original"?(props.playback().track==="original"||!props.session().referenceWaves?.vocal):props.playback().track!=="original")&&<View style={{gap:3}}>
      <Text style={caption}>{kind==="original"?"原唱波形":"人声波形"}</Text>
      <Timeline overview height={44} project={()=>props.session().project} playback={props.playback} start={props.start} span={props.span} division={props.division}
       waveform={()=>props.session().referenceWaves![kind]} waveOffset={()=>kind==="original"?song().original?.offset||0:song().vocal?.offset||0} onSeek={props.seek} onLoop={props.loop}/>
    </View>)}
    <Scroll testID="lyrics-list" style={{flex:1,minHeight:80,backgroundColor:c.panel,borderRadius:10}}><View style={{padding:10,gap:5}}>
     {!song().lines.length&&<Text style={caption}>还没有带时间歌词。打开“材料与歌词”导入 LRC，或粘贴歌词后逐句定位。</Text>}
     {song().lines.map((line,i)=><View role="button" accessibilityLabel={`第 ${i+1} 句`} onPress={()=>choose(i)} style={{...row,padding:9,borderRadius:7,backgroundColor:selected()===i?"#34452c":current()===i?c.elevated:"transparent"}}>
       <Text style={{...caption,width:65}}>{clock(line.start)}</Text><Text style={{color:current()===i?c.green:c.text,fontSize:14,flex:1}}>{line.text}</Text><Text style={caption}>{line.confirmed?"已确认":"待确认"}</Text>
     </View>)}
    </View></Scroll>
   </Scroll>
   <Scroll testID="follow-sidebar" style={{width:310,backgroundColor:c.panel,borderRadius:12}}><View style={{padding:14,gap:12}}>
    {edit()?<>
     <Text style={{color:c.text,fontSize:15,fontWeight:"600"}}>练习材料</Text>
     <Action label="选择原唱音频" small disabled={!!props.busy()} onPress={()=>{void props.action("openTrack",{kind:"original"});}}/>
     <Action label="选择提取人声" small disabled={!!props.busy()} onPress={()=>{void props.action("openTrack",{kind:"vocal"});}}/>
     <Text style={caption}>附件须为同版本完整音频。支持 MP3 / WAV / FLAC；NCM 自动转换，原文件保留。</Text>
     {(["original","vocal"] as const).map(kind=>song()[kind]&&<View style={{gap:5}}><Text style={caption}>{kind==="original"?"原唱":"人声"}偏移 {song()[kind]!.offset.toFixed(2)} 秒</Text><View style={row}>
       <Action label={`${kind==="original"?"原唱":"人声"}提前 50ms`} small onPress={()=>props.update(p=>{const s=p.song!;return {song:{...s,[kind]:{...s[kind]!,offset:s[kind]!.offset+0.05}}};})}/>
       <Action label={`${kind==="original"?"原唱":"人声"}延后 50ms`} small onPress={()=>props.update(p=>{const s=p.song!;return {song:{...s,[kind]:{...s[kind]!,offset:s[kind]!.offset-0.05}}};})}/>
     </View></View>)}
     <Text style={caption}>音轨偏移仅调整取样位置，歌词时间单独校正。</Text>
     <Action label="导入 LRC / TXT" small disabled={!!props.busy()} onPress={()=>{selected.set(-1);void props.action("openLyrics");}}/>
     <Input testID="lyrics-text" multiline value={draft()} onChange={({value})=>draft.set(value)} placeholder="粘贴 LRC 或纯文本歌词" style={{...field,height:95}}/>
     <Action label="应用粘贴歌词" small disabled={!!props.busy()} onPress={()=>{void importText(draft(),"粘贴歌词");}}/>
     <Input testID="song-title" value={title()} onChange={({value})=>title.set(value)} placeholder="歌名" style={field}/>
     <Input testID="song-artist" value={artist()} onChange={({value})=>artist.set(value)} placeholder="歌手（可选）" style={field}/>
     <Action label={searching()?"正在搜索歌词…":"联网搜索歌词"} small disabled={searching()||!!props.busy()} onPress={()=>{void search();}}/>
     <Text style={caption}>查询会将歌名和歌手发送给 LRCLIB，不发送音频。</Text>
     {!!searchMessage()&&<Text style={{...caption,color:c.amber}}>{searchMessage()}</Text>}
     {results().map(r=><View style={{gap:5}}><Text style={caption}>{r.title} · {r.artist} · {clock(r.duration)} · {r.synced?"有时间":"纯文本"}</Text><Action label={`使用歌词 ${r.id}`} small disabled={!!props.busy()} onPress={()=>{setSong({title:title(),artist:artist()});void importText(r.lyrics,`LRCLIB #${r.id}`);results.set([]);}}/></View>)}
     <View style={row}><Action label="歌词整体提前 100ms" small onPress={()=>{try{setSong({lines:shiftLyrics(song().lines,-0.1,props.session().project.duration)});selected.set(-1);}catch(e){props.error(e);}}}/><Action label="歌词整体延后 100ms" small onPress={()=>{try{setSong({lines:shiftLyrics(song().lines,0.1,props.session().project.duration)});selected.set(-1);}catch(e){props.error(e);}}}/></View>
     {!!song().draft&&<><Text style={caption}>未定位草稿：选播放位置，再给每句设置开口时间。</Text>{song().draft.split("\n").filter(Boolean).map((text,i)=><Action label={`定位草稿 ${i+1}：${text.slice(0,15)}`} small onPress={()=>{
       try {
        const lines=placeDraftLine(song().lines,props.playback().position,props.session().project.duration,text);
        setSong({lines,draft:song().draft.split("\n").filter((_,j)=>i!==j).join("\n")});selected.set(-1);
       } catch(e){props.error(e);}
     }}/>)}</>}
    </>:<>
     <Text style={{color:c.text,fontSize:15,fontWeight:"600"}}>本句练习</Text>
     <Text style={caption}>{target()?`第 ${selected()+1} 句 · ${target()!.confirmed?"已确认":"待试听确认"}`:"先在歌词列表选择一句"}</Text>
     <Action label="听原唱示范" primary disabled={!target()||!props.session().referenceWaves?.original||!!props.busy()} onPress={()=>run("original",true)}/>
     <Action label="伴奏＋人声跟练" primary disabled={!target()||!props.session().referenceWaves?.vocal||!!props.busy()||props.session().project.sourceKind==="original"} onPress={()=>run("mix",true)}/>
     <Action label="用伴奏跟练" primary disabled={!target()||!!props.busy()||props.session().project.sourceKind==="original"} onPress={()=>run("backing",true)}/>
     <Action label="选中本句循环" small disabled={!target()||!!props.busy()} onPress={()=>run(props.session().project.sourceKind==="original"?"original":"backing",false)}/>
     <Toggle label="每轮预备一小节" checked={props.session().project.countEachLoop} onPress={()=>props.update(p=>({countEachLoop:!p.countEachLoop}))}/>
     <Text style={caption}>从句前小节边界引入，保留原唱的弱起和半拍位置。没有可靠边界时跳过固定预备。</Text>
     <WordControls lines={()=>song().lines} line={target} index={selected} selected={props.state.wordSelected} engine={props.state.alignEngine} busy={props.busy}
       available={()=>!!(props.session().referenceWaves?.vocal||props.session().referenceWaves?.original)} seek={props.seek} update={props.update} error={props.error}
       align={(engine,index)=>{void props.action("alignLyrics",{engine,index});}}/>
     {target()&&<>
      <Input testID="lyric-line-text" multiline value={lineText()} onChange={({value})=>lineText.set(value)} style={{...field,height:72}}/>
      <Text style={caption}>句首 / 句尾（秒）</Text><View style={row}><Input testID="lyric-start" value={startText()} onChange={({value})=>startText.set(value)} style={{...field,flex:1}}/><Input testID="lyric-end" value={endText()} onChange={({value})=>endText.set(value)} style={{...field,flex:1}}/></View>
      <Action label="应用本句修改" small onPress={applyLine}/>
      <View style={row}><Action label="句首提前 50ms" small onPress={()=>changeLine({start:target()!.start-0.05,confirmed:false})}/><Action label="句首延后 50ms" small onPress={()=>changeLine({start:target()!.start+0.05,confirmed:false})}/></View>
      <Action label="当前位置设为句首" small onPress={()=>changeLine({start:props.playback().position,confirmed:false})}/>
      <Action label="确认本句时间" small onPress={()=>changeLine({confirmed:true})}/>
     </>}
     <Text style={caption}>{song().lyricsSource?`歌词来源：${song().lyricsSource.split("/").pop()}`:"尚未导入歌词"}</Text>
    </>}
   </View></Scroll>
  </View>
 </View>;
}
