import { serveReviewMedia } from '@/lib/product-media-storage'

export const dynamic = 'force-dynamic'
export async function GET(request: Request, context: {params: Promise<{filename:string}>}) {
  return serveReviewMedia(request, (await context.params).filename)
}
export const HEAD = GET
