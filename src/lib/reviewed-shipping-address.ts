import {NextRequest,NextResponse} from 'next/server'
import type {Prisma} from '@prisma/client'
import {addressRevision,revisionValid} from './address-book-version'
export class ShippingAddressError extends Error{
 constructor(readonly status:400|409,readonly code:'invalid_shipping_address'|'shipping_address_changed',message:string){super(message)}
}
export function shippingAddressError(error:unknown){
 if(error instanceof ShippingAddressError)return NextResponse.json({error:error.message,code:error.code},{status:error.status,headers:{'Cache-Control':'no-store'}})
 return null
}
export async function selectedShippingAddress(tx:Pick<Prisma.TransactionClient,'addresses'>,buyerId:string,id:string,expected?:string){
 const row=await tx.addresses.findFirst({where:{id,userId:buyerId}})
 if(expected && (!row || addressRevision(row)!==expected))throw new ShippingAddressError(409,'shipping_address_changed','Your selected delivery address changed. Review the current destination before continuing.')
 if(!row)throw new ShippingAddressError(400,'invalid_shipping_address','A valid shipping address belonging to you is required.')
 return row
}
/** A new client must never unknowingly place an order on an older server
 * that would discard its reviewed destination field. These dedicated paths
 * have no first-write compatibility fallback. The underlying handler still
 * parses the original byte stream for quantity, price and receipt checks. */
export async function reviewedAddressOnly(request:NextRequest,run:()=>Promise<Response>){
 const raw=await request.clone().json().catch(()=>null)
 if(!raw || typeof raw.shippingAddressId!=='string' || !revisionValid(raw.expectedShippingAddressRevision))
  return NextResponse.json({error:'A reviewed delivery address is required.',code:'invalid_shipping_address'},{status:400})
 return run()
}
