import type {DraftSummary} from "./recovery";
export function openedAt(entry:DraftSummary):number{return entry.lastOpenedAt??entry.updatedAt;}
export function recentProjects(entries:DraftSummary[]):DraftSummary[]{
 return entries.slice().sort((a,b)=>openedAt(b)-openedAt(a)||a.id.localeCompare(b.id)).slice(0,5);
}
