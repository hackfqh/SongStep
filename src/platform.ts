import {platform} from "process";
export const isWindows=platform==="win32"||platform==="windows";
export const shortcutHint=isWindows?"Ctrl+O 打开导入菜单 · Ctrl+S 保存项目":"⌘O 打开导入菜单 · ⌘S 保存项目";
export function filePathFromUri(uri:string,windows=isWindows):string|null{
 try{
  const url=new URL(uri);if(url.protocol!=="file:")return null;
  const path=decodeURIComponent(url.pathname);
  if(windows){if(url.hostname&&url.hostname!=="localhost")return `//${url.hostname}${path}`;return path.replace(/^\/([a-z]:\/)/i,"$1");}
  return path;
 }catch{return null;}
}
