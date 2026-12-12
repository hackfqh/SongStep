import {desktopPlatform,fileUriFromPath} from "./tests/support/platform";
import {expect,open,test} from "nsh/test";
import {RapAudio} from "rap-audio";
const call=async(route:string,body:any={})=>JSON.parse(await RapAudio.request(route,JSON.stringify(body)));
test("native device listing, isolated test tone and fixed selection preserve paused song",async()=>{
 const devices=await call("audioDevices");expect(Array.isArray(devices.devices)).toBe(true);expect(devices.devices.length).toBeGreaterThan(0);
 const fixture=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});await call("seek",{position:3});
 const pref=await call("preferencesRead");const device=devices.devices.find((d:any)=>d.selectable);expect(!!device).toBe(true);
 await call("audioTest",{device:device.name});expect((await call("status")).position).toBe(3);
 await call("preferencesSave",{outputDirectory:pref.customDirectory,outputDevice:device.name});expect((await call("preferencesRead")).outputDevice).toBe(device.name);expect((await call("status")).playing).toBe(false);
 await call("play");expect((await call("status")).playing).toBe(true);
 await call("preferencesSave",{outputDirectory:pref.customDirectory,outputDevice:null});expect((await call("status")).playing).toBe(false);expect((await call("status")).position).toBeGreaterThanOrEqual(3);
 let error="";try{await call("preferencesSave",{outputDirectory:pref.customDirectory,outputDevice:"not-connected-device"});}catch(e){error=String(e);}expect(error.includes("不可用")).toBe(true);expect((await call("preferencesRead")).outputDevice).toBe(null);
});
test("settings stage audio choice, refresh and preview without saving then persist",async()=>{
 let chosen:string|null=null,tests=0,refresh=0;
 const app=await open("./App.tsx",{modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  if(route==="audioDevices"){refresh++;return JSON.stringify({defaultName:"扬声器",devices:[{name:"USB耳机",selectable:true}]});}
  if(route==="audioTest"){tests++;return JSON.stringify({tested:JSON.parse(body).device});}
  if(route==="preferencesRead")return JSON.stringify({outputDevice:chosen,outputDirectory:"/tmp",defaultDirectory:"/tmp",customDirectory:null});
  if(route==="preferencesSave"){chosen=JSON.parse(body).outputDevice;return JSON.stringify({outputDevice:chosen});}
  return RapAudio.request(route,body);
 }}}});
 await app.press("设置");await app.waitFor("text:音频输出");await app.press("选择设备 USB耳机");await app.press("播放测试音");expect(tests).toBe(1);expect(chosen).toBe(null);await app.press("刷新设备");expect(refresh).toBeGreaterThan(1);await app.press("取消");
 await app.press("设置");await app.press("选择设备 USB耳机");await app.press("保存设置");await app.waitFor("text:设置已保存。");expect(chosen).toBe("USB耳机");
});
test("settings report a device failure consumed by their immediate status refresh",async()=>{
 const fixture=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});
 let inject=false;
 const app=await open("./App.tsx",{platform:desktopPlatform,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  if(route==="audioTest"){inject=true;return JSON.stringify({tested:true});}
  if(route==="status"&&inject){inject=false;return JSON.stringify({...await call("status"),error:"测试设备已断开，请重新选择输出设备"});}
  return RapAudio.request(route,body);
 }}}});
 await app.dropFiles("id:workspace",[fileUriFromPath(fixture.project.source)]);await app.waitFor("text:练习设置");
 await app.press("设置");await app.press("播放测试音");await app.press("取消");
 await app.waitFor("text:测试设备已断开，请重新选择输出设备");
});
