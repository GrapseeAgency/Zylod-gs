'use client'

import {useState} from 'react'
import {ArrowLeft, FileText} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {useNavigationStore} from '@/store/navigation-store'
import {useStatementArchive} from '@/hooks/use-statement-archive'
import {useWebLocale} from '@/lib/web-locale'

const filters=[
  ['all','All orders','সব অর্ডার'], ['awaiting_payment','Unpaid','অপরিশোধিত'],
  ['partial','Partially paid','আংশিক পরিশোধিত'], ['paid','Paid','পরিশোধিত'], ['refunded','Refunded','ফেরত দেওয়া হয়েছে'],
] as const

export function SellerTaxInvoicesPagePage(){
  const {navigate,goBack}=useNavigationStore()
  const {language}=useWebLocale()
  const bn=language==='bn', label=(en:string,bengali:string)=>bn?bengali:en
  const [filter,setFilter]=useState<string>('all')
  const a=useStatementArchive(filter,true)
  const format=new Intl.NumberFormat(bn?'bn-BD':'en-BD',{minimumFractionDigits:2,maximumFractionDigits:2})
  const cash=(n:number)=>'৳'+format.format(n)
  const orderState=(status:string)=>{const f=filters.find(x=>x[0]===(['unpaid','pending'].includes(status)?'awaiting_payment':status));return f?f[bn?2:1]:status}
  return <main className="mx-auto min-h-screen max-w-3xl px-4 py-5 pb-24 space-y-4" lang={bn?'bn':'en'}>
    <div className="flex items-center gap-2"><Button variant="ghost" onClick={goBack} aria-label={label('Back','ফিরুন')}><ArrowLeft/></Button>
      <h1 className="text-xl font-bold">{label('Supplier order statements','সরবরাহকারীর অর্ডার বিবরণী')}</h1></div>
    <p className="text-sm text-muted-foreground">{label('Charges for your shipments only. The payment status belongs to the whole order, not your payout. These are not VAT invoices or Mushak documents.','এখানে শুধু আপনার চালানের হিসাব রয়েছে। পরিশোধের অবস্থা পুরো অর্ডারের, আপনার পাওনা পরিশোধের নয়। এগুলো ভ্যাট চালান বা মূসক নথি নয়।')}</p>
    <div className="flex flex-wrap gap-2" role="group" aria-label={label('Order payment status','অর্ডারের পরিশোধের অবস্থা')}>{filters.map(([id,en,bengali])=>
      <Button key={id} className="min-h-11" variant={filter===id?'default':'outline'} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label(en,bengali)}</Button>)}</div>
    {a.status===401 ? <Button onClick={()=>navigate('login')}>{label('Sign in to view statements','বিবরণী দেখতে প্রবেশ করুন')}</Button>
      : a.status===403 ? <p role="status">{label('A supplier account is required.','সরবরাহকারীর অ্যাকাউন্ট প্রয়োজন।')}</p> : <>
      {!a.rows.length && !a.loading && !a.failed && <p>{label('No matching statements.','মিল আছে এমন কোনো বিবরণী নেই।')}</p>}
      <ul className="space-y-3">{a.rows.map(row=><li key={row.id} className="rounded-xl border p-4 space-y-3 bg-card">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="font-semibold break-all">{row.orderNumber}</h2><span className="text-sm">{label('Order payment: ','অর্ডারের পরিশোধ: ')}{orderState(row.paymentStatus)}</span>
        </div>
        <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm [&>dd]:text-right [&>dd]:break-words">
          <dt>{label('Buyer','ক্রেতা')}</dt><dd>{row.buyerName||label('Not recorded','নথিভুক্ত নেই')}</dd>
          <dt>{label('Order date','অর্ডারের তারিখ')}</dt><dd>{new Date(row.date).toLocaleDateString(bn?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric'})}</dd>
          <dt>{label('Shipment charges','চালানের মোট মূল্য')}</dt><dd>{cash(row.grandTotal)}</dd>
          <dt>{label('Freight included','অন্তর্ভুক্ত পরিবহন খরচ')}</dt><dd>{cash(row.shipping)}</dd>
          <dt>{label('Held in escrow','এসক্রোতে রাখা')}</dt><dd>{row.heldSupplierProceeds===null?label('Not recorded','নথিভুক্ত নেই'):cash(row.heldSupplierProceeds)}</dd>
          <dt>{label('Released from escrow','এসক্রো থেকে ছাড়া হয়েছে')}</dt><dd>{row.releasedSupplierProceeds===null?label('Not recorded','নথিভুক্ত নেই'):cash(row.releasedSupplierProceeds)}</dd>
        </dl>
        <Button variant="outline" className="min-h-11" onClick={()=>navigate('order-invoice',{orderId:row.id,statementScope:'supplier'})}><FileText/>{label('Open statement','বিবরণী খুলুন')}</Button>
      </li>)}</ul>
      {a.loading && <p role="status">{label('Loading statements…','বিবরণী লোড হচ্ছে…')}</p>}
      {a.failed && <div role="alert"><p>{label('Could not load statements.','বিবরণী লোড করা যায়নি।')}</p><Button onClick={a.retry}>{label('Retry','আবার চেষ্টা করুন')}</Button></div>}
      {a.next && !a.failed && !a.loading && <Button variant="outline" className="min-h-11" onClick={a.more}>{label('Load older statements','পুরোনো বিবরণী দেখুন')}</Button>}
    </>}
  </main>
}
export default SellerTaxInvoicesPagePage
