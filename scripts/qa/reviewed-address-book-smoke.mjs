import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'
import { sep } from 'node:path'
import { PrismaClient } from '@prisma/client'

const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'), file=(process.env.DATABASE_URL??'').slice(5)
const root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||base.protocol!=='http:'||!['localhost','127.0.0.1'].includes(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw Error('Fresh disposable loopback catalog required')
const db=new PrismaClient()
async function request(token,path,body,origin=base.origin,extra={}){
 const resp=await fetch(origin+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})})
 return {status:resp.status,...await resp.json()}
}
async function createAccount(role){
 const r=await request(null,'/api/auth/register',{email:randomUUID()+'@example.invalid',password:'Fixture!'+randomUUID(),userType:role,authProvider:'email',fullName:'Local cotton buyer',businessName:'Local supplier'})
 assert.equal(r.status,201);return r
}


try {
 assert.equal(await db.addresses.count(),0)
 const buyer=await createAccount('buyer'),other=await createAccount('buyer')
 const list=actor=>request(actor.token,'/api/addresses'), empty=await list(buyer),emptyOther=await list(other)
 assert.equal(empty.data.length,0);assert.notEqual(empty.bookRevision,emptyOther.bookRevision)
 const replica=new URL(process.env.QA_OTHER_BASE??base.origin)
 if(replica.protocol!=='http:'||!['localhost','127.0.0.1'].includes(replica.hostname)||replica.pathname!=='/'||replica.search||replica.hash||replica.username||replica.password)throw Error('Loopback peer required')
 const file=(intent,key,readOnly=false,actor=buyer,origin=base.origin)=>request(actor.token,'/api/addresses/filings',{...intent,...(readOnly?{recoverOnly:true}:{})},origin,{'Idempotency-Key':key})
 const southText='Synthetic southern receiving bay',northText='Synthetic new receiving entrance'
 const original={action:'create',address:{label:'মাল গ্রহণ',addressLine1:southText,city:'Synthetic city',district:'Synthetic district',upazila:'Synthetic upazila',postalCode:'1200',country:'Bangladesh',contactName:'Local Receiving Clerk',companyName:'Fixture textile company',lat:0,lng:90}}
 const firstKey=randomUUID()
 assert.equal((await file(original,firstKey,true)).code,'filing_not_found');assert.equal((await list(buyer)).data.length,0)
 const pair=await Promise.all([file(original,firstKey),file(original,firstKey,false,buyer,replica.origin)])
 assert.deepEqual(pair.map(r=>r.status).sort(),[200,201],JSON.stringify(pair))
 const saved=pair.find(r=>!r.replayed).data;assert.deepEqual(saved,pair.find(r=>r.replayed).data)
 assert(saved.isDefault&&!saved.deleted&&saved.action==='create'&&saved.defaultAddressId===saved.addressId);assert(!JSON.stringify(saved).includes(southText))
 const originalBook=await list(buyer),a=originalBook.data[0];assert.deepEqual([a.id,a.revision,a.lat,a.lng,a.upazila],[saved.addressId,saved.revision,0,90,'Synthetic upazila'])
 const readOne=await request(buyer.token,'/api/addresses/'+a.id);assert.equal(readOne.data.revision,a.revision)
 assert.equal((await file(original,firstKey,true,other)).code,'filing_not_found')
 assert.equal((await file({...original,address:{...original.address,city:'Other place'}},firstKey,true)).code,'filing_changed')
 const labels=['A dock','B dock']
 const extras=[]
 for(const label of labels){const add=await file({action:'create',address:{...original.address,label,upazila:null,lat:null,lng:null}},randomUUID());assert.equal(add.status,201);extras.push(add.data.addressId)}
 let now=await list(buyer);const selected=now.data.find(r=>r.id===extras[0])
 const staleBook=await file({action:'default',addressId:selected.id,expectedRevision:selected.revision,expectedBookRevision:originalBook.bookRevision},randomUUID());assert.equal(staleBook.code,'address_book_changed')
 const [p,q]=extras.map(id=>now.data.find(r=>r.id===id))
 const make=(row)=>({action:'default',addressId:row.id,expectedRevision:row.revision,expectedBookRevision:now.bookRevision})
 const race=await Promise.all([file(make(p),randomUUID()),file(make(q),randomUUID(),false,buyer,replica.origin)])
 assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);assert.equal(race.find(r=>r.status===409).code,'address_book_changed')
 now=await list(buyer);assert.equal(now.data.filter(r=>r.isDefault).length,1);assert.equal((await db.buyerProfiles.findUniqueOrThrow({where:{userId:buyer.user.id}})).defaultAddressId,now.data[0].id)
 const current=now.data.find(r=>r.id===a.id);assert.notEqual(current.revision,a.revision)
 const editKey=randomUUID(),edit={action:'edit',addressId:a.id,expectedRevision:current.revision,address:{addressLine1:northText}}
 assert.equal((await file({...edit,expectedRevision:a.revision},randomUUID())).code,'address_changed')
 const changed=await file(edit,editKey);assert.equal(changed.status,200);assert.equal(changed.replayed,false)
 let updated=(await request(buyer.token,'/api/addresses/'+a.id)).data
 assert.equal(updated.addressLine1,northText);assert.equal(updated.companyName,original.address.companyName);assert.equal(updated.contactName,original.address.contactName)
 assert.equal(updated.upazila,original.address.upazila);assert.equal(updated.lat,null);assert.equal(updated.lng,null)
 const raw=await fetch(base.origin+'/api/profile/addresses/'+a.id,{method:'PUT',headers:{Authorization:'Bearer '+buyer.token,'Content-Type':'application/json'},body:JSON.stringify({addressLine2:'Synthetic gate two'})});assert.equal(raw.status,200)
 const afterLegacy=(await request(buyer.token,'/api/addresses/'+a.id)).data;assert.notEqual(updated.revision,afterLegacy.revision);assert.equal(afterLegacy.contactName,updated.contactName)
 assert.equal((await file({...edit,expectedRevision:updated.revision},randomUUID())).code,'address_changed')
 assert.deepEqual((await file(edit,editKey,true)).data,changed.data)
 now=await list(buyer);const priorDefault=now.data.find(r=>r.isDefault),delKey=randomUUID(),del={action:'delete',addressId:priorDefault.id,expectedRevision:priorDefault.revision,expectedBookRevision:now.bookRevision}
 const removed=await file(del,delKey);assert.equal(removed.status,200);assert(removed.data.deleted);assert.notEqual(removed.data.defaultAddressId,priorDefault.id)
 assert.deepEqual((await file(del,delKey,true)).data,removed.data)
 now=await list(buyer);assert.equal(now.data.filter(r=>r.isDefault).length,1);assert.equal(now.data[0].id,removed.data.defaultAddressId)
 assert.equal(now.data.length,2);assert.deepEqual((await file(original,firstKey,true)).data,saved)
 const all=await db.auditLogs.findMany({where:{actorId:buyer.user.id,action:'address_book_filed'}})
 assert.equal(all.length,6)
 assert(!all.some(log=>[southText,northText,'Synthetic upazila','Local Receiving Clerk',firstKey,editKey].some(v=>log.metadata.includes(v))))
 console.log('PASS two independent writers: one new address/receipt, reviewed default race only one winner + one default, stale record/book rejected, old API edit advances version, optional upazila & company/contact preserved, changed street clears old map pin, exact edit/delete recovery (no duplicate address or private text in audit).')
}finally{await db.$disconnect()}
