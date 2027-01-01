import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const seed=execFileSync('bun',['scripts/qa/seller-cancel-137-smoke.ts'],{encoding:'utf8'}),dir=seed.match(/^Disposable fixture: (\/tmp\/zylod-saved-register-[\w-]+)$/m)?.[1];if(!dir)throw Error('Disposable shipment fixture required')
process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite'
const [{db},{NextRequest},cases]=await Promise.all([import('../../src/lib/db'),import('next/server'),import('../../src/app/api/supplier/fulfillment/cases/route')]),actors=JSON.parse(readFileSync(dir+'/actors.json','utf8'))
const keep=process.argv.includes('--serve'),srv=Bun.serve({hostname:'127.0.0.1',port:keep?3476:0,fetch(req){return cases.GET(new NextRequest(req))}})
try{
 const shop=await db.supplierProfiles.findUniqueOrThrow({where:{userId:'merchant'}})
 await db.products.update({where:{id:'blue'},data:{stockQuantity:194,soldCount:6}});await db.productVariants.update({where:{id:'indigo'},data:{stockQuantity:94}})
 for(const w of [320,360,768,1440]){
  const sid='ui-shipment-'+w,oid='ui-order-'+w,line='ui-original-'+w,tie=new Date('2026-04-10T03:12:00Z')
  const identity={id:line,productName:'বাণিজ্যিক নীল কাপড় '+w,variant:'আদি রং',productSku:'ORIG-'+w,variantSku:'নীল-১২-'+w,sku:'নীল-১২-'+w,quantity:1.5,unitPrice:74.55,totalPrice:111.83,unit:'bundle',baseUnit:'pcs',bundleSize:12}
  await db.orders.create({data:{id:oid,buyerId:'owner',orderNumber:'WEB-SHIP-'+w,totalAmount:128.03,shippingAddressSnapshot:JSON.stringify({contactName:'Recorded receiver',addressLine1:'Synthetic receiving counter',city:'Dhaka'}),financialSnapshot:JSON.stringify({version:2,shipments:[{id:sid,supplierId:shop.id,items:[identity]}]})}})
  await db.subOrders.create({data:{id:sid,supplierId:shop.id,orderId:oid,subtotal:111.83,shippingCost:16.20,shippingMethodName:'Recorded delivery choice'}})
  await db.orderItems.create({data:{id:line,subOrderId:sid,productId:'blue',variantId:'indigo',quantity:1.5,unitPrice:74.55,totalPrice:111.83}})
  await db.payments.create({data:{orderId:oid,method:'cod',status:'pending',amount:128.03}})
  await db.sellerSupportTickets.create({data:{id:'ship-ticket-'+w,supplierId:shop.id,category:'orders',subject:'Shipment support '+w,description:'Synthetic shop information',priority:'medium',relatedOrderId:oid,relatedOrderNumber:'WEB-SHIP-'+w,relatedShipmentId:sid,createdAt:tie}})
  await db.notifications.createMany({data:Array.from({length:19},(_,i)=>({id:'case-'+w+'-'+String(i).padStart(2,'0'),userId:'merchant',type:'system',title:'Notice '+i,body:'Already addressed fixture summary',relatedEntityId:'private-case-ref-'+i,relatedShipmentId:sid,relatedComplaintOrderId:oid,relatedComplaintTargetKind:'shipment',createdAt:tie}))})
  await db.notifications.create({data:{id:'other-notice-'+w,userId:'other',type:'system',title:'Other account notice',body:'Not your own notice',relatedEntityId:'not-for-supplier',relatedShipmentId:sid,relatedComplaintOrderId:oid,relatedComplaintTargetKind:'shipment',createdAt:tie}})
 }
 const base='/api/supplier/fulfillment/cases?orderId=ui-order-320&shipmentId=ui-shipment-320',get=async(path:string,who='merchant')=>{const r=await fetch(new URL(path,srv.url),{headers:who?{Authorization:'Bearer '+actors[who]}:{}});return {s:r.status,j:await r.json()}}
 assert.equal((await get(base,'')).s,401);assert.equal((await get(base,'owner')).s,403);assert.equal((await get(base,'partner-shop-137')).s,404)
 const first=(await get(base+'&limit=3')).j.data;assert.equal(first.totalMatching,20);assert.equal(first.buyerPrivateEvidenceAvailable,false);assert(!JSON.stringify(first).includes('private-case-ref'));const boundary=first.rows.at(-1);assert.equal(boundary.kind,'delivered_case_notice');await db.notifications.delete({where:{id:boundary.id}});let next=first.next;const seen=new Set(first.rows.map((r:any)=>r.id))
 while(next){const p=(await get(base+'&limit=3&after='+next)).j.data;assert.equal(p.totalMatching,19);for(const v of p.rows){assert(!seen.has(v.id));assert(!v.id.startsWith('other-'));assert(!('body' in v));seen.add(v.id)}next=p.next}assert.equal(seen.size,20);assert.equal((await get(base.replaceAll('320','360')+'&after='+first.next)).s,400)
 writeFileSync(dir+'/fulfill-ui.json',JSON.stringify({widths:[320,360,768,1440],base}),{mode:0o600});console.log('PASS own ordered mixed-source case list: ticket versus already-delivered notice, missing boundary and scope transitions; no buyer complaint text/evidence or other recipient notice. Four independent synthetic seller shipments prepared.');console.log('Disposable fixture:',dir);if(keep)await new Promise(()=>{})
}finally{srv.stop(true);await db.$disconnect()}
