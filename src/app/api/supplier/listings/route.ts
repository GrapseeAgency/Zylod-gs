import {NextRequest} from 'next/server'
import {supplierListingHttp} from '@/lib/supplier-listing-http'
export const GET=(r:NextRequest)=>supplierListingHttp(r,'register')
