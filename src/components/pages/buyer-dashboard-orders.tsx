'use client'

import {useWebLocale} from '@/lib/web-locale'
import {useMoneyWords} from './buyer-dashboard-money'

export type DashboardOrder={id:string;orderNumber:string;date:string;paymentStatus:string;totalAmount:number;itemCount:number;supplierCount:number;
  singleSupplierName:string|null;singleLine:{productName:string;variantLabel:string|null;variantSku:string|null;productSku:string|null;recordedSku:string|null;optionEvidence:string}|null;
  shipmentCount:number;shipmentStates:{status:string;count:number}[]}
const paymentLabels:Record<string,[string,string]>={paid:['Paid','পরিশোধিত'],unpaid:['Unpaid','অপরিশোধিত'],partial:['Partially paid','আংশিক পরিশোধিত'],refunded:['Refunded','ফেরত দেওয়া হয়েছে']}
const shipLabels:Record<string,[string,string]>={pending:['Pending','অপেক্ষমাণ'],confirmed:['Confirmed','নিশ্চিত'],packed:['Packed','প্যাক করা হয়েছে'],shipped:['Shipped','পাঠানো হয়েছে'],delivered:['Delivered','পৌঁছে দেওয়া হয়েছে'],cancelled:['Cancelled','বাতিল'],returned:['Returned','ফেরত এসেছে']}
export function BuyerDashboardOrders({orders,open}:{orders:DashboardOrder[];open:(id:string)=>void}){
  const {language}=useWebLocale(),{word,amount,number}=useMoneyWords()
  const day=new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-BD',{dateStyle:'medium',timeZone:'Asia/Dhaka'})
  const translated=(dict:typeof paymentLabels,v:string)=>dict[v]?word(...dict[v]):word('Other recorded state','অন্য নথিভুক্ত অবস্থা')
  return <ul aria-label={word('Recent order records','সাম্প্রতিক অর্ডারের হিসাব')} className="divide-y">{orders.map(order=>{
    const ln=order.singleLine,sku=ln?.variantSku??ln?.recordedSku??ln?.productSku
    return <li key={order.id} className="grid min-w-0 gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <div className="min-w-0"><button type="button" aria-label={word('Open order','অর্ডার খুলুন')+' '+order.orderNumber} onClick={()=>open(order.id)} className="min-h-11 rounded px-1 text-left font-semibold text-primary [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-primary">{order.orderNumber}</button>
        <p className="break-words font-medium">{ln?[ln.productName,ln.variantLabel].filter(Boolean).join(' · '):word('Order lines:','অর্ডার লাইন:')+' '+number(order.itemCount)}</p>
        {ln&&sku&&<p className="text-sm text-muted-foreground break-all">{word('Recorded SKU:','নথিভুক্ত এসকেইউ:')} {sku}</p>}
        {order.itemCount===1&&!ln&&<p className="text-xs text-muted-foreground">{word('Original product label not recorded','অর্ডারকালীন পণ্যের নাম নথিভুক্ত নেই')}</p>}
        <p className="text-xs text-muted-foreground break-words">{order.singleSupplierName?word('Supplier profile:','সরবরাহকারীর প্রোফাইল:')+' '+order.singleSupplierName:word('Suppliers:','সরবরাহকারী:')+' '+number(order.supplierCount)}</p>
      </div>
      <div className="space-y-1 self-center text-sm" aria-label={word('Order and shipment records','অর্ডার ও চালানের হিসাব')}>
        <p>{word('Payment:','পেমেন্ট:')} {translated(paymentLabels,order.paymentStatus)}</p>
        {order.shipmentCount>0?<><p>{word('Shipments:','চালান:')} {number(order.shipmentCount)}</p>
          <ul className="flex flex-wrap gap-1">{order.shipmentStates.map(st=><li key={st.status} className="rounded bg-muted px-2 py-1 text-xs">{translated(shipLabels,st.status)}: {number(st.count)}</li>)}</ul></>:
          <p>{word('No shipment recorded','কোনো চালান নথিভুক্ত নেই')}</p>}
      </div>
      <div className="self-center sm:text-right"><p className="font-semibold tabular-nums">{amount(order.totalAmount)}</p><time dateTime={order.date} className="text-xs text-muted-foreground">{day.format(new Date(order.date))}</time></div>
    </li>})}</ul>
}
