import { type Signal, Text, View } from "nsh";
import { Action } from "./ui";
import { colors as c, type Project } from "./model";
export function SeparationControls(props:{expanded:Signal<boolean>;project:()=>Project;busy:()=>string;available:()=>boolean;update:(p:Partial<Project>)=>void;start:()=>void}) {
 const expanded=props.expanded;
 const engine=()=>props.project().separationEngine||"melband";
 return <View style={{backgroundColor:c.panel,borderRadius:10,padding:10,gap:6}}>
  <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
   <Text style={{color:c.muted,fontSize:12}}>{`当前方案：${engine()==="melband"?"Mel-Band（默认）":"BS-RoFormer"}`}</Text>
   <Action label="音轨提取设置" small active={expanded()} disabled={!!props.busy()} onPress={()=>expanded.set(!expanded())}/>
   <View style={{flex:1}}/>
   <Action label="提取伴奏和人声" small primary disabled={!!props.busy()||!props.available()} onPress={props.start}/>
  </View>
  {expanded()&&<View style={{gap:8}}>
   <View style={{flexDirection:"row",gap:8}}>
    <Action label="Mel-Band（默认）" small active={engine()==="melband"} disabled={!!props.busy()} onPress={()=>props.update({separationEngine:"melband"})}/>
    <Action label="BS-RoFormer" small active={engine()==="bsroformer"} disabled={!!props.busy()} onPress={()=>props.update({separationEngine:"bsroformer"})}/>
   </View>
   <Text style={{color:c.muted,fontSize:11}}>Mel-Band 为默认方案；可切换 BS-RoFormer 对比。提取全部人声（含和声），结果保存在设置中的默认目录。</Text>
  </View>}
  {props.project().sourceKind==="original"&&<Text style={{color:c.green,fontSize:12}}>原唱已就绪，提取后即可使用伴奏和人声跟练</Text>}
  <Text style={{color:c.muted,fontSize:11}}>{props.available()?"本机处理 · 首次使用下载模型 · 提取全部人声（含和声） · 结果保存后可重复使用":"先在“材料与歌词”选择原唱音频"}</Text>
 </View>;
}
