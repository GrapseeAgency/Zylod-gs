import { db } from '@/lib/db'
// A saved owner-declared contact handle is not a login, a verified identity, or a public listing.
export interface LinkedAccountEntry { id:string|null; provider:string; handle:string; linkedAt:string|null; removable:boolean }
export const LINKED_ACCOUNTS_LIMIT=5
const rec=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v)
const identity=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=180?v:null
export function readContactStorage(raw:string|null|undefined){
 let rows:unknown[]=[];let unreadable=false
 if(raw!=null){try{const parsed:unknown=JSON.parse(raw);if(Array.isArray(parsed))rows=parsed;else unreadable=true}catch{unreadable=true}}
 const ids=new Map<string,number>();for(const v of rows){const id=rec(v)&&identity(v.id);if(id)ids.set(id,1+(ids.get(id)??0))}
 const indexed=rows.flatMap((v,index)=>{if(!rec(v)||typeof v.provider!=='string'||!v.provider.trim()||typeof v.handle!=='string'||!v.handle.trim())return []
  const id=identity(v.id),date=typeof v.linkedAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v.linkedAt)&&Number.isFinite(Date.parse(v.linkedAt))?v.linkedAt:null
  return [{index,entry:{id,provider:v.provider,handle:v.handle,linkedAt:date,removable:id!==null&&ids.get(id)===1} satisfies LinkedAccountEntry}]})
 return {rows,indexed,unreadable,unreadableEntryCount:rows.length-indexed.length}
}
export function parseLinkedAccounts(raw:string|null|undefined){return readContactStorage(raw).indexed.map(r=>r.entry)}

/**
 * Audit-log a settings change. Field names match the auditLogs rows written
 * by the sibling routes (actorId / action / entityType / entityId / metadata).
 */
export async function auditSettingsChange(
  actorId: string,
  settingsRowId: string,
  keys: string[],
  extra?: Record<string, unknown>
): Promise<void> {
  await db.auditLogs.create({
    data: {
      actorId,
      action: 'user_settings_updated',
      entityType: 'userSettings',
      entityId: settingsRowId,
      metadata: JSON.stringify({ keys, ...extra }),
    },
  })
}
