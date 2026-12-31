import type {NextRequest} from 'next/server'
import {fileBankReference} from '@/lib/bank-reference-filing'
export const POST=(request:NextRequest)=>fileBankReference(request,true)
