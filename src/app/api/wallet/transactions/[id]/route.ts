import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { ledgerRow, walletLedgerEvidence } from '@/lib/wallet-ledger-read'

export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  const auth=await authenticateRequest(request)
  if(!auth.authenticated || !auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  try{
    const {id}=await params
    const t=await db.walletTransactions.findFirst({where:{id,wallet:{userId:auth.user.id}},include:{wallet:{select:{currency:true}}}})
    if(!t)return NextResponse.json({error:'Transaction not found'},{status:404})
    const evidence=await walletLedgerEvidence(t,auth.user.id,t.wallet.currency)
    return NextResponse.json({success:true,data:{...ledgerRow(t,t.wallet.currency),
      referenceNumber:t.id,fee:evidence.fee,paymentMethod:evidence.paymentMethod,evidence}})
  }catch{return NextResponse.json({error:'Could not read this wallet entry'},{status:500})}
}
