'use client'
import {BorderRecords} from '@/components/shipping/border-records'
export function InternationalShippingPage({pageParams}:{pageParams?:Record<string,string>}={}){return <BorderRecords mode="inquiry" pageParams={pageParams}/>}
export default InternationalShippingPage
