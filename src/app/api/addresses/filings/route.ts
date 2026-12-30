import type {NextRequest} from 'next/server'
import {fileAddress} from '@/lib/address-book-http'
/** Dedicated endpoint, deliberately not an old client’s create path. */
export const POST=(request:NextRequest)=>fileAddress(request)
