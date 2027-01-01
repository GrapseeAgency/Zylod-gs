import {NextRequest} from 'next/server'
import {supplierListingHttp} from '@/lib/supplier-listing-http'
export const POST=(r:NextRequest)=>supplierListingHttp(r,'review')
