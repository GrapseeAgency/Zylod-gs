import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { lookupBarcodeCatalog } from '@/lib/barcode-catalog'
import ZAI from 'z-ai-web-dev-sdk'

const noStore = { headers: { 'Cache-Control': 'no-store' } }

/** GET /api/search/barcode?code=... — exact, currently public catalog identity. */
export async function GET(request: NextRequest) {
  try {
    const code = (request.nextUrl.searchParams.get('code') || '').trim()
    if (!code || code.length > 300) {
      return NextResponse.json({ error: 'Enter a barcode or SKU of 1 to 300 characters.' }, { status: 400 })
    }
    const result = await lookupBarcodeCatalog(code, request.nextUrl.origin)
    return NextResponse.json({
      success: true, data: result.product, state: result.state, match: result.match, message: result.message,
    }, noStore)
  } catch (error) {
    console.error('Barcode search error:', error)
    return NextResponse.json({ error: 'Barcode lookup failed' }, { status: 500 })
  }
}

/**
 * POST /api/search/barcode — scan an uploaded photo of a barcode / QR code.
 *
 * REAL decode: the photo is sent to the vision model which reads the actual
 * printed digits (1D barcode) or the encoded payload (QR). The extracted code
 * is then matched against the catalog by SKU / variant SKU / product id.
 * When the photo contains no legible code, or the code matches nothing, the
 * response is an honest null — an arbitrary product is NEVER returned.
 */
export async function POST(request: NextRequest) {
  const rl = checkRateLimit(request, 'search-barcode', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const formData = await request.formData()
    const image = formData.get('image')

    if (!image || !(image instanceof File)) {
      return NextResponse.json({ error: 'An image file is required' }, { status: 400 })
    }

    if (image.size > 8 * 1024 * 1024) {
      return NextResponse.json({ error: 'Image too large (max 8MB)' }, { status: 400 })
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(image.type)) {
      return NextResponse.json({ error: 'Only JPG, PNG, and WebP images are supported' }, { status: 400 })
    }

    // Read the photo and hand it to the vision model as a data URL.
    const buffer = Buffer.from(await image.arrayBuffer())
    const mime = image.type
    const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`

    const zai = await ZAI.create()
    const vision = await zai.chat.completions.createVision({
      model: 'glm-5v-turbo',
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text:
                'This photo should contain a product barcode or QR code. ' +
                'For a 1D barcode, read the digits printed UNDER the bars (not the product name). ' +
                'For a QR code, report the exact encoded text. ' +
                'Reply with the code value ONLY — no explanation, no quotes, no spaces, no punctuation added. ' +
                'If the photo contains no legible barcode or QR code, reply with exactly: NONE'
            },
            { type: 'image_url', image_url: { url: dataUrl } }
          ]
        }
      ],
      thinking: { type: 'disabled' }
    })

    let raw = (vision.choices[0]?.message?.content || '').trim()

    // Trim presentation wrappers only. Internal whitespace, punctuation
    // and case belong to the scanned identity and are never deleted.
    const wrapper = raw[0]
    if (raw.length > 1 && ['"', "'", '`'].includes(wrapper) && raw.at(-1) === wrapper) raw = raw.slice(1, -1).trim()

    if (!raw || /^NONE$/i.test(raw) || raw.length > 300) {
      return NextResponse.json({
        success: true,
        data: null,
        message: 'No legible barcode or QR code found in the photo'
      })
    }

    const result = await lookupBarcodeCatalog(raw, request.nextUrl.origin)
    return NextResponse.json({
      success: true,
      data: result.product ? { code: result.code, product: result.product } : null,
      code: result.code, state: result.state, match: result.match, message: result.message,
    }, noStore)
  } catch (error) {
    console.error('Barcode image scan error:', error)
    return NextResponse.json({ error: 'Failed to process barcode image' }, { status: 500 })
  }
}
