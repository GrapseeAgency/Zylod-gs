import {questionFilter} from './product-question-filter'
/** Dated boundary rather than a row reference: an archived page can continue
 * when the last item shown has since disappeared. Product-bound exact IDs
 * also disambiguate equal timestamps, including older imported threads. */
export function questionWindow(query: URLSearchParams, productId: string) {
  const archive = query.get('view') === 'archive'
  const filter = archive ? questionFilter(query) : {status:'all' as const, search:''}
  if (!filter) return null
  const raw = query.get('limit')
  if (archive && raw !== null && !/^(?:[1-9]|[1-4][0-9]|50)$/.test(raw)) return null
  const limit = archive ? Number(raw ?? 20) : 50
  const token = archive ? query.get('cursor') : null
  let after: { id: string; createdAt: Date } | null = null
  if (token !== null) {
    try {
      if (!/^[A-Za-z0-9_-]{1,1500}$/.test(token)) return null
      const p: unknown = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'))
      if (!Array.isArray(p) || (p.length !== 4 && p.length !== 5) || p[0] !== 1 || p[1] !== productId
        || typeof p[2] !== 'string' || typeof p[3] !== 'string' || !p[3] || p[3].length > 256) return null
      if(p.length===4 ? (filter.search!=='' || filter.status!=='all') : JSON.stringify(p[4])!==JSON.stringify([filter.status,filter.search])) return null
      const createdAt = new Date(p[2])
      if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== p[2]) return null
      after = { createdAt, id: p[3] }
    } catch { return null }
  }
  return { archive, limit, after, filter }
}

export function nextQuestionCursor(productId: string, row: {id: string; createdAt: Date}, filter:{status:string;search:string}) {
  return Buffer.from(JSON.stringify([1, productId, row.createdAt.toISOString(), row.id,[filter.status,filter.search]])).toString('base64url')
}
