import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import {recordPrivateSearch} from '@/lib/private-search-history'
import { authenticateRequest } from '@/lib/auth'

/**
 * POST /api/search/voice
 * Keeps a submitted transcript only in the signed-in account history, never in public suggestions.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    const body = await request.json()
    const query = typeof body?.query==='string'?body.query.trim():''

    if (!query||query.length>200) {
      return NextResponse.json({ error: 'Query is required' }, { status: 400 })
    }

    const rl = checkRateLimit(request, 'search-voice', 20, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    const owner=auth.authenticated?auth.user?.id:null
    if(owner)await recordPrivateSearch(owner,{query,searchType:'voice',resultCount:0,selectedItemId:null,selectedItemType:null,filters:null})

    return NextResponse.json({
      success: true,
      message: owner?'Saved in your private search history.':'Not saved to an account.',
      savedPrivately:Boolean(owner),publicSearchPublished:false,
      query
    })
  } catch (error) {
    console.error('Voice search error:', error)
    return NextResponse.json({ error: 'Failed to process voice search' }, { status: 500 })
  }
}
