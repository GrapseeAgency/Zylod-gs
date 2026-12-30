/** Shared by the listing form and the canonical product media uploader. */
export const PRODUCT_IMAGE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp']
export const PRODUCT_VIDEO_TYPES: readonly string[] = ['video/mp4', 'video/webm']
export const PRODUCT_IMAGE_MAX_MB = 5
export const PRODUCT_VIDEO_MAX_MB = 50
export const PRODUCT_VIDEO_LIMIT = 5

export const PRODUCT_VIDEO_LIMIT_MESSAGE = `A listing can have up to ${PRODUCT_VIDEO_LIMIT} videos, including links. Remove a video before adding another.`

/** Preserve an older, over-limit listing on ordinary edits without expanding its clips. */
export function listingVideoCountAllowed(next: readonly {url: string}[] = [], previous: readonly {videoUrl: string}[] = []) {
  if (next.length <= PRODUCT_VIDEO_LIMIT) return true
  if (next.length > previous.length) return false
  const remaining = new Map<string, number>()
  for (const {videoUrl} of previous) remaining.set(videoUrl, (remaining.get(videoUrl) ?? 0) + 1)
  for (const {url} of next) {
    const count = remaining.get(url) ?? 0
    if (!count) return false
    remaining.set(url, count - 1)
  }
  return true
}
