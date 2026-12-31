import assert from 'node:assert/strict';import {realpathSync} from 'node:fs';import {PrismaClient} from '@prisma/client'
const path=process.env.DATABASE_URL?.slice(5),host=process.env.QA_BASE
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!path||!/^\/tmp\/zylod-native-freight-[a-z0-9-]+\.sqlite$/.test(path)||realpathSync(path)!==path||!/^http:\/\/127\.0\.0\.1:\d+$/.test(host))throw Error('fresh local fixture required')
const db=new PrismaClient()
try{
 assert.equal(await db.shippingZones.count(),0);assert.equal(await db.shippingRates.count(),0)
 await db.shippingZones.create({data:{id:'ship-dhaka',name:'Synthetic city',districts:'["Dhaka"]'}})
 await db.shippingMethods.create({data:{id:'ship-method',name:'Fixture narrow rate',estimatedDays:'2'}})
 await db.shippingRates.create({data:{id:'ship-precise',zoneId:'ship-dhaka',methodId:'ship-method',weightMin:.036,weightMax:.037,price:21.25}})
 const quote=async(d,m)=>{const r=await fetch(host+'/api/shipping/quote?'+new URLSearchParams({district:d,weightKg:m,subtotal:'2.61'}));assert.equal(r.status,200);return (await r.json()).data.map(x=>x.rateId)}
 assert.deepEqual(await quote('Dhaka','0.03666'),[])
 await db.shippingZones.update({where:{id:'ship-dhaka'},data:{districts:'Dhaka'}})
 for(const [district,mass,ids] of [['Dhaka','0.03599',[]],['Dhaka','0.036',['ship-precise']],['Dhaka','0.03666',['ship-precise']],['Dhaka','0.037',[]],['Gazipur','0.03666',[]]])assert.deepEqual(await quote(district,mass),ids)
 assert.deepEqual(await Promise.all([db.orders.count(),db.payments.count()]),[0,0]);console.log('PASS exact measured 0.03666kg, half-open weight band and unmatched district with real HTTP; original incorrectly JSON-encoded zone matches none, corrected comma-list matches. No orders or payments.')
}finally{await db.$disconnect()}
