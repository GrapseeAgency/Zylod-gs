import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {PhotoProblem,type PhotoParty} from '@/lib/driver-shipment-photo'
export const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}})
export async function party(r:NextRequest):Promise<PhotoParty>{
 const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new PhotoProblem(401,'SIGN_IN_REQUIRED')
 const role=a.user.userType;if(role!=='buyer'&&role!=='driver')throw new PhotoProblem(403,'SHIPMENT_PARTICIPANTS_ONLY')
 return {id:a.user.id,role}
}
export function arg(r:NextRequest,key:string){
 const values=r.nextUrl.searchParams.getAll(key);if(values.length!==1||!values[0])throw new PhotoProblem(400,key==='subOrderId'?'SHIPMENT_REQUIRED':'PHOTO_GRANT_REQUIRED')
 return values[0]
}
export function fail(e:unknown){return e instanceof PhotoProblem?json({error:e.code,code:e.code},e.status):json({error:'Private driver photo unavailable. Check the original filing before uploading again.',code:'DRIVER_PHOTO_UNAVAILABLE'},503)}
