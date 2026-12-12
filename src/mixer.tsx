import { Text, View } from "nsh";
import { Slider } from "nsh/base";
import { Action } from "./ui";
import { colors as c, clamp, type Project, type MixSettings } from "./model";
const row={flexDirection:"row" as const,alignItems:"center" as const,gap:8};
export function Mixer(props:{project:()=>Project;available:()=>boolean;busy:()=>string;update:(patch:(p:Project)=>Partial<Project>)=>void}){
 function set(key:keyof MixSettings,value:number|boolean){props.update(p=>({mix:{...p.mix,[key]:value}}));}
 return <View style={{backgroundColor:c.panel,borderRadius:10,paddingHorizontal:12,paddingVertical:8,gap:4}}>
  {(["backing","vocal"] as const).map(kind=>{
   const label=kind==="backing"?"伴奏":"人声",gain=kind==="backing"?"backingVolume":"vocalVolume",mute=kind==="backing"?"backingMuted":"vocalMuted";
   return <View style={row}>
    <Text style={{color:props.project().mix[mute]?c.muted:c.text,fontSize:12,width:155}}>{label} {Math.round(props.project().mix[gain]*100)}%{props.project().mix[mute]?" · 已静音":""}</Text>
    <Slider testID={`${kind}-volume`} accessibilityLabel={`${label}混音音量`} min={0} max={100} step={1} value={Math.round(props.project().mix[gain]*100)}
     disabled={!!props.busy()||!props.available()} style={{flex:1}} trackStyle={{height:26,justifyContent:"center"}}
     indicatorStyle={{height:4,borderRadius:2,backgroundColor:c.line}} rangeStyle={{backgroundColor:c.green,borderRadius:2}} thumbStyle={{width:14,height:14,borderRadius:7,backgroundColor:c.green}}
     onChange={({value})=>set(gain,Number(value)/100)}/>
    <Action label={`${label}音量 −`} small disabled={!!props.busy()||!props.available()} onPress={()=>props.update(p=>({mix:{...p.mix,[gain]:Number(clamp(p.mix[gain]-.05,0,1).toFixed(2))}}))}/>
    <Action label={`${label}音量 ＋`} small disabled={!!props.busy()||!props.available()} onPress={()=>props.update(p=>({mix:{...p.mix,[gain]:Number(clamp(p.mix[gain]+.05,0,1).toFixed(2))}}))}/>
    <Action label={props.project().mix[mute]?`恢复${label}`:`静音${label}`} small active={props.project().mix[mute]} disabled={!!props.busy()||!props.available()} onPress={()=>props.update(p=>({mix:{...p.mix,[mute]:!p.mix[mute]}}))}/>
   </View>;
  })}
  <Text style={{color:c.muted,fontSize:11}}>{props.available()?"分轨控制用于“伴奏＋人声”模式 · 静音保留音量 · 底部调整总音量":"先在“材料与歌词”导入提取人声，即可开启伴奏＋人声混音"}</Text>
 </View>;
}
