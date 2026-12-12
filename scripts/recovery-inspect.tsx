import {expect,open,test} from "nsh/test";
test("Mac separation autosaves and restores tracks, settings and position across windows",async()=>{
 const app=await open("../App.tsx",{width:1360,height:1080});
 await app.dropFiles("id:workspace",["__RECOVERY_AUDIO__"]);
 await app.waitFor("text:原唱已就绪，提取后即可使用伴奏和人声跟练",{timeout:60000});
 await app.press("提取伴奏和人声");
 await app.waitUntil(()=>app.enabled("试听伴奏"),{timeout:1200000});
 await app.waitUntil(()=>app.texts().some(t=>t.startsWith("草稿已自动保存")));
 await app.press("人声音量 −");await app.waitFor("text:人声 20%");
 await app.clear("id:jump-time");await app.type("id:jump-time","02:10");await app.submit("id:jump-time");
 await app.waitFor("text:已跳转到 02:10.0");
 await app.window("main").pressClose();await app.waitFor("text:关闭前保存练习？");
 await app.screenshot(".nsh/screenshots/recovery-close.png");
 await app.press("取消关闭");expect(app.enabled("播放")).toBe(true);
 await app.window("main").pressClose();await app.press("保留草稿并关闭");
 await app.waitUntil(()=>app.window("main").state()===null);
 const resumed=await open("../App.tsx",{width:1360,height:1080});
 await resumed.waitFor("text:最近打开的项目");await resumed.screenshot(".nsh/screenshots/recovery-startup.png");
 await resumed.press("打开最近项目 回首");
 await resumed.waitFor("text:已恢复草稿，请试听后继续练习。恢复时保持暂停。",{timeout:60000});
 expect(resumed.enabled("试听伴奏")).toBe(true);expect(resumed.enabled("试听原唱")).toBe(true);expect(resumed.enabled("试听人声")).toBe(true);
 expect(resumed.texts()).toContain("人声 20%");expect(resumed.texts()).toContain("02:10.0");expect(resumed.enabled("播放")).toBe(true);
 await resumed.screenshot(".nsh/screenshots/recovery-restored.png");
 await resumed.keyboard.press("mod+q");await resumed.waitFor("text:关闭前保存练习？");await resumed.press("取消关闭");
 await resumed.window("main").pressClose();await resumed.press("保留草稿并关闭");
 await resumed.waitUntil(()=>resumed.window("main").state()===null);
},1300000);

test("Mac existing project save-and-close persists the real project file",async()=>{
 const app=await open("../App.tsx",{width:1360,height:1080});
 await app.dropFiles("id:workspace",["__RECOVERY_PROJECT__"]);await app.waitFor("text:练习设置");
 await app.press("音量 −");await app.waitFor("text:总音量 70%");
 await app.window("main").pressClose();await app.waitFor("text:关闭前保存练习？");
 await app.press("保存项目并关闭");await app.waitUntil(()=>app.window("main").state()===null);
 const app2=await open("../App.tsx",{width:1360,height:1080});
 await app2.dropFiles("id:workspace",["__RECOVERY_PROJECT__"]);await app2.waitFor("text:总音量 70%");
 await app2.window("main").pressClose();await app2.waitUntil(()=>app2.window("main").state()===null);
},120000);
