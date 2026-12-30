'use client'

import {Button} from '@/components/ui/button'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
export function useReferenceWords(){const {language}=useWebLocale();return (en:string,bn:string)=>language==='bn'?bn:en}
/** There is no approved provider setup flow. A stored account reference is not a card token. */
export function CardReferenceAvailability({standalone=false,showArchive=true}:{standalone?:boolean;showArchive?:boolean}){
  const {language}=useWebLocale(),w=useReferenceWords(),{navigate,goBack}=useNavigationStore(),Heading=standalone?'h1':'h2'
  return <section lang={language==='bn'?'bn-BD':'en'} className="rounded-xl border bg-card p-4 space-y-3 sm:p-6">
    {standalone&&<Button type="button" variant="ghost" className="min-h-11" onClick={goBack}>{w('Back','ফিরে যান')}</Button>}
    <Heading className="text-lg font-semibold">{w('Card setup is unavailable','কার্ড যুক্ত করার সুবিধা নেই')}</Heading>
    <p>{w('No approved card enrollment provider is configured. Do not enter a card number or security code here.','কার্ড যুক্ত করার অনুমোদিত সেবাদাতা কনফিগার করা নেই। এখানে কার্ড নম্বর বা নিরাপত্তা কোড দেবেন না।')}</p>
    <p className="text-sm text-muted-foreground">{w('A saved reference is not a verified payment card. It cannot pay for an order. Open your order to see the payment choices actually available for it.','সংরক্ষিত তথ্য যাচাইকৃত পেমেন্ট কার্ড নয়। তা দিয়ে অর্ডারের মূল্য পরিশোধ করা যায় না। নির্দিষ্ট অর্ডারে কোন উপায়ে পেমেন্ট করা যায় তা দেখতে অর্ডার খুলুন।')}</p>
    <div className="flex flex-wrap gap-2">{showArchive&&<Button type="button" variant="outline" className="min-h-11 whitespace-normal" onClick={()=>navigate('credit-debit-cards')}>{w('View saved card references','সংরক্ষিত কার্ডের তথ্য দেখুন')}</Button>}
    <Button type="button" variant="outline" className="min-h-11 whitespace-normal" onClick={()=>navigate('orders')}>{w('Open my orders','আমার অর্ডার খুলুন')}</Button></div>
  </section>
}
