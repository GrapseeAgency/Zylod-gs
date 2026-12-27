/** Review rows store media references, not guarantees that old upload files
 * remain available or that a reference has a particular MIME type. Keep
 * actual stored nonblank strings; malformed/nonarray legacy data supplies
 * no identifiable reference and must not break a product/review read. */
export function storedReviewMediaReferences(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : []
  } catch { return [] }
}

/** Same whitespace recognized by String.trim for matching actual stored
 * string references with SQLite's explicit trim character list. */
export const REVIEW_MEDIA_WHITESPACE = ' \t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'
