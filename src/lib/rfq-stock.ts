import { RfqContractError } from './rfq-write'

/** Stock quantities are integer hundredths of the listing's purchasable unit.
 * Older SQLite Float decrements can store 0.30 - 0.10 just below 0.20, while
 * Prisma's displayed scalar is exactly 0.20. Do not authorize an overdraft by
 * adding an epsilon to demand. Decide availability using whole hundredths;
 * only tolerate machine representational noise when matching a read balance. */
function representationTolerance(value:number){
  return Math.min(1e-8,8*Number.EPSILON*Math.max(1,Math.abs(value)))
}
export function stockSteps(value:number):number{
  const steps=Math.round(value*100)
  if(!Number.isFinite(value)||value<0||!Number.isSafeInteger(steps)||Math.abs(steps/100-value)>representationTolerance(value))
    throw new RfqContractError('The recorded inventory is outside the supported two-decimal stock precision. Reconcile this listing before ordering.')
  return steps
}
export function stockBalance(value:number){return stockSteps(value)/100}
export function stockChange(before:number,difference:number){
  const initial=stockSteps(before),delta=stockSteps(Math.abs(difference))
  const after=initial+(difference<0?-delta:delta)
  if(after<0)throw new RfqContractError('Insufficient stock for the exact quoted quantity.',409,initial/100)
  if(!Number.isSafeInteger(after))throw new RfqContractError('The resulting inventory count is outside the supported range.')
  const canonical=initial/100,tolerance=representationTolerance(canonical)
  // This CAS window identifies the value read, NOT the minimum sale amount;
  // it is many orders smaller than one inventory quantum, and parent writes
  // also guard the inventory revision. Always store the exact grid value.
  return {matches:{gte:Math.max(0,canonical-tolerance),lte:canonical+tolerance},next:after/100}
}
