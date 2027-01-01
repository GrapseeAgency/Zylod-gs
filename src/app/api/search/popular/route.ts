import {NextRequest,NextResponse} from 'next/server'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
// Legacy popularSearches rows contain private typed/voice inputs of unknown
// provenance. Do not publish any of that table, including text/counts/dates.
export async function GET(r:NextRequest){
 const q=r.nextUrl.searchParams,raw=q.get('limit'),limit=raw===null?20:Number(raw);if(!Number.isSafeInteger(limit)||limit<1||limit>50)return NextResponse.json({code:'INVALID_LIMIT'},{status:400})
 try{const items=await db.categories.findMany({where:{isActive:true,...(q.has('category')?{id:q.get('category')??''}:{})},orderBy:[{sortOrder:'asc'},{name:'asc'},{id:'asc'}],take:limit,select:{id:true,name:true,slug:true}})
  return NextResponse.json({success:true,data:[],total:0,trendStatus:'no_approved_public_source',discovery:{source:'published_catalog_categories',items},publicQueryPublished:false})
 }catch{return NextResponse.json({error:'Could not read public discovery.'},{status:503})}
}
export async function POST(r:NextRequest){
 const cap=checkRateLimit(r,'search-popular',60,60000);if(!cap.ok)return rateLimitResponse(cap)
 return NextResponse.json({code:'PUBLIC_TREND_SOURCE_UNAVAILABLE',publicQueryPublished:false},{status:503})
}
