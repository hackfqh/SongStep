import {desktopPlatform,fileUriFromPath} from "./tests/support/platform";
import {test,expect,open} from "nsh/test";
import {RapAudio} from "rap-audio";
import {recentProjects} from "./src/recent";
const call=async(route:string,body:any={})=>JSON.parse(await RapAudio.request(route,JSON.stringify(body)));

test("recent five use open chronology, ignore newer autosaves and include legacy entries",()=>{
 const base={title:"练习",dirty:true};
 const entries=[{...base,id:"a",updatedAt:900,lastOpenedAt:10},{...base,id:"b",updatedAt:20,lastOpenedAt:70},{...base,id:"c",updatedAt:60},{...base,id:"d",updatedAt:1,lastOpenedAt:50},{...base,id:"e",updatedAt:2,lastOpenedAt:40},{...base,id:"f",updatedAt:3,lastOpenedAt:30},{...base,id:"g",updatedAt:4,lastOpenedAt:20}];
 expect(recentProjects(entries).map(d=>d.id)).toEqual(["b","c","d","e","f"]);expect(entries[0].id).toBe("a");
});

test("native open date changes on restore and is preserved by settings and cursor saves",async()=>{
 const first=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});
 expect(first.draft.lastOpenedAt).toBeGreaterThan(0);
 const changed=await call("settings",{...first.project,volume:.31});expect(changed.draft.lastOpenedAt).toBe(first.draft.lastOpenedAt);
 await call("seek",{position:3});const saved=await call("draftCheckpoint");expect(saved.draft.lastOpenedAt).toBe(first.draft.lastOpenedAt);
 const restored=await call("draftRestore",{id:first.draft.id});expect(restored.draft.lastOpenedAt).toBeGreaterThan(first.draft.lastOpenedAt);
 const list=await call("draftList");expect(list.entries.find((d:any)=>d.id===first.draft.id).lastOpenedAt).toBe(restored.draft.lastOpenedAt);
});

test("startup shows recent projects, opens paused, resumes explicitly and exposes all projects",async()=>{
 const seed=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});
 await call("settings",{...seed.project,volume:.4});await call("seek",{position:3});const saved=await call("draftCheckpoint");
 const entries=[saved.draft];
 const app=await open("./App.tsx",{platform:desktopPlatform,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>route==="draftList"?JSON.stringify({entries,invalid:0}):RapAudio.request(route,body)}}});
 await app.waitFor("text:最近打开的项目");expect(app.texts()).toContain("上次练到 00:03.0");
 await app.press("查看全部");await app.waitFor("id:practice-library");
 await app.press(`id:recent-button-${seed.draft.id}`);await app.waitFor("text:练习设置");expect((await call("status")).playing).toBe(false);expect(app.texts()).toContain("总音量 40%");
 const again=await open("./App.tsx",{platform:desktopPlatform,modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>route==="draftList"?JSON.stringify({entries,invalid:0}):RapAudio.request(route,body)}}});
 await again.waitFor("text:最近打开的项目");await again.press(`id:recent-play-${seed.draft.id}`);await again.waitFor("text:暂停");expect((await call("status")).position).toBeGreaterThanOrEqual(3);await again.press("暂停");
},30000);

test("startup shows only five items, exposes missing materials and can retry a failed listing",async()=>{
 const seed=await call("importPath",{forceNew:true,path:"tests/fixtures/pulse-120.wav"});
 const entries=Array.from({length:7},(_,i)=>({...seed.draft,id:`recent-fixture-${i}`,title:`最近项目${i}`,lastOpenedAt:100-i,missing:i===0}));
 let fail=true;
 const app=await open("./App.tsx",{modules:{"rap-audio":{"RapAudio.request":async(route:string,body:string)=>{
  if(route==="draftList"){if(fail)throw new Error("暂时无法读取");return JSON.stringify({entries,invalid:0});}
  return RapAudio.request(route,body);
 }}}});
 await app.waitFor("text:重新读取项目");fail=false;await app.press("重新读取项目");await app.waitFor("text:最近打开的项目");
 expect(app.layout("id:recent-project-recent-fixture-4")).not.toBeNull();expect(app.layout("id:recent-project-recent-fixture-5")).toBeNull();
 expect(app.texts()).toContain("上次练到 00:00.0 · 材料缺失，打开后可重新定位");expect(app.enabled("id:recent-play-recent-fixture-0")).toBe(false);
});
