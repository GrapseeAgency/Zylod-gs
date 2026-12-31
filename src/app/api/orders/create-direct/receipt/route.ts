import {NextRequest} from 'next/server'
import {prepareDirectIntent} from '../intent'
import {readCheckoutReceipt} from '@/lib/read-checkout-receipt'

export async function POST(request:NextRequest){
  return readCheckoutReceipt(request,prepareDirectIntent)
}
