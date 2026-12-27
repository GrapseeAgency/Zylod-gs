import { normalizeWholesaleNumber } from '@/lib/wholesale-search-query'

/** Parse an explicitly entered measurement without silently buying a rounded
 * amount. Numbers and legacy exact decimal strings are both supported; work
 * from the decimal digits before converting to JS/SQLite Float. The only
 * ceiling is lossless representation, not a new commercial order limit. */
export function exactPurchaseQuantity(value:unknown):number|null {
  if(typeof value!=='number'&&typeof value!=='string')return null
  let raw=String(value).trim().replace(/[০-৯]/g,c=>String(c.charCodeAt(0)-0x09e6))
  if(raw.includes(',')){
    if(normalizeWholesaleNumber(raw)===undefined)return null
    raw=raw.replace(/,/g,'')
  }
  const m=/^\+?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(raw)
  if(!m)return null
  const fraction=m[2]??m[3]??'',exponent=Number(m[4]??0)
  let digits=((m[1]??'')+fraction).replace(/^0+/,'')
  if(!digits||!Number.isSafeInteger(exponent))return null
  const shift=exponent-fraction.length+2
  if(shift<0){
    if(-shift>=digits.length||!/^[0]+$/.test(digits.slice(shift)))return null
    digits=digits.slice(0,shift)
  }else{
    if(digits.length+shift>16)return null
    digits+='0'.repeat(shift)
  }
  if(digits.length>16)return null
  const hundredths=Number(digits)
  if(!Number.isSafeInteger(hundredths)||hundredths<=0)return null
  const amount=hundredths/100
  return amount.toFixed(2).replace('.','').replace(/^0+/,'')===digits ? amount : null
}

export const purchaseQuantityMessage = 'Enter a positive quantity in hundredths of the purchasing unit (up to two decimal places).'

// Apply only before an existing coercing numeric schema. Unrepresentable raw
// values must still reach historical fingerprint comparison, not become a
// different accepted purchase. Fresh writes validate the original input.
export const normalizeExactPurchaseInput = (value: unknown): unknown => exactPurchaseQuantity(value) ?? value

/** Sellable stock declarations also allow an explicitly entered zero. Reject
 * a tiny nonzero decimal lost in a Number conversion; never round it to zero. */
export function exactNonNegativePurchaseQuantity(value: unknown): number | null {
  if (value === 0) return 0
  if (typeof value === 'string') {
    let raw = value.trim().replace(/[০-৯]/g, c => String(c.charCodeAt(0) - 0x09e6))
    if (raw.includes(',')) {
      if (normalizeWholesaleNumber(raw) === undefined) return null
      raw = raw.replace(/,/g, '')
    }
    if (/^[+-]?(?:0+(?:\.0*)?|\.0+)(?:e[+-]?\d+)?$/i.test(raw)) return 0
  }
  return exactPurchaseQuantity(value)
}
