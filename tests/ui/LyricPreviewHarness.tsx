import {mount,signal,View} from "nsh";
import {Action} from "../../src/ui";
import {LyricPreview} from "../../src/lyric-preview";
import type {Project} from "../../src/model";
mount(()=>{
 const position=signal(2.5),pre=signal(0),long=signal(false);const base=[{start:2,end:3,text:"第一句",confirmed:false},{start:5,end:7,text:"第二句",confirmed:false}];
 return <View style={{flex:1,padding:16,gap:10}}><LyricPreview lines={()=>long()?base.map(l=>({...l,text:l.text.repeat(500)})):base} project={()=>({bpm:120,offset:0,grid:null} as Project)} playback={()=>({position:position(),playing:false,countRemaining:pre()})} target={()=>"独立目标"}/><Action label="超长歌词" onPress={()=>long.set(true)}/><Action label="预备拍" onPress={()=>pre.set(1)}/><Action label="完成预备" onPress={()=>pre.set(0)}/><Action label="跳到间奏" onPress={()=>position.set(3)}/><Action label="跳到结尾" onPress={()=>position.set(7)}/><Action label="回到首句前" onPress={()=>position.set(1)}/></View>;
});
