import {platform} from "process";
export const desktopPlatform: "windows"|"macos"|"linux"=platform==="win32"||platform==="windows"?"windows":platform==="linux"?"linux":"macos";
export function fileUriFromPath(path:string):string{
 let p=path.replace(/\\/g,"/");
 if(p.startsWith("//?/UNC/"))p="//"+p.slice(8);
 else if(p.startsWith("//?/"))p=p.slice(4);
 if(p.startsWith("//"))return "file:"+p.split("/").map(encodeURIComponent).join("/");
 return "file://"+(/^[a-z]:\//i.test(p)?"/":"")+p.split("/").map((part,index)=>index===0&&/^[a-z]:$/i.test(part)?part:encodeURIComponent(part)).join("/");
}
