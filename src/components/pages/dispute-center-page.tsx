'use client'
import {useNavigationStore} from '@/store/navigation-store'
import {ComplaintFilingPage} from '@/components/complaints/complaint-filing'
export function DisputeCenterPage({pageParams:explicit}:{pageParams?:Record<string,string>}={}){
 const params=useNavigationStore(s=>s.pageParams)
 const p=explicit??params
 return <ComplaintFilingPage orderId={p?.orderId??''} subOrderId={p?.subOrderId??''}/>
}
export default DisputeCenterPage
