import type {NextRequest} from 'next/server'
import {listAddresses,legacyAddressWrite} from '@/lib/address-book-http'
type Context={params:Promise<{id:string}>}
export const GET=async(request:NextRequest,context:Context)=>listAddresses(request,false,(await context.params).id)
export const PUT=async(request:NextRequest,context:Context)=>legacyAddressWrite(request,'edit',(await context.params).id,false)
export const DELETE=async(request:NextRequest,context:Context)=>legacyAddressWrite(request,'delete',(await context.params).id,false)
