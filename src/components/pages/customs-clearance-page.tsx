'use client'
import {BorderRecords} from '@/components/shipping/border-records'
export function CustomsClearancePage({pageParams}:{pageParams?:Record<string,string>}={}){return <BorderRecords mode="customs" pageParams={pageParams}/>}
export default CustomsClearancePage
