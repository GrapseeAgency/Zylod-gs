import {z} from 'zod'
import type {Prisma,supplierPickupPoints} from '@prisma/client'
export class PickupProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
export const pickupEnabled=()=>process.env.ZYLOD_PICKUP_POINTS_ENABLED==='1'
export const pickupId=z.string().trim().min(1).max(160),revision=z.number().int().min(1)
const label=(n:number)=>z.string().trim().min(1).max(n)
const opens=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),closes=z.string().regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/)
const hours=z.array(z.object({day:z.number().int().min(1).max(7),opensAt:opens,closesAt:closes}).strict()).min(1).max(28).transform(xs=>[...xs].sort((a,b)=>a.day-b.day||a.opensAt.localeCompare(b.opensAt))).refine(xs=>xs.every((x,i)=>x.opensAt<x.closesAt&&(!i||xs[i-1].day!==x.day||xs[i-1].closesAt<=x.opensAt)))
export const pointDetails=z.object({name:label(100),district:label(80),city:label(100),publicAddress:label(320),
 coordinates:z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}).strict().nullable(),
 openingHours:hours.nullable(),declaredDailyVisits:z.number().int().min(0).max(1_000_000).nullable()}).strict()
type Details=z.infer<typeof pointDetails>
export const pointCreate=z.object({publishPublicDetails:z.literal(true),details:pointDetails}).strict()
export const pointUpdate=z.discriminatedUnion('action',[
 z.object({action:z.literal('publish'),id:pickupId,expectedRevision:revision,publishPublicDetails:z.literal(true),details:pointDetails}).strict(),
 z.object({action:z.literal('unpublish'),id:pickupId,expectedRevision:revision}).strict(),
])
type Tx=Pick<Prisma.TransactionClient,'supplierProfiles'|'supplierPickupPoints'|'shipmentPickupOffers'|'auditLogs'>
export const publicSupplier={verificationStatus:'approved',user:{accountStatus:'active'}} as const
export const safeSupplier={id:true,companyName:true} as const
export function pickupKey(k:string|null,required=true){if(!k&&!required)return null;if(!k||!/^[\w-]{16,100}$/.test(k))throw new PickupProblem(400,'INVALID_PICKUP_KEY');return k}
export async function owningSupplier(tx:Tx,user:string){const p=await tx.supplierProfiles.findFirst({where:{userId:user,...publicSupplier},select:safeSupplier});if(!p)throw new PickupProblem(403,'APPROVED_ACTIVE_SUPPLIER_REQUIRED');return p}
function store(v:Details){return {name:v.name,district:v.district,city:v.city,publicAddress:v.publicAddress,lat:v.coordinates?.latitude??null,lng:v.coordinates?.longitude??null,openingHours:v.openingHours===null?null:JSON.stringify(v.openingHours),declaredDailyVisits:v.declaredDailyVisits}}
function readDetails(p:supplierPickupPoints):Details|null{
 try{const hours=p.openingHours==null?null:JSON.parse(p.openingHours),v=pointDetails.safeParse({name:p.name,district:p.district,city:p.city,publicAddress:p.publicAddress,coordinates:p.lat===null&&p.lng===null?null:{latitude:p.lat,longitude:p.lng},openingHours:hours,declaredDailyVisits:p.declaredDailyVisits});return v.success?v.data:null}catch{return null}
}
export function publicPoint(p:supplierPickupPoints,supplier:{id:string;companyName:string}){
 const t=readDetails(p);if(!t)return null
 return {id:p.id,revision:p.revision,name:t.name,district:t.district,city:t.city,publicAddress:t.publicAddress,coordinates:t.coordinates,
  openingHours:t.openingHours===null?null:{timeZone:'Asia/Dhaka',weekly:t.openingHours,source:'supplier_declaration'},
  capacity:t.declaredDailyVisits===null?null:{declaredDailyVisits:t.declaredDailyVisits,source:'supplier_declaration',isLiveAvailability:false},supplier,
  source:'supplier_published_collection_point',locationIndependentlyVerified:false,reservationAvailable:false,stockDisclosed:false}
}
export function getAnchor(raw:string|null,scope:string){
 if(raw===null)return null
 try{if(raw.length>2200)throw Error();const c=JSON.parse(Buffer.from(raw,'base64url').toString()),at=new Date(c.at);if(c.v!==1||c.scope!==scope||at.toISOString()!==c.at||!pickupId.safeParse(c.id).success)throw Error();return {at,id:c.id as string}}catch{throw new PickupProblem(400,'INVALID_PICKUP_PAGE')}
}
export function pageNext(scope:string,at:Date,id:string){return Buffer.from(JSON.stringify({v:1,scope,at:at.toISOString(),id})).toString('base64url')}
export function limit(q:URLSearchParams){const n=q.get('limit')??'20';if(!/^\d{1,2}$/.test(n)||+n<1||+n>50)throw new PickupProblem(400,'INVALID_PICKUP_PAGE');return +n}
const baseReceipt=(p:supplierPickupPoints)=>({id:p.id,supplierId:p.supplierId,createdAt:p.createdAt.toISOString(),originalRevision:1,publishedAtFiling:true,source:'original_point_publication',details:pointDetails.parse(JSON.parse(p.creationIntent)),shipmentOfferCreated:false})
export async function previousPoint(tx:Tx,user:string,key:string,details:Details){
 const s=await owningSupplier(tx,user),p=await tx.supplierPickupPoints.findUnique({where:{ownerUserId_requestKey:{ownerUserId:user,requestKey:key}}});if(!p)return null
 if(p.supplierId!==s.id||p.creationIntent!==JSON.stringify(details))throw new PickupProblem(409,'POINT_PUBLICATION_INTENT_CHANGED')
 return {created:false,data:baseReceipt(p)}
}
export async function createPoint(tx:Tx,user:string,key:string,details:Details){
 const prior=await previousPoint(tx,user,key,details);if(prior)return prior
 if(!pickupEnabled())throw new PickupProblem(503,'PICKUP_POINTS_NOT_CONFIGURED')
 const s=await owningSupplier(tx,user),p=await tx.supplierPickupPoints.create({data:{supplierId:s.id,ownerUserId:user,requestKey:key,creationIntent:JSON.stringify(details),...store(details)}})
 await tx.auditLogs.create({data:{actorId:user,action:'supplier_published_collection_point',entityType:'supplierPickupPoints',entityId:p.id}})
 return {created:true,data:baseReceipt(p)}
}
export async function updatePoint(tx:Tx,user:string,v:z.infer<typeof pointUpdate>){
 const s=await owningSupplier(tx,user),p=await tx.supplierPickupPoints.findFirst({where:{id:v.id,supplierId:s.id}})
 if(!p)throw new PickupProblem(404,'PICKUP_POINT_NOT_FOUND')
 if(v.action==='publish'&&!pickupEnabled())throw new PickupProblem(503,'PICKUP_POINTS_NOT_CONFIGURED')
 const target=v.action==='publish',same=p.published===target&&(!target||JSON.stringify(readDetails(p))===JSON.stringify(v.details))
 if(same&&(p.revision===v.expectedRevision||p.revision===v.expectedRevision+1))return {id:p.id,revision:p.revision,published:p.published}
 if(p.revision!==v.expectedRevision)throw new PickupProblem(409,'PICKUP_POINT_CHANGED')
 const result=await tx.supplierPickupPoints.updateMany({where:{id:p.id,supplierId:s.id,revision:v.expectedRevision},data:{...(v.action==='publish'?store(v.details):{}),published:target,revision:{increment:1}}})
 if(result.count!==1)throw new PickupProblem(409,'PICKUP_POINT_CHANGED')
 // New public address/hours or withdrawal never silently changes the offer previously reviewed for a shipment.
 await tx.shipmentPickupOffers.updateMany({where:{pointId:p.id,offered:true},data:{offered:false,revision:{increment:1}}})
 await tx.auditLogs.create({data:{actorId:user,action:target?'supplier_revised_collection_point':'supplier_unpublished_collection_point',entityType:'supplierPickupPoints',entityId:p.id}})
 return {id:p.id,revision:p.revision+1,published:target}
}
export async function directory(tx:Tx,user:string|null,q:URLSearchParams,key:string|null=null){
 if(['q','district','supplierId','limit','cursor'].some(k=>q.getAll(k).length>1))throw new PickupProblem(400,'INVALID_PICKUP_PAGE')
 const me=user?await owningSupplier(tx,user):null
 if(key&&user&&me){const p=await tx.supplierPickupPoints.findFirst({where:{ownerUserId:user,requestKey:key,supplierId:me.id}});if(!p)throw new PickupProblem(404,'POINT_PUBLICATION_NOT_FOUND');return baseReceipt(p)}
 const search=(q.get('q')??'').trim(),district=(q.get('district')??'').trim(),sid=q.get('supplierId');if(search.length>100||district.length>80||sid!==null&&!pickupId.safeParse(sid).success)throw new PickupProblem(400,'INVALID_PICKUP_FILTER')
 const scope=JSON.stringify([user,search,district,sid]),at=getAnchor(q.get('cursor'),scope),n=limit(q)
 if(!me&&!pickupEnabled())return {enabled:false,items:[],nextCursor:null,source:'explicit_supplier_publication',reservationAvailable:false}
 const rs=await tx.supplierPickupPoints.findMany({where:{...(me?{supplierId:me.id}:{published:true,supplier:publicSupplier,...(sid?{supplierId:sid}:{})}),...(district?{district}:{}),...(search?{OR:[{name:{contains:search}},{district:{contains:search}},{city:{contains:search}},{supplier:{companyName:{contains:search}}}]}:{}),
 ...at&&{AND:[{OR:[{createdAt:{lt:at.at}},{createdAt:at.at,id:{lt:at.id}}]}]}},include:{supplier:{select:safeSupplier}},orderBy:[{createdAt:'desc'},{id:'desc'}],take:n+1})
 const page=rs.slice(0,n),last=page.at(-1);return {enabled:pickupEnabled(),items:page.flatMap(p=>{const point=publicPoint(p,p.supplier);return point?[me?{...point,published:p.published}:point]:[]}),nextCursor:rs.length>n&&last?pageNext(scope,last.createdAt,last.id):null,source:'explicit_supplier_publication',reservationAvailable:false}
}
