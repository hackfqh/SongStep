import {expect,open,test} from "nsh/test";
test("Mac library resumes separated NCM and independently manages practice copies",async()=>{
 const app=await open("./library-test-host.tsx",{width:1360,height:1080});
 await app.dropFiles("id:workspace",["__LIBRARY_AUDIO__"]);
 await app.waitFor("text:原唱已就绪，提取后即可使用伴奏和人声跟练",{timeout:60000});
 await app.press("提取伴奏和人声");await app.waitUntil(()=>app.enabled("试听伴奏"),{timeout:1200000});
 await app.press("人声音量 −");await app.waitFor("text:人声 20%");
 await app.clear("id:jump-time");await app.type("id:jump-time","02:10");await app.press("跳转");await app.waitFor("text:已跳转到 02:10.0");
 await app.press("管理练习 回首");await app.clear("id:practice-name");await app.type("id:practice-name","回首跟练");await app.press("保存名称");
 await app.waitFor("text:回首跟练");
 await app.press("管理练习 回首跟练");await app.press("另建练习");await app.waitFor("text:回首跟练 · 副本",{timeout:60000});
 expect(app.layout("id:practice-library")!.width).toBe(246);
 await app.dropFiles("id:workspace",["__LIBRARY_AUDIO__"]);await app.waitUntil(()=>app.enabled("播放"),{timeout:60000});await app.waitFor("text:人声 20%",{timeout:60000});expect(app.texts()).toContain("02:10.0");
 expect(app.texts().filter(t=>t==="回首跟练").length).toBe(1);
 await app.screenshot(".nsh/screenshots/library-separated-wide.png");
 await app.dropFiles("id:workspace",["__LIBRARY_PROJECT__"]);await app.waitFor("text:你好世界");
 await app.press("打开练习 回首跟练");await app.waitFor("text:人声 20%",{timeout:60000});expect(app.enabled("播放")).toBe(true);expect(app.texts()).toContain("02:10.0");
 await app.press("继续播放 回首跟练 · 副本");await app.waitFor("text:暂停",{timeout:60000});await app.press("打开练习 回首跟练 · 副本");await app.waitFor("text:播放");
 await app.press("管理练习 回首跟练");await app.press("从列表移除");await app.waitFor("text:仅移除练习记录？");await app.press("确认移除");
 await app.waitUntil(()=>!app.texts().includes("回首跟练"));
 // Reimporting the original source must resume its remaining primary rather than
 // the explicitly created variant. The removed primary may be recreated.
 await app.press("打开练习 字词测试");await app.waitFor("text:你好世界");
 await app.dropFiles("id:workspace",["__LIBRARY_AUDIO__"]);await app.waitFor("text:原唱已就绪，提取后即可使用伴奏和人声跟练",{timeout:60000});
 await app.screenshot(".nsh/screenshots/library-wide.png");
 await app.window("main").pressClose();await app.waitFor("text:关闭前保存练习？");await app.press("保留草稿并关闭");await app.waitUntil(()=>app.window("main").state()===null);
},1300000);

test("Mac library drawer leaves full navigation usable at minimum size",async()=>{
 const app=await open("./library-small-host.tsx",{width:1100,height:940});
 await app.waitUntil(()=>app.layout("id:workspace")!.width<=1100);
 await app.press("我的练习");await app.waitFor("id:library-search");
 await app.type("id:library-search","回首跟练 · 副本");await app.press("打开练习 回首跟练 · 副本");
 await app.waitFor("text:人声 20%",{timeout:60000});expect(app.layout("id:practice-library")).toBeNull();
 const progress=app.layout("id:song-progress")!;expect(progress.width).toBeGreaterThan(600);
 await app.clear("id:jump-time");await app.type("id:jump-time","01:00");await app.press("跳转");await app.waitFor("text:已跳转到 01:00.0");
 await app.screenshot(".nsh/screenshots/library-minimum.png");
 await app.press("我的练习");await app.waitFor("id:library-search");await app.screenshot(".nsh/screenshots/library-drawer.png");await app.press("收起");
 await app.window("main").pressClose();await app.waitFor("text:关闭前保存练习？");await app.press("保留草稿并关闭");await app.waitUntil(()=>app.window("main").state()===null);
},120000);
