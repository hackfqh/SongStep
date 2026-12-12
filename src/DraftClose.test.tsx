import {desktopPlatform,fileUriFromPath} from "../tests/support/platform";
import {expect,open,test} from "nsh/test";
import {RapAudio} from "rap-audio";

test("a separation checkpoint failure is visible and never presented as saved",async()=>{
 const seed=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/original-only.rapbeat"})));
 const completed={...seed,project:{...seed.project,sourceKind:"backing"},referenceWaves:{original:seed.analysis.waveform,vocal:seed.analysis.waveform},draftError:"草稿未保存：模拟分离后磁盘满。请手动保存项目。"};
 const app=await open("../App.tsx",{platform:desktopPlatform,width:1280,height:1080,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  if(route==="separationStart")return JSON.stringify({id:"separation-test",phase:"preparing",message:"准备测试"});
  if(route==="separationStatus")return JSON.stringify({id:"separation-test",phase:"complete",session:completed});
  return RapAudio.request(route,body);
 }}}});
 await app.dropFiles("id:workspace",[fileUriFromPath(seed.project.source.replace("pulse-120.wav","original-only.rapbeat"))]);
 await app.waitFor("text:原唱已就绪，提取后即可使用伴奏和人声跟练");await app.press("提取伴奏和人声");
 await app.waitFor(`text:${completed.draftError}`);
 expect(app.texts().some(t=>t.includes("草稿自动保存在本机"))).toBe(false);
},20000);

test("cancelled project save and failed project or draft save all keep the window open",async()=>{
 const fixture=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 let saveMode="cancel",failDraft=false;
 const app=await open("../App.tsx",{platform:desktopPlatform,width:1280,height:1080,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  if(route==="save"){if(saveMode==="cancel")return "null";throw new Error("模拟磁盘无法写入项目");}
  if(route==="draftCheckpoint"&&failDraft)throw new Error("模拟草稿磁盘不可用");
  return RapAudio.request(route,body);
 }}}});
 await app.dropFiles("id:workspace",[fileUriFromPath(fixture.project.source)]);await app.waitFor("text:练习设置");
 await app.window("main").pressClose();await app.waitFor("text:关闭前保存练习？");
 await app.press("保存项目并关闭");expect(app.window("main").state()).not.toBeNull();expect(app.enabled("取消关闭")).toBe(true);
 saveMode="fail";await app.press("保存项目并关闭");
 await app.waitUntil(()=>app.texts().some(t=>t.includes("窗口已保留")));expect(app.window("main").state()).not.toBeNull();
 failDraft=true;await app.press("保留草稿并关闭");
 await app.waitUntil(()=>app.texts().some(t=>t.includes("模拟草稿磁盘不可用")));expect(app.window("main").state()).not.toBeNull();
 await app.press("取消关闭");expect(app.window("main").state()).not.toBeNull();
 failDraft=false;await app.window("main").pressClose();await app.press("保留草稿并关闭");
 await app.waitUntil(()=>app.window("main").state()===null);
},30000);

test("a successfully saved project closes cleanly without asking to save again",async()=>{
 const fixture=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 const app=await open("../App.tsx",{platform:desktopPlatform,width:1280,height:1080,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  // Simulate the OS save dialog accepting a location, while real settings,
  // drafts, transport and window code still run.
  if(route==="save")return JSON.stringify({saved:"/test/practice.rapbeat"});
  return RapAudio.request(route,body);
 }}}});
 await app.dropFiles("id:workspace",[fileUriFromPath(fixture.project.source)]);await app.waitFor("text:练习设置");
 await app.window("main").pressClose();await app.press("保存项目并关闭");
 await app.waitUntil(()=>app.window("main").state()===null);
},30000);
