import { bankReference } from '@/lib/saved-bank-reference'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import {fileBankReference} from '@/lib/bank-reference-filing'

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

export const POST=(request:NextRequest)=>fileBankReference(request,false)
