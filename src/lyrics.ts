import { beatAt, timeAtBeat, type Project } from "./model";
export interface AudioAsset {source:string;offset:number}
export interface WordTiming {text:string;start:number;end:number;score:number;confirmed:boolean}
export interface Alignment {engine:"chinese"|"multilingual";status:"ready"|"fallback";reason:string}
export interface LyricLine {start:number;end:number;text:string;confirmed:boolean;words?:WordTiming[]|null;alignment?:Alignment|null}
export interface Song {title:string;artist:string;original:AudioAsset|null;vocal:AudioAsset|null;lines:LyricLine[];draft:string;lyricsSource:string}
export interface LyricResult {id:number;title:string;artist:string;duration:number;lyrics:string;synced:boolean}
export function activeLyric(lines:LyricLine[],position:number):number {
 return lines.findIndex(l=>position>=l.start&&position<l.end);
}
export function phraseRange(p:Project,line:LyricLine):{start:number;end:number;countIn:boolean} {
 let start=0,countIn=false;
 if(p.grid){
   const first=p.grid.downbeats.filter(t=>t<=line.start).pop();
   if(first!==undefined){start=first;countIn=true;}
 } else {
   const bar=Math.floor(beatAt(p,line.start)/4)*4;
   const first=timeAtBeat(p,bar);
   if(first>=0){start=first;countIn=true;}
 }
 // A missing/irregular bar is not a license for a long, misleading lead-in.
 if(line.start-start>240/p.bpm+0.25){start=line.start;countIn=false;}
 return {start,end:Math.min(p.duration,line.end),countIn};
}
export function shiftLyrics(lines:LyricLine[],delta:number,duration:number):LyricLine[] {
 if(!Number.isFinite(delta))throw new Error("歌词偏移无效");
 const shifted=lines.map(l=>({...l,start:Number((l.start+delta).toFixed(6)),end:Number((l.end+delta).toFixed(6)),confirmed:false,
   words:l.words?.map(w=>({...w,start:Number((w.start+delta).toFixed(6)),end:Number((w.end+delta).toFixed(6)),confirmed:false}))}));
 if(shifted.some(l=>l.start<0||l.end>duration||l.end<=l.start))throw new Error("偏移后歌词超出音频范围");
 return shifted;
}
export function normalizeResults(value:unknown):LyricResult[] {
 if(!Array.isArray(value))throw new Error("歌词服务返回格式无效");
 return value.slice(0,30).flatMap(v=>{
   if(!v||typeof v!=="object"||!Number.isSafeInteger(v.id)||typeof v.trackName!=="string"||typeof v.artistName!=="string"||!Number.isFinite(v.duration)||v.duration<=0)return [];
   const synced=typeof v.syncedLyrics==="string"&&!!v.syncedLyrics.trim();
   const lyrics=synced?v.syncedLyrics:v.plainLyrics;
   if(typeof lyrics!=="string"||!lyrics.trim()||lyrics.length>200000)return [];
   return [{id:v.id,title:v.trackName,artist:v.artistName,duration:v.duration,lyrics,synced}];
 });
}
export async function searchLyrics(title:string,artist:string):Promise<LyricResult[]> {
 if(!title.trim())throw new Error("请填写歌名");
 const params=new URLSearchParams({track_name:title.trim()});if(artist.trim())params.set("artist_name",artist.trim());
 const response=await fetch(`https://lrclib.net/api/search?${params}`,{headers:{"User-Agent":"SongStep/0.16 (local practice)"},signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error(`歌词查询失败（${response.status}），可导入本地 LRC`);
 const text=await response.text();if(text.length>4000000)throw new Error("歌词查询结果过大");
 return normalizeResults(JSON.parse(text));
}
export function placeDraftLine(lines:LyricLine[],start:number,duration:number,text:string):LyricLine[]{
 if(!Number.isFinite(start)||start<0||start>=duration||lines.some(l=>Math.abs(l.start-start)<0.001))throw new Error("这个位置已有句首或超出音频范围，请换一个位置");
 const result=[...lines.map(l=>({...l})),{start,end:Math.min(start+4,duration),text,confirmed:false}].sort((a,b)=>a.start-b.start);
 for(let i=0;i<result.length-1;i++)if(result[i].end>result[i+1].start)result[i].end=result[i+1].start;
 return result;
}
