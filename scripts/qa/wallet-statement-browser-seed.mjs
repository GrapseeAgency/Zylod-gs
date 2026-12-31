import {mkdtempSync,writeFileSync,realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5);if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-account-wallet-statement-ui[\w-]*\.sqlite$/.test(file||'')||realpathSync(file)!==file)throw Error('Fresh local wallet fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{if(await db.users.count())throw Error('New synthetic fixture only')
 const fields=Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'synthetic']))
 const s=await db.users.create({data:{userType:'supplier',authProvider:'email'}}),seller=await db.supplierProfiles.create({data:{userId:s.id,companyName:'Synthetic mill',verificationStatus:'approved',...fields}})
 const cat=await db.categories.create({data:{name:'Synthetic',slug:'statement-browser-category'}}),p=await db.products.create({data:{supplierId:seller.id,categoryId:cat.id,name:'Synthetic cotton',slug:'statement-browser-item',description:'Isolated checkout fixture',unit:'pcs',stockQuantity:88,moq:1,basePrice:25.01,isActive:true,isApproved:true}}),result=[]
 for(const [width,state] of [[320,'not_opened'],[360,'recorded'],[768,'incompatible'],[1440,'unavailable']]){
  const id='statement-browser-'+width,b=await db.users.create({data:{id,userType:'buyer',authProvider:'email'}}),dual=await db.supplierProfiles.create({data:{userId:id,companyName:'Synthetic dual profile',...fields}});const w=state==='not_opened'?null:await db.wallets.create({data:{userId:id,currency:state==='incompatible'?'USD':'BDT',balance:130.02}})
  if(w){for(const [type,amount,postingCurrency] of [['deposit',11.25,'BDT'],['deposit',5,null],['payment',-1.21,'BDT']])await db.walletTransactions.create({data:{walletId:w.id,type,amount,balanceAfter:130.02,postingCurrency}})}
  await db.buyerPayouts.create({data:{userId:id,amount:state==='unavailable'?1.009:65.01,method:'bank_transfer'}});await db.sellerPayouts.create({data:{supplierId:dual.id,amount:55.01,method:'bank_transfer'}})
  await db.walletTopups.create({data:{userId:id,provider:'bank_transfer',reference:'private-synthetic-'+width,amount:12.34,currency:'BDT',status:'pending'}})
  const order=await db.orders.create({data:{buyerId:id,orderNumber:'SYNTHETIC-STATEMENT-'+width,totalAmount:1}});await db.escrowAccounts.createMany({data:[{orderId:order.id,supplierId:seller.id,buyerId:id,amount:8.05,fundingCurrency:'BDT',status:'held'},{orderId:order.id,supplierId:seller.id,buyerId:id,amount:11,status:'held'}]})
  const address=await db.addresses.create({data:{userId:id,label:'Fixture gate',addressLine1:'Synthetic destination',city:'Dhaka',district:'Dhaka',country:'Bangladesh',postalCode:'1200',isDefault:true}}),cart=await db.carts.create({data:{buyerId:id}}),row=await db.cartItems.create({data:{cartId:cart.id,productId:p.id,supplierId:seller.id,quantity:1}})
  result.push({id,token:await createSession(id),width,state,productId:p.id,cartItemId:row.id,addressId:address.id})
 }
 const target=mkdtempSync('/tmp/zylod-wallet-statement-browser-')+'/fixtures.json';writeFileSync(target,JSON.stringify(result),{mode:0o600});console.log(target)
}finally{await db.$disconnect()}
