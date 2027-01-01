// Replay only the catalog parameters the search result page actually understands.
import {catalogFilterKeys} from './wholesale-search-query'
export function historySearchContext(input:unknown):Record<string,string>|null{
 if(!input)return {}
 let raw:unknown
 try{raw=typeof input==='string'?JSON.parse(input):input}catch{return null}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null
 const dest:Record<string,string>={}
 for(const [k,v] of Object.entries(raw)){
  if(v===undefined||v==='')continue
  if(!(catalogFilterKeys as readonly string[]).includes(k)||typeof v!=='string'||v.length>180)return null
  if(['minPrice','maxPrice','moq'].includes(k)&&(!/^\d+(\.\d+)?$/.test(v)||!Number.isFinite(Number(v))))return null
  if(k==='sortOrder'&&!['asc','desc'].includes(v))return null
  if(k==='sortBy'&&!['basePrice','ratingAvg','createdAt','soldCount','name','reviewCount','stockQuantity','moq','updatedAt'].includes(v))return null
  if(k==='category'&&!v.trim())return null
  dest[k]=v
 }
 return dest
}
