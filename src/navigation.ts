import {clamp} from "./model";

export function parseJumpTime(text:string,duration:number):number {
 const match=/^(\d{1,4}):([0-5]?\d(?:\.\d{1,3})?)$/.exec(text.trim());
 if(!match)throw new Error("请输入分:秒，例如 02:10 或 00:08.5");
 const seconds=Number(match[1])*60+Number(match[2]);
 if(!Number.isFinite(duration)||duration<=0||seconds>duration)throw new Error("跳转时间不能超过歌曲总时长");
 return seconds;
}
export function progressTime(x:number,width:number,duration:number):number {
 if(!Number.isFinite(x)||!Number.isFinite(width)||!Number.isFinite(duration)||width<=0||duration<=0)return 0;
 return clamp(x/width,0,1)*duration;
}
export function leavesLoop(p:{loopEnabled:boolean;loopStart:number;loopEnd:number},time:number):boolean {
 return p.loopEnabled&&(time<p.loopStart||time>=p.loopEnd);
}
