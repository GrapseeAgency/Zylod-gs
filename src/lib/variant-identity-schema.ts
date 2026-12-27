import { z } from 'zod'
const recordedOptionLabel=z.string().refine(value=>value.trim().length>0)
export const reviewedVariantIdentitySchema=z.object({variantName:recordedOptionLabel,variantValue:recordedOptionLabel,sku:z.string().nullable()})
