import {desktopPlatform,fileUriFromPath} from "./tests/support/platform";
import { expect, open, test } from "nsh/test";
import { RapAudio } from "rap-audio";

test("processing checkpoints a draft and restart recovery restores settings paused",async()=>{
 const loaded=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 expect(loaded.draft.id.length).toBeGreaterThan(0);
 const changed={...loaded.project,volume:.4,markers:[{time:2,label:"草稿进词"}]};
 const updated=JSON.parse(await RapAudio.request("settings",JSON.stringify(changed)));
 expect(updated.draft.dirty).toBe(true);
 await RapAudio.request("seek",JSON.stringify({position:3}));
 await RapAudio.request("draftCheckpoint","{}");
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1280,height:1080,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  // Other test files create their own drafts concurrently. Select this test's
  // actual stored snapshot while leaving restoration and writes native.
  if(route==="draftList")return JSON.stringify({entries:[updated.draft],invalid:0});
  return RapAudio.request(route,body);
 }}}});
 await app.waitFor("text:最近打开的项目");await app.press(`id:recent-open-${updated.draft.id}`);
 await app.waitFor("text:已恢复草稿，请试听后继续练习。恢复时保持暂停。");
 expect(app.texts()).toContain("总音量 40%");expect(app.texts()).toContain("草稿进词");expect(app.texts()).toContain("播放");
 const restored=JSON.parse(await RapAudio.request("session","{}"));expect(Math.abs(restored.project.volume-.4)).toBeLessThan(.00001);
 const state=JSON.parse(await RapAudio.request("status","{}"));expect(state.position).toBe(3);expect(state.playing).toBe(false);
 await app.window("main").pressClose();await app.waitFor("text:关闭前保存练习？");
 await app.press("取消关闭");expect(app.window("main").state()).not.toBeNull();
 await app.window("main").pressClose();await app.press("保留草稿并关闭");
 await app.waitUntil(()=>app.window("main").state()===null);
},30000);

test("global navigation shows duration, exits an outside loop and preserves playback in both modes",async()=>{
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1280,height:1080});
 const fixture=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 await app.dropFiles("id:workspace",[fileUriFromPath(fixture.project.source)]);await app.waitFor("text:练习设置");
 expect(app.texts()).toContain("全曲进度 · 点击或拖动定位");expect(app.texts()).toContain("00:12.0");
 await app.clear("id:loop-start");await app.type("id:loop-start","2");
 await app.clear("id:loop-end");await app.type("id:loop-end","4");await app.press("应用循环范围");
 await app.type("id:jump-time","00:03");await app.press("跳转");
 await app.waitUntil(()=>app.texts().includes("00:03.0"));
 let session=JSON.parse(await RapAudio.request("session","{}"));expect(session.project.loopEnabled).toBe(true);
 await app.clear("id:jump-time");await app.type("id:jump-time","00:08");await app.submit("id:jump-time");
 await app.waitFor("text:已退出循环，已跳转到 00:08.0");
 session=JSON.parse(await RapAudio.request("session","{}"));expect(session.project.loopEnabled).toBe(false);
 let state=JSON.parse(await RapAudio.request("status","{}"));expect(state.position).toBe(8);expect(state.playing).toBe(false);
 await app.press("跟唱练习");expect(app.texts()).toContain("全曲进度 · 点击或拖动定位");
 const w=app.layout("id:song-progress")!.width;
 await app.touch([{id:9,actions:[{type:"down",target:"id:song-progress",position:{x:w/2,y:15}},{type:"up"}]}]);
 await app.waitUntil(()=>app.texts().includes("00:06.0"));
 await app.clear("id:jump-time");await app.type("id:jump-time","00:04");
 await app.press("播放");await app.waitFor("text:暂停");await app.press("跳转");
 await app.waitFor("text:已跳转到 00:04.0");
 state=JSON.parse(await RapAudio.request("status","{}"));expect(state.playing).toBe(true);expect(state.position).toBeGreaterThanOrEqual(4);expect(state.position).toBeLessThan(12);
 await app.press("暂停");await app.press("回到开头");await app.waitUntil(()=>app.texts().includes("00:00.0"));
},30000);

