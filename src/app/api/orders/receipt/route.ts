import {NextRequest} from 'next/server'
import {prepareCartIntent} from '../intent'
import {readCheckoutReceipt} from '@/lib/read-checkout-receipt'

export async function POST(request:NextRequest){
  return readCheckoutReceipt(request,prepareCartIntent)
}
