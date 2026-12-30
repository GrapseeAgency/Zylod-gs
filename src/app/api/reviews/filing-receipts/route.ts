import {NextRequest,NextResponse} from 'next/server'
import {validRootKey} from '@/lib/root-review-filing'
import {POST as fileReview} from '../route'

/** Versioned native write/recovery entry. A legacy deployment cannot interpret a lookup as a new review. */
export async function POST(request:NextRequest){
  const key=request.headers.get('Idempotency-Key')
  if(!key||!validRootKey(key))return NextResponse.json({error:'A review filing key is required'},{status:400})
  return fileReview(request)
}
