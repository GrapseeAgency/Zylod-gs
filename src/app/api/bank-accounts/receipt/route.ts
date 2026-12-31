import type {NextRequest} from 'next/server'
import {originalBankReference} from '@/lib/bank-reference-filing'
export const GET=(request:NextRequest)=>originalBankReference(request)
