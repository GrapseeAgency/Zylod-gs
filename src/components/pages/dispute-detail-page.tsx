'use client'
import React from 'react'
import {BuyerComplaintsPage} from './buyer-complaints-page'
import {AdminComplaintsPage} from './admin-complaints-page'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {Button} from '@/components/ui/button'
import {useWebLocale} from '@/lib/web-locale'
export function DisputeDetailPage(){
  const role=useAuthStore(s=>s.user?.userType),params=useNavigationStore(s=>s.pageParams),navigate=useNavigationStore(s=>s.navigate),{t}=useWebLocale()
  if(!params?.id&&!params?.complaintId)return <main className="mx-auto max-w-xl p-4 space-y-3"><h1 className="text-xl font-bold">{t('Complaint reference is missing.')}</h1><Button className="min-h-11" onClick={()=>navigate(role==='admin'?'admin-complaints':'buyer-complaints',{})}>{t('View recorded complaints')}</Button></main>
  if(role==='admin')return <AdminComplaintsPage/>
  return <BuyerComplaintsPage/>
}
export default DisputeDetailPage
