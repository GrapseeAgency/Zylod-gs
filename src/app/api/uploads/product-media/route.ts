import { NextRequest, NextResponse } from 'next/server'
import { writeFile } from 'fs/promises'
import path from 'path'
import crypto from 'crypto'
import { PRODUCT_IMAGE_TYPES, PRODUCT_VIDEO_TYPES, PRODUCT_IMAGE_MAX_MB, PRODUCT_VIDEO_MAX_MB } from '@/lib/product-media-contract'
import { writableProductMediaDirectory } from '@/lib/product-media-storage'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * POST /api/uploads/product-media — REAL product image/video upload (Task 50-a).
 * multipart/form-data field: `file` (supplier or admin session required).
 *
 * Validation (fail closed, honest errors):
 *  - Declared type allowlist: png/jpeg/webp (≤5MB) and mp4/webm (≤50MB).
 *  - MAGIC-BYTE sniffing: the declared Content-Type is client-supplied and
 *    never trusted — a renamed GIF/text file that declares image/png is
 *    rejected with 400 declared-vs-sniffed mismatch.
 *  - Oversize returns a real 413 carrying the actual byte size.
 *
 * Storage: disk, following the /api/uploads/kyc convention —
 *   default dir <cwd>/public/uploads/products/ with opaque random filenames
 *   + the real extension; override the base dir with PRODUCT_MEDIA_UPLOAD_DIR
 *   (env-driven, Railway-deployable: point it at a mounted volume and the
 *   files survive deploys — the container FS alone is ephemeral).
 * Returned `url` is the publicly served path (/uploads/products/<file>).
 */

import {EXT_BY_TYPE,sniffMediaType} from '@/lib/product-media-signatures'

export async function POST(request: NextRequest) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json(
      { error: auth.error || 'Authentication required' },
      { status: 401 }
    )
  }

  const rl = checkRateLimit(request, 'product-media-upload', 30, 5 * 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "multipart field 'file' is required" },
        { status: 400 }
      )
    }

    const declared = file.type
    const sizeBytes = file.size

    if (!PRODUCT_IMAGE_TYPES.includes(declared) && !PRODUCT_VIDEO_TYPES.includes(declared)) {
      return NextResponse.json(
        { error: `Unsupported file type "${declared || 'unknown'}" — allowed: PNG, JPEG, WebP images and MP4, WebM videos` },
        { status: 400 }
      )
    }

    const isVideo = PRODUCT_VIDEO_TYPES.includes(declared)
    const maxBytes = (isVideo ? PRODUCT_VIDEO_MAX_MB : PRODUCT_IMAGE_MAX_MB) * 1024 * 1024
    if (sizeBytes > maxBytes) {
      return NextResponse.json(
        {
          error: `File too large: ${(sizeBytes / 1024 / 1024).toFixed(1)}MB (${sizeBytes.toLocaleString('en-US')} bytes) — the limit is ${maxBytes / 1024 / 1024}MB for this type`,
        },
        { status: 413 }
      )
    }

    // Magic-byte gate — declared type must agree with the real bytes.
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
    const sniffed = sniffMediaType(head)
    if (!sniffed) {
      return NextResponse.json(
        { error: 'This file is not a real PNG, JPEG, WebP, MP4, or WebM — its content signature check failed' },
        { status: 400 }
      )
    }
    if (sniffed !== declared) {
      return NextResponse.json(
        { error: `File content is ${sniffed} but it was declared as ${declared} — renamed or mislabeled files are rejected` },
        { status: 400 }
      )
    }

    // Opaque unique filename + the REAL extension (same convention as /api/uploads/kyc).
    const ext = EXT_BY_TYPE[declared]
    const filename = `${crypto.randomUUID()}.${ext}`

    // Task 113 fix: videos live in /uploads/videos/ — the attach route
    // (POST /api/supplier/products/[id]/videos) validates that space and its
    // delete unlinks from it, so a video written to /uploads/products/ could
    // never be attached (the drill caught the seam). Images stay in products/.
    const uploadDir = await writableProductMediaDirectory(isVideo ? 'videos' : 'products')
    if (!uploadDir) return NextResponse.json({error:'Catalog file storage is unavailable. No upload was confirmed. Try again later.'},{status:503})
    await writeFile(path.join(uploadDir, filename), Buffer.from(await file.arrayBuffer()))

    return NextResponse.json({
      success: true,
      url: `/uploads/${isVideo ? 'videos' : 'products'}/${filename}`,
      type: isVideo ? 'video' : 'image',
      sizeBytes,
    })
  } catch (error) {
    if (process.env.PRODUCT_MEDIA_UPLOAD_DIR && ['ENOENT','ENOTDIR','EROFS','ENOSPC','EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      return NextResponse.json({error:'Catalog file storage is unavailable. No upload was confirmed. Try again later.'},{status:503})
    }
    console.error('Product media upload error:', error)
    return NextResponse.json({ error: 'Upload failed — please retry' }, { status: 500 })
  }
}
