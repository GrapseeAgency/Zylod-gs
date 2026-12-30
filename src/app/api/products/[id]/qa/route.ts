import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { askAuditId, askFingerprint, recoverAsk, validAskKey, AskFilingError } from '@/lib/product-question-filing'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { persistNotification, broadcastPersistedNotification } from '@/lib/notifications'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { questionMatches, recordedAnswerRoles } from '@/lib/product-question-filter'
import { questionWindow, nextQuestionCursor } from '@/lib/product-question-window'

const askSchema = z.object({ question: z.string().trim().min(5).max(500), recoverOnly:z.boolean().optional() }).strict()
const answerSchema = z.object({ qaId: z.string().trim().min(1).max(64), answer: z.string().trim().min(2).max(2000) }).strict()
const productFacts = { id:true, name:true, isActive:true, isApproved:true, supplier:{select:{id:true,userId:true}} } as const
const privateHeaders = { 'Cache-Control':'private, no-store' }
class QuestionError extends Error { constructor(readonly status:number, message:string) { super(message) } }
const missing = () => new QuestionError(404,'Product not found')
function failure(error:unknown) {
  if (error instanceof AskFilingError) return NextResponse.json({error:error.message,code:error.code},{status:409,headers:privateHeaders})
  if (error instanceof QuestionError) return NextResponse.json({error:error.message},{status:error.status,headers:privateHeaders})
  if (isCheckoutBusy(error)) return NextResponse.json({error:'Product questions are temporarily busy. Refresh the list before retrying.'},{status:503,headers:{...privateHeaders,'Retry-After':'2'}})
  console.error('Product question request failed:', error instanceof Error ? error.name : 'unknown error')
  return NextResponse.json({error:'Internal server error'},{status:500,headers:privateHeaders})
}

export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  const rl=checkRateLimit(request,'product-qa-public',120,60_000)
  if(!rl.ok)return rateLimitResponse(rl)
  try {
    const {id}=await params
    const auth=await authenticateRequest(request)
    const actor=auth.authenticated ? auth.user : null
    const result=await db.$transaction(async tx=>{
      const product=await tx.products.findUnique({where:{id},select:productFacts})
      const canAnswer=Boolean(actor && product && (actor.userType==='admin' || actor.id===product.supplier.userId))
      if(!product || ((!product.isActive || !product.isApproved) && !canAnswer))throw missing()
      const window=questionWindow(request.nextUrl.searchParams,id)
      if(!window)throw new QuestionError(400,'Invalid product question page. Reload the archive.')
      const {archive,limit,after,filter}=window
      const matches=archive?await questionMatches(tx,id,filter,limit,after):null
      const rows=await tx.productQas.findMany({
        where:{productId:id,...(matches?{id:{in:matches.ids.slice(0,limit)}}:{})},
        orderBy:[{createdAt:'desc'},{id:'desc'}],take:limit,
        select:{id:true,question:true,answer:true,answeredBy:true,answeredAt:true,createdAt:true,helpful:true,
          user:{select:{buyerProfile:{select:{fullName:true,businessName:true}},supplierProfile:{select:{companyName:true}}}}},
      })
      const page=rows, hasMore=Boolean(matches && matches.ids.length>limit)
      const roles=await recordedAnswerRoles(tx,id,page)
      const data=page.map(qa=>({id:qa.id,question:qa.question,askedBy:qa.user.buyerProfile?.fullName || qa.user.buyerProfile?.businessName || qa.user.supplierProfile?.companyName || 'Anonymous',
        askedAt:qa.createdAt.toISOString(),answer:qa.answer,answeredAt:qa.answeredAt?.toISOString()??null,answeredByRole:roles.get(qa.id)??null,helpful:qa.helpful}))
      return {success:true,canAnswer,count:data.length,data,...(matches ? {
        product:{id:product.id,name:product.name},total:await tx.productQas.count({where:{productId:id}}),matching:matches.matching,counts:matches.counts,hasMore,nextCursor:hasMore?nextQuestionCursor(id,page[page.length-1],filter):null,
      } : {})}
    })
    return NextResponse.json(result,{headers:privateHeaders})
  } catch(error){return failure(error)}
}

