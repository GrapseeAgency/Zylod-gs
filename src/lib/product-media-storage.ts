import {originalAssetFile,publicAssetInfo,assetVault} from './reviewed-public-asset'
import path from 'node:path'
import { constants } from 'node:fs'
import { access, mkdir, open, realpath, stat } from 'node:fs/promises'
import { Readable } from 'node:stream'

export type MediaFamily = 'products' | 'videos'

// Keep existing upload locations and public URLs unchanged, including the
// historically flat mounted directory for both photo and clip uploads.
export function productMediaDirectory(family: MediaFamily) {
  return publicDirectory(family)
}

type PublicFamily = MediaFamily | 'review-media'
const configuredDirectory = (family: PublicFamily) =>
  family === 'review-media' ? process.env.UPLOAD_DIR : process.env.PRODUCT_MEDIA_UPLOAD_DIR
function publicDirectory(family: PublicFamily) {
  return path.resolve(configuredDirectory(family) || path.join(process.cwd(), 'public', 'uploads', family))
}

type CatalogStorageStatus = 'configured_access_reported' | 'configured_unavailable' | 'default_paths_unverified'

async function separateFromPrivateStore(dir:string) {
  const privateDir=process.env.KYC_PRIVATE_DIR || path.join(process.cwd(), '.private', 'verification')
  const privateRoot=await realpath(privateDir).catch(()=>path.resolve(privateDir))
  return dir!==privateRoot && !dir.startsWith(privateRoot+path.sep) && !privateRoot.startsWith(dir+path.sep)
}

/** Non-mutating access observation. A directory is not proof of a mounted/durable disk. */
export async function checkPublicCatalogStorage():Promise<CatalogStorageStatus> {
  return checkPublicStorage('products')
}
async function checkPublicStorage(family: PublicFamily): Promise<CatalogStorageStatus> {
  if (!configuredDirectory(family)) return 'default_paths_unverified'
  try {
    const dir=await realpath(publicDirectory(family))
    if (!(await stat(dir)).isDirectory() || !await separateFromPrivateStore(dir)) return 'configured_unavailable'
    await access(dir,constants.R_OK|constants.W_OK|constants.X_OK)
    return 'configured_access_reported'
  } catch { return 'configured_unavailable' }
}

export async function writableProductMediaDirectory(family: MediaFamily) {
  return writableDirectory(family)
}
export async function writableReviewMediaDirectory() { return writableDirectory('review-media') }
async function writableDirectory(family: PublicFamily) {
  const dir=publicDirectory(family)
  // A missing configured volume must not silently become a new local folder.
  if (configuredDirectory(family))
    return await checkPublicStorage(family)==='configured_access_reported' ? dir : null
  await mkdir(dir,{recursive:true})
  return await separateFromPrivateStore(await realpath(dir)) ? dir : null
}

const filenamePattern = /^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.(png|jpg|gif|webp|mp4|webm|mov)$/
const types = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' }
const unavailable = () => new Response(null, { status: 404 })

export async function serveProductMedia(request: Request, family: MediaFamily, filename: string) {
  return servePublicMedia(request, family, filename)
}
export const serveReviewMedia = (request: Request, filename: string) => servePublicMedia(request, 'review-media', filename)
async function servePublicMedia(request: Request, family: PublicFamily, filename: string) {
  const legacy = filenamePattern.exec(filename)?.[2]
  // A reviewed photo may have a deterministic receipt name; catalog names stay unchanged.
  const keyed = family === 'review-media' ? /^r-[0-9a-f]{64}\.(jpg|png)$/.exec(filename)?.[1] : undefined
  const reviewed=family!=='review-media'?originalAssetFile.exec(filename)?.[2]:undefined
  const ext = (legacy || keyed || reviewed) as keyof typeof types | undefined
  if (!ext || (family !== 'review-media' && (ext === 'gif' || ext === 'mov' || (family === 'videos') !== (ext === 'mp4' || ext === 'webm')))) return unavailable()
  let file
  try {
    const info=reviewed&&family!=='review-media'?await publicAssetInfo(filename,family):null
    if(reviewed&&!info)return unavailable()
    const dir = reviewed?await assetVault():await realpath(publicDirectory(family)).catch(error=>{
      if(configuredDirectory(family)) return null
      throw error
    })
    if(!dir) return new Response(null,{status:503})
    if(!await separateFromPrivateStore(dir)) return unavailable()
    file = await open(path.join(dir, filename), constants.O_RDONLY | constants.O_NOFOLLOW)
    const stat = await file.stat()
    if (!stat.isFile()||(info&&stat.size!==info.size)) return unavailable()
    const headers = new Headers({ 'Content-Type': types[ext], 'Content-Length': String(stat.size),
      'Cache-Control': reviewed?'private, no-store':'public, max-age=0, must-revalidate', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' })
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
    if (code === 'ENOTDIR' && configuredDirectory(family)) return new Response(null,{status:503})
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'ELOOP') return unavailable()
    return new Response(null, { status: 503 })
  } finally {
    if (file) await file.close()
  }
}
