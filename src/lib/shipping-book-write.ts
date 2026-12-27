import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { parseDistricts, weightWindowsOverlap } from '@/lib/shipping'

export class ShippingBookError extends Error {
  constructor(message:string,readonly status=409,readonly conflictId?:string){super(message);this.name='ShippingBookError'}
}
const busy=()=>new ShippingBookError('Shipping configuration could not be confirmed because it changed or storage is busy. Refresh the current book before retrying.')
const code=(e:unknown)=>e&&typeof e==='object'&&'code' in e?String(e.code):''
const state=globalThis as unknown as {zylodShippingBookWrite?:Promise<void>}

/** Serialize genuine operator edits in this process without waiting inside a
 * DB transaction. Across processes, conflict validation and writes are in
 * one SQLite transaction; contention fails closed. Never automatically
 * repeat a mutation whose commit status could be unknown. */
async function mutate<T>(work:(tx:Prisma.TransactionClient)=>Promise<T>):Promise<T>{
  const deadline=Date.now()+25_000
  while(state.zylodShippingBookWrite){
    const previous=state.zylodShippingBookWrite,remaining=deadline-Date.now()
    if(remaining<=0)throw busy()
    let timer:ReturnType<typeof setTimeout>|undefined
    try{await Promise.race([previous,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(busy()),remaining)})])}
    finally{if(timer)clearTimeout(timer)}
  }
  let finish!:()=>void
  const done=new Promise<void>(resolve=>{finish=resolve})
  state.zylodShippingBookWrite=done
  try{return await db.$transaction(work,{maxWait:8_000,timeout:20_000})}
  catch(e){if(['P1008','P2024','P2028','P2034'].includes(code(e)))throw busy();throw e}
  finally{if(state.zylodShippingBookWrite===done)delete state.zylodShippingBookWrite;finish()}
}

async function audit(tx:Prisma.TransactionClient,actorId:string,action:string,entityType:string,entityId:string,metadata:unknown){
  await tx.auditLogs.create({data:{actorId,action,entityType,entityId,metadata:JSON.stringify(metadata)}})
}
function districtEntries(values:string[]):string[]{
  const seen=new Set<string>(),result:string[]=[]
  for(const value of values){
    const name=value.trim(),key=name.toLowerCase()
    if(!name||name.includes(',')||seen.has(key))throw new ShippingBookError('Enter each destination district once as its own district name.',400)
    seen.add(key);result.push(name)
  }
  return result
}
async function assertDistricts(tx:Prisma.TransactionClient,districts:string[],exceptId?:string){
  const wanted=new Set(districts.map(d=>d.toLowerCase()))
  const active=await tx.shippingZones.findMany({where:{isActive:true,...(exceptId?{id:{not:exceptId}}:{})},select:{id:true,name:true,districts:true}})
  for(const zone of active)for(const district of parseDistricts(zone.districts))if(wanted.has(district.toLowerCase()))throw new ShippingBookError(`District "${district}" is already covered by zone "${zone.name}".`,409,zone.id)
}
type ZoneCreate={name:string;districts:string[];isActive:boolean}
type ZonePatch=Partial<ZoneCreate>
export const createShippingZone=(actorId:string,data:ZoneCreate)=>mutate(async tx=>{
  const districts=districtEntries(data.districts)
  if(data.isActive)await assertDistricts(tx,districts)
  const row=await tx.shippingZones.create({data:{name:data.name,districts:districts.join(','),isActive:data.isActive}})
  await audit(tx,actorId,'shipping_zone_created','shippingZones',row.id,{name:row.name,districts,isActive:row.isActive})
  return row
})
export const updateShippingZone=(actorId:string,id:string,data:ZonePatch)=>mutate(async tx=>{
  const prior=await tx.shippingZones.findUnique({where:{id}})
  if(!prior)throw new ShippingBookError('Shipping zone not found',404)
  const districts=data.districts?districtEntries(data.districts):parseDistricts(prior.districts)
  const active=data.isActive??prior.isActive
  if(active)await assertDistricts(tx,districts,id)
  const row=await tx.shippingZones.update({where:{id},data:{...(data.name!==undefined?{name:data.name}:{}),...(data.districts!==undefined?{districts:districts.join(',')}:{}),...(data.isActive!==undefined?{isActive:data.isActive}:{})}})
  await audit(tx,actorId,'shipping_zone_updated','shippingZones',id,{before:{name:prior.name,districts:parseDistricts(prior.districts),isActive:prior.isActive},after:{name:row.name,districts:parseDistricts(row.districts),isActive:row.isActive}})
  return row
})
export const deleteShippingZone=(actorId:string,id:string)=>mutate(async tx=>{
  const row=await tx.shippingZones.findUnique({where:{id},include:{_count:{select:{shippingRates:true}}}})
  if(!row)throw new ShippingBookError('Shipping zone not found',404)
  await tx.shippingZones.delete({where:{id}})
  await audit(tx,actorId,'shipping_zone_deleted','shippingZones',id,{name:row.name,removedRates:row._count.shippingRates})
  return {id,removed:true,removedRates:row._count.shippingRates}
})
type MethodCreate={name:string;description?:string;estimatedDays?:string;isActive:boolean}
type MethodPatch=Partial<MethodCreate>
async function assertMethodName(tx:Prisma.TransactionClient,name:string,exceptId?:string){
  const all=await tx.shippingMethods.findMany({where:exceptId?{id:{not:exceptId}}:{},select:{id:true,name:true}})
  const match=all.find(m=>m.name.toLowerCase()===name.toLowerCase())
  if(match)throw new ShippingBookError(`A shipping method named "${match.name}" already exists.`,409,match.id)
}
export const createShippingMethod=(actorId:string,data:MethodCreate)=>mutate(async tx=>{
  await assertMethodName(tx,data.name)
  const row=await tx.shippingMethods.create({data:{name:data.name,description:data.description??null,estimatedDays:data.estimatedDays??null,isActive:data.isActive}})
  await audit(tx,actorId,'shipping_method_created','shippingMethods',row.id,{name:row.name,isActive:row.isActive})
  return row
})
export const updateShippingMethod=(actorId:string,id:string,data:MethodPatch)=>mutate(async tx=>{
  const prior=await tx.shippingMethods.findUnique({where:{id}})
  if(!prior)throw new ShippingBookError('Shipping method not found',404)
  if(data.name!==undefined)await assertMethodName(tx,data.name,id)
  const row=await tx.shippingMethods.update({where:{id},data})
  await audit(tx,actorId,'shipping_method_updated','shippingMethods',id,{before:prior,after:row})
  return row
})
export const deleteShippingMethod=(actorId:string,id:string)=>mutate(async tx=>{
  const row=await tx.shippingMethods.findUnique({where:{id},include:{_count:{select:{shippingRates:true}}}})
  if(!row)throw new ShippingBookError('Shipping method not found',404)
  await tx.shippingMethods.delete({where:{id}})
  await audit(tx,actorId,'shipping_method_deleted','shippingMethods',id,{name:row.name,removedRates:row._count.shippingRates})
  return {id,removed:true,removedRates:row._count.shippingRates}
})

