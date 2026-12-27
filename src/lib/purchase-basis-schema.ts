import { z } from 'zod'

/** Kept server-side: the buyer UI only needs the small structural predicate. */
export const reviewedPurchaseBasisSchema=z.object({unit:z.string().min(1).max(100),bundleSize:z.number().nullable()})
