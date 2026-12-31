import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
// Provider disconnection must never delete an unrelated owner-declared contact handle.
export async function DELETE(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return NextResponse.json({error:'Sign in required.'},{status:401});const rl=checkRateLimit(r,'profile-provider-disconnect',15,60000);if(!rl.ok)return rateLimitResponse(rl);return NextResponse.json({error:'Provider disconnect is unavailable. No sign-in or saved contact handle was changed.',code:'PROVIDER_DISCONNECT_UNAVAILABLE'},{status:501,headers:{'Cache-Control':'private, no-store'}})}
