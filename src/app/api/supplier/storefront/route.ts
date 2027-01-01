import {publicShopAccount} from '@/lib/public-shop-account'
import { storeRatingSummary } from '@/lib/store-rating-summary'
import {featuredIds} from '@/lib/store-featured-ids'
import {sectionObject,storyKeys,readStoreStory} from '@/lib/storefront-sections'
import {saveStorefront,storefrontWriteFailure} from '@/lib/save-storefront-sections'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { publicStoreCertificateRollup } from '@/lib/public-store-certificates'
import { shapePublic as shapeWarehouse } from '@/lib/warehouses'

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const supplierId = searchParams.get('supplierId')

    const isPublic=searchParams.has('supplierId')
    if([...searchParams.keys()].some(k=>k!=='supplierId'||searchParams.getAll(k).length!==1)||isPublic&&(!supplierId||supplierId.trim()!==supplierId||supplierId.length>190))
      return NextResponse.json({code:'EXACT_SUPPLIER_PROFILE_REQUIRED'},{status:400})
    const auth=await authenticateRequest(request).catch(()=>null),viewerBuyerId=auth?.authenticated&&auth.user?.userType==='buyer'?auth.user.id:null
    if(!isPublic&&(!auth?.authenticated||!auth.user||auth.user.userType!=='supplier'))return NextResponse.json({code:'OWNER_SUPPLIER_SIGN_IN_REQUIRED'},{status:auth?.authenticated?403:401,headers:{'Cache-Control':'private, no-store'}})
    const supplier = await db.supplierProfiles.findFirst({
      where:isPublic?{id:supplierId!,...publicShopAccount}:{userId:auth!.user!.id,...publicShopAccount},
      include: {
        storeCustomization: true,
        products: {
          // Public read: only APPROVED and active listings are visible on a
          // storefront — pending/rejected moderation items stay private.
          where: { isActive: true, isApproved: true },
          take: 24,
          orderBy:[{createdAt:'desc'},{id:'asc'}],
          include: {priceTiers:{orderBy:{minQty:'asc'}},variants:{select:{stockQuantity:true,priceOverride:true}}}
        },
        supplierReviews: {
          // Task 105: newest-first and a fuller page — the Reviews tab
          // renders this list directly (the old take:10 unordered shape
          // made ordering an accident).
          take: 50,
          orderBy: { createdAt: 'desc' as const },
          select:{id:true,buyerId:true,rating:true,comment:true,createdAt:true}
        },
        _count: { select: { products: {where:{isActive:true,isApproved:true}}, supplierReviews: true } }
      }
    })

    if (!supplier) {
      return NextResponse.json({ error: 'Supplier not found' }, { status: 404 })
    }

    // Task 96: THE STOREFRONT TRUST ROLLUP — Task 92's productCertifications
    // rail aggregated across this supplier's PUBLIC products (the exact
    // visibility contract the storefront itself uses: isActive + isApproved —
    // a pending/rejected listing's certs never advertise trust). Every status
    // is server-computed by the SAME vocabulary the PDP tab uses, expired
    // rows are counted and badged (never silently dropped), and the recent
    // list carries real product attribution so a buyer can tap through to
    // the product's own certification tab. Empty = the honest zero, never a
    // fabricated claim.
    const certificationRollup=await publicStoreCertificateRollup(supplier.id)

    // Task 98: THE WAREHOUSE RAIL (public side) — the supplier's ACTIVE
    // ship-from locations. Inactive rows never advertise a place that
    // doesn't operate; the storefront's visibility contract again.
    const warehouseRows = await db.warehouseLocations.findMany({
      where: { supplierId: supplier.id, isActive: true },
      orderBy: { createdAt: 'asc' },
    })

    const sections=sectionObject(supplier.storeCustomization?.customSections)
    const savedIds=sections?(Object.hasOwn(sections,'featuredProductIds')?featuredIds(sections.featuredProductIds):[]):null
    const eligible=savedIds?.length?await db.products.findMany({where:{supplierId:supplier.id,id:{in:savedIds},isActive:true,isApproved:true},
      select:{id:true,name:true,sku:true,unit:true,bundleSize:true,currency:true,moq:true,basePrice:true,maxOrderQty:true,stockQuantity:true,thumbnailUrl:true,
        images:{select:{imageUrl:true},orderBy:{sortOrder:'asc'},take:1},priceTiers:{select:{minQty:true,maxQty:true,pricePerUnit:true},orderBy:{minQty:'asc'}},
        variants:{select:{stockQuantity:true,priceOverride:true}}}}):[]
    const byId=new Map(eligible.map(p=>[p.id,p])),featuredProducts=(savedIds??[]).flatMap(id=>byId.has(id)?[byId.get(id)!]:[])
    // A visitor only receives currently published collection IDs. Keep the owner's
    // full ordered selection so they can explicitly remove a withdrawn item.
    // Owner editors may round-trip other private settings. Anonymous and buyer
    // reads expose only known, typed public story fields and eligible featured IDs.
    const store=supplier.storeCustomization,story=readStoreStory(store?.customSections)
    const publicSections:Record<string,unknown>={}
    if(sections&&story){for(const field of storyKeys)if(Object.hasOwn(sections,field))publicSections[field]=story[field];if(Object.hasOwn(sections,'featuredProductIds'))publicSections.featuredProductIds=featuredProducts.map(p=>p.id)}
    const customization=store&&isPublic?{bannerUrl:store.bannerUrl,logoUrl:store.logoUrl,theme:store.theme,layout:store.layout,font:store.font,showRatings:store.showRatings,showContactInfo:store.showContactInfo,showCategories:store.showCategories,customSections:sections?JSON.stringify(publicSections):null}:store

    /* PUBLIC PROJECTION — this endpoint serves guests. The old code returned
       the raw supplierProfiles row, leaking KYC data (NID, trade license,
       TIN, bank details, rejection internals) AND reviewer emails/phones via
       supplierReviews.buyer. Only public storefront fields may leave here. */
    const ratings = await storeRatingSummary(supplier.id)
    const publicData = {
      id:supplier.id,scope:isPublic?'public_storefront':'owner_storefront',canonicalPath:'/?page=seller-storefront&supplierId='+encodeURIComponent(supplier.id),
      publicContact:{accountContactPublished:false,privateInquiryAvailable:true,requiresBuyerAccount:true,canCurrentViewerInquire:!!viewerBuyerId},companyName: supplier.companyName,
      verificationStatus: supplier.verificationStatus,
      ...ratings,
      memberSince: supplier.createdAt,
      storeCustomization: customization,
      featuredProducts,featuredReadable:savedIds!==null,
      products: supplier.products,
      certificationRollup,
      warehouses: warehouseRows.map(shapeWarehouse),
      reviews: (supplier.supplierReviews || []).map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        // No public reviewer-name consent is recorded.
        buyerName: 'Anonymous',
        mine: !!viewerBuyerId && r.buyerId === viewerBuyerId,
      })),
      counts: supplier._count,
      // Kept as _count for the storefront page's existing consumption.
      _count: supplier._count,
    }

    return NextResponse.json({
      success: true,
      data: publicData
    },{headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}})
  } catch (error) {
    console.error('Storefront GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'supplier-storefront-patch', 20, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const body = await request.json()
    const supplier = await db.supplierProfiles.findFirst({
      where: { userId: auth.user.id }
    })

    // SECURITY + de-fake campaign: never fabricate a supplier profile (the old
    // code auto-created one with dummy KYC — 'Wholesale Supplier',
    // nid '0000000000', 'BRAC Bank'). Only real suppliers with a real profile
    // may customize a storefront; everyone else gets an honest 403.
    if (!supplier) {
      return NextResponse.json(
        { error: 'Supplier profile required. Only registered suppliers can customize a storefront.' },
        { status: 403 }
      )
    }

    const custom=await saveStorefront(supplier.id,body)

    return NextResponse.json({
      success: true,
      data: custom,
      message: 'Storefront updated successfully'
    })
  } catch (error) {
    const refusal=storefrontWriteFailure(error);if(refusal)return refusal
    console.error('Storefront PATCH error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
