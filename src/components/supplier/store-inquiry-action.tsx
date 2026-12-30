'use client'

import {useState} from 'react'
import {Mail} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {InquiryRequestDialog} from '@/components/inquiry/inquiry-request-dialog'
import {useWebLocale} from '@/lib/web-locale'

/** Only mount after the public profile is resolved. The receipt must belong to the
 * supplier the buyer actually reviewed, not a pending URL or platform support. */
export function StoreInquiryAction({supplierId,supplierName,wide=false}:{supplierId:string;supplierName:string;wide?:boolean}){
  const {t}=useWebLocale()
  const [open,setOpen]=useState(false)
  return <>
    <Button type="button" variant={wide?'default':'outline'} className={wide?'w-full min-h-11 whitespace-normal':'min-h-11 max-w-full shrink whitespace-normal'} onClick={()=>setOpen(true)}>
      <Mail className="size-4 shrink-0" aria-hidden/>{t('Ask the seller privately')}
    </Button>
    <InquiryRequestDialog open={open} onOpenChange={setOpen} supplierId={supplierId} supplierName={supplierName}/>
  </>
}
