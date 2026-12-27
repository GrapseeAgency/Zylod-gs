import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
const base = process.env.QA_BASE ?? 'http://127.0.0.1:3000'
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw Error('Use a loopback-only disposable DB')
if (process.env.ZYLOD_QA_DISPOSABLE_DB !== '1') throw Error('Explicit disposable DB required')
const db = new PrismaClient()
try {
  const count = await db.users.count()
  if(process.env.QA_EXPECT_BOOT_SENTINEL==='1')assert(await db.users.findUnique({where:{email:'preserve@example.invalid'}}),'pre-existing synthetic account survives boot')
  assert.equal(await db.products.count(), 0, 'must start with empty catalog, not an existing shop')
  const ready = await fetch(base + '/api/health/ready')
  assert.equal(ready.status, 200)
  const readiness = await ready.json()
  assert.equal(readiness.status, 'ready')
  assert.equal(readiness.database.schema, 'compatible')
  assert.equal(readiness.liveMarketplaceCertified, false)
  const response = await fetch(base + '/api/support/status')
  assert.equal(response.status, 200)
  const { data } = await response.json()
  assert.equal(data.services[0].status, 'operational')
  assert.equal(data.services[0].uptimePercent, null)
  for (const service of data.services.slice(1)) {
    assert.equal(service.status, 'not_monitored')
    assert.equal(service.latencyMs, null)
    assert.equal(service.uptimePercent, null)
  }
  const diagnostics = await fetch(base + '/api/app/diagnostics')
  assert.equal(diagnostics.status, 200)
  const body = await diagnostics.json()
  assert.equal(body.status, 'database_reachable')
  assert.equal(body.metrics.activeProductRecords, 0)
  assert.equal(await db.users.count(), count, 'boot did not create or erase accounts')
  assert.equal(await db.products.count(), 0, 'boot did not install demo products')
  console.log('PASS health claims reflect real probes and empty catalog remains unchanged')
} finally {
  await db.$disconnect()
}
