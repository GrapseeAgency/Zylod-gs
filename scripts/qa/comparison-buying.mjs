// Read-only regression for an isolated QA server with two existing example
// listings: two bundles of 12 pcs at BDT 74.50, and 8.25 kg at BDT 4.50.
import assert from 'node:assert/strict'
export async function verifyComparisonBuying(origin,packId,kgId) {
  const b=new URL(origin)
  assert(process.env.ZYLOD_QA_DISPOSABLE_DB==='1' && b.protocol==='http:' && ['127.0.0.1','localhost'].includes(b.hostname))
  assert(packId && kgId && packId!==kgId)
  const u=new URL('/api/products/compare',b);u.searchParams.set('productIds',[kgId,packId].join(','))
  const r=await fetch(u);assert.equal(r.status,200)
  const {data}=await r.json();assert.deepEqual(data.products.map(p=>p.id),[kgId,packId])
  assert.deepEqual(data.products.map(p=>[p.moq,p.purchaseTerms.min,p.purchaseTerms.goods]),[[8.25,4.5,37.13],[2,74.5,149]])
  const matrix=Object.fromEntries(data.specComparison.map(r=>[r.specName,r.values]))
  assert.equal(matrix.MOQ[packId],'2 bundle (12 pcs)')
  assert.equal(matrix.Price[kgId],'৳4.50 / kg at MOQ')
  assert.equal(matrix.Stock[packId],'Minimum available')
}
