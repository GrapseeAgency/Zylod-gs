'use client'

import React, { useEffect, useId, useRef, useState } from 'react'
import { Calculator, MapPin, PackageSearch } from 'lucide-react'
import { explicitWholesaleHundredths, explicitShipmentWeightTicks, SHIPMENT_WEIGHT_TICKS_PER_KG } from '@/lib/explicit-wholesale-decimal'
import type { QuoteOption } from '@/lib/shipping'
import { useNavigationStore } from '@/store/navigation-store'

const field = 'w-full min-w-0 min-h-11 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary'
const money = (n: number) => '৳' + n.toLocaleString('en-BD', {minimumFractionDigits: 2, maximumFractionDigits: 20})
type Result = { district: string; weightKg: number; subtotal: number | null; options: QuoteOption[] }

/** Both public calculators use one current, explicitly entered request. The
 * configured price book is not a carrier booking or a promised ETA. */
export function ShippingQuoteForm({ districts = [] }: { districts?: string[] }) {
  const id = useId()
  const navigate = useNavigationStore(s => s.navigate)
  const [district, setDistrict] = useState('')
  const [weight, setWeight] = useState('')
  const [subtotal, setSubtotal] = useState('')
  const [dimensions, setDimensions] = useState({length: '', width: '', height: '', divisor: ''})
  const [result, setResult] = useState<Result | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const ticksWeight = explicitShipmentWeightTicks(weight)
  // Keep cent-level input and decimal query serialization representable in
  // JS numbers, independently of the configured free-above threshold.
  const ticksSubtotal = subtotal.trim() === '' ? null : explicitWholesaleHundredths(subtotal, Number.MAX_SAFE_INTEGER / 1000)
  const valid = !!district.trim() && ticksWeight !== null && (subtotal.trim() === '' || ticksSubtotal !== null)
  const invalidate = () => { request.current?.abort(); request.current = null; setResult(null); setError(''); setLoading(false) }

  const quote = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!valid || ticksWeight === null || loading) return
    invalidate()
    const controller = new AbortController()
    request.current = controller
    const lane = district.trim(), weightKg = ticksWeight / SHIPMENT_WEIGHT_TICKS_PER_KG, value = ticksSubtotal === null ? null : ticksSubtotal / 100
    setLoading(true)
    try {
      const params = new URLSearchParams({ district: lane, weightKg: String(weightKg) })
      if (value !== null) params.set('subtotal', String(value))
      const res = await fetch('/api/shipping/quote?' + params, { signal: controller.signal, cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (request.current !== controller || controller.signal.aborted) return
      if (!res.ok || json?.success !== true || !Array.isArray(json.data)) {
        setError(json?.error || 'Could not load configured rates. Please try again.')
        return
      }
      setResult({ district: lane, weightKg, subtotal: value, options: json.data })
    } catch {
      if (request.current === controller && !controller.signal.aborted) setError('Network error while requesting rates. Please try again.')
    } finally {
      if (request.current === controller && !controller.signal.aborted) { request.current = null; setLoading(false) }
    }
  }

  const volumeInputs = Object.values(dimensions).map(value => explicitWholesaleHundredths(value, 1_000_000))
  const volume = volumeInputs.every(n => n !== null && n > 0)
    ? ((volumeInputs[0]! / 100) * (volumeInputs[1]! / 100) * (volumeInputs[2]! / 100)) / (volumeInputs[3]! / 100) : null

  return <section className="space-y-4 min-w-0" aria-label="Configured shipping quote">
    <form onSubmit={quote} className="bg-card border border-border rounded-2xl p-4 md:p-5 space-y-4">
      <p className="text-sm text-muted-foreground">Enter the actual destination and known chargeable weight. Rates are calculated from the operator's active zone book, not from a connected carrier. Bangla and English digits are accepted. Enter known weight up to five decimal places in kg, and the BDT goods subtotal up to two decimal places.</p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <label className="block min-w-0 text-sm font-medium">
          Destination district
          <input id={id + '-district'} list={districts.length ? id + '-districts' : undefined} className={field + ' mt-1'} value={district} required maxLength={120} placeholder="e.g. Dhaka" onChange={e => { invalidate(); setDistrict(e.target.value) }} />
          {districts.length > 0 && <datalist id={id+'-districts'}>{districts.map(d => <option key={d} value={d} />)}</datalist>}
        </label>
        <label className="block min-w-0 text-sm font-medium">
          Chargeable weight (kg)
          <input id={id + '-weight'} className={field + ' mt-1'} type="text" inputMode="decimal" value={weight} required placeholder="e.g. ০.৪২৩" onChange={e => { invalidate(); setWeight(e.target.value) }} aria-invalid={weight.trim() !== '' && ticksWeight === null} />
          <span className="block mt-1 text-xs font-normal text-muted-foreground">Known weight from 0 to 100,000 kg, up to five decimal places. Blank is not zero.</span>
        </label>
        <label className="block min-w-0 text-sm font-medium">
          Goods subtotal (BDT, optional)
          <input id={id + '-subtotal'} className={field + ' mt-1'} type="text" inputMode="decimal" value={subtotal} placeholder="e.g. ১০০০" onChange={e => { invalidate(); setSubtotal(e.target.value) }} aria-invalid={subtotal.trim() !== '' && ticksSubtotal === null} />
          <span className="block mt-1 text-xs font-normal text-muted-foreground">Before delivery. A blank is treated as zero only for the estimate's free-above comparison.</span>
        </label>
      </div>
      <button type="submit" disabled={!valid || loading} className="min-h-11 w-full md:w-auto bg-primary text-primary-foreground rounded-xl px-5 py-2 text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"><PackageSearch size={16} />{loading ? 'Getting configured rates…' : 'Get configured rates'}</button>
      {!valid && <p className="text-xs text-muted-foreground">Enter the destination, a complete valid weight and either a valid subtotal or leave the subtotal blank.</p>}
    </form>
    <details className="bg-card border border-border rounded-2xl p-4">
      <summary className="cursor-pointer min-h-11 flex items-center gap-2 text-sm font-semibold"><Calculator size={16} /> Optional dimensional-weight illustration</summary>
      <p className="text-sm mt-2 text-muted-foreground">Use your carrier's confirmed dimensional divisor, if known. The illustrative result (length × width × height ÷ divisor) does not change the quote's weight or establish the carrier's billed weight.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
        {([['length','Length (cm)'],['width','Width (cm)'],['height','Height (cm)'],['divisor','Carrier-confirmed divisor']] as const).map(([key,label]) => <label key={key} className="block min-w-0 text-sm">{label}
          <input type="text" inputMode="decimal" value={dimensions[key]} className={field+' mt-1'} onChange={e => setDimensions(prev => ({...prev,[key]:e.target.value}))} />
        </label>)}
      </div>
      <p aria-live="polite" className="mt-3 text-sm font-medium">{volume === null ? 'Enter all four positive values, including the explicit divisor (up to two decimal places).' : 'Illustrative dimensional weight: approximately ' + volume.toLocaleString('en-BD',{maximumFractionDigits:2}) + ' kg. Enter the independently confirmed chargeable weight above.'}</p>
    </details>
    {loading && <p role="status" className="text-sm text-muted-foreground">Requesting the configured price book…</p>}
    {error && <p role="alert" className="border border-destructive/40 rounded-xl p-3 text-sm text-destructive">{error}</p>}
    {result && <section aria-label="Quote results" aria-live="polite" className="space-y-3">
      <div className="space-y-1"><h2 className="font-semibold text-base">Configured estimates</h2>
        <p className="text-sm text-muted-foreground break-words">{result.district} · {result.weightKg} kg · {result.subtotal === null ? 'No goods subtotal entered' : money(result.subtotal)+' goods subtotal'}</p></div>
      {result.options.length === 0 ? <div className="bg-card rounded-xl border border-border p-4 space-y-2">
        <p className="font-medium flex items-start gap-2"><MapPin className="shrink-0" size={18}/> No configured rate matches this destination and weight.</p>
        <p className="text-sm text-muted-foreground">Keep your actual destination. If an order has no configured quote, checkout can record consent for a separate supplier delivery arrangement. The buyer and supplier must agree the exact fee and terms before settling it separately.</p>
        <button className="min-h-11 px-3 text-sm rounded-lg border border-border" onClick={() => navigate('shipping-policy')}>Delivery information</button>
      </div> : result.options.map(opt => <article key={opt.rateId} className="bg-card border border-border rounded-xl p-4 space-y-2 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="font-semibold break-words">{opt.methodName}</h3><p className="text-sm text-muted-foreground break-words">{opt.zoneName}</p></div><p className="text-lg font-bold text-primary break-all">{money(opt.price)} BDT</p></div>
        {opt.freeShipping && <p className="text-sm text-muted-foreground">Configured waiver applied{opt.freeAbove !== null ? ' at or above ' + money(opt.freeAbove) + ' goods subtotal' : ''}; recorded base rate {money(opt.basePrice)}.</p>}
        {opt.methodDescription && <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">Configured method details: {opt.methodDescription}</p>}
        <p className="text-sm text-muted-foreground break-words">Configured transit estimate: {opt.estimatedDays || 'Not stated'}. Not a carrier-confirmed delivery date.</p>
      </article>)}
      <p className="text-sm text-muted-foreground">Estimates are recalculated at checkout for each actual supplier shipment and recorded weight. They do not book a carrier, guarantee physical availability or create a payment.</p>
    </section>}
  </section>
}
