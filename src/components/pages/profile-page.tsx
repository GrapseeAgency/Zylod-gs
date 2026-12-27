'use client'
import React, { useEffect, useState } from 'react'
import { useAuthStore } from '@/store/auth-store'
import { useWebLocale } from '@/lib/web-locale'
import { SellerProfilePage } from './seller-profile-page'
import { AdminProfilePage } from './admin-profile-page'
import { StaffProfilePage } from './staff-profile-page'
import { BuyerProfilePage } from './buyer-profile-page'
import { AccountGate } from '@/components/shared/account-gate'
import { PageLoader } from '@/components/ui/page-loader'

/** This is the private account route, not a public role-selector. The role
 * comes from the authenticated account (including cookie-restored sessions),
 * never from a URL `role` parameter or a default buyer profile. */
export function ProfilePage() {
  const { isAuthenticated,user }=useAuthStore()
  const { t }=useWebLocale()
  const [gateReady,setGateReady]=useState(false)
  useEffect(()=>{
    if(isAuthenticated){setGateReady(true);return}
    const timer=setTimeout(()=>setGateReady(true),1500)
    return()=>clearTimeout(timer)
  },[isAuthenticated])
  if(!gateReady || (isAuthenticated&&!user))return <div className="min-h-screen bg-background flex items-center justify-center"><PageLoader label={t('Loading Profile…')} className="min-h-0"/></div>
  if(!isAuthenticated||!user)return <AccountGate title="Sign in to view your profile" message="Your profile shows your real account details. Sign in to continue."/>
  switch(user.userType as string){
    case 'supplier':return <SellerProfilePage/>
    case 'buyer':return <BuyerProfilePage/>
    case 'admin':return <AdminProfilePage/>
    case 'staff':return <StaffProfilePage/>
    default:return <AccountGate title="Account role unavailable" message="Sign in with a valid account to view your profile."/>
  }
}
export default ProfilePage
