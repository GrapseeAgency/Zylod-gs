import { NextResponse } from 'next/server'
export function proxy(){ return new NextResponse('Not found',{status:404}) }
export const config={matcher:['/uploads/kyc/:path*','/uploads/verification/:path*']}
