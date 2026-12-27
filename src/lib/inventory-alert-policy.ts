/** Existing supplier inventory summary convention, not a new stock policy. */
export const LOW_STOCK_FALLBACK=20
export function effectiveInventoryAlertThreshold(value:number|null|undefined){return value??LOW_STOCK_FALLBACK}
export function inventoryAlertState(quantity:number,threshold:number|null|undefined){
 return quantity<=0?'out':quantity<=effectiveInventoryAlertThreshold(threshold)?'low':null
}
