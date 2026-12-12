import {test,expect,open} from "nsh/test";
test("SongStep native import, listening, folded settings and lyric practice fit both window sizes",async()=>{
 for(const size of ["small","wide"]){
  const app=await open(`./songstep-${size}-host.tsx`);
  await app.press("导入歌曲");await app.waitFor("id:import-dialog");expect(app.enabled("id:import-original")).toBe(true);await app.press("取消导入");
  await app.dropFiles("id:workspace",["__original-no-lyrics__"]);await app.waitFor("id:listen-practice");
  expect(app.texts()).toContain("SongStep");expect(app.texts()).not.toContain("没有下一句");expect(app.texts()).not.toContain("小模型");
  await app.clear("id:jump-time");await app.type("id:jump-time","00:04");await app.press("跳转");await app.waitFor("text:已跳转到 00:04.0");
  await app.screenshot(`.nsh/screenshots/songstep-listen-${size}.png`);
  const waveWidth=app.layout("id:timeline")!.width;
  await app.drag("id:loop-ruler",{x:waveWidth*.2,y:0});
  await app.waitUntil(()=>app.texts().some(t=>t.includes("草稿已自动保存")));

  await app.press("音轨提取设置");await app.press("BS-RoFormer");await app.waitFor("text:当前方案：BS-RoFormer");await app.press("音轨提取设置");
  await app.press("节奏练习");await app.waitFor("text:练习设置");expect(app.enabled("播放")).toBe(true);
  await app.press("节奏分析设置");await app.waitFor("text:主模型");await app.screenshot(`.nsh/screenshots/songstep-analysis-${size}.png`);await app.press("关闭分析设置");
  await app.press("原曲试听");expect(app.texts()).toContain("00:04.0");
  await app.press("添加歌词");await app.waitFor("text:练习材料");expect(app.enabled("导入 LRC / TXT")).toBe(true);
  await app.dropFiles("id:workspace",["__mix-practice__"]);await app.waitFor("text:当前歌词保持清晰，跟着原曲逐句练习");await app.waitUntil(()=>app.enabled("播放"));await app.screenshot(`.nsh/screenshots/songstep-before-seek-${size}.png`);
  await app.clear("id:jump-time");await app.type("id:jump-time","00:02.5");await app.press("跳转");await app.waitFor("text:下一句 · 还有 2.5 秒 · 约 5.0 拍");
  expect(app.layout("id:next-lyric")!.y).toBeGreaterThan(app.layout("id:current-lyric")!.y+app.layout("id:current-lyric")!.height);
  expect(app.layout("id:song-progress")!.clipped).toBe(false);
  await app.press("伴奏＋人声");await app.press("人声音量 −");await app.waitFor("text:人声 20%");
  await app.screenshot(`.nsh/screenshots/songstep-sing-${size}.png`);
  await app.press("显示拍线");await app.waitFor("text:节奏网格");await app.press("四分之一拍");await app.screenshot(`.nsh/screenshots/songstep-beats-${size}.png`);
  await app.window("main").pressClose();await app.waitFor("text:关闭前保存练习？");await app.press("保留草稿并关闭");await app.waitUntil(()=>app.window("main").state()===null);
 }
},300000);
