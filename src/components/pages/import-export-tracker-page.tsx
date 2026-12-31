'use client'
import {BorderRecords} from '@/components/shipping/border-records'
export function ImportExportTrackerPage({pageParams}:{pageParams?:Record<string,string>}={}){return <BorderRecords mode="trade" pageParams={pageParams}/>}
export default ImportExportTrackerPage
