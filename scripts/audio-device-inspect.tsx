import {test,expect,open} from "nsh/test";
test("Mac output selection tests a real device and persists after restart at minimum size",async()=>{
 const app=await open("./device-test-host.tsx",{width:1100,height:940});await app.waitUntil(()=>app.layout("id:workspace")!.width<=1100);
 await app.press("设置");await app.waitFor("text:音频输出");await app.waitUntil(()=>app.texts().some(t=>t.startsWith("跟随系统默认：")&&!t.includes("正在检测")));
 const defaultLabel=app.texts().find(t=>t.startsWith("跟随系统默认："))!;const name=defaultLabel.replace("跟随系统默认：","");
 await app.press(`选择设备 ${name}`);await app.press("播放测试音");await app.waitFor("text:测试音已播放，练习保持暂停。");
 await app.screenshot(".nsh/screenshots/audio-settings-minimum.png");await app.press("保存设置");await app.waitFor("text:设置已保存。");
 await app.window("main").pressClose();await app.waitUntil(()=>app.window("main").state()===null);
 const again=await open("./device-test-host.tsx",{width:1100,height:940});await again.press("设置");await again.waitFor(`text:${name}`);await again.press("刷新设备");
 await again.press("播放测试音");await again.waitFor("text:测试音已播放，练习保持暂停。");await again.press("取消");
 await again.dropFiles("id:workspace",["__DEVICE_AUDIO__"]);await again.waitFor("text:练习设置");
 await again.clear("id:jump-time");await again.type("id:jump-time","00:03");await again.press("跳转");await again.waitFor("text:已跳转到 00:03.0");
 await again.press("设置");await again.press("播放测试音");await again.waitFor("text:测试音已播放，练习保持暂停。");await again.press("取消");expect(again.texts()).toContain("00:03.0");expect(again.enabled("播放")).toBe(true);
 await again.press("播放");await again.waitFor("text:暂停");await again.press("设置");await again.press(defaultLabel);await again.press("保存设置");await again.waitFor("text:设置已保存。");expect(again.enabled("播放")).toBe(true);
 await again.window("main").pressClose();await again.press("保留草稿并关闭");await again.waitUntil(()=>again.window("main").state()===null);
},180000);
