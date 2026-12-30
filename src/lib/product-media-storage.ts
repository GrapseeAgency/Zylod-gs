import path from 'node:path'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { Readable } from 'node:stream'

export type MediaFamily = 'products' | 'videos'

// Keep existing upload locations and public URLs unchanged, including the
// historically flat mounted directory for both photo and clip uploads.
export function productMediaDirectory(family: MediaFamily) {
  return path.resolve(process.env.PRODUCT_MEDIA_UPLOAD_DIR || path.join(process.cwd(), 'public', 'uploads', family))
}

const filenamePattern = /^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.(png|jpg|webp|mp4|webm)$/
const types = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm' }
const unavailable = () => new Response(null, { status: 404 })

export async function serveProductMedia(request: Request, family: MediaFamily, filename: string) {
  const ext = filenamePattern.exec(filename)?.[2] as keyof typeof types | undefined
  if (!ext || (family === 'videos') !== (ext === 'mp4' || ext === 'webm')) return unavailable()
  let file
  try {
    const dir = await realpath(productMediaDirectory(family))
    // Private verification storage must never double as public product media.
    const privateDir = process.env.KYC_PRIVATE_DIR || path.join(process.cwd(), '.private', 'verification')
    const privateRoot = await realpath(privateDir).catch(() => path.resolve(privateDir))
    if (dir === privateRoot || dir.startsWith(privateRoot + path.sep) || privateRoot.startsWith(dir + path.sep)) return unavailable()
    file = await open(path.join(dir, filename), constants.O_RDONLY | constants.O_NOFOLLOW)
    const stat = await file.stat()
    if (!stat.isFile()) return unavailable()
    const headers = new Headers({ 'Content-Type': types[ext], 'Content-Length': String(stat.size),
      'Cache-Control': 'public, max-age=0, must-revalidate', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' })
    let start = 0, end = stat.size - 1, status = 200
    const range = request.headers.get('range')
    const matched = range?.match(/^bytes=(\d*)-(\d*)$/)
    // An unrecognized or multi-part Range may be ignored (full response).
    if (request.method === 'GET' && matched && (matched[1] || matched[2])) {
      if (matched[1]) { start = Number(matched[1]); if (matched[2]) end = Math.min(end, Number(matched[2])) }
      else start = Math.max(0, stat.size - Number(matched[2]))
      if (start > end || !Number.isSafeInteger(start) || !Number.isSafeInteger(end))
        return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + stat.size } })
      status = 206
      headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + stat.size)
      headers.set('Content-Length', String(end - start + 1))
    }
    if (request.method === 'HEAD' || !stat.size) return new Response(null, { status, headers })
    const stream = file.createReadStream({ start, end, autoClose: true })
    file = undefined // the stream now owns the file handle
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status, headers })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'ELOOP') return unavailable()
    return new Response(null, { status: 503 })
  } finally {
    if (file) await file.close()
  }
}
