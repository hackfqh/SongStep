import {expect,open,test} from "nsh/test";
test("imports a real NCM, matches lyrics and separates its complete original",async()=>{
 const app=await open("../App.tsx",{width:1360,height:1180});
 await app.dropFiles("id:workspace",["__NCM_URI__"]);
 await app.waitFor("text:原唱已就绪，提取后即可使用伴奏和人声跟练",{timeout:60000});
 expect(app.enabled("试听原唱")).toBe(true);expect(app.enabled("试听伴奏")).toBe(false);
 expect(app.enabled("提取伴奏和人声")).toBe(true);
 await app.screenshot(".nsh/screenshots/ncm-imported.png");
 await app.press("提取伴奏和人声");await app.waitFor("text:取消提取");
 try {
  await app.waitUntil(()=>app.enabled("试听伴奏"),{timeout:1200000});
 } catch(e) {console.log("NCM UI after separation",app.texts());await app.screenshot(".nsh/screenshots/ncm-status.png");throw e;}
 expect(app.enabled("试听原唱")).toBe(true);expect(app.enabled("试听伴奏")).toBe(true);expect(app.enabled("试听人声")).toBe(true);
 await app.press("伴奏＋人声");await app.press("播放");await app.waitFor("text:暂停");await app.wait(1200);
 await app.press("静音人声");await app.waitFor("text:人声 25% · 已静音");await app.press("恢复人声");
 await app.press("试听原唱");await app.wait(300);await app.press("伴奏＋人声");await app.press("暂停");
 await app.screenshot(".nsh/screenshots/ncm-separated.png");
},1300000);
