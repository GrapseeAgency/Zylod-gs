import {createHash} from 'node:crypto'
import {NextResponse} from 'next/server'
import type {Prisma} from '@prisma/client'
import {db} from '@/lib/db'

export type RootDraft={productId:string;rating:number;title:string;comment:string;durability:string;images:string[]}
type Saved={productId:string;reviewId:string;fingerprint:string;verifiedPurchase:boolean;filedAt:Date}
type Client=Pick<Prisma.TransactionClient,'rootReviewFilingReceipts'>
export const validRootKey=(s:string)=>/^[a-zA-Z0-9._:-]{1,128}$/.test(s)
export const rootHash=(d:RootDraft)=>createHash('sha256').update(JSON.stringify([1,d.productId,d.rating,d.title,d.comment,d.durability,d.images])).digest('hex')
export class RootFilingChanged extends Error {}
export function rootReceipt(r:Saved,d:RootDraft){return {id:r.reviewId,...d,verifiedPurchase:r.verifiedPurchase,createdAt:r.filedAt.toISOString()}}
export async function existingRootReceipt(buyerId:string,key:string,d:RootDraft,hash:string,client:Client=db){
 const saved=await client.rootReviewFilingReceipts.findUnique({where:{buyerId_requestKey:{buyerId,requestKey:key}}})
 if(!saved)return null
 if(saved.productId!==d.productId||saved.fingerprint!==hash)throw new RootFilingChanged()
 return rootReceipt(saved,d)
}
export const respondRoot=(data:ReturnType<typeof rootReceipt>,replayed:boolean)=>NextResponse.json({success:true,data,replayed},{status:replayed?200:201,headers:{'Cache-Control':'no-store'}})
