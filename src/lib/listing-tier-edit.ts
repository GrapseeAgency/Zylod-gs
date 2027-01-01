import type {Prisma} from '@prisma/client'
import {SellerProductEditError} from './seller-product-edit'
type Tier={id:string;minQty:number;maxQty:number|null;pricePerUnit:number}
type Input={minQty:number;maxQty?:number|null;pricePerUnit:number}
const err=(code:string,message:string)=>new SellerProductEditError(message,code)
/** Historical wire strips unknown properties at shape validation. Read the
 * optional explicit tier identity from the original input only; never infer
 * existing ownership from a client ID, position, or similar price. */
export function tierIds(raw:unknown,expected:number):(string|null)[]{
 const a=(raw as {priceTiers?:unknown[]}|null)?.priceTiers;if(!Array.isArray(a)||a.length!==expected)throw err('PRODUCT_TIER_CHANGED','Reload the complete tier schedule.')
 return a.map(x=>{if(!x||typeof x!=='object')throw err('PRODUCT_TIER_CHANGED','Reload the tier schedule.');const id=(x as {id?:unknown}).id;if(id===undefined)return null;if(typeof id!=='string'||!id.length||id.length>160)throw err('PRODUCT_TIER_CHANGED','A selected tier is no longer valid.');return id})
}
export function planTierEdit(current:Tier[],inputs:Input[],ids:(string|null)[],hasVersion:boolean){
 const used=new Set<string>(),entries=inputs.map((input,i)=>{const id=ids[i],data={minQty:input.minQty,maxQty:input.maxQty??null,pricePerUnit:input.pricePerUnit}
  const matches=id?current.filter(t=>t.id===id):current.filter(t=>t.minQty===data.minQty&&t.maxQty===data.maxQty)
  if(id&&matches.length!==1)throw err('PRODUCT_TIER_CHANGED','A selected price tier no longer belongs to this listing.')
  if(matches.length>1)throw err('PRODUCT_TIER_AMBIGUOUS','Select the exact recorded tier before editing this ambiguous schedule.')
  const old=matches[0]??null;if(old&&used.has(old.id))throw err('PRODUCT_TIER_DUPLICATE','Each existing price tier may be edited only once.');if(old)used.add(old.id)
  const changed=!old||old.minQty!==data.minQty||old.maxQty!==data.maxQty||old.pricePerUnit!==data.pricePerUnit
  return {old,data,changed}
 }),removed=current.filter(t=>!used.has(t.id))
 if(!hasVersion&&current.length&&(removed.length||entries.some(e=>e.changed)))throw err('PRODUCT_TIER_REVIEW_REQUIRED','Review the current prices and bounds before replacing an existing tier schedule.')
 return {entries,removed}
}
export async function applyTierEdit(tx:Prisma.TransactionClient,productId:string,plan:ReturnType<typeof planTierEdit>){
 for(const e of plan.entries){if(!e.changed)continue;if(e.old)await tx.productPriceTiers.update({where:{id:e.old.id,productId},data:e.data});else await tx.productPriceTiers.create({data:{productId,...e.data}})}
 if(plan.removed.length)await tx.productPriceTiers.deleteMany({where:{productId,id:{in:plan.removed.map(t=>t.id)}}})
}
