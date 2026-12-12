import {desktopPlatform,fileUriFromPath} from "./tests/support/platform";
import {expect,open,test} from "nsh/test";
import {RapAudio} from "rap-audio";
const call=async(route:string,body:any={})=>JSON.parse(await RapAudio.request(route,JSON.stringify(body)));

test("repeat imports resume a primary practice and duplicates keep independent settings",async()=>{
 const first=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});
 await call("settings",{...first.project,volume:.37});await call("seek",{position:4});await call("draftCheckpoint");
 const again=await call("importPath",{path:"tests/fixtures/pulse-120.wav"});
 expect(again.draft.id).toBe(first.draft.id);expect(Math.abs(again.project.volume-.37)).toBeLessThan(.00001);expect(again.position).toBe(4);expect(again.draftId).toBe(first.draft.id);
 await call("draftRename",{id:first.draft.id,title:"独立练习"});
 const copy=await call("draftDuplicate",{id:first.draft.id});expect(copy.draft.id===first.draft.id).toBe(false);expect(copy.projectPath||null).toBe(null);
 await call("settings",{...copy.project,volume:.22});
 const original=await call("draftRestore",{id:first.draft.id});expect(Math.abs(original.project.volume-.37)).toBeLessThan(.00001);expect(original.draft.title).toBe("独立练习");
 let error="";try{await call("draftRemove",{id:first.draft.id});}catch(e){error=String(e);}expect(error.includes("当前练习")).toBe(true);
 await call("draftRemove",{id:copy.draft.id});expect((await call("draftList")).entries.some((d:any)=>d.id===copy.draft.id)).toBe(false);
 const still=await call("importPath",{path:"tests/fixtures/pulse-120.wav"});expect(still.draft.id).toBe(first.draft.id);
});

test("library searches, switches paused, plays and manages independent copies",async()=>{
 const one=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});await call("draftRename",{id:one.draft.id,title:"甲练习"});
 const two=await call("draftDuplicate",{id:one.draft.id});await call("draftRename",{id:two.draft.id,title:"乙练习"});await call("seek",{position:5});await call("draftCheckpoint");
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1080});
 await app.waitFor("text:我的练习");expect(app.layout("id:practice-library")!.width).toBe(246);await app.type("id:library-search","甲练习");
 await app.waitUntil(()=>app.layout(`id:practice-${two.draft.id}`)===null);await app.press(`id:practice-${one.draft.id}`);await app.waitFor("text:练习设置");
 expect((await call("status")).playing).toBe(false);
 await app.clear("id:library-search");await app.press(`id:practice-play-${two.draft.id}`);await app.waitFor("text:暂停");expect((await call("status")).position).toBeGreaterThanOrEqual(5);
 await app.press(`id:practice-${two.draft.id}`);await app.waitFor("text:播放");expect((await call("status")).playing).toBe(false);await app.press(`id:practice-manage-${two.draft.id}`);await app.clear("id:practice-name");await app.type("id:practice-name","改名练习");await app.press("保存名称");
 await app.waitFor("text:改名练习");await app.press(`id:practice-manage-${one.draft.id}`);await app.press("从列表移除");await app.waitFor("text:仅移除练习记录？");await app.press("确认移除");
 await app.waitUntil(()=>!app.texts().includes("甲练习"));expect((await call("session")).project.source.length).toBeGreaterThan(0);
},30000);

test("failed autosave keeps the current project when switching or importing",async()=>{
 const a=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});await call("draftRename",{id:a.draft.id,title:"保留当前"});
 const b=await call("draftDuplicate",{id:a.draft.id});await call("draftRename",{id:b.draft.id,title:"不能切换"});
 let fail=false;
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1080,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  if(route==="draftCheckpoint"&&fail)throw new Error("模拟磁盘满，无法保存当前练习");return RapAudio.request(route,body);
 }}}});
 await app.waitFor("text:我的练习");await app.press(`id:practice-${a.draft.id}`);await app.waitFor("text:练习设置");
 await app.type("id:marker-label","不能丢失");await app.press("在当前位置添加标记");await app.waitFor("text:不能丢失");
 fail=true;await app.press(`id:practice-${b.draft.id}`);await app.waitFor("text:模拟磁盘满，无法保存当前练习");
 expect((await call("session")).draftId).toBe(a.draft.id);expect(app.texts()).toContain("不能丢失");
 await app.dropFiles("id:workspace",[fileUriFromPath(a.project.source.replace("pulse-120.wav","original-only.rapbeat"))]);
 await app.waitFor("text:模拟磁盘满，无法保存当前练习");expect((await call("session")).draftId).toBe(a.draft.id);
},30000);

test("first import does not require an existing transport to pause",async()=>{
 const seed=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1080,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  if(route==="pause")throw new Error("请先打开伴奏");return RapAudio.request(route,body);
 }}}});
 await app.dropFiles("id:workspace",[fileUriFromPath(seed.project.source)]);await app.waitFor("text:练习设置");expect(app.texts()).toContain("播放");
},15000);

test("a saved practice can be duplicated before loading any editor session",async()=>{
 const seed=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1080,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  if(route==="pause")throw new Error("请先打开伴奏");return RapAudio.request(route,body);
 }}}});
 await app.waitFor(`id:practice-manage-${seed.draft.id}`);await app.press(`id:practice-manage-${seed.draft.id}`);await app.press("另建练习");await app.waitFor("text:练习设置");
 expect((await call("session")).draftId===seed.draft.id).toBe(false);
},15000);

test("installed draft identity stays correct when its post-restore checkpoint fails",async()=>{
 const a=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});const b=await call("draftDuplicate",{id:a.draft.id});
 let fail=false;
 const app=await open("./App.tsx",{platform:desktopPlatform,width:1360,height:1080,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  const r=JSON.parse(await RapAudio.request(route,body));if(fail&&route==="draftRestore"){delete r.draft;r.draftError="目标草稿已载入，更新磁盘失败";}return JSON.stringify(r);
 }}}});
 await app.waitFor(`id:practice-${a.draft.id}`);await app.press(`id:practice-${a.draft.id}`);await app.waitFor("text:练习设置");
 fail=true;await app.press(`id:practice-${b.draft.id}`);await app.waitFor("text:目标草稿已载入，更新磁盘失败");
 await app.press(`id:practice-${a.draft.id}`);
 await app.waitUntil(()=>app.texts().some(t=>t.includes("已恢复草稿")));expect((await call("session")).draftId).toBe(a.draft.id);
},15000);
