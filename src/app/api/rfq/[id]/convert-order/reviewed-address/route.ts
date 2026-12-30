import type {NextRequest} from 'next/server'
import {reviewedAddressOnly} from '@/lib/reviewed-shipping-address'
import {POST as submit} from '../route'
export const POST=(request:NextRequest,context:{params:Promise<{id:string}>})=>reviewedAddressOnly(request,()=>submit(request,context))
