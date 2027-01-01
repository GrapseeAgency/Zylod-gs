import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import bcrypt from 'bcryptjs'
const uri=process.env.DATABASE_URL
assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1')
const register=process.argv.includes('--visibility-register');const stock=process.argv.includes('--owned-stock');const file=register?'native-listings-manager.db':stock?'native-owned-stock.db':'native-owned-edit.db';
if(uri==='file:../db/'+file)assert(realpathSync('db/'+file).endsWith('/db/'+file))
else {const path=uri?.replace(/^file:/,'');assert(/^file:\/tmp\/zylod-native-edit-[\w-]+\/fixture\.db$/.test(uri)&&path===realpathSync(path))}
const email=process.env.QA_EDIT_EMAIL,pw=process.env.QA_EDIT_PASSWORD;assert(/^editor[a-f0-9]+@example\.invalid$/.test(email)&&pw.length>=12)
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0)
 await db.users.create({data:{id:'edit-owner',email,passwordHash:await bcrypt.hash(pw,10),userType:'supplier',authProvider:'email',accountStatus:'active'}})
 await db.users.create({data:{id:'edit-neighbor',userType:'supplier',authProvider:'email',accountStatus:'active'}})
 await db.users.create({data:{id:'edit-historical-buyer',userType:'buyer',authProvider:'email',accountStatus:'active'}})
 const privateFields=Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'synthetic only']))
 for(const owner of ['edit-owner','edit-neighbor'])await db.supplierProfiles.create({data:{...privateFields,id:owner+'-shop',userId:owner,companyName:owner==='edit-owner'?'Synthetic Edit Shop':'Other Synthetic Shop',verificationStatus:'approved'}})
 await db.categories.create({data:{id:'edit-category',name:'QA cotton',slug:'qa-cotton'}})
 for(const [id,supplierId] of [['edit-cotton','edit-owner-shop'],['neighbor-cotton','edit-neighbor-shop']])await db.products.create({data:{id,supplierId,name:'OriginalCotton',slug:id,categoryId:'edit-category',description:'Wholesale towel',unit:'pcs',bundleSize:12,moq:1.25,basePrice:99.5,stockQuantity:3.75,currency:'BDT',sku:id.toUpperCase(),isApproved:true,isActive:true}})
 await db.productVariants.createMany({data:[{id:'edit-red',productId:'edit-cotton',variantName:'Colour',variantValue:'Red',sku:'EDIT-R',stockQuantity:1.25},{id:'edit-blue',productId:'edit-cotton',variantName:'Colour',variantValue:'Blue',sku:'EDIT-B',stockQuantity:2.5}]})
 await db.productPriceTiers.create({data:{id:'tier-retain',productId:'edit-cotton',minQty:2,pricePerUnit:90.5}})
 await db.productSpecifications.createMany({data:[{id:'spec-retain',productId:'edit-cotton',specName:'Material',specValue:'Cotton',sortOrder:0},{id:'spec-remove',productId:'edit-cotton',specName:'Pattern',specValue:'Plain',sortOrder:1}]})
 const order=await db.orders.create({data:{id:'old-order',buyerId:'edit-historical-buyer',orderNumber:'OLD-TOWELS',totalAmount:113.13,paymentStatus:'unpaid'}})
 const leg=await db.subOrders.create({data:{id:'old-shipment',orderId:order.id,supplierId:'edit-owner-shop',status:'delivered',subtotal:113.13}})
 await db.orderItems.create({data:{id:'old-line',subOrderId:leg.id,productId:'edit-cotton',variantId:'edit-blue',quantity:1.25,unitPrice:90.5,totalPrice:113.13}})
 if(stock){
   await db.products.update({where:{id:'edit-cotton'},data:{stockAlertThreshold:3}})
   await db.warehouseLocations.create({data:{id:'stock-dhaka',name:'Dhaka storehouse',supplierId:'edit-owner-shop',addressLine1:'Synthetic demo',city:'Dhaka',district:'Dhaka'}})
   const loc=await db.warehouseSkuStocks.create({data:{productId:'edit-cotton',variantId:'edit-blue',skuKey:'variant:edit-blue',inventoryRevision:0,locationScope:JSON.stringify([['stock-dhaka',0]]),aggregateQuantity:2.5,unallocatedQuantity:.5,reconciledById:'edit-owner'}})
   await db.warehouseSkuLocationStocks.create({data:{skuStockId:loc.id,warehouseId:'stock-dhaka',quantity:2}})
 }
 if(register){
   for(let i=0;i<24;i++){const id='archive-'+String(i).padStart(2,'0');await db.products.create({data:{id,supplierId:'edit-owner-shop',categoryId:'edit-category',name:'Batch '+i,slug:id,description:'Synthetic archive',sku:'LOT-'+i,unit:'pcs',moq:2,basePrice:12.5,stockQuantity:6,currency:'BDT',isApproved:false,isActive:true,createdAt:new Date('2020-01-01T00:00:00Z')}})}
 }
 console.log('Seeded real scoped listing versions, two stable option IDs, tier, two ordered specs, neighboring store and existing historical row.')
}finally{await db.$disconnect()}
