import path from 'node:path'
import { access, mkdir, open, realpath, stat, writeFile, unlink } from 'node:fs/promises'
import { constants } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { invalidateCacheKeys } from '@/lib/api-cache'

export const REQUIRED_KYC = ['trade_license','tin_certificate','nid_front','bank_statement'] as const
export const PRIVATE_KYC_PREFIX = 'private-kyc:'
export function privateDocumentName(ref: string | null) {
  const name=ref?.startsWith(PRIVATE_KYC_PREFIX)?ref.slice(PRIVATE_KYC_PREFIX.length):''
  return /^[a-f0-9-]{36}\.(jpg|png|webp|kyc)$/.test(name)?name:null
}
export function reviewDocumentUrl(id:string,ref:string|null) {
  return privateDocumentName(ref) ? '/api/supplier/verification/'+id+'/file' : null
}
const contains = (parent: string, child: string) => {
  const relative = path.relative(parent, child)
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))
}
function assertPrivate(candidate: string, publicRoot: string) {
  // Reject both a path inside the web root and a parent of that root.
  if (contains(publicRoot, candidate) || contains(candidate, publicRoot)) throw Error('KYC_STORAGE_UNCONFIGURED')
}
function configuredDirectory() {
  const env = process.env.KYC_PRIVATE_DIR
  if (process.env.NODE_ENV === 'production' && (!env || !path.isAbsolute(env))) throw Error('KYC_STORAGE_UNCONFIGURED')
  const candidate = path.resolve(env || path.join(process.cwd(), '.private', 'verification'))
  assertPrivate(candidate, path.resolve(process.cwd(), 'public'))
  return candidate
}
/** Resolve the actual filesystem path, not just its lexical spelling.
 * Production storage must be pre-provisioned and owner-only; no implicit
 * directory writes on boot or on a readiness probe. Development may create
 * an explicitly scoped private fixture directory.
 */
async function directory(create = false) {
  const candidate = configuredDirectory()
  const publicLexical = path.resolve(process.cwd(), 'public')
  const publicReal = await realpath(publicLexical).catch(() => publicLexical)
  if (create && process.env.NODE_ENV !== 'production') {
    // Check the closest existing ancestor before mkdir so a symlink cannot
    // cause creation below a public web directory.
    let ancestor = candidate
    while (true) {
      try {
        const existing = await realpath(ancestor)
        assertPrivate(path.resolve(existing, path.relative(ancestor, candidate)), publicReal)
        break
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        const parent = path.dirname(ancestor)
        if (parent === ancestor) throw error
        ancestor = parent
      }
    }
    await mkdir(candidate, { recursive: true, mode: 0o700 })
  }
  const dir = await realpath(candidate)
  assertPrivate(dir, publicReal)
  assertPrivate(dir, publicLexical)
  const info = await stat(dir)
  if (!info.isDirectory() || (process.env.NODE_ENV === 'production' && (info.mode & 0o077) !== 0)) throw Error('KYC_STORAGE_UNCONFIGURED')
  await access(dir, constants.R_OK | constants.W_OK | constants.X_OK)
  return dir
}
/** Non-mutating, non-disclosing process-access check; not proof of volume
 * persistence, backup coverage or actual document verification. */
export async function checkPrivateKycStorage() {
  if (process.env.NODE_ENV === 'production' && !process.env.KYC_PRIVATE_DIR) return 'unconfigured' as const
  try { await directory(false); return 'accessible' as const }
  catch { return 'unsafe_or_unavailable' as const }
}
function imageType(bytes:Buffer) {
  if (bytes.length>=8 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png'
  if (bytes.length>=3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'jpg'
  if (bytes.length>=12 && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'webp'
  return null
}
export async function saveKyc(bytes:Buffer,mime:string) {
  const ext=imageType(bytes)
  if (!ext || mime !== (ext==='jpg'?'image/jpeg':'image/'+ext)) throw Error('INVALID_KYC_IMAGE')
  const dir=await directory(true)
  const name=randomUUID()+'.'+ext
  await writeFile(path.join(dir,name),bytes,{mode:0o600,flag:'wx'})
  return PRIVATE_KYC_PREFIX+name
}
/** The same owner and original key always target one opaque private object,
 * irrespective of declared extension, including retry after a process restart.
 * The tax register never returns this name or retains a second copy of bytes. */
export const saveFiledTaxKyc=(owner:string,key:string,bytes:Buffer,mime:string)=>saveOriginalKyc('zylod-private-tin-filing-v1',owner,key,bytes,mime)
export const saveFiledSellerKyc=(owner:string,key:string,bytes:Buffer,mime:string)=>saveOriginalKyc('zylod-private-seller-document-v1',owner,key,bytes,mime)
async function saveOriginalKyc(namespace:string,owner:string,key:string,bytes:Buffer,mime:string){
 const kind=imageType(bytes);if(!kind||mime!==(kind==='jpg'?'image/jpeg':'image/'+kind))throw Error('INVALID_KYC_IMAGE')
 const h=createHash('sha256').update(JSON.stringify([namespace,owner,key])).digest('hex').slice(0,32)
 const name=[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-')+'.kyc',ref=PRIVATE_KYC_PREFIX+name
 const loc=path.join(await directory(false),name)
 try{const f=await open(loc,constants.O_EXCL|constants.O_WRONLY|constants.O_CREAT|constants.O_NOFOLLOW,0o600)
  try{await f.writeFile(bytes);await f.sync()}finally{await f.close()};return ref
 }catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e
  const old=await readKyc(ref);if(!old||old.mime!==mime||!old.bytes.equals(bytes))throw Error('TAX_ORIGINAL_FILE_DIFFERS');return ref}
}
export async function readKyc(ref:string|null) {
  const name=privateDocumentName(ref)
  if (!name) return null
  try {
    const file=await open(path.join(await directory(),name),constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      if (!(await file.stat()).isFile()) return null
      const bytes=await file.readFile()
      const ext=imageType(bytes)
      if (!ext) return null
      return {bytes,mime:ext==='jpg'?'image/jpeg':'image/'+ext}
    } finally { await file.close() }
  } catch { return null }
}
export async function removeKyc(ref:string|null) {
  const name=privateDocumentName(ref)
  if (!name) return
  try { await unlink(path.join(await directory(),name)) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Private document cleanup unavailable; operator retention review required')
  }
}
export async function revokeApproval(tx:Prisma.TransactionClient,supplierId:string) {
  await tx.supplierProfiles.updateMany({where:{id:supplierId,verificationStatus:'approved'},data:{verificationStatus:'under_review',verifiedAt:null,verifiedBy:null}})
}
export function invalidateKycCaches() {invalidateCacheKeys('suppliers:list:','products:list:')}
