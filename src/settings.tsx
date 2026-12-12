import {signal,Scroll,Text,View} from "nsh";
import {Dialog} from "nsh/base";
import {Action} from "./ui";
import {colors as c} from "./model";
export interface StorageSettings{outputDirectory:string;customDirectory:string|null;defaultDirectory:string;outputDevice?:string|null}
export function SettingsDialog(props:{initial:StorageSettings;request:(route:string,body?:unknown)=>Promise<any>;close:()=>void;saved:()=>void}){
 const selected=signal(props.initial.customDirectory),working=signal(false),error=signal("");
 const audioDevice=signal<string|null>(props.initial.outputDevice||null),deviceList=signal<{name:string;selectable:boolean}[]>([]),defaultName=signal(""),deviceError=signal(""),notice=signal("");
 const path=()=>selected()||props.initial.defaultDirectory;
 async function run(action:()=>Promise<void>){if(working())return;working.set(true);error.set("");try{await action();}catch(e){error.set(String(e).replace(/^Error: /,""));}finally{working.set(false);}}
 async function refresh(){
  deviceError.set("");try{const list=await props.request("audioDevices");deviceList.set(list.devices||[]);defaultName.set(list.defaultName||"暂无默认设备");}catch(e){deviceError.set(String(e));}
 }
 void refresh();
 const cancel=()=>{if(!working())props.close();};
 return <Dialog accessibilityLabel="设置" animation="none" onCancel={cancel} closeOnEscape={!working()} closeOnBackdropPress={!working()} backdropStyle={{backgroundColor:"#00000088"}} style={{width:"100%",height:"100%",justifyContent:"center",alignItems:"center"}}>
  <View testID="settings-dialog" style={{width:620,maxWidth:"95%",backgroundColor:c.panel,borderRadius:14,padding:24,gap:18,maxHeight:"90%"}}>
   <Scroll testID="settings-content" style={{flexShrink:1}} contentStyle={{gap:18}}>
   <Text style={{color:c.text,fontSize:23,fontWeight:"600"}}>设置</Text>
   <Text style={{color:c.green,fontSize:14,fontWeight:"600"}}>音频输出</Text>
   <Text style={{color:c.text,fontSize:16,fontWeight:"600"}}>输出设备</Text>
   <Action label={`跟随系统默认：${defaultName()||"正在检测…"}`} active={audioDevice()===null} disabled={working()} onPress={()=>{audioDevice.set(null);notice.set("");}}/>
   <Scroll testID="audio-device-list" style={{maxHeight:160}}><View style={{gap:6}}>
    {deviceList().map(d=><Action label={`${d.name}${d.selectable?"":"（同名设备，请先重命名）"}`} accessibilityLabel={`选择设备 ${d.name}`} active={audioDevice()===d.name} disabled={working()||!d.selectable} onPress={()=>{audioDevice.set(d.name);notice.set("");}}/>)}
   </View></Scroll>
   {audioDevice()&&!deviceList().some(d=>d.name===audioDevice())&&<Text style={{color:c.amber,fontSize:12}}>已保存设备不可用：{audioDevice()}，请连接设备或重新选择。</Text>}
   {!!deviceError()&&<Text style={{color:c.red,fontSize:12}}>{deviceError()}</Text>}
   <View style={{flexDirection:"row",gap:8}}><Action label="刷新设备" small disabled={working()} onPress={()=>{void run(refresh);}}/><Action label="播放测试音" small disabled={working()} onPress={()=>{void run(async()=>{await props.request("audioTest",{device:audioDevice()});notice.set("测试音已播放，练习保持暂停。");});}}/></View>
   {!!notice()&&<Text style={{color:c.green,fontSize:12}}>{notice()}</Text>}
   <Text style={{color:c.muted,fontSize:12}}>伴奏、人声和节拍器使用同一设备。切换设备或播放测试音时暂停练习并保留位置；保存后重启仍生效。</Text>
   <Text style={{color:c.green,fontSize:14,fontWeight:"600"}}>存储位置</Text>
   <Text style={{color:c.text,fontSize:16,fontWeight:"600"}}>伴奏和人声默认保存位置</Text>
   <View style={{backgroundColor:c.bg,borderRadius:8,padding:12,gap:6}}>
    <Text testID="output-directory" style={{color:c.text,fontSize:13}}>{path()}</Text>
    <Text style={{color:c.muted,fontSize:11}}>{selected()?"自定义位置":"使用默认位置"}</Text>
   </View>
   <View style={{flexDirection:"row",gap:8}}>
    <Action label="选择文件夹" small disabled={working()} onPress={()=>{void run(async()=>{const result=await props.request("preferencesPick");if(result)selected.set(result.path);});}}/>
    <Action label="打开文件夹" small disabled={working()} onPress={()=>{void run(async()=>{await props.request("preferencesReveal",{path:path()});});}}/>
    <Action label="恢复默认" small disabled={working()} onPress={()=>{selected.set(null);error.set("");}}/>
   </View>
   <Text style={{color:c.muted,fontSize:13}}>新分离的伴奏和人声会放在此文件夹的独立子目录中，分别保存为 backing.wav 和 vocal.wav。修改位置后，已有文件仍保留在原处。</Text>
   <Text style={{color:c.muted,fontSize:12}}>项目草稿、模型和 NCM 转换音频仍由软件管理。点击保存设置后生效，重启后保留。</Text>
   {!!error()&&<Text style={{color:c.red,fontSize:13}}>{error()}</Text>}
   </Scroll>
   <View style={{flexDirection:"row",justifyContent:"flex-end",gap:10}}>
    <Action label="取消" disabled={working()} onPress={cancel}/>
    <Action label={working()?"正在处理…":"保存设置"} primary disabled={working()} onPress={()=>{void run(async()=>{await props.request("preferencesSave",{outputDirectory:selected(),outputDevice:audioDevice()});props.saved();});}}/>
   </View>
  </View>
 </Dialog>;
}
