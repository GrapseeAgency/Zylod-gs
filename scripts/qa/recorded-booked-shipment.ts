// Synthetic statement fixtures. No live data, no settlement.
import {mkdtempSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const dir=mkdtempSync('/tmp/zylod-booked-stamp-');process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite';execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{supplierEarnings,earningsPeriod},{ordinaryTotalRule}]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/supplier-earnings'),import('../../src/lib/ordinary-settlement')])
try{
 for(const who of ['buyer','seller'])await db.users.create({data:{id:who,userType:who==='buyer'?'buyer':'supplier',authProvider:'email'}})
 const id=(await db.supplierProfiles.create({data:{userId:'seller',companyName:'Fixture',nidNumber:'',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})).id
 const qty=1.25,price=100.25,raw=qty*price,shipping=10.25,at=new Date('2026-06-14T09:00:00Z')
 await db.orders.create({data:{id:'o',buyerId:'buyer',orderNumber:'TEST-PRIVATE-SNAPSHOT',totalAmount:135.56,placedAt:at,subOrders:{create:{id:'line',supplierId:id,subtotal:raw,shippingCost:shipping,createdAt:at}}}})
 const row={id:'line',supplierId:id,subtotal:125.31,shipping},base={version:2,purchaseTotalRule:ordinaryTotalRule,shipments:[row]},date=earningsPeriod(new URLSearchParams({period:'custom',from:'2026-06-14',to:'2026-06-14'})),get=()=>db.$transaction(tx=>supplierEarnings(tx,'seller',id,date))
 const cases=[{snap:null,want:null},{snap:'not a JSON document',want:null},{snap:{},want:null},{snap:{...base,purchaseTotalRule:'unknown'},want:null},{snap:{...base,shipments:[{...row,id:'some-other-line'}]},want:null},{snap:{...base,shipments:[{...row,supplierId:'neighbor'}]},want:null},{snap:{...base,shipments:[{...row,subtotal:125.32}]},want:null},{snap:{...base,shipments:[{...row,shipping:10.24}]},want:null},{snap:{...base,shipments:[row,row]},want:null},{snap:{...base,shipments:['a string',row]},want:135.56},{snap:base,want:135.56}]
 for(const {snap,want} of cases){await db.orders.update({where:{id:'o'},data:{financialSnapshot:snap===null?null:typeof snap==='string'?snap:JSON.stringify(snap)}});const e=await get();assert.equal(e.bookedGoodsAndFreight.total,want);assert.equal(e.bookedGoodsAndFreight.unknownCount,want===null?1:0);assert.equal(e.dailyBooked[0].total,want);assert.equal(e.recentSales[0].total,want)}
 const original=await db.subOrders.findUniqueOrThrow({where:{id:'line'}});assert.equal(original.subtotal,125.3125);assert.equal(await db.payments.count(),0);assert.equal(await db.wallets.count(),0);console.log('PASS 11 precise booking evidence cases: 1.25 × 100.25 = 125.3125 original stays intact; only the single correct original shipment and rule corroborate 125.31 + 10.25 = 135.56; daily, summary and exact recent agree, malformed/ambiguous/foreign/missing remain unknown; no money moved.')
}finally{await db.$disconnect()}
