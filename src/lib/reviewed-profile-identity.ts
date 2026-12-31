import {Prisma,type profileIdentityFilings} from '@prisma/client'
import {z} from 'zod'
import {updateSupplierIdentity} from './profile-identity'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'
import {db} from './db'
import {invalidateKycCaches} from './kyc-private'
const buyerFields=['fullName','businessName','businessType'] as const
const sellerFields=['companyName'] as const
const all=[...buyerFields,...sellerFields] as const
export const businessTypes=['individual','retailer','distributor','wholesaler','manufacturer'] as const
type Field=typeof all[number]
type Change={expected:string|null;value:string|null}
type Changes=Partial<Record<Field,Change>>
export class IdentityProblem extends Error{constructor(readonly status:number,readonly code:string,readonly fields:string[]=[]){super(code)}}
type Tx=Prisma.TransactionClient
const pair=z.object({expected:z.string().max(512).nullable(),value:z.string().max(120).nullable()}).strict()
const changesSchema=z.object({fullName:pair.optional(),businessName:pair.optional(),businessType:pair.optional(),companyName:pair.optional()}).strict()
export const input=z.object({ownerId:z.string().min(1).max(180),changes:changesSchema,acceptSupplierVerificationReview:z.boolean().optional().default(false)}).strict()
type Command=z.infer<typeof input>
export function keyOf(s:string|null,need=false){if(s===null&&!need)return null;if(!s)throw new IdentityProblem(428,'ORIGINAL_IDENTITY_KEY_REQUIRED');if(!/^[A-Za-z0-9_-]{16,100}$/.test(s))throw new IdentityProblem(400,'INVALID_IDENTITY_KEY');return s}
export async function current(tx:Tx,ownerId:string){const u=await tx.users.findUnique({where:{id:ownerId},select:{userType:true}});if(!u)throw new IdentityProblem(404,'PROFILE_NOT_FOUND')
 if(u.userType==='buyer'){const vals=await tx.buyerProfiles.findUnique({where:{userId:ownerId},select:{fullName:true,businessName:true,businessType:true}});if(!vals)throw new IdentityProblem(409,'BUYER_PROFILE_NOT_RECORDED')
  return {ownerId,role:'buyer',values:vals as Partial<Record<Field,string|null>>,editableFields:buyerFields as readonly Field[],businessTypeChoices:businessTypes as readonly string[],supplierVerificationStatus:null,companyChangeRequiresReview:false}}
 if(u.userType==='supplier'){const p=await tx.supplierProfiles.findUnique({where:{userId:ownerId},select:{companyName:true,verificationStatus:true}});if(!p)throw new IdentityProblem(409,'SUPPLIER_PROFILE_NOT_RECORDED')
  return {ownerId,role:'supplier',values:{companyName:p.companyName} as Partial<Record<Field,string|null>>,editableFields:sellerFields as readonly Field[],businessTypeChoices:[] as readonly string[],supplierVerificationStatus:p.verificationStatus,companyChangeRequiresReview:true}}
 throw new IdentityProblem(403,'NO_EDITABLE_BUSINESS_PROFILE')}
function canon(b:Command){const v:Changes={};for(const f of all){const d=b.changes[f];if(!d)continue
 if(d.value===null&&f!=='businessName'||typeof d.value==='string'&&(!d.value.trim()||d.value!==d.value.trim()||/[\u0000-\u001f\u007f]/.test(d.value))||d.expected===d.value||f==='businessType'&&!businessTypes.some(x=>x===d.value))throw new IdentityProblem(422,'INVALID_REVIEWED_FIELD',[f])
 v[f]={expected:d.expected,value:d.value}}
 if(!Object.keys(v).length)throw new IdentityProblem(422,'NO_CHANGED_FIELDS');return v}
const original=(r:profileIdentityFilings)=>({id:r.id,ownerId:r.userId,role:r.role,source:'owner_reviewed_profile_identity',changes:JSON.parse(r.changesJson) as Changes,acceptedSupplierVerificationReview:r.acceptedSupplierReview,verificationBefore:r.verificationBefore,verificationAfter:r.verificationAfter,filedAt:r.filedAt.toISOString()})
export async function recalled(tx:Tx,userId:string,requestKey:string){const r=await tx.profileIdentityFilings.findUnique({where:{userId_requestKey:{userId,requestKey}}});if(!r)throw new IdentityProblem(404,'IDENTITY_FILING_NOT_FOUND');return original(r)}
export async function submitIdentity(userId:string,key:string,b:Command){if(b.ownerId!==userId)throw new IdentityProblem(409,'ACCOUNT_CHANGED');const cs=canon(b),json=JSON.stringify(cs),fields=Object.keys(cs) as Field[]
 const prior=async(tx:Tx)=>{const existing=await tx.profileIdentityFilings.findUnique({where:{userId_requestKey:{userId,requestKey:key}}});if(!existing)return null
 if(existing.changesJson!==json||existing.acceptedSupplierReview!==b.acceptSupplierVerificationReview)throw new IdentityProblem(409,'IDENTITY_INTENT_CHANGED');return {data:original(existing),created:false}}
 let result;try{result=await checkoutTransaction(true,async tx=>{const old=await prior(tx);if(old)return old
  const cur=await current(tx,userId);if(fields.some(k=>!cur.editableFields.includes(k)))throw new IdentityProblem(403,'FIELD_NOT_EDITABLE_FOR_ROLE')
  if(cur.role==='supplier'&&!b.acceptSupplierVerificationReview)throw new IdentityProblem(428,'REVIEW_SUPPLIER_VERIFICATION_EFFECT')
  if(cur.role==='buyer'&&b.acceptSupplierVerificationReview)throw new IdentityProblem(422,'INVALID_SUPPLIER_CONFIRMATION')
  const stale=fields.filter(f=>cs[f]!.expected!==cur.values[f]);if(stale.length)throw new IdentityProblem(409,'REVIEWED_IDENTITY_CHANGED',stale)
  let after=cur.supplierVerificationStatus
  if(cur.role==='supplier'){const changed=await updateSupplierIdentity(tx,userId,{companyName:cs.companyName!.value!});after=changed.profile.verificationStatus}
  else{const values={...cur.values,...Object.fromEntries(fields.map(f=>[f,cs[f]!.value]))},pct=Math.round(buyerFields.filter(f=>Boolean(values[f])).length*100/3)
   const where={userId,...Object.fromEntries(fields.map(f=>[f,cs[f]!.expected]))}
   const updated=await tx.buyerProfiles.updateMany({where,data:{...Object.fromEntries(fields.map(f=>[f,cs[f]!.value])),profileCompletionPct:pct,isProfileComplete:pct===100}})
   if(updated.count!==1)throw new IdentityProblem(409,'REVIEWED_IDENTITY_CHANGED',fields)}
  const row=await tx.profileIdentityFilings.create({data:{userId,requestKey:key,role:cur.role,changesJson:json,acceptedSupplierReview:b.acceptSupplierVerificationReview,verificationBefore:cur.supplierVerificationStatus,verificationAfter:after}})
  return {data:original(row),created:true}
 })}catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
  result=await db.$transaction(prior);if(!result)throw e}
 if(result.created&&result.data.role==='supplier')invalidateKycCaches();return result
}
