import {test,expect,open} from "nsh/test";
test("Mac startup recent five support missing materials, view all, paused opening and resume",async()=>{
 const app=await open("./recent-small-host.tsx",{width:1100,height:940});
 await app.waitUntil(()=>app.layout("id:workspace")!.width<=1100);await app.waitFor("text:最近打开的项目");
 expect(app.layout("id:recent-project-recent-native-4")).not.toBeNull();expect(app.layout("id:recent-project-recent-native-5")).toBeNull();
 expect(app.enabled("id:recent-play-recent-native-1")).toBe(false);
 await app.screenshot(".nsh/screenshots/recent-minimum.png");
 await app.press("查看全部");await app.waitFor("id:practice-library");expect(app.texts()).toContain("旧版本练习");await app.press("收起");
 await app.press("id:recent-open-recent-native-1");await app.waitFor("text:找不到项目中的伴奏，请重新选择原音频。");await app.press("取消定位");
 await app.press("id:recent-open-recent-native-0");await app.waitFor("text:练习设置");expect(app.enabled("播放")).toBe(true);expect(app.texts()).toContain("总音量 45%");expect(app.texts()).toContain("00:03.0");
 await app.press("音量 −");await app.waitFor("text:总音量 35%");
 await app.window("main").pressClose();await app.waitFor("text:关闭前保存练习？");await app.press("保留草稿并关闭");await app.waitUntil(()=>app.window("main").state()===null);
 const again=await open("./recent-wide-host.tsx",{width:1360,height:1080});await again.waitFor("text:最近打开的项目");await again.waitUntil(()=>again.layout("id:workspace")!.width>=1360);
 await again.screenshot(".nsh/screenshots/recent-wide.png");
 await again.press("id:recent-play-recent-native-0");await again.waitFor("text:暂停");expect(again.texts()).toContain("总音量 35%");await again.press("暂停");
 await again.window("main").pressClose();await again.waitFor("text:关闭前保存练习？");await again.press("保留草稿并关闭");await again.waitUntil(()=>again.window("main").state()===null);
},60000);
