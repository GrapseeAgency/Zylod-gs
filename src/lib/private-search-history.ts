import {checkoutTransaction} from './checkout-write'
type Input={query:string;searchType:string;resultCount:number;selectedItemId:string|null;selectedItemType:string|null;filters:string|null}
export const retainedSearches=50
/** Private history only. No popular query, catalog label or analytics feed is written here. */
export async function recordPrivateSearch(userId:string,input:Input){
 return checkoutTransaction(true,async tx=>{
  // Acquire the SQLite writer before checking the dedup key on independently running servers.
  await tx.$executeRaw`UPDATE searchHistory SET query=query WHERE userId=${userId} AND query=${input.query} AND searchType=${input.searchType}`
  const where={userId,query:input.query,searchType:input.searchType},existing=await tx.searchHistory.findFirst({where,orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true}})
  const now=new Date()
  const record=existing?await tx.searchHistory.update({where:{id:existing.id},data:{...input,createdAt:now}}):await tx.searchHistory.create({data:{...input,userId,createdAt:now}})
  if(existing)await tx.searchHistory.deleteMany({where:{...where,id:{not:existing.id}}})
  const keep=await tx.searchHistory.findMany({where:{userId},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true},take:retainedSearches})
  if(keep.length===retainedSearches)await tx.searchHistory.deleteMany({where:{userId,id:{notIn:keep.map(k=>k.id)}}})
  return record
 })
}
export function privateHistoryPosition(raw:string|null,owner:string,kind:string):{id:string;date:Date}|null{
 if(raw===null)return null
 if(!/^[A-Za-z0-9_-]{1,1200}$/.test(raw))throw Error('Invalid position')
 const a=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))
 if(!Array.isArray(a)||a.length!==5||a[0]!==1||a[1]!==owner||a[2]!==kind||typeof a[4]!=='string'||!a[4]||a[4].length>190||typeof a[3]!=='string'||new Date(a[3]).toISOString()!==a[3])throw Error('Invalid position')
 return {id:a[4],date:new Date(a[3])}
}
export const historyPosition=(owner:string,kind:string,r:{id:string},date:Date)=>Buffer.from(JSON.stringify([1,owner,kind,date.toISOString(),r.id])).toString('base64url')
