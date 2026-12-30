import {NextRequest,NextResponse} from 'next/server'
import {POST as uploadPhoto} from '../route'

/** Older servers have no such endpoint: never fall back to their unkeyed public photo write. */
export async function POST(request:NextRequest){
  const key=request.headers.get('Idempotency-Key')
  if(!key)return NextResponse.json({error:'A photo upload key is required'},{status:400})
  return uploadPhoto(request)
}
