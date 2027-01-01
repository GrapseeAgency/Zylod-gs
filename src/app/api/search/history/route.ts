import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

import {recordPrivateSearch,privateHistoryPosition,historyPosition,retainedSearches} from '@/lib/private-search-history'

const VALID_SEARCH_TYPES = ['text', 'voice', 'image', 'qr', 'barcode']

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  try {
    const owner=auth.user.id,q=request.nextUrl.searchParams,raw=q.get('limit'),item=q.get('itemId'),limit=raw===null?30:Number(raw),type=q.get('type')
    if([...q.keys()].some(k=>!['limit','itemId','type','after'].includes(k)||q.getAll(k).length!==1)||!Number.isSafeInteger(limit)||limit<1||limit>50||(item!==null&&(!item||item.length>190||q.has('after')||raw!==null))||(type!==null&&!VALID_SEARCH_TYPES.includes(type)))return NextResponse.json({code:'INVALID_PRIVATE_HISTORY_QUERY'},{status:400})
    let pos;try{pos=privateHistoryPosition(q.get('after'),owner,'search:'+String(type??'all'))}catch{return NextResponse.json({code:'INVALID_PRIVATE_HISTORY_POSITION'},{status:400})}
    const filter={userId:owner,...(type?{searchType:type}:{})}
    const [total,rows]=await db.$transaction([db.searchHistory.count({where:filter}),db.searchHistory.findMany({where:{...filter,...(item?{id:item}:{}),...(pos?{OR:[{createdAt:{lt:pos.date}},{createdAt:pos.date,id:{lt:pos.id}}]}:{})},orderBy:[{createdAt:'desc'},{id:'desc'}],take:item?1:limit+1})])
    if(item&&!rows.length)return NextResponse.json({code:'HISTORY_ITEM_NOT_FOUND'},{status:404,headers:{'Cache-Control':'private, no-store'}})
    const page=rows.slice(0,limit),end=page.at(-1)
    return NextResponse.json({success:true,data:page.map(row=>({...row,resultCountEvidence:"not_independently_verified"})),meta:{ownerId:owner,scope:'private_account_searches',retentionLimit:retainedSearches,totalMatching:total,next:rows.length>limit&&end?historyPosition(owner,'search:'+String(type??'all'),end,end.createdAt):null,publicSearchPublished:false}},{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('SearchHistory GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'search-history-record', 120, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }
    const query = typeof body.query === 'string' ? body.query.trim() : ''
    if (query.length === 0 || query.length>200) {
      return NextResponse.json({ error: 'query is required' }, { status: 400 })
    }
    // The schema column is a 1:1 with the model comment: text | voice | image | qr | barcode
    if(body.searchType!==undefined&&!VALID_SEARCH_TYPES.includes(body.searchType))return NextResponse.json({code:'INVALID_SEARCH_TYPE'},{status:422})
    const searchType =
      typeof body.searchType === 'string' && VALID_SEARCH_TYPES.includes(body.searchType)
        ? body.searchType
        : 'text'
    const resultCount =
      typeof body.resultCount === 'number' && Number.isSafeInteger(body.resultCount) && body.resultCount >= 0 && body.resultCount<=2147483647
        ? Math.floor(body.resultCount)
        : 0
    const selectedItemId = typeof body.selectedItemId === 'string' && body.selectedItemId.length > 0 ? body.selectedItemId : null
    const selectedItemType =
      typeof body.selectedItemType === 'string' &&
      ['product', 'supplier', 'category'].includes(body.selectedItemType)
        ? body.selectedItemType
        : null
    const filters = typeof body.filters === 'string' && body.filters.length > 0 ? body.filters.slice(0, 2000) : null

    const row=await recordPrivateSearch(auth.user.id,{query,searchType,resultCount,selectedItemId,selectedItemType,filters})
    return NextResponse.json({ success: true, data: row }, { status: 201 })
  } catch (error) {
    console.error('SearchHistory POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'search-history-clear', 20, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { searchParams } = new URL(request.url)
    const term = searchParams.get('term')
    if([...searchParams.keys()].some(k=>k!=='term')||searchParams.getAll('term').length>1||term!==null&&!term.trim())return NextResponse.json({code:'REVIEW_EXACT_HISTORY_SELECTION'},{status:400})
    if (term) {
      await db.searchHistory.deleteMany({ where: { userId: auth.user.id, query: term } })
    } else {
      await db.searchHistory.deleteMany({ where: { userId: auth.user.id } })
    }
    return NextResponse.json({ success: true, message: 'Search history cleared' })
  } catch (error) {
    console.error('SearchHistory DELETE error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
