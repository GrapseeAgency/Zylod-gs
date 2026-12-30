// Only a fresh isolated CI database, never live catalog mutations.
import { PrismaClient } from '@prisma/client'
if (process.env.ZYLOD_QA_DISPOSABLE_DB !== '1' ||
    process.env.DATABASE_URL !== 'file:../db/native-discovery.db') {
  throw Error('Dedicated native discovery disposable DB required')
}
const db = new PrismaClient()
try {
  if (await db.products.count() || await db.users.count()) throw Error('Expected a fresh isolated database')
  const category = await db.categories.create({data:{id:'qa-discovery-category',name:'Packaging fixture',slug:'qa-discovery-packaging'}})
  const supplier = await db.supplierProfiles.create({data:{
    id:'qa-discovery-supplier', companyName:'QA Discovery Supplier',
    nidNumber:'',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'',tradeLicenseImageUrl:'',tinNumber:'',
    bankAccountName:'',bankAccountNumber:'',bankName:'',branch:'',verificationStatus:'approved',
    user:{create:{id:'qa-discovery-user',userType:'supplier',authProvider:'email',email:'qa-discovery@example.invalid'}},
  }})
  const base={supplierId:supplier.id,categoryId:category.id,description:'Disposable native catalog fixture',currency:'BDT',isActive:true,isApproved:true,stockQuantity:12}
  await db.products.create({data:{
    ...base,id:'qa-discovery-bundle',name:'QA Discovery Bundle',slug:'qa-discovery-bundle',
    brand:'QA Discovery Brand',unit:'pcs',bundleSize:12,moq:2,basePrice:90,soldCount:700,isClearance:true,
    createdAt:new Date('2026-01-30T12:00:00Z'),priceTiers:{create:{minQty:2,maxQty:5,pricePerUnit:74.50}},
  }})
  await db.products.create({data:{
    ...base,id:'qa-discovery-seasonal',name:'QA Discovery Seasonal',slug:'qa-discovery-seasonal',
    brand:'QA Discovery Brand',unit:'kg',moq:1.25,basePrice:8.5,soldCount:100,isSeasonal:true,
    createdAt:new Date('2026-02-01T12:00:00Z'),
  }})
  await db.products.create({data:{
    ...base,id:'qa-discovery-sku-options',name:'QA Exact Option Listing',slug:'qa-discovery-sku-options',
    unit:'pcs',bundleSize:6,moq:2,basePrice:100,stockQuantity:9,soldCount:1,
    createdAt:new Date('2026-01-15T12:00:00Z'),
    variants:{create:[
      {id:'qa-discovery-option-a',variantName:'Grade',variantValue:'QA A',sku:'QA-NATIVE-EXACT-A',stockQuantity:4,priceOverride:80},
      {id:'qa-discovery-option-b',variantName:'Grade',variantValue:'QA B',sku:'QA-NATIVE-EXACT-B',stockQuantity:5,priceOverride:45},
    ]},
  }})
  for (let i=0;i<22;i++) {
    await db.products.create({data:{
      ...base,id:'qa-discovery-new-'+i,name:'QA Discovery Item '+i,slug:'qa-discovery-new-'+i,
      unit:'pcs',moq:1,basePrice:12+i,soldCount:i,
      createdAt:new Date(Date.UTC(2026,2,1+i)),
    }})
  }
  await db.products.create({data:{...base,id:'qa-discovery-unapproved',name:'QA Discovery Unapproved',slug:'qa-discovery-unapproved',
    unit:'pcs',moq:1,basePrice:1,stockQuantity:100,isApproved:false,isClearance:true,isSeasonal:true,soldCount:1000}})
  // Extra product-scoped read-only design fixtures (same original catalog rows).
  const buyer=await db.users.create({data:{id:'qa-discovery-asker',userType:'buyer',authProvider:'email',email:'qa-discovery-buyer@example.invalid'}})
  await db.productQas.create({data:{id:'qa-discovery-question',productId:'qa-discovery-bundle',userId:buyer.id,
    question:'QA exact bundle question',answer:'QA recorded bundle answer',answeredBy:'qa-discovery-user',answeredAt:new Date('2026-02-01T12:00:00Z')}})
  await db.productSpecifications.create({data:{id:'qa-discovery-spec',productId:'qa-discovery-bundle',specName:'Material',specValue:'QA recorded cotton'}})
  await db.productCertifications.create({data:{id:'qa-discovery-cert',productId:'qa-discovery-bundle',certName:'QA recorded certificate',issuedBy:'Synthetic issuer',
    issuedAt:new Date('2020-01-01T00:00:00Z'),expiresAt:new Date('2021-01-01T00:00:00Z')}})
  await db.productVariants.create({data:{id:'qa-discovery-size-m',productId:'qa-discovery-new-5',variantName:'Size',variantValue:'QA M',sku:'QA-SIZE-M',stockQuantity:4}})
  console.log('Prepared isolated native discovery catalog: one flagged bundle and one seasonal item, 22 ordinary new listings, and one unpublished product.')
} finally { await db.$disconnect() }
