import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { ledgerRow } from '@/lib/wallet-ledger-read'
import type { Prisma } from '@prisma/client'

const invalid=(reason:string)=>NextResponse.json({error:reason},{status:400})
function positive(raw:string|null,otherwise:number,max:number) {
  if(raw===null)return otherwise
  if(!/^[1-9]\d*$/.test(raw))return null
  const n=Number(raw);return Number.isSafeInteger(n) && n<=max?n:null
}
function dhakaDay(raw:string|null):number|null{
  if(!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw))return null
  const t=Date.parse(raw+'T00:00:00.000Z')
  return Number.isFinite(t) && new Date(t).toISOString().slice(0,10)===raw?t-6*3600000:null
}
export async function GET(request:NextRequest){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated || !auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  try{
    const q=request.nextUrl.searchParams, cursorMode=q.get('paging')==='cursor'
    const limit=positive(q.get('limit'),20,100),page=positive(q.get('page'),1,1000000)
    if(!limit || !page || (cursorMode && page!==1))return invalid('Invalid ledger page')
    const type=q.get('type')?.trim(),search=q.get('search')?.trim(),direction=q.get('direction')
    if((type?.length??0)>80 || (search?.length??0)>160 || (direction && !['all','credit','debit','zero'].includes(direction)))return invalid('Invalid ledger filter')
    const from=q.get('from'),to=q.get('to'),start=dhakaDay(from),end=dhakaDay(to)
    if((from!==null&&start===null)||(to!==null&&end===null)||(start!==null&&end!==null&&start>end))return invalid('Invalid Dhaka date range')
    const anchor=q.get('cursor'),before=q.get('before'),anchorDate=new Date(before||'')
    if((anchor!==null||before!==null)&&(!cursorMode||!anchor||anchor.length>180||!Number.isFinite(anchorDate.getTime())||anchorDate.toISOString()!==before))return invalid('Invalid ledger cursor')
    const wallet=await db.wallets.findUnique({where:{userId:auth.user.id},select:{id:true,currency:true}})
    const position={hasMore:false,nextCursor:null as string|null,nextBefore:null as string|null}
    if(!wallet)return NextResponse.json({success:true,data:{transactions:[],total:0,page,limit,totalPages:0,currency:null,currencyScope:'current_wallet_only',...position}})
    const filters:Prisma.walletTransactionsWhereInput={walletId:wallet.id}
    if(type && type!=='all')filters.type=type
    if(search)filters.OR=[{id:{contains:search}},{description:{contains:search}},{relatedEntityId:{contains:search}}]
    if(direction && direction!=='all')filters.amount=direction==='credit'?{gt:0}:direction==='debit'?{lt:0}:0
    if(start!==null||end!==null)filters.createdAt={...(start!==null?{gte:new Date(start)}:{}),...(end!==null?{lt:new Date(end+86400000)}:{})}
    const seek=anchor?{OR:[{createdAt:{lt:anchorDate}},{createdAt:anchorDate,id:{lt:anchor}}]}:null
    const [batch,total]=await Promise.all([
      db.walletTransactions.findMany({where:seek?{AND:[filters,seek]}:filters,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:cursorMode?0:(page-1)*limit,take:limit+(cursorMode?1:0)}),
      db.walletTransactions.count({where:filters}),
    ])
    const rows=batch.slice(0,limit)
    if(cursorMode && batch.length>limit){const last=rows[rows.length-1];position.hasMore=true;position.nextCursor=last.id;position.nextBefore=last.createdAt.toISOString()}
    return NextResponse.json({success:true,data:{transactions:rows.map(ledgerRow),total,page,limit,totalPages:Math.ceil(total/limit),currency:wallet.currency,currencyScope:'current_wallet_only',...position}})
  }catch{return NextResponse.json({error:'Could not read wallet history'},{status:500})}
}
