// GitHub API34 fixture only. Never create public marketplace locations on a deployed database.
if(process.env.GITHUB_ACTIONS!=='true'||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||process.env.DATABASE_URL!=='file:../db/native-public-logistics.db')throw Error('Isolated native QA fixture required')
const {PrismaClient}=await import('@prisma/client'),db=new PrismaClient()
try{
 if(await db.users.count()||await db.legalDocuments.count())throw Error('Empty public fixture required')
 const seller=await db.users.create({data:{id:'qa-facility-user',userType:'supplier',authProvider:'email',accountStatus:'active'}})
 const s=await db.supplierProfiles.create({data:{id:'qa-facility-supplier',userId:seller.id,companyName:'পরীক্ষার সরবরাহকারী',nidNumber:'fixture',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'fixture',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture',verificationStatus:'approved'}})
 for(const [id,district,active] of [['qa-public-dhaka','ঢাকা',true],['qa-public-gazipur','গাজীপুর',true],['qa-disabled-facility','ঢাকা',false]])
  await db.warehouseLocations.create({data:{id,supplierId:s.id,name:id==='qa-public-gazipur'?'গাজীপুর পরীক্ষার গুদাম':'ঢাকার পরীক্ষার গুদাম',city:district,district,addressLine1:'প্রকাশিত পরীক্ষার ঠিকানা',isActive:active}})
 await db.legalDocuments.create({data:{docType:'shipping_policy',titleEn:'Fixture shipping',titleBn:'পরীক্ষামূলক ডেলিভারি নীতি',contentEn:'Published fixture only.',contentBn:'শুধু প্রকাশিত পরীক্ষার শর্ত প্রযোজ্য।',version:'QA-2'}})
 await db.faqItems.createMany({data:[{id:'qa-public-faq',category:'shipping_policy',questionEn:'Fixture question?',answerEn:'Published fixture answer.',questionBn:'উদ্ধৃত খরচ কোথায়?',answerBn:'প্রকাশিত পরীক্ষার উত্তর।'},{id:'qa-other-faq',category:'return_policy',questionEn:'Not shipping?',answerEn:'Wrong category.'}]})
 console.log('Seeded two public addresses, one hidden address, one published policy and its scoped FAQ.')
}finally{await db.$disconnect()}