type RateCreate={zoneId:string;methodId:string;weightMin:number;weightMax?:number|null;price:number;freeAbove?:number|null}
type RatePatch=Partial<Omit<RateCreate,'zoneId'|'methodId'>>
type Band={weightMin:number;weightMax:number|null}
async function assertRateBand(tx:Prisma.TransactionClient,zoneId:string,methodId:string,band:Band,exceptId?:string){
  if(band.weightMax!==null&&band.weightMax<=band.weightMin)throw new ShippingBookError('weightMax must be greater than weightMin',400)
  const siblings=await tx.shippingRates.findMany({where:{zoneId,methodId,...(exceptId?{id:{not:exceptId}}:{})}})
  const match=siblings.find(s=>weightWindowsOverlap(band,s))
  if(match)throw new ShippingBookError('This weight band overlaps an existing rate for the same zone and method.',409,match.id)
}
export const createShippingRate=(actorId:string,data:RateCreate)=>mutate(async tx=>{
  const zone=await tx.shippingZones.findUnique({where:{id:data.zoneId},select:{id:true,name:true}})
  if(!zone)throw new ShippingBookError('Shipping zone not found',404)
  const method=await tx.shippingMethods.findUnique({where:{id:data.methodId},select:{id:true,name:true}})
  if(!method)throw new ShippingBookError('Shipping method not found',404)
  const band={weightMin:data.weightMin,weightMax:data.weightMax??null}
  await assertRateBand(tx,zone.id,method.id,band)
  const row=await tx.shippingRates.create({data:{zoneId:zone.id,methodId:method.id,...band,price:data.price,freeAbove:data.freeAbove??null},include:{zone:{select:{name:true}},method:{select:{name:true}}}})
  await audit(tx,actorId,'shipping_rate_created','shippingRates',row.id,{zone:zone.name,method:method.name,...band,price:row.price,freeAbove:row.freeAbove})
  return row
})
export const updateShippingRate=(actorId:string,id:string,data:RatePatch)=>mutate(async tx=>{
  const prior=await tx.shippingRates.findUnique({where:{id}})
  if(!prior)throw new ShippingBookError('Shipping rate not found',404)
  const band={weightMin:data.weightMin??prior.weightMin,weightMax:data.weightMax!==undefined?data.weightMax:prior.weightMax}
  await assertRateBand(tx,prior.zoneId,prior.methodId,band,id)
  const row=await tx.shippingRates.update({where:{id},data})
  await audit(tx,actorId,'shipping_rate_updated','shippingRates',id,{before:prior,after:row})
  return row
})
export const deleteShippingRate=(actorId:string,id:string)=>mutate(async tx=>{
  const row=await tx.shippingRates.findUnique({where:{id}})
  if(!row)throw new ShippingBookError('Shipping rate not found',404)
  await tx.shippingRates.delete({where:{id}})
  await audit(tx,actorId,'shipping_rate_deleted','shippingRates',id,{zoneId:row.zoneId,methodId:row.methodId,weightMin:row.weightMin,price:row.price})
  return {id,removed:true}
})
