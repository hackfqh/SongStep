import {test,expect,open} from "nsh/test";
test("Mac current and next lyrics follow playback independently from selected target",async()=>{
 for(const size of ["small","wide"]){
  const app=await open(`./preview-${size}-host.tsx`,{width:size==="small"?1100:1360,height:size==="small"?940:1080});
  await app.dropFiles("id:workspace",["__PREVIEW_PROJECT__"]);await app.waitFor("id:lyric-preview");
  await app.scroll("id:follow-left",600);await app.scroll("id:lyrics-list",400);await app.press("第 3 句");await app.scroll("id:follow-left",-1000);
  await app.clear("id:jump-time");await app.type("id:jump-time","00:02.5");await app.press("跳转");await app.waitFor("text:下一句 · 还有 2.5 秒 · 约 5.0 拍");
  expect(app.texts()).toContain("下一句提前预读，跟着节拍准确开口");expect(app.texts().some(t=>t.startsWith("练习目标：较长的第三句"))).toBe(true);
  expect(app.layout("id:next-lyric")!.y).toBeGreaterThan(app.layout("id:current-lyric")!.y+app.layout("id:current-lyric")!.height);
  expect(app.layout("id:next-lyric")!.x).toBe(app.layout("id:current-lyric")!.x);
  await app.screenshot(`.nsh/screenshots/lyric-preview-${size}.png`);
  await app.clear("id:jump-time");await app.type("id:jump-time","00:03");await app.press("跳转");await app.waitFor("text:间奏");
  await app.clear("id:jump-time");await app.type("id:jump-time","00:06");await app.press("跳转");await app.waitFor("text:下一句 · 还有 2.0 秒 · 约 4.0 拍");
  await app.screenshot(`.nsh/screenshots/lyric-preview-long-${size}.png`);
  await app.clear("id:jump-time");await app.type("id:jump-time","00:10");await app.press("跳转");await app.waitFor("text:本段歌词结束");expect(app.texts()).toContain("没有下一句");
  await app.window("main").pressClose();await app.waitUntil(()=>app.window("main").state()===null);
 }
},240000);

test("Mac narrow preview scrolls very long lyrics within its height limit",async()=>{
 const app=await open("../tests/ui/LyricPreviewHarness.tsx",{width:540,height:700});
 await app.press("超长歌词");expect(app.layout("id:lyric-preview")!.height).toBeLessThanOrEqual(250);
 await app.scroll("id:lyric-preview",10000);await app.waitUntil(()=>!app.layout("id:lyric-target-caption")!.clipped);await app.screenshot(".nsh/screenshots/lyric-preview-narrow-long.png");
},60000);
