import {expect,open,test} from "nsh/test";
test("full song bar previews drag, seeks on release, and ignores cancelled or disabled gestures",async()=>{
 const app=await open("../tests/ui/NavigationHarness.tsx",{width:500,height:400});
 const w=app.layout("id:song-progress")!.width;
 await app.touch([{id:1,actions:[{type:"down",target:"id:song-progress",position:{x:w/4,y:18}},{type:"move",position:{x:w/2,y:18}}]}]);
 expect(app.texts()).toContain("Committed 10");expect(app.texts()).toContain("定位到 01:00.0");
 await app.touch([{id:1,actions:[{type:"up"}]}]);expect(app.texts()).toContain("Committed 60");
 await app.touch([{id:2,actions:[{type:"down",target:"id:song-progress",position:{x:100,y:18}},{type:"move",position:{x:300,y:18}},{type:"cancel"}]}]);
 expect(app.texts()).toContain("Committed 60");
 await app.press("id:song-progress",{position:{x:w/4,y:15}});expect(app.texts()).toContain("Committed 30");
 await app.press("Toggle busy");expect(app.enabled("跳转")).toBe(false);
});
test("time field validates before seeking and supports submit",async()=>{
 const app=await open("../tests/ui/NavigationHarness.tsx",{width:500,height:400});
 await app.type("id:jump-time","01:20.5");await app.press("跳转");expect(app.texts()).toContain("Committed 80.5");
 await app.clear("id:jump-time");await app.type("id:jump-time","01:80");await app.press("跳转");expect(app.texts()).toContain("Committed 80.5");
 await app.clear("id:jump-time");await app.type("id:jump-time","00:30");await app.submit("id:jump-time");expect(app.texts()).toContain("Committed 30");
});
test("a source change or busy transition cancels an in-flight drag",async()=>{
 const app=await open("../tests/ui/NavigationHarness.tsx",{width:500,height:400});
 await app.touch([{id:3,actions:[{type:"down",target:"id:song-progress",position:{x:80,y:15}},{type:"move",position:{x:180,y:15}}]}]);
 await app.press("Change source");await app.touch([{id:3,actions:[{type:"up"}]}]);
 expect(app.texts()).toContain("Committed 10");
 await app.touch([{id:4,actions:[{type:"down",target:"id:song-progress",position:{x:80,y:15}},{type:"move",position:{x:200,y:15}}]}]);
 await app.press("Toggle busy");await app.touch([{id:4,actions:[{type:"up"}]}]);
 expect(app.texts()).toContain("Committed 10");
});
test("a cancelled drag stays cancelled when busy clears or the old source returns",async()=>{
 const app=await open("../tests/ui/NavigationHarness.tsx",{width:500,height:400});
 await app.touch([{id:5,actions:[{type:"down",target:"id:song-progress",position:{x:80,y:15}},{type:"move",position:{x:180,y:15}}]}]);
 await app.press("Toggle busy");await app.press("Toggle busy");
 await app.touch([{id:5,actions:[{type:"up"}]}]);expect(app.texts()).toContain("Committed 10");
 await app.touch([{id:6,actions:[{type:"down",target:"id:song-progress",position:{x:80,y:15}},{type:"move",position:{x:180,y:15}}]}]);
 await app.press("Change source");await app.press("Change source");
 await app.touch([{id:6,actions:[{type:"up"}]}]);expect(app.texts()).toContain("Committed 10");
});
