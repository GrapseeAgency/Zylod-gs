import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {PickupProblem} from '@/lib/supplier-pickup-point'
import type {PickupActor} from '@/lib/shipment-pickup-selection'
export const pickupJson=(b:unknown,status=200)=>NextResponse.json(b,{status,headers:{'Cache-Control':'private, no-store'}})
export function pickupFail(e:unknown){return e instanceof PickupProblem?pickupJson({error:e.code,code:e.code},e.status):pickupJson({error:'Collection point could not be confirmed. Reopen the original before filing again.',code:'PICKUP_UNAVAILABLE'},503)}
export async function pickupParty(r:NextRequest,supplierOnly=false):Promise<PickupActor>{
 const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new PickupProblem(401,'SIGN_IN_REQUIRED')
 const role=a.user.userType;if(role!=='supplier'&&(role!=='buyer'||supplierOnly))throw new PickupProblem(403,supplierOnly?'SUPPLIER_ONLY':'SHIPMENT_PARTICIPANTS_ONLY')
 return {id:a.user.id,role}
}
