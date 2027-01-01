import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {productPayloadSchema} from '@/lib/product-contract'
import {catalogIssueMap,readCatalogInputJson} from '@/lib/catalog-precision'
import {authoringOwner,listingReview,ListingReviewIssue} from '@/lib/approved-listing-review'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store'}})
async function handle(r:NextRequest,review:boolean){try{
 const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);if(a.user.userType!=='supplier')return json({code:'SUPPLIER_ROLE_REQUIRED'},403)
 const g=checkRateLimit(r,'listing-authoring-review',120,60000);if(!g.ok)return rateLimitResponse(g);const owner=a.user.id
 if(!review)return json({success:true,data:{ownerId:owner,supplier:await authoringOwner(db,owner),currency:'BDT',listingAfterFiling:'pending_marketplace_moderation',published:false}})
 const {body,issues}=await readCatalogInputJson(r);if(issues.length)return json({code:'PRODUCT_TERMS_PRECISION',issues:catalogIssueMap(issues)},422)
 const parsed=productPayloadSchema.safeParse(body);if(!parsed.success)return json({code:'INVALID_LISTING',issues:parsed.error.flatten().fieldErrors},422)
 return json({success:true,data:await db.$transaction(tx=>listingReview(tx,owner,parsed.data))})
 }catch(e){if(e instanceof ListingReviewIssue)return json({code:e.code},e.status);if(e instanceof SyntaxError)return json({code:'INVALID_LISTING'},400);return json({code:'LISTING_REVIEW_UNAVAILABLE'},503)}}
export const GET=(r:NextRequest)=>handle(r,false)
export const POST=(r:NextRequest)=>handle(r,true)
