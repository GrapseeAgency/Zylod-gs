/** Compare the mathematical decimal token with the actual parsed Number.
 * Preserve the existing RFQ purchase/negotiated-price grid without
 * introducing new caps. The basket's separate representable-cent/product
 * validation is still authoritative in its existing contract. */
function decimalIdentity(value: unknown): {digits:string;power:number}|null {
  if (typeof value!=='number'&&typeof value!=='string') return null
  const match=/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value))
  if (!match) return null
  const fraction=match[2]??'',exponent=Number(match[3]??0)
  if (!Number.isSafeInteger(exponent)) return null
  const digits=(match[1]+fraction).replace(/^0+/,'')
  if (!digits) return null
  const coefficient=digits.replace(/0+$/,'')
  const power=exponent-fraction.length+(digits.length-coefficient.length)
  return Number.isSafeInteger(power)?{digits:coefficient,power}:null
}

export function exactRfqGridToken(raw: unknown, parsed: number): boolean {
  if (!Number.isFinite(parsed)||parsed<=0) return false
  const submitted=decimalIdentity(raw),recorded=decimalIdentity(parsed)
  return Boolean(submitted&&recorded&&submitted.power>=-2&&
    submitted.digits===recorded.digits&&submitted.power===recorded.power)
}

export const exactNegotiatedPriceToken = exactRfqGridToken
