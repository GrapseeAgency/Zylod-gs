// Extension of native-discovery-seed, only in the fresh CI-owned database.
// No mutation of a signed-in account, order, cart, payment or external provider.
import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||process.env.DATABASE_URL!=='file:../db/native-discovery.db')throw Error('Dedicated disposable native catalog only')
const db=new PrismaClient()
try{
 assert.equal(await db.orders.count(),0);assert.equal(await db.cartItems.count(),0)
 assert.equal(await db.products.count({where:{id:'qa-discovery-bundle'}}),1)
 await db.$transaction(async tx=>{
  await tx.categories.create({data:{id:'qa-home-garden',name:'Home and garden',slug:'home-garden'}})
  await tx.banners.create({data:{id:'qa-catalog-home-banner',title:'পাইকারি অফার',subtitle:'পণ্য খুঁজুন, পরিমাণ অনুযায়ী কিনুন।',imageUrl:'/artwork/hero-products.png',linkPageId:'all-products',position:'home_top',isActive:true,sortOrder:0}})
  const child=await tx.categories.create({data:{id:'qa-catalog-child',name:'Child fixtures',slug:'qa-catalog-child',parentId:'qa-discovery-category'}})
  await tx.products.create({data:{id:'qa-catalog-child-product',name:'QA child fabric',slug:'qa-catalog-child-fabric',description:'Disposable native catalog',categoryId:child.id,supplierId:'qa-discovery-supplier',isActive:true,isApproved:true,basePrice:30,currency:'BDT',unit:'kg',moq:0.25,stockQuantity:4}})
  await tx.shippingZones.create({data:{id:'qa-catalog-zone',name:'QA fixture lane',districts:'Dhaka'}})
  await tx.shippingMethods.create({data:{id:'qa-catalog-method',name:'QA measured domestic freight'}})
  await tx.shippingRates.create({data:{id:'qa-catalog-rate',zoneId:'qa-catalog-zone',methodId:'qa-catalog-method',weightMin:0.036,weightMax:0.037,price:21.25,freeAbove:100}})
 })
}finally{await db.$disconnect()}
