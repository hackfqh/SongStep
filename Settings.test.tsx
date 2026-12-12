import {desktopPlatform,fileUriFromPath} from "./tests/support/platform";
import {open,test,expect} from "nsh/test";
import {RapAudio} from "rap-audio";
const call=async(route:string,body:any={})=>JSON.parse(await RapAudio.request(route,JSON.stringify(body)));
test("storage settings persist only on save, reset and show failed saves",async()=>{
 const initial=await call("preferencesRead");
 const fixture=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});
 const fixtureDirectory=fixture.project.source.replace(/[\\/][^\\/]+$/,"");
 // Only OS picker is replaced; validation, persistence and reads remain native.
 let chosen=fixtureDirectory,cancel=false;
 const app=await open("./App.tsx",{platform:desktopPlatform,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  if(route==="preferencesPick")return JSON.stringify(cancel?null:{path:chosen});return RapAudio.request(route,body);
 }}}});
 await app.press("设置");await app.waitFor("text:伴奏和人声默认保存位置");
 await app.press("选择文件夹");await app.press("取消");expect((await call("preferencesRead")).customDirectory).toBe(initial.customDirectory);
 await app.press("设置");await app.press("选择文件夹");await app.press("保存设置");await app.waitFor("text:设置已保存。");
 expect((await call("preferencesRead")).customDirectory).toBe(chosen);
 await app.press("设置");cancel=true;await app.press("选择文件夹");expect(app.texts()).toContain(chosen);
 cancel=false;chosen="/path-that-does-not-exist/rap-settings";await app.press("选择文件夹");await app.press("保存设置");await app.waitUntil(()=>app.texts().some(t=>t.includes("文件夹不存在")));expect((await call("preferencesRead")).customDirectory).toBe(fixtureDirectory);
 await app.press("恢复默认");await app.press("保存设置");await app.waitFor("text:设置已保存。");expect((await call("preferencesRead")).customDirectory).toBe(null);
},20000);
