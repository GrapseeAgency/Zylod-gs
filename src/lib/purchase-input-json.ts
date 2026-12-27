/** JSON.parse normally turns the numeric token 1.23000000000000001 into
 * 1.23. Keep the submitted quantity digits separately; the original parsed
 * body (including numeric vs string types) is still used by existing schemas
 * and historical idempotency fingerprints. */
export function parsePurchaseInputJson(text: string) {
  const digits = new WeakMap<object, string>()
  let needsFallback = false
  const body = JSON.parse(text, function (this: object, key: string, value: unknown, context?: { source?: string }) {
    if (key === 'quantity' && typeof value === 'number') {
      if (typeof context?.source === 'string') digits.set(this, context.source)
      else needsFallback = true
    }
    return value
  })
  // Older JS engines lack reviver source text. Only on those engines parse
  // a second view of the already valid JSON: keep complete JSON strings
  // untouched, and quote numeric tokens outside strings. This view is used
  // only for the original quantity digits, never as the application payload.
  const sourceBody = needsFallback ? JSON.parse(text.replace(
    /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    token => token.startsWith('"') ? token : JSON.stringify(token),
  )) : body
  const original = (row: unknown): unknown => row && typeof row === 'object'
    ? digits.get(row) ?? (row as { quantity?: unknown }).quantity : undefined
  return { body, quantity: original(sourceBody),
    itemQuantities: Array.isArray(sourceBody?.items) ? sourceBody.items.map(original) as unknown[] : [] as unknown[],
    restockItemQuantities: Array.isArray(sourceBody?.restockItems) ? sourceBody.restockItems.map(original) as unknown[] : [] as unknown[] }
}

export async function readPurchaseInputJson(request: Request) {
  return parsePurchaseInputJson(await request.text())
}
