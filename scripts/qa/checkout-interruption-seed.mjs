import {mkdtempSync,writeFileSync,realpathSync} from 'node:fs'
import {db} from '../../src/lib/db.ts'
import {createSession} from '../../src/lib/auth.ts'
const file=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-checkout-receipt-browser[\w-]*\.sqlite$/.test(file||'')||realpathSync(file)!==file)throw Error('Fresh disposable checkout-browser database required')
try{
 if(await db.users.count())throw Error('New empty fixture only')
 const owner=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
 const seller=await db.supplierProfiles.create({data:{userId:owner.id,companyName:'Receipt fixture mill',verificationStatus:'approved',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 const cat=await db.categories.create({data:{name:'Receipt test cloth',slug:'receipt-cloth'}})
 const cases=[]
 for(const width of [320,360,768,1440])for(const direct of [true,false]){
  const committed=(width===320||width===768)===direct,bn=width===320||width===1440,id=width+'-'+(direct?'direct':'cart')
  const buyer=await db.users.create({data:{userType:'buyer',authProvider:'email',email:'fixture-'+id+'@example.invalid',isEmailVerified:true}})
  const product=await db.products.create({data:{supplierId:seller.id,categoryId:cat.id,name:'Fixture cloth '+id,slug:'cloth-'+id,description:'Checkout interruption regression only',unit:'kg',stockQuantity:20,moq:0.25,basePrice:15.25,isActive:true,isApproved:true}})
  const address=await db.addresses.create({data:{userId:buyer.id,label:'Fixture mill',addressLine1:'Fixture receiving gate '+id,city:'Dhaka',district:'Dhaka',country:'Bangladesh',postalCode:'1200',isDefault:true}})
  const cart=await db.carts.create({data:{buyerId:buyer.id}})
  const row=await db.cartItems.create({data:{cartId:cart.id,productId:product.id,supplierId:seller.id,quantity:1.25}})
  cases.push({width,direct,bn,committed,id:buyer.id,productId:product.id,addressId:address.id,cartItemId:row.id,token:await createSession(buyer.id)})
 }
 const dir=mkdtempSync('/tmp/zylod-receipt-browser-'),p=dir+'/fixture.json';writeFileSync(p,JSON.stringify(cases),{mode:0o600});console.log(p)
}finally{await db.$disconnect()}
