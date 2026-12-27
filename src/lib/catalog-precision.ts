import {exactPurchaseQuantity,exactNonNegativePurchaseQuantity} from './purchase-quantity'
import {normalizeWholesaleNumber} from './wholesale-search-query'

/** Seller-declared kilogram weights use integer grams
 * (three decimal places in kg), independent of two-place purchasing counts
 * and BDT minor units. Preserve the actual digits before Float conversion. */
export function exactCatalogWeight(value:unknown):number|null{
  if(typeof value!=='number'&&typeof value!=='string')return null
  let raw=String(value).trim().replace(/[০-৯]/g,c=>String(c.charCodeAt(0)-0x09e6))
  if(raw.includes(',')){if(normalizeWholesaleNumber(raw)===undefined)return null;raw=raw.replace(/,/g,'')}
  const m=/^\+?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(raw)
  if(!m)return null
  const fraction=m[2]??m[3]??'',exponent=Number(m[4]??0)
  let digits=((m[1]??'')+fraction).replace(/^0+/,'')
  if(!digits||!Number.isSafeInteger(exponent))return null
  const shift=exponent-fraction.length+3
  if(shift<0){
    if(-shift>=digits.length||!/^[0]+$/.test(digits.slice(shift)))return null
    digits=digits.slice(0,shift)
  }else{
    if(digits.length+shift>16)return null
    digits+='0'.repeat(shift)
  }
  if(digits.length>16)return null
  const grams=Number(digits)
  if(!Number.isSafeInteger(grams)||grams<=0)return null
  const kg=grams/1000
  return kg.toFixed(3).replace('.','').replace(/^0+/,'')===digits?kg:null
}

/** Strict human entry: Latin/Bengali decimals, legitimate thousands grouping,
 * no missing digits or exponent notation and no rounding of excess places.
 * Blank is null only for caller-marked optional fields. NaN is deliberately
 * retained for the shared schema to show a real field validation error. */
export function parseCatalogInput(raw:string,places?:2|3,optional?:false):number
export function parseCatalogInput(raw:string,places:2|3,optional:true):number|null
export function parseCatalogInput(raw:string,places:2|3=2,optional=false):number|null{
  const text=raw.trim().replace(/^\./,'0.')
  if(!text)return optional?null:NaN
  const fraction=text.split('.')
  if(fraction.length>2||fraction.length===2&&!(places===2?/^[0-9০-৯]{1,2}$/:/^[0-9০-৯]{1,3}$/).test(fraction[1]))return NaN
  const n=normalizeWholesaleNumber(text)
  if(n===undefined)return NaN
  const exact=places===3?exactCatalogWeight(text):exactNonNegativePurchaseQuantity(text)
  return exact===null?NaN:exact
}

type CatalogIssue={path:(string|number)[];message:string}
type Obj=Record<string,unknown>

/** The original JSON number tokens are optional for in-memory form validation.
 * For HTTP writes use their text so even a decimal which JS Float would
 * round into an exact-looking number cannot be silently accepted. */
export function catalogPrecisionIssues(input:unknown,original:unknown=input):CatalogIssue[]{
  if(!input||typeof input!=='object'||Array.isArray(input))return []
  const b=input as Obj,r=(original&&typeof original==='object'?original:input) as Obj,issues:CatalogIssue[]=[]
  const check=(value:unknown,raw:unknown,path:(string|number)[],kind:'positive'|'nonnegative'|'money'|'pack'|'weight')=>{
    if(value==null||typeof value!=='number')return // ordinary Zod shape checks diagnose that
    const exact=kind==='weight'?exactCatalogWeight(raw):kind==='nonnegative'?exactNonNegativePurchaseQuantity(raw):exactPurchaseQuantity(raw)
    const valid=exact!==null&&(kind!=='pack'||exact>=1)
    if(!valid){
      const messages={
        positive:'Enter a positive purchasing quantity with up to two decimal places.',
        nonnegative:'Enter an exact nonnegative count with up to two decimal places.',
        money:'Enter an exact positive BDT amount with up to two decimal places.',
        pack:'Enter at least one base unit with up to two decimal places, or leave the pack blank.',
        weight:'Enter a positive exact weight in kg with up to three decimal places, or leave it blank.',
      }
      issues.push({path,message:messages[kind]})
    }
  }
  const root=(k:string,kind:'positive'|'nonnegative'|'money'|'pack'|'weight')=>check(b[k],r[k],[k],kind)
  root('moq','positive');root('maxOrderQty','positive');root('basePrice','money');root('bundleSize','pack');root('weightKg','weight');root('stockAlertThreshold','nonnegative')
  const variants=Array.isArray(b.variants)?b.variants:[]
  // Variant listings derive the parent total from actual exact option counts.
  // The old aggregate input is only a compatibility placeholder in that case.
  if(!variants.length)root('stockQuantity','nonnegative')
  const rawVariants=Array.isArray(r.variants)?r.variants:variants
  variants.forEach((v,i)=>{
    if(!v||typeof v!=='object')return
    const x=v as Obj,raw=(rawVariants[i]??x) as Obj
    check(x.stockQuantity,raw.stockQuantity,['variants',i,'stockQuantity'],'nonnegative')
    check(x.priceOverride,raw.priceOverride,['variants',i,'priceOverride'],'money')
  })
  const tiers=Array.isArray(b.priceTiers)?b.priceTiers:[],rawTiers=Array.isArray(r.priceTiers)?r.priceTiers:tiers
  tiers.forEach((t,i)=>{
    if(!t||typeof t!=='object')return
    const x=t as Obj,raw=(rawTiers[i]??x) as Obj
    check(x.minQty,raw.minQty,['priceTiers',i,'minQty'],'positive')
    check(x.maxQty,raw.maxQty,['priceTiers',i,'maxQty'],'positive')
    check(x.pricePerUnit,raw.pricePerUnit,['priceTiers',i,'pricePerUnit'],'money')
  })
  if(typeof b.moq==='number'&&typeof b.maxOrderQty==='number'&&b.maxOrderQty<b.moq)issues.push({path:['maxOrderQty'],message:'Maximum order quantity cannot be below the MOQ.'})
  return issues
}

export async function readCatalogInputJson(request:Request):Promise<{body:unknown;issues:CatalogIssue[]}>{
  try{
    const text=await request.text(),body=JSON.parse(text)
    // JSON text is already valid. Keep complete JSON strings unchanged,
    // preserving only original number tokens for precision validation.
    const raw=JSON.parse(text.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,token=>token.startsWith('"')?token:JSON.stringify(token)))
    return {body,issues:catalogPrecisionIssues(body,raw)}
  }catch{return {body:null,issues:[]}}
}
export function catalogIssueMap(issues:CatalogIssue[]){
  const result:Record<string,string[]>={}
  for(const issue of issues){
    result[issue.path.join('.')]??=[];result[issue.path.join('.')].push(issue.message)
    if(issue.path.length>1){const root=String(issue.path[0]);result[root]??=[];result[root].push(issue.message)}
  }
  return result
}
