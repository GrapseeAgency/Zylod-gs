/** Parse ordinary Latin/Bengali decimal amounts, validating grouping before
 * removing commas. Never partially parse malformed numbers or transliterate
 * unrelated seller/product text in the search query. */
export function normalizeWholesaleNumber(raw:string):number|undefined{
 const ascii=raw.trim().replace(/[০-৯]/g,d=>String(d.charCodeAt(0)-0x09e6))
 if(!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?$/.test(ascii))return undefined
 const n=Number(ascii.replace(/,/g,''))
 return Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER?n:undefined
}
export interface ParsedProductQuery {
 raw:string; cleanQuery:string; minPrice?:number; maxPrice?:number; moq?:number
 sortBy?:'basePrice'|'ratingAvg'|'createdAt'|'soldCount'; sortOrder?:'asc'|'desc'
 badges:Array<{label:string;type:'price'|'moq'|'sort'}>
}
const amount='([0-9০-৯][0-9০-৯,]*(?:\\.[0-9০-৯]+)?)(?![0-9০-৯,.])'
const money='(?:tk|bdt|৳|টাকার|টাকা)'
const boundary='(?<![\\p{L}\\p{N},.\\-])'
const end='(?![\\p{L}\\p{N},.])'
const rx=(pattern:string)=>new RegExp(pattern,'iu')
export function parseWholesaleProductQuery(raw:string):ParsedProductQuery{
 let text=raw.trim()
 let maxPrice:number|undefined,minPrice:number|undefined,moq:number|undefined
 let sortBy:ParsedProductQuery['sortBy'],sortOrder:ParsedProductQuery['sortOrder']
 const badges:ParsedProductQuery['badges']=[]
 // Range values must both be complete, correctly grouped amounts. Reject a
 // reversed range instead of silently changing the intended price.
 const range=text.match(rx(boundary+'(?:between\\s+)?'+amount+'\\s*(?:-|to|and|থেকে)\\s*'+amount+'(?:\\s*'+money+')?'+end))
 if(range){const a=normalizeWholesaleNumber(range[1]),b=normalizeWholesaleNumber(range[2]);if(a!==undefined&&b!==undefined&&a<=b){minPrice=a;maxPrice=b;text=text.replace(range[0],' ');badges.push({label:`৳${a} - ৳${b}`,type:'price'})}}
 const max=text.match(rx(boundary+'(?:under|below|<|max|upto|up\\s+to|সর্বোচ্চ)\\s*'+amount+'(?:\\s*'+money+')?'+end+'|'+boundary+amount+'\\s*(?:'+money+')?\\s*(?:max|or\\s+less|কম|নিচে)'))
 if(max&&maxPrice===undefined){const v=normalizeWholesaleNumber(max[1]||max[2]);if(v!==undefined){maxPrice=v;text=text.replace(max[0],' ');badges.push({label:`≤ ৳${v}`,type:'price'})}}
 const min=text.match(rx(boundary+'(?:above|over|>|min\\s*price|from|সর্বনিম্ন)\\s*'+amount+'(?:\\s*'+money+')?'+end+'|'+boundary+amount+'\\s*(?:'+money+')?\\s*(?:\\+|or\\s+more|বেশি|উপরে)'))
 if(min&&minPrice===undefined){const v=normalizeWholesaleNumber(min[1]||min[2]);if(v!==undefined){minPrice=v;text=text.replace(min[0],' ');badges.push({label:`≥ ৳${v}`,type:'price'})}}
 const qty=text.match(rx(boundary+'(?:moq|min\\s*order|bulk|min|ন্যূনতম\\s*অর্ডার)\\s*<?=?\\s*'+amount+'(?:\\s*(?:pcs|pieces|units|kg|yard|bag|set|কেজি|পিস))?|'+boundary+amount+'\\s*(?:pcs|pieces|units)\\s*moq'))
 if(qty){const v=normalizeWholesaleNumber(qty[1]||qty[2]);if(v!==undefined){moq=v;text=text.replace(qty[0],' ');badges.push({label:`MOQ ≤ ${v}`,type:'moq'})}}
  // 5. Sort intent with word boundaries
  if (/\b(?:cheapest|cheap|lowest\s*price|low\s*price|budget|affordable)\b/i.test(text)) {
    sortBy = 'basePrice'
    sortOrder = 'asc'
    text = text.replace(/\b(?:cheapest|cheap|lowest\s*price|low\s*price|budget|affordable)\b/gi, ' ')
    badges.push({ label: 'Price: Low to High', type: 'sort' })
  } else if (/\b(?:premium|luxury|highest\s*price)\b/i.test(text)) {
    sortBy = 'basePrice'
    sortOrder = 'desc'
    text = text.replace(/\b(?:premium|luxury|highest\s*price)\b/gi, ' ')
    badges.push({ label: 'Premium Tier', type: 'sort' })
  } else if (/\b(?:best\s*rated|top\s*rated|top\s*quality|highest\s*rated|5\s*star|best)\b/i.test(text)) {
    sortBy = 'ratingAvg'
    sortOrder = 'desc'
    text = text.replace(/\b(?:best\s*rated|top\s*rated|top\s*quality|highest\s*rated|5\s*star|best)\b/gi, ' ')
    badges.push({ label: 'Top Rated', type: 'sort' })
  } else if (/\b(?:latest|newest|new\s*arrivals?|recent)\b/i.test(text)) {
    sortBy = 'createdAt'
    sortOrder = 'desc'
    text = text.replace(/\b(?:latest|newest|new\s*arrivals?|recent)\b/gi, ' ')
    badges.push({ label: 'Newest', type: 'sort' })
  }

  const cleanQuery = text.replace(/\s+/g, ' ').trim()

  return {
    raw,
    cleanQuery,
    minPrice,
    maxPrice,
    moq,
    sortBy,
    sortOrder,
    badges,
  }
}


/** Home and results must use the same filtering contract for every page. */
export const catalogFilterKeys=['minPrice','maxPrice','moq','sortBy','sortOrder','category'] as const
export function wholesaleNavigationParams(parsed:ParsedProductQuery):Record<string,string>{
 const params:Record<string,string>={query:parsed.cleanQuery}
 for(const key of ['minPrice','maxPrice','moq','sortBy','sortOrder'] as const)if(parsed[key]!==undefined)params[key]=String(parsed[key])
 return params
}
export function catalogSearchParams(query:string,filters:Record<string,string|undefined>,page=1,limit=20):URLSearchParams{
 const params=new URLSearchParams({limit:String(limit),page:String(page)})
 if(query.trim())params.set('search',query.trim())
 for(const key of catalogFilterKeys){const v=filters[key];if(v!==undefined&&v!=='')params.set(key,v)}
 return params
}
export function hasCatalogSearchIntent(query:string,filters:Record<string,string|undefined>):boolean{
 return !!query.trim()||catalogFilterKeys.some(key=>filters[key]!==undefined&&filters[key]!=='')
}
