// Disposable ordinary registration & published content workflows only.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { PrismaClient } from '@prisma/client'

const base = new URL(process.env.QA_BASE ?? 'http://127.0.0.1:3198')
const file = (process.env.DATABASE_URL ?? '').slice(5)
const root = process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_TEMP ? realpathSync(process.env.RUNNER_TEMP) : '/tmp'
if (process.env.ZYLOD_QA_DISPOSABLE_DB !== '1' || base.protocol !== 'http:' || !['127.0.0.1','localhost'].includes(base.hostname) || base.pathname !== '/' || base.username || base.password || base.search || base.hash || !process.env.ADMIN_BOOTSTRAP_SECRET || !file.startsWith(root + '/') || process.env.DATABASE_URL !== 'file:' + realpathSync(file))
  throw Error('Use only a new disposable SQLite database and loopback application')
const db = new PrismaClient()
const tag = randomUUID()
let adminToken
async function http(path, body, method = body === undefined ? 'GET' : 'POST', token) {
  const r = await fetch(new URL(path, base), { method, headers: { ...(body === undefined ? {} : {'Content-Type':'application/json'}), ...(token ? {Authorization:'Bearer ' + token} : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(120_000) })
  const j = await r.json()
  return { status: r.status, j }
}
function account(userType, extras = {}) {
  return {email: randomUUID() + '@example.invalid', userType, authProvider:'email', password:'Fixture!'+randomUUID(), fullName:'Disposable registration', businessName:'Test only', ...extras}
}
const register = body => http('/api/auth/register', body)
const ref = ({id,version,revisionId}) => ({id,version,revisionId})
const publish = (type, payload) => http('/api/admin/legal/' + type, payload, 'PUT', adminToken)
async function read(type) { const r = await http('/api/legal/' + type); assert.equal(r.status, 200); return r.j.data.document }
const staleOrInvalidLeavesNoUser = async (body, status, code) => {
  const r = await register(body)
  assert.deepEqual([r.status,r.j.code], [status,code])
  assert.equal(await db.users.count({where:{email:body.email}}),0)
  assert.equal(await db.registrationPolicyReceipts.count(),0)
}
try {
  assert.equal(await db.users.count(),0,'fresh empty fixture required')
  const admin = await register(account('admin',{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}))
  assert.equal(admin.status,201); adminToken = admin.j.token
  assert.equal(admin.j.registrationConsent,undefined)
  const terms = {titleEn:'Synthetic terms fixture',contentEn:'Fixture A ' + tag,contentBn:'নমুনা ক',version:'QA-1',isActive:true}
  const privacy = {titleEn:'Synthetic privacy fixture',contentEn:'Fixture B ' + tag,version:'QA-1',isActive:true}
  assert.equal((await publish('terms_of_service',terms)).status,200)
  assert.equal((await publish('privacy_policy',privacy)).status,200)
  const initialTerms = await read('terms_of_service'), initialPrivacy = await read('privacy_policy')
  assert.match(initialTerms.revisionId,/^[a-f0-9]{64}$/); assert.equal(initialPrivacy.contentBn,null)
  const consent = {accepted:true,uiLanguage:'bn-BD',terms:ref(initialTerms),privacy:ref(initialPrivacy)}
  await staleOrInvalidLeavesNoUser(account('buyer',{registrationConsent:{...consent,accepted:false}}),400,'REGISTRATION_CONSENT_INVALID')
  console.log('PASS: absent acknowledgment on a legacy client is not invented; explicit rejection creates no account or receipt.')
  assert.equal((await publish('privacy_policy',{...privacy,isActive:false})).status,200)
  assert.equal((await http('/api/legal/privacy_policy')).status,404)
  await staleOrInvalidLeavesNoUser(account('buyer',{registrationConsent:consent}),503,'REGISTRATION_POLICIES_UNAVAILABLE')
  assert.equal((await publish('privacy_policy',privacy)).status,200)
  console.log('PASS: unpublished policy blocks new native registration without creating an account.')
  assert.equal((await publish('terms_of_service',{...terms,contentBn:'নমুনা খ'})).status,200)
  const changed = await read('terms_of_service')
  assert.equal(changed.id,initialTerms.id); assert.equal(changed.version,initialTerms.version); assert.notEqual(changed.revisionId,initialTerms.revisionId)
  await staleOrInvalidLeavesNoUser(account('buyer',{registrationConsent:consent}),409,'REGISTRATION_POLICIES_CHANGED')
  console.log('PASS: a changed Bengali text alone with the original ID and version requires new review.')
  const reviewed = {...consent,terms:ref(changed),privacy:ref(await read('privacy_policy'))}
  const buyerRequest = account('buyer',{registrationConsent:reviewed})
  const buyer = await register(buyerRequest), supplier = await register(account('supplier',{registrationConsent:{...reviewed,uiLanguage:'en'}}))
  for (const [r, language] of [[buyer,'bn-BD'],[supplier,'en']]) {
    assert.equal(r.status,201)
    const received = r.j.registrationConsent, saved = await db.registrationPolicyReceipts.findUniqueOrThrow({where:{userId:r.j.user.id},include:{terms:true,privacy:true}})
    assert.deepEqual({id:saved.id,acceptedAt:saved.acceptedAt.toISOString(),uiLanguage:language,terms:reviewed.terms,privacy:reviewed.privacy},received)
    assert.equal(saved.uiLanguage,language); assert.equal(JSON.parse(saved.terms.snapshot).contentBn,'নমুনা খ'); assert.equal(JSON.parse(saved.privacy.snapshot).contentBn,null)
  }
  assert.equal(await db.acknowledgedPolicyRevisions.count(),2)
  assert.equal(await db.buyerProfiles.count(),1); assert.equal(await db.supplierProfiles.count(),1)
  console.log('PASS: ordinary buyer and supplier got separate, stored receipts for the same two revisions; interface language did not invent a translation.')
  assert.equal((await http('/api/admin/legal/terms_of_service',undefined,'DELETE',adminToken)).status,200)
  assert.equal((await publish('privacy_policy',{...privacy,contentEn:'Later privacy fixture'})).status,200)
  const historic = await db.registrationPolicyReceipts.findUniqueOrThrow({where:{id:buyer.j.registrationConsent.id},include:{terms:true,privacy:true}})
  assert.equal(JSON.parse(historic.terms.snapshot).contentBn,'নমুনা খ')
  assert.equal(JSON.parse(historic.privacy.snapshot).contentEn,privacy.contentEn)
  console.log('PASS: editing/deleting live documents leaves both accepted texts and the original receipt intact.')
  // Discard the original session/receipt just as a client with an interrupted
  // POST would, then sign in normally; never resubmit the mutation.
  const signedIn = await http('/api/auth/login',{email:buyerRequest.email,password:buyerRequest.password})
  assert.equal(signedIn.status,200)
  const mine = async (token, part='') => http('/api/profile/registration-consent'+part,undefined,'GET',token)
  const recovered = await mine(signedIn.j.token)
  assert.equal(recovered.status,200); assert.deepEqual(recovered.j.data,{registrationConsent:buyer.j.registrationConsent})
  const source = await mine(signedIn.j.token,'?document=terms'), originalPrivacy = await mine(signedIn.j.token,'?document=privacy')
  assert.equal(source.status,200); assert.equal(source.j.data.document.contentBn,'নমুনা খ'); assert.equal(source.j.data.document.revisionId,reviewed.terms.revisionId)
  assert.equal(originalPrivacy.status,200); assert.equal(originalPrivacy.j.data.document.contentEn,privacy.contentEn); assert.equal(originalPrivacy.j.data.document.contentBn,null)
  const sellerCopy = await mine(supplier.j.token), legacyCopy = await mine(adminToken)
  assert.equal(sellerCopy.status,200); assert.deepEqual(sellerCopy.j.data.registrationConsent,supplier.j.registrationConsent)
  assert.equal(legacyCopy.status,200); assert.deepEqual(legacyCopy.j.data,{registrationConsent:null})
  assert.equal((await mine(adminToken,'?document=terms')).status,404)
  assert.equal(await db.registrationPolicyReceipts.count(),2)
  console.log('PASS: fresh login recovers the buyer’s original receipt and both accepted texts without a second registration; supplier gets its own receipt, legacy stays unrecorded.')
} finally { await db.$disconnect() }
