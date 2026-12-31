import type {Prisma} from '@prisma/client'
import {hasVerifiedContact} from './account-contact-evidence'
export class CodContactRequired extends Error{readonly code='COD_VERIFICATION_REQUIRED';constructor(){super('Cash on Delivery requires a verified email or phone recorded on your account.')}}
export async function requireNewCodContact(tx:Prisma.TransactionClient,id:string){const u=await tx.users.findUnique({where:{id},select:{email:true,phone:true,isEmailVerified:true,isPhoneVerified:true}})
 if(!hasVerifiedContact(u))throw new CodContactRequired()}
