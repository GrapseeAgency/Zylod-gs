import {Prisma} from '@prisma/client'
import {db} from './db'
import {earningsPeriod,supplierEarnings} from './supplier-earnings'
import {LOW_STOCK_FALLBACK} from './inventory-alert-policy'
import {reviewedPurchaseUnitLabel,isUsableReviewedPurchaseBasis} from './purchase-basis-precondition'
export class ConsoleIssue extends Error{constructor(readonly status:number,readonly code:string,readonly extras:Record<string,unknown>={}){super(code)}}
const code=(s:number,c:string,e:Record<string,unknown>={})=>new ConsoleIssue(s,c,e)
const idOk=(x:unknown):x is string=>typeof x==='string'&&!!x&&x.length<=190
type Notice={id:string;title:string;body:string;type:string;isRead:boolean|number;createdAt:Date;shipmentId:string;orderId:string;orderNumber:string}
type Alert={id:string;name:string;sku:string|null;stockQuantity:number;stockAlertThreshold:number|null;unit:string;bundleSize:number|null;isActive:boolean|number;isApproved:boolean|number}
function decode(raw:string|null,owner:string,scope:string){if(raw===null)return null;try{if(!/^[A-Za-z0-9_-]{1,1200}$/.test(raw))throw Error();const d=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(!Array.isArray(d)||d.length!==5||d[0]!==1||d[1]!==owner||d[2]!==scope||!idOk(d[3])||!Number.isFinite(d[4]))throw Error();return {id:d[3],sort:d[4] as number}}catch{throw code(400,'INVALID_CONSOLE_POSITION')}}
const position=(owner:string,scope:string,id:string,sort:number)=>Buffer.from(JSON.stringify([1,owner,scope,id,sort])).toString('base64url')
export async function sellerConsole(owner:string,q:URLSearchParams){
 const scope=q.get('view')??'overview',raw=q.get('after'),id=q.get('id'),limit=Number(q.get('limit')??20)
 if(!['overview','notices','alerts'].includes(scope)||[...q.keys()].some(k=>!['view','id','after','limit'].includes(k)||q.getAll(k).length!==1)||!Number.isInteger(limit)||limit<1||limit>50||scope==='overview'&&(q.has('id')||q.has('limit')||q.has('after'))||id!==null&&(!idOk(id)||q.has('after')||q.has('limit')))throw code(400,'INVALID_SUPPLIER_CONSOLE_VIEW')
 const pos=decode(raw,owner,scope),now=new Date()
 return db.$transaction(async tx=>{
  const p=await tx.supplierProfiles.findUnique({where:{userId:owner},select:{id:true,companyName:true,verificationStatus:true,verifiedAt:true,ratingAvg:true,ratingCount:true}})
  if(!p)throw code(403,'SUPPLIER_PROFILE_REQUIRED',{verificationStatus:null,readAccess:false})
  if(p.verificationStatus!=='approved')throw code(403,'SUPPLIER_APPROVAL_REQUIRED',{verificationStatus:p.verificationStatus,readAccess:false})
  const sid=p.id,supplier={id:sid,companyName:p.companyName,verificationStatus:p.verificationStatus,verifiedAt:p.verifiedAt,ratingCount:p.ratingCount,rating:p.ratingCount>0?p.ratingAvg:null}
  const base={ownerId:owner,supplier,scope,asOf:now.toISOString(),timeZone:'Asia/Dhaka',readOnly:true}
  const alertScope=Prisma.sql`p.supplierId=${sid} AND p.stockQuantity<=COALESCE(p.stockAlertThreshold,${LOW_STOCK_FALLBACK})`
  const noticeJoins=Prisma.sql`FROM notifications n JOIN subOrders s ON s.id=n.relatedShipmentId JOIN orders o ON o.id=s.orderId WHERE n.userId=${owner} AND s.supplierId=${sid}`
  if(scope==='notices'){
   const [count]=await tx.$queryRaw<{n:bigint}[]>`SELECT COUNT(*) n ${noticeJoins}`;const rec=await tx.$queryRaw<Notice[]>`SELECT n.id,n.title,n.body,n.type,n.isRead,n.createdAt,s.id shipmentId,o.id orderId,o.orderNumber ${noticeJoins} ${id?Prisma.sql`AND n.id=${id}`:Prisma.empty} ${pos?Prisma.sql`AND (n.createdAt<${new Date(pos.sort)} OR (n.createdAt=${new Date(pos.sort)} AND n.id<${pos.id}))`:Prisma.empty} ORDER BY n.createdAt DESC,n.id DESC LIMIT ${id?1:limit+1}`
   if(id&&!rec.length)throw code(404,'SUPPLIER_NOTICE_NOT_FOUND');const rows=rec.slice(0,limit).map(r=>({...r,isRead:!!r.isRead,createdAt:new Date(r.createdAt).toISOString()})),last=rows.at(-1);return {...base,source:'notifications_linked_to_owned_shipments',totalMatching:Number(count.n),rows,next:rec.length>limit&&last?position(owner,scope,last.id,Date.parse(last.createdAt)):null}
  }
  if(scope==='alerts'){
   const [count]=await tx.$queryRaw<{n:bigint}[]>`SELECT COUNT(*) n FROM products p WHERE ${alertScope}`;const rec=await tx.$queryRaw<Alert[]>`SELECT p.id,p.name,p.sku,p.stockQuantity,p.stockAlertThreshold,p.unit,p.bundleSize,p.isActive,p.isApproved FROM products p WHERE ${alertScope} ${id?Prisma.sql`AND p.id=${id}`:Prisma.empty} ${pos?Prisma.sql`AND (p.stockQuantity>${pos.sort} OR (p.stockQuantity=${pos.sort} AND p.id>${pos.id}))`:Prisma.empty} ORDER BY p.stockQuantity ASC,p.id ASC LIMIT ${id?1:limit+1}`
   if(id&&!rec.length)throw code(404,'SUPPLIER_ALERT_NOT_FOUND');const rows=rec.slice(0,limit).map(r=>({id:r.id,name:r.name,sku:r.sku,stockQuantity:r.stockQuantity,unit:r.unit,bundleSize:r.bundleSize,purchaseUnit:isUsableReviewedPurchaseBasis(r)?reviewedPurchaseUnitLabel(r):null,threshold:r.stockAlertThreshold??LOW_STOCK_FALLBACK,thresholdSource:r.stockAlertThreshold===null?'platform_fallback':'listing',severity:r.stockQuantity<=0?'out':'low',published:!!r.isActive&&!!r.isApproved})),last=rows.at(-1);return {...base,source:'current_listing_stock_threshold',totalMatching:Number(count.n),rows,next:rec.length>limit&&last?position(owner,scope,last.id,last.stockQuantity):null}
  }
  const seven=earningsPeriod(new URLSearchParams({period:'7d'}),now.getTime()),today=seven.to!,bounds=earningsPeriod(new URLSearchParams({period:'custom',from:today,to:today}),now.getTime())
  const [earnings,listings,published,stock,orders,pending,questions,inquiries,notices]=await Promise.all([
   supplierEarnings(tx,owner,sid,seven),tx.products.count({where:{supplierId:sid}}),tx.products.count({where:{supplierId:sid,isActive:true,isApproved:true}}),
   tx.$queryRaw<{n:bigint}[]>`SELECT COUNT(*) n FROM products p WHERE ${alertScope}`,
   tx.$queryRaw<{orders:bigint;shipments:bigint}[]>`SELECT COUNT(DISTINCT orderId) orders,COUNT(*) shipments FROM subOrders WHERE supplierId=${sid} AND createdAt>=${bounds.start} AND createdAt<${bounds.end} AND status<>'cancelled'`,
   tx.subOrders.count({where:{supplierId:sid,status:'pending'}}),
   tx.productQas.count({where:{product:{supplierId:sid,isActive:true,isApproved:true},answer:null}}),
   tx.sellerCustomerQueries.count({where:{supplierId:sid,status:'open'}}),
   tx.$queryRaw<{n:bigint;unread:bigint}[]>`SELECT COUNT(*) n,COALESCE(SUM(CASE WHEN n.isRead=0 THEN 1 ELSE 0 END),0) unread ${noticeJoins}`
  ])
  return {...base,source:'verified_supplier_profile_records',today:{day:today,bookedGoodsAndFreight:earnings.dailyBooked.at(-1),bookedParentOrders:Number(orders[0].orders),bookedShipments:Number(orders[0].shipments),scope:'non_cancelled_own_shipments_placed_on_dhaka_date'},chart:{source:'booked_goods_and_freight_not_cash',window:earnings.dailyBookedWindow,rows:earnings.dailyBooked},
   inventory:{ownListingCount:listings,publishedListingCount:published,stockAlertListingCount:Number(stock[0].n)},pendingShipments:pending,unansweredPublishedQuestions:questions,openCustomerInquiries:inquiries,shipmentNotices:{total:Number(notices[0].n),unread:Number(notices[0].unread)},settlement:{weekPostedWalletReleases:earnings.postedWalletReleases,weekOperatorAttestedPayouts:earnings.recordedExternalPayouts,bankArrivalConfirmed:false},live:{source:'read_snapshot',eventStreamConfirmed:false},routes:{orders:'seller-order-management',inventory:'inventory-management',finance:'revenue-reports',inquiries:'customer-queries'}}
 })
}
