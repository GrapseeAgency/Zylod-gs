'use client'
import {useNavigationStore} from '@/store/navigation-store'
import {ComplaintFilingPage} from '@/components/complaints/complaint-filing'
export function RaiseComplaintPage({pageParams:explicit}:{pageParams?:Record<string,string>}={}){
  const params=useNavigationStore(s=>s.pageParams),p=explicit??params
  return <ComplaintFilingPage orderId={p?.orderId??p?.id??''} subOrderId={p?.subOrderId??''}/>
}

export default RaiseComplaintPage
