import type { Prisma, supplierProfiles } from '@prisma/client'
import { revokeApproval } from '@/lib/kyc-private'

export class ProfileIntegrityError extends Error {
  constructor(message:string, public status=409, public code='PROFILE_INTEGRITY_CONFLICT'){super(message)}
}

/** Profile editing is not an account recovery or verified-contact migration
 * flow. Existing verification flags must never attach to a new identity. */
export function assertUnchangedContact(current:{email:string|null;phone:string|null}, proposed:{email?:string|null;phone?:string|null}){
  for(const field of ['email','phone'] as const){
    if(proposed[field]===undefined)continue
    const normalize=(v:string|null|undefined)=>field==='email'?(v??'').trim().toLowerCase():(v??'').trim()
    if(normalize(current[field])!==normalize(proposed[field]))throw new ProfileIntegrityError('Email and phone changes require a dedicated verified contact-change workflow. Your current verified contact was not changed.',409,'VERIFIED_CONTACT_CHANGE_REQUIRED')
  }
}

const identityFields=['companyName','tradeLicenseNumber','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'] as const
type IdentityField=typeof identityFields[number]
type IdentityChanges=Partial<Pick<supplierProfiles,IdentityField>>
const documentsFor:Record<IdentityField,string[]>={
  companyName:['trade_license','tin_certificate','bank_statement'],
  tradeLicenseNumber:['trade_license'],
  tinNumber:['tin_certificate'],
  bankAccountName:['bank_statement'],
  bankAccountNumber:['bank_statement'],
  bankName:['bank_statement'],
  branch:['bank_statement'],
}

/** Atomic legal identity edits revoke relevant review decisions. Reviewers
 * must recheck the current document against changed legal/bank information;
 * no previously verified document automatically certifies a new identity. */
export async function updateSupplierIdentity(tx:Prisma.TransactionClient,userId:string,changes:IdentityChanges){
  const profile=await tx.supplierProfiles.findUnique({where:{userId}})
  if(!profile)throw new ProfileIntegrityError('Supplier profile is required',403)
  const changed=identityFields.filter(key=>changes[key]!==undefined&&changes[key]!==profile[key])
  if(!changed.length)return {profile,changed:false,documentsRequiringReview:0}
  const data={...Object.fromEntries(changed.map(key=>[key,changes[key]])),...(changed.includes('tinNumber')?{taxReferenceRevision:{increment:1}}:{}),...(changed.includes('tradeLicenseNumber')?{tradeLicenseRevision:{increment:1}}:{})}
  await tx.supplierProfiles.update({where:{id:profile.id},data})
  await revokeApproval(tx,profile.id)
  const affected=[...new Set(changed.flatMap(key=>documentsFor[key]))]
  let pendingDocuments=0
  for(const type of affected){
    const latest=await tx.sellerVerificationDocuments.findFirst({where:{supplierId:profile.id,documentType:type},orderBy:{uploadedAt:'desc'},select:{uploadedAt:true}})
    if(latest){
      // Tied latest records do not establish a singular current upload. Never leave a
      // parallel "verified" decision certifying a newly changed legal identity.
      const result=await tx.sellerVerificationDocuments.updateMany({where:{supplierId:profile.id,documentType:type,uploadedAt:latest.uploadedAt,status:'verified'},data:{status:'pending',reviewedAt:null,rejectionReason:null}})
      pendingDocuments+=result.count
    }
  }
  const updated=await tx.supplierProfiles.findUniqueOrThrow({where:{id:profile.id}})
  await tx.auditLogs.create({data:{actorId:userId,action:'supplier_identity_updated',entityType:'supplierProfiles',entityId:profile.id,
    metadata:JSON.stringify({changedFields:changed,verificationBefore:profile.verificationStatus,verificationAfter:updated.verificationStatus,affectedDocumentTypes:affected,documentsRequiringReview:pendingDocuments})}})
  return {profile:updated,changed:true,documentsRequiringReview:pendingDocuments}
}

export async function updateBuyerIdentity(tx:Prisma.TransactionClient,userId:string,changes:{fullName?:string;businessName?:string;businessType?:string},fallbackName:string){
  const current=await tx.buyerProfiles.findUnique({where:{userId}})
  const fullName=changes.fullName||current?.fullName||fallbackName
  const businessName=changes.businessName||current?.businessName||null
  const businessType=changes.businessType||current?.businessType||'individual'
  const pct=Math.round([fullName,businessName,businessType].filter(Boolean).length*100/3)
  const data={fullName,businessName,businessType,profileCompletionPct:pct,isProfileComplete:pct===100}
  return tx.buyerProfiles.upsert({where:{userId},create:{userId,...data},update:data})
}
