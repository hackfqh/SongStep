import {expect,test,open} from "nsh/test";
import {lyricPreview} from "./lyric-preview";
import type {Project} from "./model";
const p={bpm:120,offset:0,duration:12,grid:null} as Project;
const lines=[{start:2,end:3,text:"第一句",confirmed:false},{start:5,end:7,text:"第二句",confirmed:false}];
test("lyric preview follows exclusive boundaries, silent gaps, jumps and ending",()=>{
 const a=lyricPreview(lines,2.5,p,0);expect(a.current?.text).toBe("第一句");expect(a.next?.text).toBe("第二句");expect(a.seconds).toBe(2.5);expect(a.beats).toBe(5);
 expect(lyricPreview(lines,3,p,0).phase).toBe("gap");expect(lyricPreview(lines,3,p,0).next?.text).toBe("第二句");
 expect(lyricPreview(lines,5,p,0).current?.text).toBe("第二句");expect(lyricPreview(lines,5,p,0).next).toBe(null);
 expect(lyricPreview(lines,7,p,0).phase).toBe("ended");expect(lyricPreview(lines,1,p,0).phase).toBe("waiting");expect(lyricPreview(lines,1,p,0).next?.text).toBe("第一句");expect(lyricPreview([],1,p,0).phase).toBe("empty");
});
test("next entry uses model beat spacing and includes remaining count-in time",()=>{
 const grid={...p,grid:{beats:[0,1,2,4,5,7],downbeats:[0,5]}};
 const a=lyricPreview(lines,3,grid,1);expect(a.seconds).toBe(3);expect(a.beats).toBe(3.5);
});
test("preview separates actual next lyric from selected target and responds to seek",async()=>{
 const app=await open("../tests/ui/LyricPreviewHarness.tsx",{width:1000,height:500});
 expect(app.texts()).toContain("第一句");expect(app.texts()).toContain("第二句");expect(app.texts()).toContain("练习目标：独立目标");expect(app.texts()).toContain("下一句 · 还有 2.5 秒 · 约 5.0 拍");
 await app.press("跳到间奏");expect(app.texts()).toContain("间奏");expect(app.texts()).toContain("第二句");
 await app.press("跳到结尾");expect(app.texts()).toContain("本段歌词结束");expect(app.texts()).toContain("没有下一句");
 await app.press("回到首句前");expect(app.texts()).toContain("等待开口");expect(app.texts()).toContain("第一句");
 const small=await open("../tests/ui/LyricPreviewHarness.tsx",{width:540,height:550});await small.waitUntil(()=>small.layout("id:next-lyric")!.y>small.layout("id:current-lyric")!.y);
});

test("very long lyrics keep preview bounded and pre-roll updates without seeking",async()=>{
 const app=await open("../tests/ui/LyricPreviewHarness.tsx",{width:540,height:700});
 await app.press("预备拍");expect(app.texts()).toContain("预备拍 · 剩余 1.0 秒");expect(app.texts()).toContain("下一句 · 还有 3.5 秒 · 约 7.0 拍");
 await app.press("完成预备");expect(app.texts()).toContain("当前句");expect(app.texts()).toContain("下一句 · 还有 2.5 秒 · 约 5.0 拍");
 await app.press("超长歌词");expect(app.layout("id:lyric-preview")!.height).toBeLessThanOrEqual(250);expect(app.layout("id:lyric-preview")!.clipped).toBe(false);await app.scroll("id:lyric-preview",10000);expect(app.layout("id:lyric-target-caption")!.clipped).toBe(false);
});
