'use client'

import React from 'react'
import {Star} from 'lucide-react'
import {useWebLocale} from '@/lib/web-locale'

export function RatingPicker({name,label,value,onChange,disabled=false}:{name:string;label:string;value:number;onChange:(n:number)=>void;disabled?:boolean}){
  const {t}=useWebLocale()
  return <fieldset disabled={disabled} className="min-w-0 space-y-2">
    <legend className="font-semibold text-sm">{label}</legend>
    <div className="grid grid-cols-5 gap-1 max-w-[280px]">
      {[1,2,3,4,5].map(n=><label key={n} className={'relative min-w-0 min-h-11 rounded-lg border flex items-center justify-center cursor-pointer focus-within:ring-2 ring-ring '+(n===value?'border-primary bg-primary/10':'border-border')}>
        <input type="radio" name={name} value={n} checked={value===n} onChange={()=>onChange(n)} className="absolute inset-0 w-full h-full m-0 opacity-0 cursor-pointer disabled:cursor-not-allowed" aria-label={t(n===1?'1 star':n+' stars')}/>
        <Star aria-hidden="true" className={'h-5 w-5 pointer-events-none '+(n<=value?'fill-primary text-primary':'text-muted-foreground')}/>
      </label>)}
    </div>
    <p className="text-sm text-muted-foreground" aria-live="polite">{value?value+'/5':t('No rating selected')}</p>
  </fieldset>
}
