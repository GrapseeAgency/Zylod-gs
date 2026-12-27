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
