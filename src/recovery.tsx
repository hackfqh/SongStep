import {Text,View} from "nsh";
import {Dialog} from "nsh/base";
import {Action} from "./ui";
import {colors as c} from "./model";
export interface DraftSummary{id:string;title:string;updatedAt:number;lastOpenedAt?:number;dirty:boolean;artist?:string;duration?:number;position?:number;backing?:boolean;vocal?:boolean;lyrics?:boolean;missing?:boolean}
const row={flexDirection:"row" as const,alignItems:"center" as const,gap:8};
export function CloseProtection(props:{processing:()=>boolean;separating:()=>boolean;working:()=>boolean;draftStatus:()=>string;save:()=>void;keep:()=>void;cancel:()=>void}){
 return <Dialog accessibilityLabel="关闭练习确认" role="alertdialog" animation="none" closeOnEscape={false} closeOnBackdropPress={false}
  onCancel={()=>{if(!props.working())props.cancel();}} backdropStyle={{backgroundColor:"#00000088"}}
  style={{width:"100%",height:"100%",justifyContent:"center",alignItems:"center"}}>
  <View style={{width:500,backgroundColor:c.panel,borderRadius:14,padding:24,gap:18}}>
   <Text style={{color:c.text,fontSize:21,fontWeight:"600"}}>{props.processing()?"处理尚未完成":"关闭前保存练习？"}</Text>
   <Text style={{color:c.muted,fontSize:14}}>{props.processing()?(props.separating()?"可以等待提取完成，或取消提取并保留最后完成的草稿。未完成的提取不会写入草稿。":"正在载入或处理材料，请等待处理完成后再关闭。"):"当前修改还没有保存到项目。可以保存项目，或保留本机草稿后关闭，下次启动时恢复。"}</Text>
   {!!props.draftStatus()&&<Text style={{color:c.muted,fontSize:12}}>{props.draftStatus()}</Text>}
   {!props.processing()&&<Action label="保存项目并关闭" primary disabled={props.working()} onPress={props.save}/>}
   {(!props.processing()||props.separating())&&<Action label={props.separating()?"取消提取并保留草稿关闭":"保留草稿并关闭"} disabled={props.working()} onPress={props.keep}/>}
   <Action label="取消关闭" disabled={props.working()} onPress={props.cancel}/>
  </View>
 </Dialog>;
}
