import { expect,open,test } from "nsh/test";
const sources: string[] = __WORD_SOURCES__;
for (let source=0;source<sources.length;source++) {
 test(`real song ${source+1} aligns known text offline with quality fallback`,async()=>{
  const app=await open("../App.tsx",{width:1460,height:1220});
  await app.dropFiles("id:workspace",[sources[source]]);
  await app.waitFor("text:跟唱练习",{timeout:45000});
  const indices=source===0?[0,2]:[0,1,4];
  for(const index of indices){
   await app.press(`第 ${index+1} 句`);
   await app.press("自动对齐本句");
   await app.waitUntil(()=>app.texts().some(t=>t.startsWith("字词对齐：")||t.includes("字词对齐失败")||t==="未知分析方式"),{timeout:180000});
   expect(app.texts().some(t=>t.startsWith("字词对齐："))).toBe(true);
   const first=app.texts().find(t=>t.startsWith("字词 1："));
   const fallback=app.texts().some(t=>t.startsWith("本句回退："));
   expect(!!first||fallback).toBe(true);
   if(first)await app.press(first);
   await app.screenshot(`.nsh/screenshots/words-${source}-${index}.png`);
  }
 },600000);
}
