// Seed a prior failed filing so bank/MFS settings checks can prove history stays byte-for-byte unchanged.
import {realpathSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const file=process.env.DATABASE_URL?.slice(5),fixture=process.argv[2]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-storefront-terms-[\w-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file||
  !/^\/tmp\/zylod-storefront-browser-[\w-]+\/fixture\.json$/.test(fixture||'')||realpathSync(fixture)!==fixture)throw Error('Disposable fixture required')
const ids=JSON.parse(readFileSync(fixture,'utf8'))
const {db}=await import('../../src/lib/db.ts')
try{
  assert.equal(await db.orders.count(),0)
  const profile=await db.supplierProfiles.findUniqueOrThrow({where:{id:ids.sellers[0].id}})
  assert.equal(profile.companyName,ids.sellers[0].name)
  assert.equal(await db.sellerPayouts.count(),0)
  await db.sellerPayouts.create({data:{supplierId:profile.id,amount:58.25,method:'bank_transfer',status:'failed',destination:'Recorded fixture destination only'}})
  console.log('Seeded one historical failed seller filing; no transfer or wallet debit.')
}finally{await db.$disconnect()}
