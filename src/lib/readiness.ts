import { Prisma } from '@prisma/client'
import { access, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'
import { db } from '@/lib/db'
import { checkPublicCatalogStorage } from '@/lib/product-media-storage'
import { checkPrivateKycStorage } from '@/lib/kyc-private'
import { BUNDLE_IDENTITY } from '@/generated/bundle-identity'

type DatabaseCheck = {
  status: 'reachable' | 'unreachable' | 'timed_out'
  latencyMs: number | null
  schema: 'compatible' | 'mismatch' | 'unknown'
  fileAccess: 'reported' | 'unavailable' | 'unknown'
}
const unknownDatabase = (status: DatabaseCheck['status']): DatabaseCheck => ({
  status, latencyMs: null, schema: 'unknown', fileAccess: 'unknown',
})
// The generated client itself defines the expected database table/column
// contract. A successful SELECT 1 on an empty/wrong schema is not readiness.
const expected = Prisma.dmmf.datamodel.models.map(model => ({
  table: model.dbName ?? model.name,
  columns: model.fields.filter(field => field.kind !== 'object').map(field => field.dbName ?? field.name),
}))

async function databaseCheck(): Promise<DatabaseCheck> {
  let result = unknownDatabase('unreachable')
  try {
    const started = performance.now()
    await db.$queryRaw`SELECT 1`
    result = { ...result, status: 'reachable', latencyMs: Math.max(0, Math.round(performance.now() - started)) }
    // One read-only schema metadata query checks every generated scalar
    // column without reading customer rows or exposing identifiers publicly.
    const columns = await db.$queryRaw<Array<{ table_name: string; column_name: string }>>`
      SELECT m.name AS table_name, p.name AS column_name
      FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type='table'
    `
    const actual = new Map<string, Set<string>>()
    for (const row of columns) {
      if (!actual.has(row.table_name)) actual.set(row.table_name, new Set())
      actual.get(row.table_name)!.add(row.column_name)
    }
    result.schema = expected.every(m => m.columns.every(c => actual.get(m.table)?.has(c))) ? 'compatible' : 'mismatch'
    const list = await db.$queryRaw<Array<{ name: string; file: string }>>`PRAGMA database_list`
    const readOnly = await db.$queryRaw<Array<{ query_only: number | bigint }>>`PRAGMA query_only`
    const filename = list.find(r => r.name === 'main')?.file
    if (!filename || !path.isAbsolute(filename) || Number(readOnly[0]?.query_only ?? 1) !== 0) {
      result.fileAccess = 'unavailable'
      return result
    }
    // Non-mutating process permission check, not a test transaction, physical
    // durability guarantee or permission to migrate a live database.
    try {
      if (!(await stat(filename)).isFile()) throw Error('Not a database file')
      await access(filename, constants.R_OK | constants.W_OK)
      await access(path.dirname(filename), constants.R_OK | constants.W_OK | constants.X_OK)
      result.fileAccess = 'reported'
    } catch { result.fileAccess = 'unavailable' }
    return result
  } catch {
    // A reachable DB with failed schema introspection remains unknown, not a
    // fabricated schema pass. Never return database paths, values or errors.
    return result
  }
}

function releaseIdentity() {
  const expectedCommit = process.env.ZYLOD_EXPECTED_WEB_COMMIT
  const known = /^[a-f0-9]{40}$/i.test(BUNDLE_IDENTITY.commit) && Number.isFinite(Date.parse(BUNDLE_IDENTITY.builtAt))
  const status = !known ? 'unknown' : String(BUNDLE_IDENTITY.sourceTreeState) !== 'clean' ? 'source_tree_unverified' : expectedCommit
    ? (/^[a-f0-9]{40}$/i.test(expectedCommit) && expectedCommit.toLowerCase() === BUNDLE_IDENTITY.commit.toLowerCase() ? 'expected_match' : 'expected_mismatch')
    : 'known_unpinned'
  return { status, bundle: BUNDLE_IDENTITY }
}

function bounded<T>(work: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([work, new Promise<T>(resolve => { timer = setTimeout(() => resolve(fallback), 4000) })])
    .finally(() => { if (timer) clearTimeout(timer) })
}
async function probe() {
  const checkedAt = new Date().toISOString()
  const [database, privateKycStorage, publicCatalogStorage] = await Promise.all([
    bounded(databaseCheck(), unknownDatabase('timed_out')),
    bounded(checkPrivateKycStorage(), 'unsafe_or_unavailable' as const),
    bounded(checkPublicCatalogStorage(), 'configured_unavailable' as const),
  ])
  const release = releaseIdentity()
  const status = database.status === 'reachable' && database.schema === 'compatible' &&
    database.fileAccess === 'reported' && privateKycStorage === 'accessible' &&
    publicCatalogStorage !== 'configured_unavailable' && release.status !== 'unknown' && release.status !== 'expected_mismatch' && release.status !== 'source_tree_unverified'
    ? 'ready' as const : 'not_ready' as const
  return {
    status, checkedAt, database, privateKycStorage, publicCatalogStorage, release,
    // This endpoint is safe for a load balancer but intentionally not the
    // business/launch gate. No provider contact, live payment, dispatch,
    // production migration, disk durability, backup or legal SLA is tested.
    externalServices: 'not_monitored' as const,
    durableStorageVerified: false,
    liveMarketplaceCertified: false,
  }
}
export type TechnicalReadiness = Awaited<ReturnType<typeof probe>>
let inFlight: Promise<TechnicalReadiness> | null = null
let recent: { until: number; value: TechnicalReadiness } | null = null
/** Short process-local coalescing prevents repeated public probes from
 * flooding SQLite. The timestamp is the actual observation time. */
export function getTechnicalReadiness(): Promise<TechnicalReadiness> {
  if (recent && recent.until > Date.now()) return Promise.resolve(recent.value)
  if (inFlight) return inFlight
  inFlight = probe().then(value => {
    recent = { until: Date.now() + 2000, value }
    return value
  }).finally(() => { inFlight = null })
  return inFlight
}
