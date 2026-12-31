'use client'
import {BorderRecords} from '@/components/shipping/border-records'
export function FreightTrackingPage({pageParams}:{pageParams?:Record<string,string>}={}){return <BorderRecords mode="freight" pageParams={pageParams}/>}
export default FreightTrackingPage
