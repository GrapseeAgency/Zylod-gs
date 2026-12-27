'use client'
import React,{type ReactNode} from 'react'
import { ArrowLeft, Info, History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useNavigationStore } from '@/store/navigation-store'
export function OfferProgramPaused({ title,reason,children,historyPage,historyLabel='View existing records' }: { title:string;reason:string;children?:ReactNode;historyPage?:string;historyLabel?:string }) {
 const { navigate,goBack }=useNavigationStore()
 return <div className="min-h-screen bg-background px-4 py-5 md:py-10"><main className="mx-auto max-w-xl space-y-4"><button type="button" onClick={goBack} className="min-h-11 flex gap-2 items-center rounded-lg text-sm font-medium"><ArrowLeft size={19}/> Back</button><section className="rounded-2xl border bg-card p-5 space-y-4"><div className="flex items-start gap-3"><Info size={24} className="shrink-0 text-amber-600"/><div className="min-w-0"><h1 className="text-lg font-semibold">{title}</h1><p role="status" className="text-sm text-muted-foreground leading-relaxed mt-2">{reason}</p></div></div>{children&&<div className="rounded-xl border p-3 text-sm">{children}</div>}{historyPage&&<Button variant="outline" className="min-h-11 w-full sm:w-auto" onClick={()=>navigate(historyPage)}><History className="h-4 w-4 mr-2"/>{historyLabel}</Button>}</section></main></div>
}
