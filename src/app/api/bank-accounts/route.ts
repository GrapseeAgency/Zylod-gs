import { bankReference, parseBankReference } from '@/lib/saved-bank-reference'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { financialAudit, maskAccount } from '@/lib/financial-audit'

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id
    const accounts = await db.paymentMethods.findMany({
      where: { userId, type: 'bank' },
      orderBy: [{ isDefault:'desc' },{createdAt:'desc'},{id:'asc'}],
    })

    return NextResponse.json({
      success: true,
      data: accounts.map(bankReference),
    },{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Bank accounts GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'banks-create', 10, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const userId = auth.user.id
    const fields=parseBankReference(await request.json().catch(()=>null))
    if(!fields) return NextResponse.json({error:'Enter the bank, account number and holder name. Check the reference fields.'},{status:400})
    const {bankName,accountNumber,accountHolderName,branchName,routingNumber,isDefault}=fields
    const result=await db.$transaction(async tx=>{
      const reference={userId,type:'bank',label:bankName,accountNumber,holderName:accountHolderName,cardNetwork:branchName||null,expiry:routingNumber||null}
      const existing=await tx.paymentMethods.findFirst({where:reference,orderBy:[{createdAt:'asc'},{id:'asc'}]})
      // A repeated identical save reads the existing record. A preference change
      // is separate and explicit; replay must not overwrite a later selection.
      if(existing) return {row:existing,created:false}
      if(isDefault) await tx.paymentMethods.updateMany({where:{userId,type:'bank',isDefault:true},data:{isDefault:false}})
      return {row:await tx.paymentMethods.create({data:{...reference,isDefault}}),created:true}
    })
    const newAccount=result.row
    if(result.created) await financialAudit({
      actorId: userId,
      action: 'financial_method_added',
      methodId: newAccount.id,
      summary: { method: 'bank', bankName: newAccount.label, accountMasked: maskAccount(newAccount.accountNumber), isDefault: newAccount.isDefault },
    })

    return NextResponse.json({
      success: true,
      message: result.created?'Bank reference saved. No bank verification or transfer was performed.':'Matching saved reference found. Its preference was unchanged.',
      created:result.created,
      data: bankReference(newAccount),
    },{status:result.created?201:200,headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Bank accounts POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
