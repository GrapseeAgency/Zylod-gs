import type {NextRequest} from 'next/server'
import {listAddresses,legacyAddressWrite} from '@/lib/address-book-http'
export const GET=(request:NextRequest)=>listAddresses(request,true)
export const POST=(request:NextRequest)=>legacyAddressWrite(request,'create',null,true)
