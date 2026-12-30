'use client'

import { useId } from 'react'
import { useWebLocale } from '@/lib/web-locale'
import { Button } from '@/components/ui/button'
import { Card,CardHeader,CardTitle,CardContent } from '@/components/ui/card'

export type BuyerMoney = {
  bookedOrderValueBDT:number;receivedBDT:number;refundedBDT:number;pendingPaymentBDT:number
  periodReceivedBDT:number;periodRefundedBDT:number;periodNetBDT:number;undatedReceipts:number;undatedReceivedBDT:number
  couponCoveredOrders:number;couponUncoveredOrders:number;statusWithoutReceiptOrders:number
}
export type BuyerMonth = {monthKey:string;month:string;amount:number;receivedBDT:number;refundedBDT:number}
export function useMoneyWords(){
  const {language}=useWebLocale()
  const locale=language==='bn'?'bn-BD':'en-BD'
  return {word:(en:string,bn:string)=>language==='bn'?bn:en,
    amount:(value:number)=>new Intl.NumberFormat(locale,{style:'currency',currency:'BDT',currencyDisplay:'narrowSymbol',minimumFractionDigits:2,maximumFractionDigits:2}).format(value),
    number:(value:number)=>new Intl.NumberFormat(locale).format(value),
    month:(key:string)=>new Intl.DateTimeFormat(locale,{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(key+'-01T00:00:00Z'))}
}
export function BuyerDashboardMoney({money,months,savings,savedOrders,onOrders,onCoupons}:{
  money:BuyerMoney;months:BuyerMonth[];savings:number;savedOrders:number;onOrders:()=>void;onCoupons:()=>void
}){
  const {word,amount,number,month}=useMoneyWords(),heading=useId()
  const pairs=[
    [word('Current stored order totals','বর্তমানে নথিভুক্ত অর্ডারগুলোর মোট মূল্য'),money.bookedOrderValueBDT],
    [word('Successful payments','সফল পেমেন্ট'),money.receivedBDT],
    [word('Recorded refunds','নথিভুক্ত ফেরত'),money.refundedBDT],
    [word('Pending payment entries','যাচাইয়ের অপেক্ষায় থাকা পেমেন্ট'),money.pendingPaymentBDT],
  ] as const
  return <section aria-labelledby={heading} className="grid min-w-0 gap-4 lg:grid-cols-3">
    <Card className="min-w-0 lg:col-span-2"><CardHeader><CardTitle id={heading}>{word('Order money records','অর্ডারের আর্থিক হিসাব')}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-3 sm:grid-cols-2">{pairs.map(([label,value])=><div key={label} className="rounded-lg border px-3 py-2">
          <dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums break-words">{amount(value)}</dd></div>)}</dl>
        <p className="text-sm text-muted-foreground">{word('All-time order values include unpaid and cancelled orders. Pending payments are not receipts. Check each order statement for its balance.','সর্বকালের অর্ডার মূল্যে অপরিশোধিত ও বাতিল অর্ডারও আছে। যাচাইয়ের অপেক্ষায় থাকা পেমেন্ট প্রাপ্ত টাকা নয়। বকেয়া দেখতে সংশ্লিষ্ট অর্ডারের হিসাব দেখুন।')}</p>
        {money.statusWithoutReceiptOrders>0&&<p className="text-sm">{word('Orders marked paid or refunded without a successful payment entry (not counted as money received):','পরিশোধিত বা ফেরত চিহ্নিত হলেও সফল পেমেন্ট নথিভুক্ত নেই এমন অর্ডার (প্রাপ্ত টাকা হিসেবে ধরা হয়নি):')} {number(money.statusWithoutReceiptOrders)}</p>}
        <h3 className="font-semibold">{word('Last six calendar months · Dhaka','শেষ ছয় ক্যালেন্ডার মাস · ঢাকা')}</h3>
        <p className="text-sm text-muted-foreground">{word('Payments use their recorded payment date; refunds use the recorded return or cancellation date. Net is payments minus refunds, not an amount due.','পেমেন্টের নথিভুক্ত তারিখ এবং পণ্য ফেরত বা বাতিলের টাকা ফেরতের নথিভুক্ত তারিখ ধরা হয়েছে। নিট হল পেমেন্ট থেকে ফেরত বাদ দিলে যা থাকে, বকেয়া নয়।')}</p>
        <div role="region" aria-label={word('Monthly payment and refund table','মাসভিত্তিক পেমেন্ট ও ফেরতের সারণি')} tabIndex={0} className="overflow-auto focus-visible:outline-2 focus-visible:outline-primary">
          <table className="w-full min-w-[23rem] text-sm tabular-nums"><caption className="sr-only">{word('Amounts in Bangladesh taka','বাংলাদেশি টাকায় হিসাব')}</caption>
            <thead><tr>{[word('Month','মাস'),word('Payments','পেমেন্ট'),word('Refunds','ফেরত'),word('Net','নিট')].map((x,i)=><th key={x} scope="col" className={i?'p-2 text-right':'p-2 text-left'}>{x}</th>)}</tr></thead>
            <tbody>{months.map(m=><tr key={m.monthKey} className="border-t"><th scope="row" className="p-2 text-left font-medium whitespace-nowrap">{month(m.monthKey)}</th>{[m.receivedBDT,m.refundedBDT,m.amount].map((v,i)=><td key={i} className="p-2 text-right whitespace-nowrap">{amount(v)}</td>)}</tr>)}</tbody>
            <tfoot><tr className="border-t font-semibold"><th scope="row" className="p-2 text-left">{word('Six-month total','ছয় মাসের মোট')}</th>{[money.periodReceivedBDT,money.periodRefundedBDT,money.periodNetBDT].map((v,i)=><td key={i} className="p-2 text-right whitespace-nowrap">{amount(v)}</td>)}</tr></tfoot>
          </table></div>
        {money.undatedReceipts>0&&<p className="text-sm">{word('Included in all-time payments only (payment date unavailable):','শুধু সর্বকালের পেমেন্টে অন্তর্ভুক্ত (পেমেন্টের তারিখ নেই):')} {amount(money.undatedReceivedBDT)} ({number(money.undatedReceipts)})</p>}
        <Button type="button" variant="outline" className="min-h-11" onClick={onOrders}>{word('Open my orders','আমার অর্ডার খুলুন')}</Button>
      </CardContent></Card>
    <Card className="min-w-0"><CardHeader><CardTitle>{word('Coupon discounts at checkout','চেকআউটে কুপন ছাড়')}</CardTitle></CardHeader><CardContent className="space-y-3">
      <p className="text-xl font-semibold tabular-nums">{amount(savings)}</p>
      <p className="text-sm">{word('Orders with a recorded coupon discount:','কুপন ছাড় নথিভুক্ত থাকা অর্ডার:')} {number(savedOrders)}</p>
      <p className="text-sm text-muted-foreground">{word('Includes goods and delivery coupons on original checkout receipts, not voucher face values, promotions or cash received.','মূল চেকআউট রসিদে পণ্য ও ডেলিভারির কুপন ছাড় ধরা হয়েছে। কুপনের ঘোষিত মূল্য, প্রচারমূলক ছাড় বা প্রাপ্ত টাকা নয়।')}</p>
      {money.couponUncoveredOrders>0&&<p className="text-sm">{word('Orders without a comparable coupon receipt:','তুলনাযোগ্য কুপন রসিদ নেই এমন অর্ডার:')} {number(money.couponUncoveredOrders)}</p>}
      <Button type="button" variant="outline" className="min-h-11" onClick={onCoupons}>{word('View my coupons','আমার কুপন দেখুন')}</Button>
    </CardContent></Card>
  </section>
}