test("NCM drops import a converted original and expose separation", async()=>{
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1080});
 const imported=JSON.parse(await RapAudio.request("importOriginalPath",JSON.stringify({forceNew:true,path:"tests/fixtures/synthetic.ncm"})));
 expect(imported.project.sourceKind).toBe("original");
 // Resolve a stable absolute fixture path using the public decoder route.
 const fixture=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 await app.dropFiles("id:workspace",[fileUriFromPath(fixture.project.source.replace("pulse-120.wav","synthetic.ncm"))]);
 await app.waitFor("text:原唱已就绪，提取后即可使用伴奏和人声跟练",{timeout:15000});
 expect(app.enabled("提取伴奏和人声")).toBe(true);expect(app.enabled("试听伴奏")).toBe(false);
 const current=JSON.parse(await RapAudio.request("session","{}"));
 expect(current.project.source.endsWith("original.flac")).toBe(true);
 expect(current.track).toBe("original");expect(current.project.song.title).toBe("synthetic");
});

test("original-only projects expose default separation and retain model choice", async () => {
  const app = await open("./App.tsx", { platform:desktopPlatform, width: 1360, height: 1080 });
  const loaded = JSON.parse(await RapAudio.request("importPath", JSON.stringify({forceNew:true,path:"tests/fixtures/original-only.rapbeat"})));
  await app.dropFiles("id:workspace", [fileUriFromPath(loaded.project.source.replace("pulse-120.wav","original-only.rapbeat"))]);
  await app.waitFor("text:原唱已就绪，提取后即可使用伴奏和人声跟练", {timeout:15000});
  expect(app.enabled("试听伴奏")).toBe(false);
  expect(app.enabled("提取伴奏和人声")).toBe(true);
  expect(app.texts()).toContain("当前方案：Mel-Band（默认）");
  await app.press("音轨提取设置");
  await app.press("BS-RoFormer");
  await app.waitFor("text:当前方案：BS-RoFormer");
  const session = JSON.parse(await RapAudio.request("session", "{}"));
  expect(session.project.separationEngine).toBe("bsroformer");
  await app.press("Mel-Band（默认）");
  await app.waitFor("text:当前方案：Mel-Band（默认）");
});

test("opens the native practice workspace with clear import actions", async () => {
  const app = await open("./App.tsx", { width: 1200, height: 850 });
  expect(app.texts()).toContain("导入歌曲");
  await app.press("导入歌曲");expect(app.enabled("id:import-project")).toBe(true);await app.press("取消导入");
  expect(app.texts()).toContain("继续你的练习");
});

test("settings explain calibration and can be closed", async () => {
  const app = await open("./App.tsx", { width: 1200, height: 850 });
  await app.press("使用说明");
  expect(app.texts()).toContain("试听后确认小节第一拍");
  await app.press("返回练习");
  expect(app.texts()).toContain("继续你的练习");
});

test("imports real audio, edits loop and markers, and validates calibration", async () => {
  const app = await open("./App.tsx", { platform:desktopPlatform, width: 1280, height: 900 });
  const fixture = JSON.parse(await RapAudio.request("importPath", JSON.stringify({forceNew:true, path: "tests/fixtures/pulse-120.wav" })));
  await app.dropFiles("id:workspace", [fileUriFromPath(fixture.project.source)]);
  await app.waitFor("text:练习设置", { timeout: 15000 });
  expect(app.texts().some(t=>t.startsWith("pulse-120.wav"))).toBe(true);
  await app.touch([{ id: 1, actions: [
    { type: "down", target: "id:timeline", position: { x: 120, y: 22 } },
    { type: "move", position: { x: 550, y: 22 } },
    { type: "up" },
  ] }]);
  await app.wait(100);
  expect(Number(app.value("id:loop-start"))).toBeGreaterThan(0);
  expect(Number(app.value("id:loop-end"))).toBeLessThan(12);
  await app.type("id:marker-label", "第一句");
  await app.press("在当前位置添加标记");
  await app.waitFor("text:第一句");
  await app.press("校正节拍");
  await app.clear("id:bpm");
  await app.type("id:bpm", "0");
  await app.press("应用");
  await app.waitFor("text:BPM 应在 30–300 之间");
  await app.clear("id:bpm");
  await app.type("id:bpm", "100");
  await app.press("应用");
  await app.waitFor("text:100.00 BPM  ·  4/4");
  await app.clear("id:loop-start");
  await app.type("id:loop-start", "1");
  await app.clear("id:loop-end");
  await app.type("id:loop-end", "5");
  await app.press("应用循环范围");
  expect(app.value("id:loop-start")).toBe("1.000");
  expect(app.value("id:loop-end")).toBe("5.000");
}, 30000);

