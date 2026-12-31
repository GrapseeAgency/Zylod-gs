// Private disposable emulator database only. Test read-only freight with a measured
// line and a second supplier without a recorded weight; the third line is not selected.
import { PrismaClient } from '@prisma/client'
import {matchesShippingSeedInput} from './native-discovery-fixture-identity.mjs'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||process.env.DATABASE_URL!=='file:../db/native-discovery.db')throw Error('Disposable native DB required')
const db=new PrismaClient()
try{
 const [users,bundle,orders]=await Promise.all([
  db.users.findMany({take:3,select:{id:true,userType:true,email:true}}),
  db.products.findUnique({where:{id:'qa-discovery-bundle'},select:{id:true,supplierId:true,categoryId:true}}),
  db.orders.count(),
 ])
 if(!matchesShippingSeedInput(users,bundle,orders))throw Error('Dedicated newly seeded catalog required')
 const supplier=await db.supplierProfiles.create({data:{id:'ship-other',companyName:'Other synthetic supplier',nidNumber:'',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:'',verificationStatus:'approved',user:{create:{id:'ship-other-user',userType:'supplier',authProvider:'email',email:'ship-other@example.invalid'}}}})
 const base={categoryId:'qa-discovery-category',currency:'BDT',isApproved:true,isActive:true,stockQuantity:25,description:'Disposable shipment worksheet',basePrice:10.02}
 for(const p of [{id:'ship-measured',supplierId:'qa-discovery-supplier',unit:'kg',weightKg:.141,moq:.25},{id:'ship-unmeasured',supplierId:supplier.id,unit:'pcs',moq:1}])await db.products.create({data:{...base,...p,name:p.id,slug:p.id}})
 await db.shippingZones.create({data:{id:'ship-dhaka',name:'Synthetic city',districts:JSON.stringify(['Dhaka'])}})
 await db.shippingMethods.create({data:{id:'ship-method',name:'Fixture narrow rate',estimatedDays:'2'}})
 await db.shippingRates.create({data:{id:'ship-precise',zoneId:'ship-dhaka',methodId:'ship-method',weightMin:.036,weightMax:.037,price:21.25}})
}finally{await db.$disconnect()}