export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated || !auth.user) return NextResponse.json({error:auth.error || 'Authentication required'},{status:401})
  const actor=auth.user
  try{
    const {id}=await params, body=await request.json().catch(()=>null)
    if(!body || typeof body!=='object') throw new QuestionError(400,'Invalid request body')
    const isAnswer='qaId' in body || 'answer' in body
    const key=request.headers.get('Idempotency-Key')
    if(key!==null && (isAnswer || !validAskKey(key))) throw new QuestionError(400,'A valid request key applies only to a new question or its receipt.')
    const parsed=isAnswer?answerSchema.safeParse(body):askSchema.safeParse(body)
    if(!parsed.success)return NextResponse.json({error:'Invalid '+(isAnswer?'answer':'question')+' payload',issues:parsed.error.flatten().fieldErrors},{status:400})
    const input=parsed.data
    const intent='question' in input?{productId:id,question:input.question}:null
    if('recoverOnly' in input && input.recoverOnly && !key) throw new QuestionError(400,'Receipt recovery requires its original request key.')
    const replay=(data:NonNullable<Awaited<ReturnType<typeof recoverAsk>>>)=>NextResponse.json({success:true,replayed:true,data},{status:200,headers:privateHeaders})
    if(key && intent){
      const limit=checkRateLimit(request,'product-qa-receipt',120,60_000)
      if(!limit.ok)return rateLimitResponse(limit)
      const receipt=await recoverAsk(db,actor.id,key,intent)
      if(receipt)return replay(receipt)
      if('recoverOnly' in input && input.recoverOnly) throw new AskFilingError('filing_not_found','No receipt exists for this question filing.')
    }
    const rl=checkRateLimit(request,isAnswer?'product-qa-answer':'product-qa-ask',isAnswer?10:5,60_000)
    if(!rl.ok)return rateLimitResponse(rl)
    // Only persisted facts, audit and preference-aware in-app notice inside
    // this transaction. A missing audit must not leave a published question.
    const write=()=>checkoutTransaction(Boolean(key),async tx=>{
      if(key && intent){const receipt=await recoverAsk(tx,actor.id,key,intent);if(receipt)return {kind:'replayed' as const,data:receipt}}
      const product=await tx.products.findUnique({where:{id},select:productFacts})
      if(!product)throw missing()
      const visible=product.isActive && product.isApproved
      if('answer' in input){
        const owner=actor.id===product.supplier.userId,admin=actor.userType==='admin'
        if(!owner && !admin)throw visible?new QuestionError(403,"Only the product's supplier can answer questions"):missing()
        const qa=await tx.productQas.findFirst({where:{id:input.qaId,productId:id},select:{id:true,userId:true,answer:true}})
        if(!qa)throw new QuestionError(404,'Question not found')
        const answeredAt=new Date()
        const write=await tx.productQas.updateMany({where:{id:qa.id,productId:id,answer:null},data:{answer:input.answer,answeredBy:actor.id,answeredAt}})
        if(!write.count)throw new QuestionError(409,'This question is already answered')
        await tx.auditLogs.create({data:{actorId:actor.id,action:'qa_answered',entityType:'productQas',entityId:qa.id,metadata:JSON.stringify({productId:id,byAdmin:admin&&!owner})}})
        const notice=await persistNotification(tx,{userId:qa.userId,type:'chat',title:'Your question was answered — '+product.name,body:input.answer.slice(0,200),relatedEntityId:id})
        return {kind:'answered' as const,visible,notice,data:{id:qa.id,answeredAt:answeredAt.toISOString()}}
      }
      if(!visible)throw missing()
      const qa=await tx.productQas.create({data:{productId:id,userId:actor.id,question:input.question}})
      await tx.auditLogs.create({data:{...(key?{id:askAuditId(actor.id,key)}:{}),actorId:actor.id,action:'qa_asked',entityType:'productQas',entityId:qa.id,
        metadata:JSON.stringify(key && intent ? {productId:id,filingVersion:1,fingerprint:askFingerprint(intent),askedAt:qa.createdAt.toISOString()} : {productId:id})}})
      const notice=await persistNotification(tx,{userId:product.supplier.userId,type:'chat',title:'New question on '+product.name,body:input.question.slice(0,200),relatedEntityId:id})
      return {kind:'asked' as const,visible,notice,supplierId:product.supplier.id,data:{id:qa.id,...(key?{productId:id}:{}),question:qa.question,askedAt:qa.createdAt.toISOString()}}
    })
    let saved:Awaited<ReturnType<typeof write>>
    try{saved=await write()}catch(error){
      if(key && intent && (isCheckoutBusy(error)||(error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002'))){
        const receipt=await recoverAsk(db,actor.id,key,intent)
        if(receipt)return replay(receipt)
      }
      throw error
    }
    if(saved.kind==='replayed')return replay(saved.data)
    if(saved.notice)broadcastPersistedNotification(saved.notice)
    const pending:Promise<unknown>[]=[]
    if(saved.visible)pending.push(broadcastToRoom('product:'+id,'product:qa',{productId:id,action:saved.kind,qaId:saved.data.id}))
    if(saved.kind==='asked')pending.push(broadcastToRoom('seller:'+saved.supplierId,'qa:new',{productId:id,qaId:saved.data.id,question:saved.data.question}))
    await Promise.allSettled(pending)
    return NextResponse.json({success:true,data:saved.data,...(key?{replayed:false}:{})},{status:saved.kind==='asked'?201:200,headers:privateHeaders})
  } catch(error){return failure(error)}
}