test("all three local engines can be selected and preserve practice settings", async () => {
  const app = await open("./App.tsx", { platform:desktopPlatform, width: 1280, height: 980 });
  const fixture = JSON.parse(await RapAudio.request("importPath", JSON.stringify({forceNew:true, path: "tests/fixtures/pulse-120.wav" })));
  await app.dropFiles("id:workspace", [fileUriFromPath(fixture.project.source)]);
  await app.waitFor("text:练习设置", { timeout: 15000 });
  await app.type("id:marker-label", "保留这个标记");
  await app.press("在当前位置添加标记");
  await app.waitFor("text:保留这个标记");
  await app.clear("id:loop-start"); await app.type("id:loop-start", "1");
  await app.clear("id:loop-end"); await app.type("id:loop-end", "5");
  await app.press("应用循环范围");
  for (const label of ["小模型", "主模型", "快速分析", "小模型"]) {
    await app.press("节奏分析设置");
    await app.press(label);
    await app.press("应用并重新分析");
    await app.waitUntil(() => app.texts().some(t => t.startsWith(`${label}已应用`)), { timeout: 60000 });
    expect(app.texts()).toContain("保留这个标记");
    expect(app.value("id:loop-start")).toBe("1.000");
    expect(app.value("id:loop-end")).toBe("5.000");
  }
  expect(app.texts().some(t => t.includes("使用本机缓存"))).toBe(true);
  await app.press("校正节拍");
  await app.clear("id:bpm"); await app.type("id:bpm", "100");
  await app.press("应用");
  await app.waitUntil(() => app.texts().some(t => t.includes("小模型 · 固定网格")));
  await app.press("恢复自动分析");
  await app.waitUntil(() => app.texts().some(t => t.includes("小模型 · 逐拍时间")));
}, 180000);

test("imports timed lyrics, keeps weak entry and rehearses a phrase with corrections", async()=>{
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1280,height:980});
 const fixture=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 await app.dropFiles("id:workspace",[fileUriFromPath(fixture.project.source)]);
 await app.waitFor("text:练习设置");
 const root=fixture.project.source.replace(/pulse-120\.wav$/,"");
 await app.dropFiles("id:workspace",[fileUriFromPath(root+'practice.lrc')]);
 await app.waitFor("text:第一句练习");
 expect(app.texts()).toContain("第一句练习");
 await app.press("第 1 句");
 expect(app.value("id:lyric-start")).toBe("2.250");
 await app.press("句首延后 50ms");
 await app.waitUntil(()=>app.value("id:lyric-start")==="2.300");
 await app.press("确认本句时间");
 await app.waitFor("text:已确认");
 await app.press("选中本句循环");
 const current=JSON.parse(await RapAudio.request("session","{}"));
 expect(current.project.loopEnabled).toBe(true);
 expect(current.project.loopStart).toBeLessThan(2.3);
 expect(current.project.song.lines[0].start).toBe(2.3);
 await app.press("材料与歌词");await app.press("歌词整体延后 100ms");await app.press("材料与歌词");
 await app.press("第 1 句");expect(app.value("id:lyric-start")).toBe("2.400");
 await app.press("节奏练习");
 expect(app.texts()).toContain("练习设置");
},30000);

