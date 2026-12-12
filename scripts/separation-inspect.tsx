import {expect,open,test} from "nsh/test";


test("extracts Mel-Band in the UI, cancels safely, restores saved project, and selects BS",async()=>{
 const app=await open("../App.tsx",{width:1360,height:1180});

 const fixture="__SEPARATION_PROJECT__";
 await app.dropFiles("id:workspace",[`file://${fixture}`]);
 await app.waitFor("text:原唱已就绪，提取后即可使用伴奏和人声跟练",{timeout:45000});
 await app.press("提取伴奏和人声");await app.waitFor("text:取消提取");
 expect(app.enabled("导入歌曲")).toBe(false);
 await app.press("取消提取");await app.waitFor("text:已取消提取，原工程已保留",{timeout:20000});
 expect(app.texts()).toContain("原唱已就绪，提取后即可使用伴奏和人声跟练");
 await app.press("提取伴奏和人声");
 await app.waitFor("text:伴奏和人声已就绪，可调低人声开始跟练。草稿自动保存在本机，可另存项目长期管理。",{timeout:600000});
 expect(app.enabled("试听伴奏")).toBe(true);
 expect(app.enabled("试听原唱")).toBe(true);expect(app.enabled("试听人声")).toBe(true);
 await app.press("人声音量 −");await app.waitFor("text:人声 20%");
 await app.press("保存项目");await app.waitUntil(()=>app.texts().some(t=>t.startsWith("已保存到")));
 await app.screenshot(".nsh/screenshots/separation-ready.png");
 await app.dropFiles("id:workspace",[`file://${fixture}`]);await app.waitUntil(()=>app.enabled("静音人声"),{timeout:45000});
 expect(app.enabled("静音人声")).toBe(true);
 await app.press("音轨提取设置");await app.press("BS-RoFormer");await app.waitFor("text:当前方案：BS-RoFormer");
 await app.press("提取伴奏和人声");await app.waitFor("text:取消提取");
 await app.waitFor("text:伴奏和人声已就绪，可调低人声开始跟练。草稿自动保存在本机，可另存项目长期管理。",{timeout:600000});
 expect(app.texts()).toContain("人声 20%");expect(app.texts()).toContain("当前方案：BS-RoFormer");
},1000000);
