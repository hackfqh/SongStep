import {expect,open,test} from "nsh/test";
test("Mac settings restore across windows and separation uses the selected directory",async()=>{
 const app=await open("./settings-native-host.tsx",{width:1100,height:940});
 await app.waitUntil(()=>app.layout("id:workspace")!.width<=1100);
 await app.press("设置");await app.waitFor("text:伴奏和人声默认保存位置");expect(app.texts()).toContain("__SETTINGS_OUTPUT__");
 await app.screenshot(".nsh/screenshots/settings-minimum.png");await app.press("取消");
 await app.dropFiles("id:workspace",["__SETTINGS_SOURCE__"]);await app.waitFor("text:原唱已就绪，提取后即可使用伴奏和人声跟练");
 await app.press("提取伴奏和人声");await app.waitUntil(()=>app.enabled("试听伴奏"),{timeout:1200000});
 await app.screenshot(".nsh/screenshots/settings-separated.png");
 await app.window("main").pressClose();await app.waitFor("text:关闭前保存练习？");await app.press("保留草稿并关闭");await app.waitUntil(()=>app.window("main").state()===null);
 const again=await open("./settings-native-host.tsx",{width:1100,height:940});await again.press("设置");await again.waitFor("text:伴奏和人声默认保存位置");expect(again.texts()).toContain("__SETTINGS_OUTPUT__");
 await again.press("恢复默认");await again.press("保存设置");await again.waitFor("text:设置已保存。");await again.window("main").pressClose();await again.waitUntil(()=>again.window("main").state()===null);
},1300000);
