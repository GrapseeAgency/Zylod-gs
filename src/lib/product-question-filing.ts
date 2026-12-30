import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'

type Client = Pick<Prisma.TransactionClient, 'auditLogs'>
type Intent = {productId:string; question:string}
export type AskReceipt = {id:string; productId:string; question:string; askedAt:string}
export class AskFilingError extends Error {
  constructor(readonly code:'filing_changed'|'filing_unavailable'|'filing_not_found', message:string){super(message)}
}
const digest = (values: unknown[]) => createHash('sha256').update(JSON.stringify(values)).digest('hex')
// One fixed PK per actor/key independent of product, under a namespaced audit
// identifier. An exact historical audit row survives question/listing removal.
export const askAuditId = (actorId:string,key:string) => 'qaask-v1-'+digest([actorId,key])
export const askFingerprint = (draft:Intent) => digest([1,draft.productId,draft.question])
export const validAskKey = (key:string) => /^[A-Za-z0-9._:-]{1,128}$/.test(key)
export async function recoverAsk(client:Client,actorId:string,key:string,intent:Intent):Promise<AskReceipt|null>{
  const saved=await client.auditLogs.findUnique({where:{id:askAuditId(actorId,key)},select:{actorId:true,action:true,entityType:true,entityId:true,metadata:true}})
  if(!saved)return null
  if(saved.actorId!==actorId||saved.action!=='qa_asked'||saved.entityType!=='productQas'||!saved.entityId)
    throw new AskFilingError('filing_unavailable','Earlier question receipt cannot be verified.')
  let proof:unknown
  try{proof=JSON.parse(saved.metadata??'')}catch{proof=null}
  if(!proof||typeof proof!=='object'||!('filingVersion' in proof)||proof.filingVersion!==1||!('fingerprint' in proof)||typeof proof.fingerprint!=='string'
    ||!('productId' in proof)||typeof proof.productId!=='string'||!('askedAt' in proof)||typeof proof.askedAt!=='string'||!Number.isFinite(Date.parse(proof.askedAt)))
    throw new AskFilingError('filing_unavailable','Earlier question receipt cannot be verified.')
  if(proof.fingerprint!==askFingerprint(intent)||proof.productId!==intent.productId)
    throw new AskFilingError('filing_changed','That request key already records a different question.')
  return {id:saved.entityId,productId:intent.productId,question:intent.question,askedAt:proof.askedAt}
}
