import { expect, test } from "nsh/test";
import { phraseRange, activeLyric, shiftLyrics, normalizeResults, placeDraftLine } from "./lyrics";
import type { Project } from "./model";
const p={duration:30,bpm:120,offset:0.2,grid:null} as Project;
test("weak-entry lyrics keep their actual entry and get a preceding bar for practice",()=>{
 const range=phraseRange(p,{start:5.45,end:7.8,text:"第一句",confirmed:false});
 expect(range.start).toBe(4.2);expect(range.end).toBe(7.8);expect(range.countIn).toBe(true);
 expect(phraseRange(p,{start:0.1,end:1,text:"弱起",confirmed:false}).countIn).toBe(false);
});
test("lyric lookup respects silent gaps and offsets reject invalid changes",()=>{
 const lines=[{start:2,end:3,text:"甲",confirmed:false},{start:5,end:7,text:"乙",confirmed:false}];
 expect(activeLyric(lines,3.5)).toBe(-1);expect(activeLyric(lines,5.2)).toBe(1);
 expect(shiftLyrics(lines,0.1,30)[0].start).toBe(2.1);
 expect(()=>shiftLyrics(lines,-3,30)).toThrow();
});
test("search only accepts bounded typed lyric records",()=>{
 const result=normalizeResults([{id:1,trackName:"歌",artistName:"人",duration:12,syncedLyrics:"[00:01]甲"},{id:2,trackName:"坏",plainLyrics:4}]);
 expect(result.length).toBe(1);expect(result[0].lyrics).toBe("[00:01]甲");
});

test("placing consecutive draft lines gives the next line its own entry",()=>{
 const first=placeDraftLine([],1,10,"甲");
 const second=placeDraftLine(first,2,10,"乙");
 expect(second[0].end).toBe(2);expect(activeLyric(second,2.2)).toBe(1);
 expect(()=>placeDraftLine(second,2,10,"重叠")).toThrow();
});

test("whole lyric shift moves real word times and invalidates confirmations",()=>{
 const lines=[{start:1,end:3,text:"你好",confirmed:true,words:[{text:"你好",start:1.2,end:1.8,score:.8,confirmed:true}],alignment:{engine:"chinese" as const,status:"ready" as const,reason:"参考"}}];
 const shifted=shiftLyrics(lines,.1,10);
 expect(shifted[0].words![0].start).toBe(1.3);expect(shifted[0].words![0].confirmed).toBe(false);
});
