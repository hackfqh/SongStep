import {expect,test} from "nsh/test";
import {parseJumpTime,progressTime,leavesLoop} from "./navigation";
test("time entry accepts minutes and fractional seconds but rejects invalid or out-of-song input",()=>{
 expect(parseJumpTime(" 02:10 ",265.3)).toBe(130);
 expect(parseJumpTime("00:08.25",12)).toBe(8.25);
 expect(parseJumpTime("00:12",12)).toBe(12);
 for(const text of ["","-1:20","01:60","Infinity","1e2","00:13","00:NaN"])
  expect(()=>parseJumpTime(text,12)).toThrow();
});
test("full song coordinates clamp endpoints and loop exit includes the exclusive end",()=>{
 expect(progressTime(200,400,120)).toBe(60);
 expect(progressTime(-10,400,120)).toBe(0);
 expect(progressTime(450,400,120)).toBe(120);
 expect(progressTime(10,0,0)).toBe(0);
 const loop={loopEnabled:true,loopStart:2,loopEnd:4};
 expect(leavesLoop(loop,2)).toBe(false);expect(leavesLoop(loop,3.9)).toBe(false);
 expect(leavesLoop(loop,4)).toBe(true);expect(leavesLoop(loop,1)).toBe(true);
 expect(leavesLoop({...loop,loopEnabled:false},8)).toBe(false);
});
