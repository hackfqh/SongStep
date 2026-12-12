import {expect,open,test} from "nsh/test";
import {RapAudio} from "rap-audio";
import {desktopPlatform,fileUriFromPath} from "./tests/support/platform";

test("unified import offers original, backing and existing project without changing session on cancel",async()=>{
 const app=await open("./App.tsx",{width:1100,height:940});
 await app.press("导入歌曲");
 expect(app.enabled("id:import-original")).toBe(true);expect(app.enabled("id:import-backing")).toBe(true);expect(app.enabled("id:import-project")).toBe(true);
 await app.press("取消导入");expect(app.texts()).toContain("继续你的练习");
});

test("original without lyrics opens listening and modes preserve transport position",async()=>{
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1080});
 const loaded=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/original-no-lyrics.rapbeat"})));
 await app.dropFiles("id:workspace",[fileUriFromPath(loaded.project.source.replace("pulse-120.wav","original-no-lyrics.rapbeat"))]);
 await app.waitFor("id:listen-practice");expect(app.enabled("试听原唱")).toBe(true);expect(app.enabled("试听伴奏")).toBe(false);
 expect(app.texts()).not.toContain("没有下一句");
 await app.type("id:jump-time","00:04");await app.press("跳转");await app.waitFor("text:已跳转到 00:04.0");
 for(const label of ["跟唱练习","节奏练习","原曲试听"]){
  await app.press(label);const status=JSON.parse(await RapAudio.request("status","{}"));expect(status.position).toBe(4);expect(status.playing).toBe(false);
 }
 await app.press("音轨提取设置");await app.press("BS-RoFormer");await app.waitFor("text:当前方案：BS-RoFormer");await app.press("音轨提取设置");
 expect(JSON.parse(await RapAudio.request("session","{}")).project.separationEngine).toBe("bsroformer");
 await app.press("节奏分析设置");expect(app.enabled("小模型")).toBe(true);await app.press("关闭分析设置");
 expect(app.texts()).toContain("全曲进度 · 点击或拖动定位");
},30000);

test("beat visibility and viewport survive mixing updates and backing-only listening preserves the active mix",async()=>{
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1080});
 const loaded=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 await app.dropFiles("id:workspace",[fileUriFromPath(loaded.project.source.replace("pulse-120.wav","mix-practice.rapbeat"))]);
 await app.waitFor("id:lyric-preview");await app.press("显示拍线");await app.press("伴奏＋人声");await app.press("人声音量 −");await app.waitFor("text:人声 20%");
 expect(app.texts()).toContain("节奏网格");
 await app.press("音轨试听");await app.waitFor("id:listen-practice");
 const current=JSON.parse(await RapAudio.request("session","{}"));expect(current.track).toBe("mix");expect(current.project.mix.enabled).toBe(true);
 expect(Math.abs(current.project.mix.vocalVolume-.2)).toBeLessThan(.00001);
},30000);

test("listening waveform creates and persists a selected loop",async()=>{
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1080});
 const seed=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 await app.dropFiles("id:workspace",[fileUriFromPath(seed.project.source.replace("pulse-120.wav","original-no-lyrics.rapbeat"))]);await app.waitFor("id:listen-practice");
 const target=app.layout("id:timeline")?"id:timeline":"id:overview",width=app.layout(target)!.width;
 await app.touch([{id:12,actions:[{type:"down",target,position:{x:width*.2,y:20}},{type:"move",position:{x:width*.6,y:20}},{type:"up"}]}]);
 await app.wait(100);
 const saved=JSON.parse(await RapAudio.request("session","{}"));expect(saved.project.loopEnabled).toBe(true);expect(saved.project.loopStart).toBeGreaterThan(0);expect(saved.project.loopEnd).toBeLessThan(12);expect(saved.project.loopEnd).toBeGreaterThan(saved.project.loopStart);
},30000);

test("opening another song clears unsubmitted lyric text but switching practice modes preserves it",async()=>{
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1080});
 const seed=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 const root=seed.project.source.replace("pulse-120.wav","");
 await app.dropFiles("id:workspace",[fileUriFromPath(root+"original-only.rapbeat")]);await app.waitFor("id:lyric-preview");await app.press("材料与歌词");await app.type("id:lyrics-text","只属于上一首的歌词");
 await app.press("节奏练习");await app.press("跟唱练习");expect(app.value("id:lyrics-text")).toBe("只属于上一首的歌词");
 await app.dropFiles("id:workspace",[fileUriFromPath(root+"original-no-lyrics.rapbeat")]);await app.waitFor("id:listen-practice");await app.press("添加歌词");expect(app.value("id:lyrics-text")).toBe("");
},30000);

test("home import uses the same material chooser as the toolbar",async()=>{
 const app=await open("./App.tsx",{width:1100,height:940,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>route==="openSong"?"null":RapAudio.request(route,body)}}});
 await app.press("导入一首新歌");expect(app.layout("id:import-dialog")).not.toBeNull();expect(app.enabled("id:import-backing")).toBe(true);await app.press("取消导入");
});
