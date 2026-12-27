import { NextResponse } from 'next/server'
export async function POST(){
  return NextResponse.json({error:'Create your supplier account first, then use the authenticated verification upload.',code:'KYC_PRIVATE_UPLOAD_REQUIRED'},{status:410})
}
