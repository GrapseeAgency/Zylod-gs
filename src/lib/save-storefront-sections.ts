import {NextResponse} from 'next/server'
import {db} from './db'
import type {Prisma} from '@prisma/client'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'
import {featuredIds} from './store-featured-ids'
import {sectionObject} from './storefront-sections'

class StoreWriteError extends Error{constructor(readonly status:number,msg:string){super(msg)}}
export function storefrontWriteFailure(e:unknown){
  if(isCheckoutBusy(e))return NextResponse.json({error:'The storefront is temporarily busy. Retry after reviewing the saved collection.'},{status:503})
  return e instanceof StoreWriteError?NextResponse.json({error:e.message},{status:e.status}):null
}
type Fields={bannerUrl?:string|null;logoUrl?:string|null;theme?:string;layout?:string;font?:string;showRatings?:boolean;showContactInfo?:boolean;showCategories?:boolean;showRecentOrders?:boolean;customSections?:string}
export async function saveStorefront(supplierId:string,input:unknown){
  if(!input||typeof input!=='object'||Array.isArray(input))throw new StoreWriteError(400,'Invalid storefront update.')
  const body=input as Record<string,unknown>,fields:Fields={}
  for(const key of ['bannerUrl','logoUrl'] as const)if(body[key]!==undefined){
    const v=body[key];if(v!==null&&typeof v!=='string')throw new StoreWriteError(400,'Invalid storefront media address.');fields[key]=v
  }
  for(const key of ['theme','layout','font'] as const)if(body[key]!==undefined){
    const v=body[key];if(typeof v!=='string'||!v.trim())throw new StoreWriteError(400,'Invalid storefront presentation setting.');fields[key]=v
  }
  for(const key of ['showRatings','showContactInfo','showCategories','showRecentOrders'] as const)if(body[key]!==undefined){
    if(typeof body[key]!=='boolean')throw new StoreWriteError(400,'Invalid storefront visibility setting.');fields[key]=body[key] as boolean
  }
  let patch=body.customSections===undefined?undefined:sectionObject(body.customSections)
  const expected=body.expectedCustomSections===undefined?undefined:sectionObject(body.expectedCustomSections)
  if(patch===null||body.customSections===null||expected===null||(expected&&!patch&&body.featuredProductIds===undefined))throw new StoreWriteError(400,'Invalid storefront sections.')
  if(body.featuredProductIds!==undefined){
    if(patch&&Object.hasOwn(patch,'featuredProductIds'))throw new StoreWriteError(400,'Specify one featured selection.')
    patch={...patch,featuredProductIds:body.featuredProductIds}
  }
  let featured:string[]|undefined
  if(patch&&Object.hasOwn(patch,'featuredProductIds')){
    const ids=featuredIds(patch.featuredProductIds)
    if(!ids)throw new StoreWriteError(400,'Choose up to eight distinct listings.')
    featured=ids;patch={...patch,featuredProductIds:ids}
  }
  if(expected&&patch&&Object.keys(patch).some(k=>!Object.hasOwn(expected,k)))throw new StoreWriteError(400,'Missing original section value.')
  if(!patch&&!Object.keys(fields).length)throw new StoreWriteError(400,'No supported storefront setting was supplied.')
  const write=async(client:Prisma.TransactionClient)=>{
    if(featured?.length&&await client.products.count({where:{supplierId,id:{in:featured},isApproved:true,isActive:true}})!==featured.length)
      throw new StoreWriteError(409,'One of the selected listings is no longer published. Review the collection before saving.')
    for(let attempt=0;attempt<6;attempt++){
      const previous=await client.sellerStoreCustomizations.findUnique({where:{supplierId}})
      const data={...fields}
      if(patch){
        const existing=sectionObject(previous?.customSections)
        if(!existing)throw new StoreWriteError(409,'Existing storefront sections could not be read. No section was overwritten.')
        if(expected&&Object.entries(patch).some(([k,v])=>{
          const current=Object.hasOwn(existing,k)?existing[k]:null
          return JSON.stringify(current)!==JSON.stringify(expected[k])&&JSON.stringify(current)!==JSON.stringify(v)
        }))throw new StoreWriteError(409,'This storefront section changed since you opened it. Review the saved version before publishing.')
        // No unknown key from a historical merchant profile is silently lost.
        data.customSections=JSON.stringify({...existing,...patch})
      }
      if(!previous){
        try{return await client.sellerStoreCustomizations.create({data:{supplierId,...data}})}
        catch(e){if(!(e&&typeof e==='object'&&'code' in e&&e.code==='P2002'))throw e;continue}
      }
      // Conditional update preserves parallel writes from other processes/tabs.
      const [saved]=await client.sellerStoreCustomizations.updateManyAndReturn({where:{id:previous.id,...(patch?{customSections:previous.customSections}:{})},data})
      if(saved)return saved
    }
    throw new StoreWriteError(409,'The storefront is changing. Your draft was not saved. Retry after reviewing the current version.')
  }
  return featured?checkoutTransaction(true,write):write(db)
}
