// Read-only preflight of a deliberately isolated staging/restore copy.
// Does not migrate, write stock, contact providers or deploy anything.
import assert from 'node:assert/strict'
import {restoredWithdrawalCoverage,requiresWithdrawalReview} from './restored-withdrawal-coverage.mjs'
import { realpathSync, statSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { Prisma } from '@prisma/client'
import { ident, assertSqliteIntegrity, recordMedia, checkPrivateMediaReferences } from './sqlite-restore-record.mjs'
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
const file=process.argv[2]?realpathSync(process.argv[2]):''
const media=process.argv[3]?realpathSync(process.argv[3]):''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+'/')||!media.startsWith(root+'/')) throw Error('Use an explicitly disposable DB and its associated private media copy')
const db=new DatabaseSync(file,{readOnly:true})
try {
 assertSqliteIntegrity(db)
 const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name))
 const missing=[],constraints=[]
 const models=Prisma.dmmf.datamodel.models
 const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])
 for(const model of models){
  const name=model.dbName??model.name
  if(!tables.has(name)){missing.push(name);continue}
  const fields=model.fields.filter(f=>f.kind!=='object')
  const byName=new Map(fields.map(f=>[f.name,f.dbName??f.name]))
  const columns=db.prepare('PRAGMA table_info('+ident(name)+')').all()
  const actual=new Set(columns.map(c=>c.name))
  for(const f of fields)if(!actual.has(f.dbName??f.name))missing.push(name+'.'+(f.dbName??f.name))
  const expectedPk=(model.primaryKey?.fields??fields.filter(f=>f.isId).map(f=>f.name)).map(f=>byName.get(f)??f)
  const actualPk=columns.filter(c=>c.pk).sort((a,b)=>a.pk-b.pk).map(c=>c.name)
  if(!same(expectedPk,actualPk))constraints.push(name+' primary key')
  const unique=db.prepare('PRAGMA index_list('+ident(name)+')').all().filter(i=>i.unique&&!i.partial)
    .map(i=>db.prepare('PRAGMA index_info('+ident(i.name)+')').all().sort((a,b)=>a.seqno-b.seqno).map(x=>x.name))
  const groups=[...fields.filter(f=>f.isUnique).map(f=>[f.dbName??f.name]),...model.uniqueFields.map(group=>group.map(f=>byName.get(f)??f))]
  for(const g of groups)if(!unique.some(i=>same(i,g))&&!same(expectedPk,g))constraints.push(name+' unique ('+g.join(',')+')')
 }
 console.log(JSON.stringify({schemaModels:models.length,missingColumnsOrTables:missing,missingPrimaryOrUniqueConstraints:constraints}))
 assert.equal(missing.length,0,'Apply and rehearse the reviewed candidate migration on a copy before launch')
 assert.equal(constraints.length,0,'Do not bypass missing uniqueness/primary-key constraints')
 const n=q=>db.prepare(q).get().n
 const badProduct=n('SELECT count(*) AS n FROM products WHERE stockQuantity < 0 OR abs(stockQuantity*100-round(stockQuantity*100)) > 0.00001')
 const badVariant=n('SELECT count(*) AS n FROM productVariants WHERE stockQuantity < 0 OR abs(stockQuantity*100-round(stockQuantity*100)) > 0.00001')
 const aggregateMismatch=n('SELECT count(*) AS n FROM products p JOIN (SELECT productId,sum(stockQuantity) AS total FROM productVariants GROUP BY productId) v ON p.id=v.productId WHERE abs(p.stockQuantity-v.total)>0.000001')
 const locations=db.prepare('SELECT id,supplierId,isActive,locationRevision FROM warehouseLocations').all()
 const byLocation=new Map(locations.map(l=>[l.id,l]))
 const scopeFor=new Map()
 for(const l of locations)if(l.isActive){if(!scopeFor.has(l.supplierId))scopeFor.set(l.supplierId,[]);scopeFor.get(l.supplierId).push([l.id,l.locationRevision])}
 const scopes=new Map([...scopeFor.entries()].map(([id,loc])=>[id,JSON.stringify(loc.sort((a,b)=>String(a[0]).localeCompare(String(b[0]))))]))
 const allocations=db.prepare('SELECT skuStockId,warehouseId,quantity FROM warehouseSkuLocationStocks').all()
 const allocated=new Map()
 for(const a of allocations){if(!allocated.has(a.skuStockId))allocated.set(a.skuStockId,[]);allocated.get(a.skuStockId).push(a)}
 const reconciliations=db.prepare(`SELECT s.*,p.supplierId,p.inventoryRevision AS currentRevision,p.stockQuantity AS productStock,v.stockQuantity AS variantStock,
   v.productId AS variantProductId,(SELECT count(*) FROM productVariants x WHERE x.productId=p.id) AS variantCount
   FROM warehouseSkuStocks s JOIN products p ON p.id=s.productId LEFT JOIN productVariants v ON v.id=s.variantId`).all()
 const ticks=v=>Math.round(v*100)
 const precise=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&Math.abs(v*100-Math.round(v*100))<0.00001
 let staleWarehouseSnapshots=0,badCurrentWarehouseSnapshots=0
 for(const s of reconciliations){
  if(s.inventoryRevision!==s.currentRevision||s.locationScope!==(scopes.get(s.supplierId)??'[]')){staleWarehouseSnapshots++;continue}
  const rows=allocated.get(s.id)??[]
  const actual=s.variantId?s.variantStock:s.productStock
  const validSku=s.variantId?s.variantProductId===s.productId&&s.skuKey==='variant:'+s.variantId:s.variantCount===0&&s.skuKey==='base'
  const valid=validSku&&precise(actual)&&precise(s.aggregateQuantity)&&precise(s.unallocatedQuantity)&&ticks(actual)===ticks(s.aggregateQuantity)&&
    rows.reduce((sum,r)=>sum+ticks(r.quantity),ticks(s.unallocatedQuantity))===ticks(s.aggregateQuantity)&&
    rows.every(r=>precise(r.quantity)&&byLocation.get(r.warehouseId)?.isActive&&byLocation.get(r.warehouseId).supplierId===s.supplierId)
  if(!valid)badCurrentWarehouseSnapshots++
 }
 const withdrawalCoverage=restoredWithdrawalCoverage(db)
 console.log(JSON.stringify({withdrawalCoverage}))
 assert(!requiresWithdrawalReview(withdrawalCoverage),'Reconcile open withdrawal holds with their owners and recorded BDT balances before release; this check does not change them')
 const mediaManifest=await recordMedia(media)
 assert.equal(statSync(media).mode&0o077,0,'Private media directory must be owner-only')
 const mediaRefs=checkPrivateMediaReferences(db,mediaManifest)
 console.log(JSON.stringify({badProductStockRows:badProduct,badVariantStockRows:badVariant,aggregateMismatch,
    currentWarehouseSnapshotErrors:badCurrentWarehouseSnapshots,staleWarehouseSnapshots,privateKycReferences:mediaRefs.privateReferences,
    missingPrivateKycReferences:mediaRefs.missing,legacyKycReferences:mediaRefs.legacy}))
 assert.equal(badProduct+badVariant+aggregateMismatch+badCurrentWarehouseSnapshots,0,'Inventory conservation needs reconciliation before release')
 assert.equal(mediaRefs.missing,0,'Associated private document media is incomplete')
 console.log('PASS copied candidate schema/primary+unique constraints/integrity/stock, open BDT withdrawal coverage and private reference preflight; durable deployment, real stock, finance reconciliation and provider acceptance remain unverified')
}finally{db.close()}
