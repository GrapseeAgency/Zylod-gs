import path from 'node:path'
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { invalidateCacheKeys } from '@/lib/api-cache'

export const REQUIRED_KYC = ['trade_license','tin_certificate','nid_front','bank_statement'] as const
export const PRIVATE_KYC_PREFIX = 'private-kyc:'
export function privateDocumentName(ref: string | null) {
  const name=ref?.startsWith(PRIVATE_KYC_PREFIX)?ref.slice(PRIVATE_KYC_PREFIX.length):''
  return /^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(name)?name:null
}
export function reviewDocumentUrl(id:string,ref:string|null) {
  return privateDocumentName(ref) ? '/api/supplier/verification/'+id+'/file' : null
}
function directory() {
  const env=process.env.KYC_PRIVATE_DIR
  if (!env && process.env.NODE_ENV==='production') throw Error('KYC_STORAGE_UNCONFIGURED')
  const result=path.resolve(env||path.join(process.cwd(),'.private','verification'))
  const publicRoot=path.resolve(process.cwd(),'public')
  if (result===publicRoot || result.startsWith(publicRoot+path.sep)) throw Error('KYC_STORAGE_UNCONFIGURED')
  return result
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
  const dir=directory()
  await mkdir(dir,{recursive:true,mode:0o700})
  const name=randomUUID()+'.'+ext
  await writeFile(path.join(dir,name),bytes,{mode:0o600,flag:'wx'})
  return PRIVATE_KYC_PREFIX+name
}
export async function readKyc(ref:string|null) {
  const name=privateDocumentName(ref)
  if (!name) return null
  try {
    const bytes=await readFile(path.join(directory(),name))
    const ext=imageType(bytes)
    if (!ext) return null
    return {bytes,mime:ext==='jpg'?'image/jpeg':'image/'+ext}
  } catch { return null }
}
export async function removeKyc(ref:string|null) {
  const name=privateDocumentName(ref)
  if (!name) return
  await unlink(path.join(directory(),name)).catch(()=>{})
}
export async function revokeApproval(tx:Prisma.TransactionClient,supplierId:string) {
  await tx.supplierProfiles.updateMany({where:{id:supplierId,verificationStatus:'approved'},data:{verificationStatus:'under_review',verifiedAt:null,verifiedBy:null}})
}
export function invalidateKycCaches() {invalidateCacheKeys('suppliers:list:','products:list:')}
