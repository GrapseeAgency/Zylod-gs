import { db } from '@/lib/db'

/** Count and average the same observations, including reviews older than any preview. */
export async function storeRatingSummary(supplierId: string) {
  const result = await db.supplierReviews.aggregate({ where: { supplierId },
    _avg: { rating: true }, _count: { _all: true } })
  return { ratingAvg: Math.round((result._avg.rating ?? 0)*10)/10, ratingCount: result._count._all }
}
