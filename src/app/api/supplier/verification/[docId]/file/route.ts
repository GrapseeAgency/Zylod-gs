import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'
import { db } from '@/lib/db'
import { readKyc } from '@/lib/kyc-private'

export async function GET(request:NextRequest,{params}:{params:Promise<{docId:string}>}) {
  const auth=await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({error:'Authentication required'},{status:401})
  const {docId}=await params
  const doc=await db.sellerVerificationDocuments.findUnique({where:{id:docId},include:{supplier:{select:{userId:true}}}})
  if (!doc || (auth.user.userType !== 'admin' && auth.user.id !== doc.supplier.userId)) return NextResponse.json({error:'Document not found'},{status:404})
  const file=await readKyc(doc.fileUrl)
  if (!file) return NextResponse.json({error:'Document unavailable; ask for a new secure upload'},{status:404})
  return new NextResponse(new Uint8Array(file.bytes),{headers:{
    'Content-Type':file.mime,'Cache-Control':'private, no-store','Content-Disposition':'inline','X-Content-Type-Options':'nosniff'
  }})
}
