/** Actual marketplace checkout/receipt currency is BDT. Browsing currency
 * preferences must not round away settlement minor units or imply another
 * payable currency. */
export function formatSettlementBdt(amount:number):string {
  return Number.isFinite(amount)?'৳'+amount.toLocaleString('en-BD',{minimumFractionDigits:2,maximumFractionDigits:2}):'—'
}

/** Existing quantity, MOQ and price are per purchasable unit, which may be
 * a bundle of recorded base units. Never divide or multiply the order qty. */
export function purchasableUnitLabel(unit:string|null|undefined,bundleSize:number|null|undefined):string {
  const base=unit||'unit'
  return typeof bundleSize==='number'&&Number.isFinite(bundleSize)&&bundleSize>1?'bundle ('+bundleSize.toLocaleString('en-BD',{maximumFractionDigits:2})+' '+base+')':base
}
