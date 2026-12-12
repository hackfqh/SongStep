import {Scroll,Text,View} from "nsh";
import {Action} from "./ui";
import {clock,colors as c} from "./model";
import {recentProjects,openedAt} from "./recent";
import type {DraftSummary} from "./recovery";
const row={flexDirection:"row" as const,alignItems:"center" as const,gap:10};
const caption={color:c.muted,fontSize:12};
export function StartupProjects(props:{entries:()=>DraftSummary[];loading:()=>boolean;failed:()=>boolean;busy:()=>boolean;select:(id:string,play:boolean)=>void;all:()=>void;importSong:()=>void;retry:()=>void}){
 const recent=()=>recentProjects(props.entries());
 return <Scroll testID="startup-projects" style={{flex:1,backgroundColor:c.panel,borderRadius:16}}>
  <View style={{padding:24,gap:18}}>
   <Text style={{color:c.text,fontSize:27,fontWeight:"600"}}>继续你的练习</Text>
   <Text style={{...caption,fontSize:14}}>打开之前的项目，或导入一首新歌开始练习。</Text>
   <View style={row}>
    <Action label="导入一首新歌" small primary disabled={props.busy()} onPress={props.importSong}/>
   </View>
   {props.loading()?<Text style={caption}>正在读取最近项目…</Text>:props.failed()?<View style={row}><Text style={{...caption,flex:1}}>最近项目读取失败，可重试或导入音频。</Text><Action label="重新读取项目" small disabled={props.busy()} onPress={props.retry}/></View>:recent().length>0?<>
    <View style={{...row,justifyContent:"space-between",paddingTop:6}}>
     <Text style={{color:c.text,fontSize:17,fontWeight:"600"}}>最近打开的项目</Text>
     <Action label="查看全部" small disabled={props.busy()} onPress={props.all}/>
    </View>
    <View style={{gap:10}}>{recent().map(d=><View testID={`recent-project-${d.id}`} style={{...row,backgroundColor:c.bg,borderRadius:10,padding:14,gap:12}}>
     <View testID={`recent-open-${d.id}`} role="button" accessibilityLabel={`打开最近项目 ${d.title}`} disabled={props.busy()} onPress={()=>props.select(d.id,false)} style={{flex:1,gap:5,opacity:props.busy()?0.5:1}}>
      <Text style={{color:c.text,fontSize:16,fontWeight:"600"}}>{d.title}</Text>
      <Text style={caption}>{`${d.artist||"本机音频"}${d.duration?` · ${clock(d.duration)}`:""} · ${new Date(openedAt(d)).toLocaleString()}`}</Text>
      <Text style={{...caption,color:d.missing?c.amber:c.muted}}>{`上次练到 ${clock(d.position||0)}${d.missing?" · 材料缺失，打开后可重新定位":""}`}</Text>
     </View>
     <Action label={d.missing?"重新定位":"打开"} testID={`recent-button-${d.id}`} accessibilityLabel={`${d.missing?"重新定位":"打开"} ${d.title}`} small disabled={props.busy()} onPress={()=>props.select(d.id,false)}/>
     <View testID={`recent-play-${d.id}`} role="button" accessibilityLabel={`继续播放最近项目 ${d.title}`} disabled={props.busy()||d.missing} onPress={()=>props.select(d.id,true)} style={{padding:11,backgroundColor:c.elevated,borderRadius:8,opacity:(props.busy()||d.missing)?0.4:1}}><Text style={{color:c.green,fontSize:13,fontWeight:"600"}}>▶ 继续播放</Text></View>
    </View>)}</View>
    <Text style={{...caption,fontSize:11}}>显示最近 5 个项目 · 点击打开时保持暂停 · 草稿与已保存项目均可继续练习</Text>
   </>:<View style={{alignItems:"center",paddingVertical:42,gap:18}}>
    <View style={{...row,height:50}}>{[20,36,50,28,42,20,36].map(height=><View style={{width:5,height,borderRadius:3,backgroundColor:c.green}}/>)}</View>
    <Text style={{color:c.text,fontSize:25,fontWeight:"600"}}>拆解一首歌，逐句练习</Text>
    <Text style={caption}>还没有最近项目。导入后会自动保存在这里。</Text>
    <Text style={caption}>支持 MP3 / WAV / FLAC / NCM · 拖入导入 · 最长 20 分钟</Text>
   </View>}
  </View>
 </Scroll>;
}
