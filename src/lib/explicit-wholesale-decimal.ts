import { normalizeWholesaleNumber } from './wholesale-search-query'

/** An operator-entered exact amount, not a price estimate. Accept the same
 * well-formed Latin/Bengali numbers as wholesale search, but enforce an
 * explicitly entered integer/fraction, at most two decimal places, and the
 * caller's independently established cap. Never partially parse, auto-fill,
 * infer a missing zero, or round a third decimal place into an accepted count.
 * Returns integer hundredths so quantity conservation and BDT minor units
 * use the same exact representation. */
export function explicitWholesaleHundredths(raw: string, max: number): number | null {
  const text = raw.trim()
  if (!text || !Number.isFinite(max) || max < 0) return null
  const decimal = text.split('.')
  if (decimal.length > 2 || (decimal.length === 2 && !/^[0-9০-৯]{1,2}$/.test(decimal[1]))) return null
  const amount = normalizeWholesaleNumber(text)
  if (amount === undefined || amount > max) return null
  const hundredths = Math.round(amount * 100)
  return Number.isSafeInteger(hundredths) && hundredths >= 0 ? hundredths : null
}

/** The actual checkout can combine hundredth-quantity purchased packs with
 * gram-level measured weights, yielding 1/100 gram (five kg decimals).
 * Public configured estimates accept the whole resulting value rather than
 * rounding to BDT/quantity hundredths. Preserve explicit zero in the manual
 * rate tester, not blank or an inferred product measurement. */
export const SHIPMENT_WEIGHT_TICKS_PER_KG = 100_000
export const MAX_CONFIGURED_QUOTE_WEIGHT_KG = 100_000
export function explicitShipmentWeightTicks(raw: string): number | null {
  const text=raw.trim().replace(/[০-৯]/g,c=>String(c.charCodeAt(0)-0x09e6))
  const parts=text.split('.')
  if(!text || parts.length>2 || parts.length===2&&!/^\d{1,5}$/.test(parts[1]))return null
  const amount=normalizeWholesaleNumber(text)
  if(amount===undefined || amount>MAX_CONFIGURED_QUOTE_WEIGHT_KG)return null
  const whole=parts[0].replace(/,/g,'')
  const ticks=Number(whole)*SHIPMENT_WEIGHT_TICKS_PER_KG+Number((parts[1]??'').padEnd(5,'0'))
  return Number.isSafeInteger(ticks)&&ticks>=0&&ticks<=MAX_CONFIGURED_QUOTE_WEIGHT_KG*SHIPMENT_WEIGHT_TICKS_PER_KG?ticks:null
}
