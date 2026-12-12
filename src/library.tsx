import {Scroll,signal,Text,View} from "nsh";
import {Dialog,Input} from "nsh/base";
import {colors as c,clock} from "./model";
import {Action} from "./ui";
import type {DraftSummary} from "./recovery";
const row={flexDirection:"row" as const,alignItems:"center" as const,gap:6};
const muted={color:c.muted,fontSize:11};
const field={backgroundColor:c.bg,color:c.text,borderWidth:1,borderColor:c.line,borderRadius:7,padding:9,fontSize:13};
export function PracticeLibrary(props:{entries:()=>DraftSummary[];current:()=>string;busy:()=>boolean;select:(id:string,play:boolean)=>void;manage:(entry:DraftSummary)=>void;close:()=>void}){
 const query=signal(""),byName=signal(false);
 const visible=()=>props.entries().filter(d=>`${d.title} ${d.artist||""}`.toLocaleLowerCase().includes(query().trim().toLocaleLowerCase())).slice().sort((a,b)=>byName()?a.title.localeCompare(b.title,"zh-CN"):b.updatedAt-a.updatedAt);
 return <View testID="practice-library" style={{width:246,flex:1,backgroundColor:c.panel,borderRadius:14,padding:12,gap:12}}>
  <View style={row}><Text style={{color:c.text,fontSize:17,fontWeight:"600",flex:1}}>我的练习</Text><Action label="收起" small onPress={props.close}/></View>
  <Input testID="library-search" placeholder="搜索歌曲、歌手" value={query()} onChange={({value})=>query.set(value)} style={field}/>
  <View style={row}><Action label={byName()?"名称排序":"最近练习"} small onPress={()=>byName.set(!byName())}/><Text style={{...muted,flex:1}}>{visible().length} 个练习</Text></View>
  <Scroll style={{flex:1}}><View style={{gap:8}}>
   {visible().map(d=><View style={{borderRadius:10,borderWidth:1,borderColor:props.current()===d.id?"#6d8951":c.line,backgroundColor:props.current()===d.id?"#263422":c.bg,padding:10,gap:7}}>
    <View testID={`practice-${d.id}`} role="button" accessibilityLabel={`打开练习 ${d.title}`} disabled={props.busy()} onPress={()=>props.select(d.id,false)} style={{gap:5,opacity:props.busy()?.5:1}}>
     <Text style={{color:props.current()===d.id?c.green:c.text,fontSize:14,fontWeight:"600"}}>{d.title}</Text>
     <Text style={muted}>{`${d.artist||"本机音频"}${d.duration?` · ${clock(d.duration)}`:""}${props.current()===d.id?" · 当前":""}`}</Text>
     <Text style={muted}>{[d.backing?"伴奏":"原唱",d.vocal?"人声":"",d.lyrics?"歌词":""].filter(Boolean).join(" · ")}{d.missing?" · 材料缺失":""}</Text>
     <Text style={muted}>{new Date(d.updatedAt).toLocaleString()}</Text>
     <Text style={{...muted,color:d.missing?c.amber:c.muted}}>{d.dirty?"本机草稿已保存":"已保存项目"}{d.position?` · 上次 ${clock(d.position)}`:""}</Text>
    </View>
    <View style={row}>
     <View testID={`practice-play-${d.id}`} role="button" accessibilityLabel={`继续播放 ${d.title}`} disabled={props.busy()} onPress={()=>props.select(d.id,true)} style={{flex:1,padding:8,borderRadius:6,backgroundColor:c.elevated,opacity:props.busy()?.4:1}}><Text style={{color:c.green,fontSize:12}}>▶ 继续播放</Text></View>
     <View testID={`practice-manage-${d.id}`} role="button" accessibilityLabel={`管理练习 ${d.title}`} disabled={props.busy()} onPress={()=>props.manage(d)} style={{padding:8,borderRadius:6,backgroundColor:c.elevated}}><Text style={{color:c.text,fontSize:12}}>•••</Text></View>
    </View>
   </View>)}
   {!visible().length&&<Text style={{...muted,fontSize:13,paddingVertical:18}}>{props.entries().length?"没有匹配的练习":"导入原唱或伴奏后，会自动保存在这里。"}</Text>}
  </View></Scroll>
  <Text style={muted}>点击载入并暂停 · ▶ 从上次位置播放</Text>
 </View>;
}
export function PracticeManager(props:{entry:DraftSummary;current:()=>string;busy:()=>boolean;action:(route:string,body:object)=>void;close:()=>void}){
 const name=signal(props.entry.title),removing=signal(false);
 return <Dialog accessibilityLabel="管理练习" animation="none" onCancel={props.close} closeOnBackdropPress={!props.busy()} style={{width:"100%",height:"100%",justifyContent:"center",alignItems:"center"}} backdropStyle={{backgroundColor:"#00000088"}}>
  <View style={{width:420,backgroundColor:c.panel,borderRadius:14,padding:24,gap:14}}>
   <Text style={{color:c.text,fontSize:20,fontWeight:"600"}}>{removing()?"仅移除练习记录？":"管理练习"}</Text>
   {removing()?<><Text style={{color:c.muted,fontSize:14}}>将从列表移除“{props.entry.title}”的草稿与练习设置。原音频、分离的伴奏和人声、手动保存的项目文件都会保留。</Text><Action label="确认移除" disabled={props.busy()} onPress={()=>props.action("draftRemove",{id:props.entry.id})}/></>:<>
    <Input testID="practice-name" value={name()} maxLength={100} onChange={({value})=>name.set(value)} style={field}/>
    <Action label="保存名称" primary disabled={props.busy()||!name().trim()} onPress={()=>props.action("draftRename",{id:props.entry.id,title:name()})}/>
    <Action label="另建练习" disabled={props.busy()} onPress={()=>props.action("draftDuplicate",{id:props.entry.id})}/>
    <Action label="显示文件位置" disabled={props.busy()} onPress={()=>props.action("draftReveal",{id:props.entry.id})}/>
    <Action label="从列表移除" disabled={props.busy()||props.current()===props.entry.id} onPress={()=>removing.set(true)}/>
    {props.current()===props.entry.id&&<Text style={muted}>当前练习正在使用，切换到其他练习后可移除。</Text>}
   </>}
   <Action label="取消" disabled={props.busy()} onPress={props.close}/>
  </View>
 </Dialog>;
}
