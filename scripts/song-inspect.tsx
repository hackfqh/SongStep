import { expect,open,test } from "nsh/test";

test("real song materials support reference switching and phrase rehearsal",async()=>{
 const app=await open("../App.tsx",{width:1360,height:1120});
 await app.dropFiles("id:workspace",["__SONG_URL__"]);
 await app.waitFor("text:跟唱练习",{timeout:45000});
 await app.press("第 1 句");
 expect(Number(app.value("id:lyric-start"))).toBeGreaterThan(0);
 await app.screenshot(".nsh/screenshots/song-follow.png");
 await app.press("试听原唱");
 await app.press("听原唱示范");
 await app.waitFor("text:暂停");
 await app.wait(3500);
 await app.screenshot(".nsh/screenshots/song-reference.png");
 await app.press("暂停");
 await app.press("试听人声");
 await app.press("试听伴奏");
 await app.press("句首延后 50ms");
 await app.press("确认本句时间");
 await app.press("用伴奏跟练");
 await app.waitFor("text:暂停");
 await app.wait(1800);
 await app.screenshot(".nsh/screenshots/song-practice.png");
 await app.press("暂停");
 await app.press("材料与歌词");
 await app.screenshot(".nsh/screenshots/song-materials.png");
},90000);
