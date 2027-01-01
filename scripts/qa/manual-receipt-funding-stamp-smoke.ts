// Synthetic buyer/supplier only. No real transfer, carrier or provider is used.
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
const dir=mkdtempSync('/tmp/zylod-receipt-funding-');process.env.DATABASE_URL='file:'+join(dir,'fixture.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},verify,confirm,wallet]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/app/api/seller/payments/[id]/verify/route'),import('../../src/app/api/orders/[id]/confirm-receipt/route'),import('../../src/app/api/wallet/balance/route')])
const server=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){const r=new NextRequest(req),p=r.nextUrl.pathname
 if(req.method==='GET'&&p==='/api/wallet/balance')return wallet.GET(r)
 if(req.method==='POST'){const id=p.split('/').at(-2)!;if(p.endsWith('/verify'))return verify.POST(r,{params:Promise.resolve({id})});if(p.endsWith('/confirm-receipt'))return confirm.POST(r,{params:Promise.resolve({id})})}
 return new Response(null,{status:404})
}})
try{
 const tokens:Record<string,string>={}
 for(const id of ['buyer','seller']){await db.users.create({data:{id,userType:id==='seller'?'supplier':'buyer',authProvider:'email'}});tokens[id]=await createSession(id)}
 await db.supplierProfiles.create({data:{id:'sp',userId:'seller',companyName:'Synthetic store',nidNumber:'fixture',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}})
 async function place(id:string){await db.orders.create({data:{id,buyerId:'buyer',orderNumber:'ORDER-'+id,totalAmount:10.25,paymentStatus:'unpaid'}});await db.subOrders.create({data:{id:'s-'+id,orderId:id,supplierId:'sp',subtotal:10.25,status:'delivered'}})}
 async function receipt(id:string,ord:string,amount:number,historical=false){await db.payments.create({data:{id,orderId:ord,amount,method:'bank_transfer',transactionId:'fixture-'+id,status:historical?'success':'pending',paidAt:historical?new Date():null,gatewayResponse:historical?JSON.stringify({verification:{action:'verify',actorType:'admin'}}):null}})}
 async function req(path:string,who:string,body?:object){const r=await fetch(new URL(path,server.url),{method:body?'POST':'GET',headers:{Authorization:'Bearer '+tokens[who],'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),j=await r.json();assert.equal(r.status,200,JSON.stringify(j));return j}
 const mark=(id:string)=>req('/api/seller/payments/'+id+'/verify','seller',{action:'verify'}),ack=(id:string)=>req('/api/orders/'+id+'/confirm-receipt','buyer',{subOrderId:'s-'+id})
 await place('fresh');await receipt('a','fresh',6);await receipt('b','fresh',4.25);await mark('a');assert.equal(await db.escrowAccounts.count(),0);await mark('b')
 let h=await db.escrowAccounts.findFirstOrThrow({where:{orderId:'fresh'}});assert.equal(h.fundingCurrency,'BDT')
 assert.equal((await ack('fresh')).data.releasedAmount,10.25);assert.equal((await ack('fresh')).data.releasedAmount,0)
 assert.equal((await req('/api/wallet/balance','seller')).data.releasedEscrow,10.25)
 await place('mixed');await receipt('historical','mixed',7,true);await receipt('new-leg','mixed',3.25);await mark('new-leg')
 h=await db.escrowAccounts.findFirstOrThrow({where:{orderId:'mixed'}});assert.equal(h.fundingCurrency,null)
 const a=await ack('mixed');assert(a.data.confirmed);assert.equal(a.data.settlementCode,'funding_currency_unconfirmed');assert.equal(a.data.releasedAmount,0)
 assert.equal((await db.escrowAccounts.findUniqueOrThrow({where:{id:h.id}})).status,'held')
 assert.equal(await db.walletTransactions.count({where:{type:'payout'}}),1);assert.equal((await db.wallets.findUniqueOrThrow({where:{userId:'seller'}})).balance,10.25)
 // Reading/acknowledging legacy evidence must never backfill a denomination.
 const end=await req('/api/wallet/balance','seller');assert.equal(end.data.heldInEscrow,null);assert.equal(JSON.parse((await db.payments.findUniqueOrThrow({where:{id:'historical'}})).gatewayResponse!).verification.denomination,undefined)
 console.log('PASS: two fresh BDT-reviewed receipts fund and release exactly once; mixed historical + new receipt remains held/unknown after confirmed delivery; no historical relabel, no second credit.')
}finally{server.stop(true);await db.$disconnect()}
