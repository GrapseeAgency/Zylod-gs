/** JSON.parse normally turns the numeric token 1.23000000000000001 into
 * 1.23. Keep the submitted quantity digits separately; the original parsed
 * body (including numeric vs string types) is still used by existing schemas
 * and historical idempotency fingerprints. */
export function parsePurchaseInputJson(text: string) {
  const digits = new WeakMap<object, string>()
  const reviewedDigits = new WeakMap<object, Partial<Record<"amount"|"unallocatedQuantity"|"expectedPrice"|"expectedShippingPrice"|"expectedUnitPrice"|"bundleSize"|"samplePrice"|"pricePerUnit"|"rating"|"targetPrice"|"targetPricePerUnit",string>>>()
  let needsFallback = false
  const body = JSON.parse(text, function (this: object, key: string, value: unknown, context?: { source?: string }) {
    if (key === 'quantity' && typeof value === 'number') {
      if (typeof context?.source === 'string') digits.set(this, context.source)
      else needsFallback = true
    }
    if ((key === 'amount' || key === 'unallocatedQuantity' || key === 'expectedPrice' || key === 'expectedShippingPrice' || key === 'expectedUnitPrice' || key === 'bundleSize' || key === 'samplePrice' || key === 'pricePerUnit' || key === 'rating' || key === 'targetPrice' || key === 'targetPricePerUnit') && typeof value === 'number') {
      if (typeof context?.source === 'string') {
        const existing = reviewedDigits.get(this) ?? {}
        existing[key]=context.source
        reviewedDigits.set(this,existing)
      } else needsFallback=true
    }
    return value
  })
  // Older JS engines lack reviver source text. Only on those engines parse
  // a second view of the already valid JSON: keep complete JSON strings
  // untouched, and quote numeric tokens outside strings. This view is used
  // only for original quantity and optional reviewed/declared price digits, never as the application payload.
  const sourceBody = needsFallback ? JSON.parse(text.replace(
    /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    token => token.startsWith('"') ? token : JSON.stringify(token),
  )) : body
  const original = (row: unknown): unknown => row && typeof row === 'object'
    ? digits.get(row) ?? (row as { quantity?: unknown }).quantity : undefined
  const originalReviewedPrice=(row:unknown,key:'amount'|'unallocatedQuantity'|'expectedPrice'|'expectedShippingPrice'|'expectedUnitPrice'|'bundleSize'|'samplePrice'|'pricePerUnit'|'rating'|'targetPrice'|'targetPricePerUnit'):unknown=>row&&typeof row==='object'
    ? reviewedDigits.get(row)?.[key] ?? (row as Record<string,unknown>)[key] : undefined
  const originalBasisBundle=(row:unknown)=>row&&typeof row==='object'
    ? originalReviewedPrice((row as {expectedPurchaseBasis?:unknown}).expectedPurchaseBasis,'bundleSize'):undefined
  const warehouseCounts=Array.isArray(sourceBody?.updates)?sourceBody.updates.map((row:unknown)=>{
    const item=row&&typeof row==='object'?row as Record<string,unknown>:null
    return {unallocated:originalReviewedPrice(row,'unallocatedQuantity'),locations:Array.isArray(item?.locations)?item.locations.map(original):[]}
  }) as Array<{unallocated:unknown;locations:unknown[]}>:[]
  return { body, warehouseCounts, quantity: original(sourceBody),
    itemQuantities: Array.isArray(sourceBody?.items) ? sourceBody.items.map(original) as unknown[] : [] as unknown[],
    restockItemQuantities: Array.isArray(sourceBody?.restockItems) ? sourceBody.restockItems.map(original) as unknown[] : [] as unknown[],
    expectedShippingPrice: originalReviewedPrice(sourceBody,'expectedShippingPrice'),
    expectedUnitPrice: originalReviewedPrice(sourceBody,'expectedUnitPrice'),
    reviewedItemBundleSize: originalReviewedPrice(sourceBody?.expectedItem,'bundleSize'),
    watchExpectedBundleSize: originalReviewedPrice(sourceBody?.expectedBasis,'bundleSize'),
    rfqItemTargetPrices: Array.isArray(sourceBody?.items)?sourceBody.items.map((row:unknown)=>originalReviewedPrice(row,'targetPrice')) as unknown[]:[] as unknown[],
    alertTargetPrice: originalReviewedPrice(sourceBody,'targetPrice'),
    paymentProofAmount: originalReviewedPrice(sourceBody,'amount'),
    samplePrice: originalReviewedPrice(sourceBody,'samplePrice'),
    supportRating: originalReviewedPrice(sourceBody,'rating'),
    rfqPricePerUnit: originalReviewedPrice(sourceBody,'pricePerUnit'),
    supplierQuoteLinePackSizes:Array.isArray(sourceBody?.lines)?sourceBody.lines.map((row:{expectedItem?:unknown})=>originalReviewedPrice(row?.expectedItem,'bundleSize')) as unknown[]:[] as unknown[],
    rfqLinePrices: Array.isArray(sourceBody?.lines)?sourceBody.lines.map((row:unknown)=>originalReviewedPrice(row,'pricePerUnit')) as unknown[]:[] as unknown[],
    rfqRevisionTargetPrices: Array.isArray(sourceBody?.targets)?sourceBody.targets.map((row:unknown)=>originalReviewedPrice(row,'targetPricePerUnit')) as unknown[]:[] as unknown[],
    rfqBasketReviewedPackSizes: Array.isArray(sourceBody?.basketLines)?sourceBody.basketLines.map((r:{expectedItem?:unknown})=>originalReviewedPrice(r?.expectedItem,'bundleSize')) as unknown[]:[] as unknown[],
    rfqBasketQuantities: Array.isArray(sourceBody?.basketLines)?sourceBody.basketLines.map(original) as unknown[]:[] as unknown[],
    rfqSourcingQuantities: Array.isArray(sourceBody?.sourcingLines)?sourceBody.sourcingLines.map(original) as unknown[]:[] as unknown[],
    rfqSourcingBundleSizes: Array.isArray(sourceBody?.sourcingLines)?sourceBody.sourcingLines.map((row:unknown)=>originalReviewedPrice(row,'bundleSize')) as unknown[]:[] as unknown[],
    expectedPurchaseBasisBundleSize: originalBasisBundle(sourceBody),
    cartReviewedPackSizes:Array.isArray(sourceBody?.items)?sourceBody.items.map((row:{expectedItem?:unknown})=>originalReviewedPrice(row?.expectedItem,'bundleSize')) as unknown[]:[] as unknown[],
    itemExpectedPurchaseBasisBundleSizes:Array.isArray(sourceBody?.items)?sourceBody.items.map(originalBasisBundle) as unknown[]:[] as unknown[],
    itemExpectedUnitPrices: Array.isArray(sourceBody?.items)?sourceBody.items.map((row:unknown)=>originalReviewedPrice(row,'expectedUnitPrice')) as unknown[]:[] as unknown[],
    shippingChoiceExpectedPrices: Array.isArray(sourceBody?.shippingChoices)?sourceBody.shippingChoices.map((row:unknown)=>originalReviewedPrice(row,'expectedPrice')) as unknown[]:[] as unknown[] }
}

export async function readPurchaseInputJson(request: Request) {
  return parsePurchaseInputJson(await request.text())
}