test("lyric search failure preserves existing timed lyrics and sends no audio",async()=>{
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1100,network:{"https://lrclib.net/api/search*":{status:503,body:"unavailable"}}});
 const fixture=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 await app.dropFiles("id:workspace",[fileUriFromPath(fixture.project.source)]);
 await app.waitFor("text:练习设置");
 await app.dropFiles("id:workspace",[fileUriFromPath(fixture.project.source.replace(/pulse-120\.wav$/, "practice.lrc"))]);
 await app.waitFor("text:第一句练习");await app.press("材料与歌词");
 await app.clear("id:song-title");await app.type("id:song-title","测试歌");
 await app.press("联网搜索歌词");
 await app.waitUntil(()=>app.texts().some(t=>t.includes("503")),{timeout:20000});
 expect(app.texts()).toContain("第一句练习");
 const requests=app.requests();expect(requests.length).toBe(1);expect(requests[0].method).toBe("GET");expect(requests[0].body||"").toBe("");
},30000);

test("word times can be inspected, corrected and cleared when parent lyrics change",async()=>{
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1120});
 const fixture=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 const project=fixture.project.source.replace(/pulse-120\.wav$/,"word-practice.rapbeat");
 await app.dropFiles("id:workspace",[fileUriFromPath(project)]);
 await app.waitFor("text:你好世界");await app.press("第 1 句");
 expect(app.texts().some(t=>t.includes("字词待确认"))).toBe(true);
 await app.press("字词 1：你好");
 await app.press("字词延后 20ms");
 await app.waitUntil(()=>app.texts().some(t=>t.includes("2.120")));
 await app.press("确认这个字词");
 let current=JSON.parse(await RapAudio.request("session","{}"));
 expect(current.project.song.lines[0].words[0].confirmed).toBe(true);
 await app.clear("id:lyric-line-text");await app.type("id:lyric-line-text","改过歌词");await app.press("应用本句修改");
 await app.waitUntil(()=>!app.texts().includes("字词 1：你好"));
 current=JSON.parse(await RapAudio.request("session","{}"));expect(current.project.song.lines[0].words||null).toBe(null);
},30000);

test("alignment route accepts its own engine names through the public native request",async()=>{
 await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1120});
 await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"}));
 for(const engine of ["auto","chinese","multilingual"]){
   let error="";try{await RapAudio.request("alignLyrics",JSON.stringify({engine,index:0}));}catch(e){error=String(e);}
   expect(error.includes("未知分析方式")).toBe(false);
   expect(error.includes("歌词")).toBe(true);
 }
});

test("mix mode remembers independent gains and mute while switching solo tracks",async()=>{
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1120});
 const fixture=JSON.parse(await RapAudio.request("importPath",JSON.stringify({forceNew:true,path:"tests/fixtures/pulse-120.wav"})));
 const source=fixture.project.source;
 const mixPath=source.replace(/pulse-120\.wav$/,"mix-practice.rapbeat");
 await app.dropFiles("id:workspace",[fileUriFromPath(mixPath)]);
 await app.waitFor("text:伴奏＋人声");
 await app.press("伴奏＋人声");await app.press("人声音量 −");await app.press("静音人声");await app.press("伴奏音量 −");
 await app.waitUntil(()=>app.texts().includes("人声 20% · 已静音"));
 let current=JSON.parse(await RapAudio.request("session","{}"));
 expect(current.project.mix.enabled).toBe(true);expect(current.project.mix.vocalMuted).toBe(true);
 expect(Math.abs(current.project.mix.vocalVolume-.2)).toBeLessThan(.0001);
 await app.press("试听伴奏");await app.press("伴奏＋人声");
 await app.waitUntil(()=>app.texts().includes("人声 20% · 已静音"));
 await app.press("恢复人声");await app.press("静音伴奏");
 current=JSON.parse(await RapAudio.request("session","{}"));
 expect(current.project.mix.vocalMuted).toBe(false);expect(current.project.mix.backingMuted).toBe(true);
 expect(current.track).toBe("mix");
},30000);
