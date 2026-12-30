'use client'
import {useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'

const types:Record<string,string>={order:'Orders',payment:'Payments',delivery:'Delivery',price_drop:'Price watches',back_in_stock:'Stock watches',promotion:'Promotion notices',chat:'Messages',review:'Reviews',system:'System'}
export function NotificationFilterPage(){
 const {navigate,goBack,pageParams}=useNavigationStore(),{t}=useWebLocale()
 const [selected,setSelected]=useState<string[]>(()=>(pageParams.filter||'').split(',').filter(v=>v in types)),[unread,setUnread]=useState(pageParams.unreadOnly==='true')
 const [start,setStart]=useState(pageParams.startDate||''),[end,setEnd]=useState(pageParams.endDate||''),[invalid,setInvalid]=useState(false)
 return <section className="mx-auto max-w-xl space-y-4 p-4 sm:p-6"><header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-bold">{t('Filter notifications')}</h1><Button variant="outline" className="min-h-11" onClick={goBack}>{t('Go back')}</Button></header>
 <form className="space-y-4" onSubmit={e=>{e.preventDefault();if(start&&end&&start>end){setInvalid(true);return}navigate('notifications',{filter:selected.join(','),unreadOnly:String(unread),startDate:start,endDate:end})}}>
 <fieldset className="space-y-2"><legend className="font-medium">{t('Notice types')}</legend><p className="text-sm text-muted-foreground">{t('Leave all types unchecked to include every notice.')}</p><div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{Object.entries(types).map(([key,label])=><label key={key} className="flex min-h-11 items-center gap-3 rounded-lg border px-3"><input type="checkbox" checked={selected.includes(key)} onChange={e=>setSelected(s=>e.target.checked?[...s,key]:s.filter(x=>x!==key))}/>{t(label)}</label>)}</div></fieldset>
 <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={unread} onChange={e=>setUnread(e.target.checked)}/>{t('Unread only')}</label>
 <div className="grid gap-3 sm:grid-cols-2"><label>{t('From date')}<Input type="date" className="mt-1 min-h-11" value={start} onChange={e=>{setStart(e.target.value);setInvalid(false)}}/></label>
 <label>{t('To date')}<Input type="date" className="mt-1 min-h-11" value={end} onChange={e=>{setEnd(e.target.value);setInvalid(false)}}/></label></div>
 {invalid&&<p role="alert">{t('End date cannot precede start date.')}</p>}
 <div className="flex flex-wrap gap-2"><Button className="min-h-11">{t('Apply filters')}</Button><Button className="min-h-11" variant="outline" type="button" onClick={()=>{setSelected([]);setUnread(false);setStart('');setEnd('');setInvalid(false)}}>{t('Reset filters')}</Button></div>
 </form></section>
}
export default NotificationFilterPage
