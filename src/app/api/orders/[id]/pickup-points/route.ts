import {NextRequest} from 'next/server'
import {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {PickupProblem,pickupKey} from '@/lib/supplier-pickup-point'
import {pickupCommand,previousSelection,shipmentPoints,writeShipmentPoint} from '@/lib/shipment-pickup-selection'
import {pickupFail,pickupJson,pickupParty} from '@/lib/pickup-http'
type C={params:Promise<{id:string}>}
export async function GET(r:NextRequest,{params}:C){try{
 const p=await pickupParty(r),{id}=await params,key=pickupKey(r.headers.get('Idempotency-Key'),false),rl=checkRateLimit(r,'shipment-collection-read',180,60_000);if(!rl.ok)return rateLimitResponse(rl)
 return pickupJson({success:true,data:await db.$transaction(tx=>shipmentPoints(tx,p,id,r.nextUrl.searchParams,key))})
}catch(e){return pickupFail(e)}}
export async function POST(r:NextRequest,{params}:C){try{
 const p=await pickupParty(r),{id}=await params,rl=checkRateLimit(r,'shipment-collection-write',60,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const v=pickupCommand.safeParse(await r.json().catch(()=>null));if(!v.success)throw new PickupProblem(422,'REVIEW_SHIPMENT_PICKUP')
 const cmd=v.data,key=pickupKey(r.headers.get('Idempotency-Key'),cmd.action==='select')
 let result;try{result=await checkoutTransaction(true,tx=>writeShipmentPoint(tx,p,id,key,cmd))}catch(e){
 const collision=e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002',changed=e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2025'
 if(changed)throw new PickupProblem(409,'PICKUP_OFFER_CHANGED')
 if(!collision&&!isCheckoutBusy(e))throw e
 if(cmd.action!=='select'||!key){if(collision)throw new PickupProblem(409,'PICKUP_OFFER_CHANGED');throw e}
 result=await db.$transaction(tx=>previousSelection(tx,p,id,key,cmd));if(!result){if(collision)throw new PickupProblem(409,'CURRENT_PICKUP_SELECTION_CHANGED');throw e}}
 return pickupJson({success:true,...result},result.created?201:200)
}catch(e){return pickupFail(e)}}
