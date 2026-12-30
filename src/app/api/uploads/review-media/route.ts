import { NextRequest, NextResponse } from 'next/server'
import { link, readFile, unlink, writeFile } from 'fs/promises'
import { createHash, randomUUID } from 'crypto'
import path from 'path'
import { writableReviewMediaDirectory } from '@/lib/product-media-storage'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * POST /api/uploads/review-media — REAL file upload for review media.
 * multipart/form-data field: `file` (image or video, buyer-only).
 *
 * - Validates MIME type + size (images ≤5MB, videos ≤50MB).
 * - Writes the actual bytes to public/uploads/review-media/<uuid>.<ext>
 *   and returns the publicly served URL.
 * - The returned URL is a real file on the deployment node — never a blob
 *   URL that dies on reload.
 *
 * NOTE for Railway: the container filesystem is ephemeral between deploys;
 * switch UPLOAD_DIR to a mounted volume path via env when persistent storage
 * is attached (UPLOAD_DIR). This endpoint stays identical.
 */
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_VIDEO_BYTES = 50 * 1024 * 1024

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['buyer'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'You must be signed in as a buyer to upload review media' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'review-upload', 20, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "multipart field 'file' is required" }, { status: 400 })
    }

    const { type, size } = file
    if (!IMAGE_TYPES.includes(type) && !VIDEO_TYPES.includes(type)) {
      return NextResponse.json(
        { error: `Unsupported file type ${type || 'unknown'} — allowed: jpeg, png, webp, gif, mp4, webm, mov` },
        { status: 400 }
      )
    }
    if (size === 0) return NextResponse.json({ error: 'Empty file' }, { status: 400 })
    const max = VIDEO_TYPES.includes(type) ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES
    if (size > max) {
      return NextResponse.json(
        { error: `File too large (${(size / 1024 / 1024).toFixed(1)}MB) — max ${max / 1024 / 1024}MB for this type` },
        { status: 400 }
      )
    }

    // Optional: associate with the product being reviewed (audit trail)
    const productId = typeof form?.get('productId') === 'string' ? String(form.get('productId')) : ''
    if (productId) {
      const product = await db.products.findUnique({ where: { id: productId }, select: { id: true } })
      if (!product) {
        return NextResponse.json({ error: 'productId does not match a real product' }, { status: 400 })
      }
    }

    const key = request.headers.get('Idempotency-Key')
    if (key !== null && (!productId || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key) || type !== 'image/jpeg')) {
      return NextResponse.json({ error: 'A named product, generated key and prepared JPEG are required for recoverable photo uploads' }, { status: 400 })
    }
    const ext = EXT_BY_TYPE[type]
    const filename = key
      ? 'r-' + createHash('sha256').update(JSON.stringify(['review-photo-v1',auth.user.id,productId,key.toLowerCase()])).digest('hex') + '.jpg'
      : `${randomUUID()}.${ext}`
    const uploadDir = await writableReviewMediaDirectory()
    if (!uploadDir) return NextResponse.json({ error: 'Review media storage is unavailable' }, { status: 503 })
    const bytes = Buffer.from(await file.arrayBuffer())
    const target = path.join(uploadDir, filename)
    let replay = false
    if (key) {
      // Publish only whole images; retries with identical scope/key cannot create another attachment.
      const staged = path.join(uploadDir, '.' + randomUUID() + '.pending')
      await writeFile(staged, bytes, {flag:'wx',mode:0o600})
      try {
        try { await link(staged,target) }
        catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
          if (!(await readFile(target)).equals(bytes))
            return NextResponse.json({error:'The selected photo differs from its earlier upload',code:'photo_changed'}, {status:409})
          replay = true
        }
      } finally { await unlink(staged) }
    } else await writeFile(target, bytes, { flag: 'wx' })

    const url = `/uploads/review-media/${filename}`

    return NextResponse.json({ success: true, data: { url, type, size, uploadedBy: auth.user.id, ...(key ? {productId,uploadKey:key.toLowerCase()} : {}) } }, { status: replay ? 200 : 201 })
  } catch (error) {
    console.error('Review media upload error:', error)
    return NextResponse.json({ error: 'Upload failed — please retry' }, { status: 500 })
  }
}
