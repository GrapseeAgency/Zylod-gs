// Local disposable-only concurrent transaction regression.
import assert from 'node:assert/strict'
import { randomUUID, createHmac } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { dirname, resolve, isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
const configured=process.env.DATABASE_URL??''
if(!configured.startsWith('file:/')) throw Error('Absolute disposable DATABASE_URL required')
const path=realpathSync(configured.slice(5))
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3196')
if(process.env.ZYLOD_DISPOSABLE_FINANCE_TEST!=='1'||configured!=='file:'+path||!path.startsWith(root+'/')||
 !isAbsolute(process.env.KYC_PRIVATE_DIR??'')||!resolve(process.env.KYC_PRIVATE_DIR).startsWith(dirname(path)+'/')||
 process.env.PAYMENT_WEBHOOK_SECRET!=='local-fixture-webhook-never-production'||base.protocol!=='http:'||
 !['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Local fixture and loopback server only')
const db=new DatabaseSync(path,{readOnly:true});db.exec('PRAGMA busy_timeout = 10000')
const sql=(q,...args)=>db.prepare(q).get(...args)
const prisma=new PrismaClient()
const password=randomUUID()+'-Aa1!'
const errors=[]
const cases=[]
function record(label,res,statuses,condition) {
 const actual=res.map(v=>v.status), pass=actual.slice().sort((a,b)=>a-b).join(',')===statuses.slice().sort((a,b)=>a-b).join(',')||false
 const ok=pass&&condition
 cases.push({label,actual,ok})
 console.log(JSON.stringify({label,actual,expected:statuses,ledgerInvariant:condition,ok,errors:res.filter(x=>x.status>=400).map(v=>String(v.j?.error??'').slice(0,100))}))
 if(!ok)errors.push(label)
}
function expectOne(label,res,condition,allowed=[400,409,422]){
 const actual=res.map(x=>x.status),ok=actual.filter(x=>x===200||x===201).length===1&&actual.filter(x=>allowed.includes(x)).length===1&&condition
 cases.push({label,actual,ok});console.log(JSON.stringify({label,actual,ledgerInvariant:condition,ok,errors:res.filter(x=>x.status>=400).map(v=>String(v.j?.error??'').slice(0,100))}));if(!ok)errors.push(label)
}
async function request(token,path,body,method=body?'POST':'GET',extra={}) {
 const r=await fetch(base.origin+path,{method,headers:{...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{}),...extra},body:body?JSON.stringify(body):undefined})
 return {status:r.status,j:await r.json().catch(()=>null)}
}
async function call(token,path,body,method,expect=[200,201],extra={}){
 const r=await request(token,path,body,method,extra)
 assert(expect.includes(r.status),path+' '+r.status+' '+JSON.stringify(r.j))
 return r.j
}
const key=()=>({'Idempotency-Key':randomUUID()})
const ref=()=> 'QA-'+randomUUID()
async function stock(pid){return prisma.products.findUniqueOrThrow({where:{id:pid},select:{stockQuantity:true}})}
function balance(uid){return sql('select balance from wallets where userId=?',uid)?.balance??0}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
try {
 const adminUser=await prisma.users.create({data:{email:randomUUID()+'@example.invalid',userType:'admin',authProvider:'email',passwordHash:await bcrypt.hash(password,12)}})
 const admin=(await call(null,'/api/auth/login',{email:adminUser.email,password})).token
 const category=(await call(admin,'/api/admin/categories',{name:'Local concurrency '+randomUUID(),slug:'race-'+randomUUID(),isActive:true})).data
 async function register(userType){
  const r=await call(null,'/api/auth/register',{userType,authProvider:'email',email:randomUUID()+'@example.invalid',password,businessName:'Fixture race',fullName:'Fixture'})
  return {id:r.user.id,token:r.token}
 }
 const seller=await register('supplier'),b1=await register('buyer'),b2=await register('buyer')
 seller.profile=(await prisma.supplierProfiles.findUniqueOrThrow({where:{userId:seller.id}})).id
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'synthetic-race.png')
  const u=await fetch(base.origin+'/api/supplier/verification',{method:'POST',headers:{authorization:'Bearer '+seller.token},body:f})
  assert.equal(u.status,201)
  const d=(await u.json()).data
  await call(admin,'/api/supplier/verification/'+d.id,{status:'verified'},'PATCH')
 }
 await call(admin,'/api/admin/suppliers',{supplierId:seller.profile,action:'approve'},'PATCH')
 for(const b of [b1,b2]) b.address=(await call(b.token,'/api/addresses',{label:'Fixture',addressLine1:'QA local only',city:'Dhaka',district:'Dhaka',postalCode:'1000'})).data.id
 async function product(n,variant=false){
  const p=(await call(seller.token,'/api/supplier/products',{name:'Local synthetic race '+randomUUID(),description:'Disposable concurrent purchase fixture',categoryId:category.id,unit:'carton',moq:1,basePrice:10,stockQuantity:n,weightKg:1,images:[],variants:variant?[{variantName:'Pack',variantValue:'A',stockQuantity:n,priceOverride:10}]:[],priceTiers:[]})).data
  await call(admin,'/api/admin/products',{productId:p.id,action:'approve'},'PATCH')
  return {id:p.id,variantId:p.variants?.[0]?.id??(await prisma.productVariants.findFirst({where:{productId:p.id},select:{id:true}}))?.id}
 }
 const direct=(b,p,quantity,headers=key(),paymentMethod='bank_transfer')=>request(b.token,'/api/orders/create-direct',{productId:p.id,...(p.variantId?{variantId:p.variantId}:{}),quantity,paymentMethod,shippingAddressId:b.address,acceptSeparateShipping:true},'POST',headers)
 const checkout=(b,p,quantity,headers=key())=>request(b.token,'/api/orders',{items:[{productId:p.id,...(p.variantId?{variantId:p.variantId}:{}),quantity}],paymentMethod:'bank_transfer',shippingAddressId:b.address,acceptSeparateShipping:true},'POST',headers)
 const orderRows=pid=>sql('SELECT count(*) n FROM orderItems WHERE productId=?',pid).n
 // Warm both entry points before simultaneous contested inventory.
 const warm1=await product(2),warm2=await product(2)
 assert([200,201].includes((await direct(b1,warm1,1)).status))
 assert([200,201].includes((await checkout(b2,warm2,1)).status))
 const scarce=await product(1,true)
 const lastResults=await Promise.all([direct(b1,scarce,1),checkout(b2,scarce,1)])
 const variant=await prisma.productVariants.findUnique({where:{id:scarce.variantId}})
 expectOne('last variant cross-entry purchase',lastResults,(await stock(scarce.id)).stockQuantity===0&&variant?.stockQuantity===0&&orderRows(scarce.id)===1)
 const d=await product(10)
 const k=key()
 const sameDirect=await Promise.all([direct(b1,d,2,k),direct(b1,d,2,k)])
 const directId=sameDirect.find(x=>x.status===201||x.status===200)?.j?.data?.orderId
 record('simultaneous identical direct retries',sameDirect,[200,201],orderRows(d.id)===1&&(await stock(d.id)).stockQuantity===8&&sameDirect.every(r=>r.j?.data?.orderId===directId))
 // Reproduce a pre-existing writer on the same SQLite database. Holding a
 // RESERVED lock without modifying rows creates genuine local lock pressure
 // longer than the old checkout transaction's five-second deadline.
 const contested=await product(10)
 const lockKey=key()
 const lock=new DatabaseSync(path);lock.exec('PRAGMA busy_timeout=10000')
 lock.exec('BEGIN IMMEDIATE')
 const concurrent=Promise.all([direct(b1,contested,2,lockKey),direct(b1,contested,2,lockKey)])
 try { await new Promise(resolve=>setTimeout(resolve,6500)) } finally { lock.exec('ROLLBACK');lock.close() }
 const locked=await concurrent
 const lockedId=locked.find(x=>x.status===201||x.status===200)?.j?.data?.orderId
 record('identical Buy Now while another SQLite writer holds lock',locked,[200,201],orderRows(contested.id)===1&&(await stock(contested.id)).stockQuantity===8&&locked.every(r=>r.j?.data?.orderId===lockedId))
 const n=await product(10)
 const nk=key()
 const sameNormal=await Promise.all([checkout(b1,n,2,nk),checkout(b1,n,2,nk)])
 const normalId=sameNormal.find(x=>x.status===201||x.status===200)?.j?.data?.orderId
 record('simultaneous identical checkout retries',sameNormal,[200,201],orderRows(n.id)===1&&(await stock(n.id)).stockQuantity===8&&sameNormal.every(r=>r.j?.data?.orderId===normalId))
 // Independent real transfer fixture order.
 const paymentProduct=await product(20)
 const paidOrder=(await call(b1.token,'/api/orders/create-direct',{productId:paymentProduct.id,quantity:5,paymentMethod:'bank_transfer',shippingAddressId:b1.address,acceptSeparateShipping:true},'POST',[201],key())).data.orderId
 const payRef=ref(), submit={method:'bank_transfer',transactionId:payRef,amount:50}
 const submitRace=await Promise.all([request(b1.token,'/api/orders/'+paidOrder+'/payment-submit',submit),request(b1.token,'/api/orders/'+paidOrder+'/payment-submit',submit)])
 expectOne('concurrent duplicate payment submission',submitRace,sql('select count(*) n from payments where transactionId=?',payRef).n===1)
 const paymentId=sql('select id from payments where transactionId=?',payRef).id
 const verifyRace=await Promise.all([request(admin,'/api/admin/payments/'+paymentId+'/verify',{action:'verify'}),request(admin,'/api/admin/payments/'+paymentId+'/verify',{action:'verify'})])
 expectOne('concurrent duplicate payment verification',verifyRace,sql("select sum(amount) n from payments where orderId=? and status='success'",paidOrder).n===50&&sql("select sum(amount) n from escrowAccounts where orderId=? and status='held'",paidOrder).n===50)
 for(const status of ['confirmed','packed','shipped','delivered'])await call(seller.token,'/api/supplier/orders/'+paidOrder,{status,...(status==='shipped'?{trackingNumber:ref()}: {})},'PATCH')
 const sub=await prisma.subOrders.findFirstOrThrow({where:{orderId:paidOrder}})
 const beforeSeller=balance(seller.id)
 const confirmRace=await Promise.all([request(b1.token,'/api/orders/'+paidOrder+'/confirm-receipt',{subOrderId:sub.id}),request(b1.token,'/api/orders/'+paidOrder+'/confirm-receipt',{subOrderId:sub.id})])
 record('concurrent buyer acceptance',confirmRace,[200,200],balance(seller.id)-beforeSeller===50)
 const item=await prisma.orderItems.findFirstOrThrow({where:{subOrderId:sub.id}})
 const claim={items:[{itemId:item.id,quantity:2,reason:'Local concurrency sample'}],shippingMethod:'dropoff'}
 const returns=await Promise.all([request(b1.token,'/api/orders/'+paidOrder+'/return',claim),request(b1.token,'/api/orders/'+paidOrder+'/return',claim)])
 expectOne('concurrent duplicate return request',returns,sql("select count(*) n from returnRequests where orderId=?",paidOrder).n===1)
 const rid=sql("select id from returnRequests where orderId=?",paidOrder).id
 const review=await Promise.all([request(admin,'/api/admin/returns/'+rid,{action:'approve',note:'Fixture return'},'PATCH'),request(admin,'/api/admin/returns/'+rid,{action:'approve',note:'Fixture return'},'PATCH')])
 expectOne('concurrent return review is atomic',review,sql("select count(*) n from auditLogs where entityType='returnRequests' and entityId=? and action='return_reviewed'",rid).n===1)
 const payoutEvidence = (amount) => ({amount,settledAt:new Date().toISOString(),statementLocator:'SYNTHETIC-FIXTURE-'+randomUUID(),beneficiaryConfirmed:true,completedExternally:true})
 const refundProof=(amount,reference)=>({amount,method:'bank_transfer',reference,transferEvidence:payoutEvidence(amount),allocations:[{supplierId:seller.profile,source:'supplier_external',amount}],fundingSourceConfirmed:true})
 const rref=ref(),refund=refundProof(5,rref)
 const refunds=await Promise.all([request(admin,'/api/admin/returns/'+rid+'/refund',refund),request(admin,'/api/admin/returns/'+rid+'/refund',refund)])
 expectOne('concurrent duplicate refund reference',refunds,sql("select sum(amount) n from refunds where returnRequestId=?",rid).n===5)
 const remainderRace=await Promise.all([request(admin,'/api/admin/returns/'+rid+'/refund',refundProof(10,ref())),request(admin,'/api/admin/returns/'+rid+'/refund',refundProof(10,ref()))])
 expectOne('concurrent distinct refunds against remainder',remainderRace,sql("select sum(amount) n from refunds where returnRequestId=?",rid).n===15&&sql("select status from returnRequests where id=?",rid).status==='approved')
 await call(admin,'/api/admin/returns/'+rid+'/refund',refundProof(5,ref()))
 assert.equal(sql("select status from returnRequests where id=?",rid).status,'refunded')
 assert.equal(sql("select sum(amount) n from refundFundingAllocations where returnRequestId=? and source='supplier_external'",rid).n,20)
 assert.equal(balance(seller.id)-beforeSeller,50,'Direct supplier external refund must not debit marketplace wallet again')
 assert.equal(sql("select count(*) n from outboundTransferRecords where rail='return_refund'").n,3)
 // Signed loopback-only gateway replay.
 const gp=await product(4);const gid=(await call(b2.token,'/api/orders/create-direct',{productId:gp.id,quantity:2,paymentMethod:'bank_transfer',shippingAddressId:b2.address,acceptSeparateShipping:true},'POST',[201],key())).data.orderId
 const gr=ref(),gbody=JSON.stringify({orderId:gid,transactionId:gr,amount:20,status:'success',method:'bank_transfer',gateway:'synthetic-local'})
 const sig='sha256='+createHmac('sha256',process.env.PAYMENT_WEBHOOK_SECRET).update(gbody).digest('hex')
 const gateway=async()=>{const r=await fetch(base.origin+'/api/payments/webhook',{method:'POST',headers:{'content-type':'application/json','x-zylod-signature':sig},body:gbody});return {status:r.status,j:await r.json()}}
 const gateways=await Promise.all([gateway(),gateway()])
 record('concurrent signed gateway replay',gateways,[200,200],sql("select count(*) n from payments where transactionId=? and status='success'",gr).n===1&&sql("select sum(amount) n from escrowAccounts where orderId=? and status='held'",gid).n===20)
 // Withdrawal requests and decisions: funds seeded explicitly as synthetic fixture balance.
 await prisma.wallets.create({data:{userId:b2.id,balance:100,currency:'BDT',transactions:{create:{type:'deposit',amount:100,balanceAfter:100,description:'Synthetic local concurrency funds'}}}})
 const withdrawal={amount:75,method:'bank',accountNumber:'LOCAL000000',holderName:'Synthetic fixture',bankName:'Fixture'}
 const withdrawals=await Promise.all([request(b2.token,'/api/buyer/withdrawals',withdrawal),request(b2.token,'/api/buyer/withdrawals',withdrawal)])
 expectOne('concurrent withdrawal requests exceed spendable amount',withdrawals,balance(b2.id)===100&&sql("select sum(amount) n from buyerPayouts where userId=? and status='pending'",b2.id).n===75)
 const wid=sql("select id from buyerPayouts where userId=? and status='pending'",b2.id).id
const wr=ref(),payouts=await Promise.all([request(admin,'/api/admin/buyer-payouts/'+wid,{action:'complete',reference:wr,transferEvidence:payoutEvidence(75)},'PATCH'),request(admin,'/api/admin/buyer-payouts/'+wid,{action:'complete',reference:wr,transferEvidence:payoutEvidence(75)},'PATCH')])
 expectOne('concurrent duplicate payout decision',payouts,balance(b2.id)===25&&sql("select count(*) n from buyerPayouts where id=? and status='completed'",wid).n===1&&sql("select count(*) n from outboundTransferRecords where rail='buyer_payout' and ledgerEntryId=?",wid).n===1)
 console.log(JSON.stringify({cases:cases.length,passed:cases.filter(x=>x.ok).length,failed:errors}))
 if(errors.length)process.exitCode=1
}finally{db.close();await prisma.$disconnect()}
