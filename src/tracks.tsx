import {Text,View,type Signal} from "nsh";
import {Action} from "./ui";
import {Mixer} from "./mixer";
import {SeparationControls} from "./separation-controls";
import {colors as c,type Session,type Project,type Playback} from "./model";
export interface TrackPanelProps {
 separationExpanded:Signal<boolean>;session:()=>Session;playback:()=>Playback;busy:()=>string;
 update:(patch:Partial<Project>|((p:Project)=>Partial<Project>))=>void;
 action:(route:string,body?:unknown)=>Promise<void>;
}
export function TrackPanel(props:TrackPanelProps){
 return <View testID="audio-tracks" style={{gap:8}}>
  <View style={{flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:8}}>
   <Text style={{color:c.text,fontSize:14,fontWeight:"600",marginRight:4}}>音轨</Text>
   {[["backing","伴奏"],["original","原唱"],["vocal","人声"]].map(([kind,label])=><Action label={`试听${label}`} small active={(props.playback().track||"backing")===kind} disabled={!!props.busy()||(kind==="backing"&&props.session().project.sourceKind==="original")||(kind!=="backing"&&!props.session().referenceWaves?.[kind])} onPress={()=>{void props.action("track",{kind});}}/>)}
   <Action label="伴奏＋人声" small active={props.playback().track==="mix"} disabled={!!props.busy()||!props.session().referenceWaves?.vocal||props.session().project.sourceKind==="original"} onPress={()=>{void props.action("track",{kind:"mix"});}}/>
   <Text style={{color:c.muted,fontSize:11}}>同一位置切换音轨 · 底部调整总音量</Text>
  </View>
  <SeparationControls expanded={props.separationExpanded} project={()=>props.session().project} busy={props.busy} available={()=>!!props.session().referenceWaves?.original} update={props.update} start={()=>{void props.action("separationStart");}}/>
  {props.session().project.sourceKind!=="original"&&!!props.session().referenceWaves?.vocal&&<Mixer project={()=>props.session().project} available={()=>!!props.session().referenceWaves?.vocal} busy={props.busy} update={props.update}/>}
 </View>;
}
