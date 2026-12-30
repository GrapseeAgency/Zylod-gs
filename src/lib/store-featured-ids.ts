export const FEATURED_LIMIT=8
export function featuredIds(raw:unknown):string[]|null{
  let v=raw
  if(typeof v==='string'){try{v=JSON.parse(v)}catch{return null}}
  if(!Array.isArray(v)||v.length>FEATURED_LIMIT||v.some(id=>typeof id!=='string'||!id.trim()||id.length>200)||new Set(v).size!==v.length)return null
  return v as string[]
}
