'use client'
import {useEffect,useState} from 'react'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {Button} from '@/components/ui/button'
import {AssignedAttemptPage} from '@/components/shared/driver-attempt-panel'
import {readShipment,useShipmentWords} from '@/components/shared/shipment-session-frame'
export function MissedDeliveryPage({pageParams}:{pageParams?:Record<string,string>}={}){
 const stored=useNavigationStore(s=>s.pageParams),actor=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token),p=pageParams??stored,order=p.orderId||p.id||''
 if(order&&p.subOrderId)return <AssignedAttemptPage order={order} sub={p.subOrderId} expected={p.assignmentId??''}/>
 return <Picker key={JSON.stringify([order,actor,token])} order={order}/>
}
function Picker({order}:{order:string}){
 const nav=useNavigationStore(s=>s.navigate),{w}=useShipmentWords(),[ships,setShips]=useState<{id:string}[]|null>(null),[bad,err]=useState(false),[version,next]=useState(0)
 useEffect(()=>{if(!order)return;let live=true;err(false);readShipment<{orderId:string;subOrders:{id:string}[]}>('/api/orders/'+encodeURIComponent(order)+'/track').then(x=>{if(live){if(x.orderId!==order||!Array.isArray(x.subOrders))throw Error();setShips(x.subOrders)}}).catch(()=>{if(live)err(true)});return()=>{live=false}},[order,version])
 return <main className="mx-auto max-w-xl space-y-3 px-4 py-6"><h1 className="text-xl font-semibold">{w('Choose a shipment to view attempt reports','চেষ্টার প্রতিবেদন দেখতে চালান বেছে নিন')}</h1><p>{w('Opening this page is not evidence of a missed delivery.','এই পৃষ্ঠা খোলা ব্যর্থ ডেলিভারির প্রমাণ নয়।')}</p>{bad?<Button onClick={()=>next(x=>x+1)}>{w('Retry shipment list','চালানের তালিকা আবার দেখুন')}</Button>:order&&!ships?<p>{w('Loading shipments…','চালান লোড হচ্ছে…')}</p>:ships?.length?<ul>{ships.map(s=><li key={s.id}><Button className="min-h-11 max-w-full break-all whitespace-normal" variant="outline" onClick={()=>nav('missed-delivery',{orderId:order,subOrderId:s.id})}>{s.id}</Button></li>)}</ul>:<Button onClick={()=>nav('orders')}>{w('Open my orders','আমার অর্ডার খুলুন')}</Button>}</main>
}
export default MissedDeliveryPage
