'use client'
import {useWebLocale} from '@/lib/web-locale'
export type SpecField={id?:string;specName:string;specValue:string}
export function StructuredSpecificationFields({rows,onChange}:{rows:SpecField[];onChange:(v:SpecField[])=>void}){
 const bn=useWebLocale().language==='bn',t=(a:string,b:string)=>bn?b:a
 const btn='min-h-11 rounded-lg border px-3 py-2 text-sm disabled:opacity-50',field='block min-h-11 w-full min-w-0 rounded-lg border bg-background p-2 text-sm'
 const patch=(i:number,k:'specName'|'specValue',v:string)=>onChange(rows.map((r,n)=>i===n?{...r,[k]:v}:r))
 const shift=(i:number,n:number)=>{if(n<0||n>=rows.length)return;const v=[...rows];[v[i],v[n]]=[v[n],v[i]];onChange(v)}
 return <section data-specification-fields className="space-y-3 rounded-xl border bg-background p-3 [overflow-wrap:anywhere]"><h2 className="font-semibold">{t('Materials and specifications','উপাদান ও পণ্যের বিবরণ')}</h2>
  <p className="text-sm">{t('These are your shop’s claims, not independently verified certifications. Labels, values and order appear on a published listing.','এগুলো আপনার দোকানের দেওয়া তথ্য, স্বাধীনভাবে যাচাই করা সনদ নয়। পণ্য প্রকাশিত হলে নাম, মান ও ক্রম দেখানো হবে।')}</p>
  {rows.map((r,i)=><fieldset key={r.id??i} data-specification-row={i} className="min-w-0 space-y-2 rounded-lg border p-2"><legend>{t('Specification','বিবরণ')} {(i+1).toLocaleString(bn?'bn-BD':'en-BD')}</legend>
   <label className="block">{t('Name','নাম')}<input data-spec-name className={field} required maxLength={80} value={r.specName} onChange={e=>patch(i,'specName',e.target.value)}/></label>
   <label className="block">{t('Value','মান')}<input data-spec-value className={field} required maxLength={500} value={r.specValue} onChange={e=>patch(i,'specValue',e.target.value)}/></label>
   <div className="flex flex-wrap gap-2"><button type="button" data-spec-up className={btn} disabled={i===0} onClick={()=>shift(i,i-1)}>{t('Move up','উপরে নিন')}</button><button type="button" data-spec-down className={btn} disabled={i===rows.length-1} onClick={()=>shift(i,i+1)}>{t('Move down','নিচে নিন')}</button><button type="button" data-spec-remove className={btn} onClick={()=>onChange(rows.filter((_,n)=>n!==i))}>{t('Remove from draft','খসড়া থেকে সরান')}</button></div>
  </fieldset>)}
  <button data-add-specification type="button" className={btn} disabled={rows.length>=48} onClick={()=>onChange([...rows,{specName:'',specValue:''}])}>{t('Add a specification','বিবরণ যোগ করুন')}</button>
 </section>
}
