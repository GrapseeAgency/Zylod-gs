import assert from 'node:assert/strict'
import {realpathSync,existsSync} from 'node:fs'
/** Used only by this suite's disposable emulator or standalone Retrofit fixture. */
export async function seedNativeWholesaleDemand(db,shop,buyer){
 const r=await db.rfqRequests.create({data:{id:'native-market-demand-137',title:'Native cotton demand',description:'Synthetic price request only, not a filed order',buyerId:buyer,status:'quoted',quantity:1.5,unit:'dozen',targetPrice:80.25,deliveryCity:'Dhaka'}})
 await db.rfqItems.create({data:{id:'demand-line-137',rfqId:r.id,productName:'Cotton cloth',quantity:1.5,unit:'dozen'}})
 await db.rfqQuotes.create({data:{id:'own-response-137',rfqId:r.id,supplierId:shop,pricePerUnit:75,totalPrice:112.5,deliveryDays:3,message:'Synthetic seller quoted goods only',status:'pending'}})
}
if(import.meta.main){
 const uri=process.env.DATABASE_URL;assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1');const path=uri?.replace(/^file:/,'');assert(/^file:\/tmp\/zylod-saved-register-[\w-]+\/fixture\.sqlite$/.test(uri)&&path===realpathSync(path)&&existsSync(path.replace('fixture.sqlite','fulfill-ui.json')))
 const {db}=await import('../../src/lib/db.ts')
 try{const shop=await db.supplierProfiles.findUniqueOrThrow({where:{userId:'merchant'}});await seedNativeWholesaleDemand(db,shop.id,'owner')}finally{await db.$disconnect()}
}
