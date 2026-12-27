"use client"
import { Input } from '@/components/ui/input'

export type EvidenceForm = { amount: string; settledAt: string; statementLocator: string; confirmed: boolean }
export const emptyEvidence = (): EvidenceForm => ({amount:'',settledAt:'',statementLocator:'',confirmed:false})

export function transferEvidencePayload(form: EvidenceForm, expected: number) {
  const amount = Number(form.amount)
  const time = new Date(form.settledAt)
  if (!form.confirmed || !form.amount || !Number.isFinite(amount) || Math.round(amount*100) !== Math.round(expected*100) ||
      !Number.isFinite(time.getTime()) || time.getTime()>Date.now() || form.statementLocator.trim().length<4) return null
  return { amount, settledAt:time.toISOString(), statementLocator:form.statementLocator.trim(), beneficiaryConfirmed:true, completedExternally:true }
}

export function ExternalTransferEvidence({ value, onChange, expected }: {
  value: EvidenceForm; onChange: (form:EvidenceForm)=>void; expected: number
}) {
  return <fieldset className="rounded-lg border p-3 space-y-3 text-xs">
    <legend className="font-semibold px-1">Evidence from the completed external transfer</legend>
    <p className="text-muted-foreground">This form does not send money. Check the bank/mobile provider statement or signed cash receipt first. Use its private internal record ID, not bank details or a public link.</p>
    <label className="block space-y-1">Amount on the external record (BDT; expected {expected.toFixed(2)})
      <Input type="number" min="0.01" step="0.01" value={value.amount} onChange={e=>onChange({...value,amount:e.target.value})}/>
    </label>
    <label className="block space-y-1">Actual settlement date and time (your local time)
      <Input type="datetime-local" step="1" value={value.settledAt} onChange={e=>onChange({...value,settledAt:e.target.value})}/>
    </label>
    <label className="block space-y-1">Private statement / signed receipt record ID
      <Input value={value.statementLocator} maxLength={120} onChange={e=>onChange({...value,statementLocator:e.target.value})}/>
    </label>
    <label className="flex items-start gap-2">
      <input type="checkbox" className="mt-0.5" checked={value.confirmed} onChange={e=>onChange({...value,confirmed:e.target.checked})}/>
      <span>I verified the exact beneficiary, amount, currency and completed external transfer against that evidence. I understand this records, not sends, the money.</span>
    </label>
  </fieldset>
}
