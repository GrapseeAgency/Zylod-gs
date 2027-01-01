import {NextRequest,NextResponse} from 'next/server'
import {db} from '@/lib/db'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {authoringOwner,ListingReviewIssue} from '@/lib/approved-listing-review'
import {editInclude,editedBasis} from '@/lib/reviewed-seller-edit'
import {productPayloadSchema} from '@/lib/product-contract'
import {readCatalogInputJson,catalogIssueMap} from '@/lib/catalog-precision'
import {tierIds} from '@/lib/listing-tier-edit'
import {SellerProductEditError} from '@/lib/seller-product-edit'
import {InventoryGridError} from '@/lib/inventory-quantity-grid'
export {PATCH} from '../route'
const json=(v:unknown,s=200)=>NextResponse.json(v,{status:s,headers:{'Cache-Control':'private, no-store'}})
type C={params:Promise<{id:string}>}
async function handle(r:NextRequest,c:C,preview:boolean){try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);if(a.user.userType!=='supplier')return json({code:'SUPPLIER_ROLE_REQUIRED'},403);const owner=a.user.id,{id}=await c.params;const g=checkRateLimit(r,'supplier-listing-edit-review',120,60000);if(!g.ok)return rateLimitResponse(g)
 const parsed=preview?await readCatalogInputJson(r):null;if(parsed?.issues.length)return json({code:'PRODUCT_TERMS_PRECISION',issues:catalogIssueMap(parsed.issues)},422)
 return json({success:true,data:await db.$transaction(async tx=>{const s=await authoringOwner(tx,owner),p=await tx.products.findFirst({where:{id,supplierId:s.id},include:editInclude});if(!p)throw new ListingReviewIssue(404,'PRODUCT_NOT_FOUND')
 if(!preview)return {ownerId:owner,supplier:s,product:p}
 const v=productPayloadSchema.safeParse(parsed?.body);if(!v.success)throw new ListingReviewIssue(422,'INVALID_LISTING_TERMS');return editedBasis(tx,owner,p,v.data,tierIds(parsed?.body,v.data.priceTiers.length))})})
 }catch(e){if(e instanceof ListingReviewIssue)return json({code:e.code},e.status);if(e instanceof SellerProductEditError)return json({code:e.code},409);if(e instanceof InventoryGridError)return json({code:'PRODUCT_INVENTORY_OFF_GRID'},422);return json({code:'EDIT_REVIEW_UNAVAILABLE'},503)}}
export const GET=(r:NextRequest,c:C)=>handle(r,c,false)
export const POST=(r:NextRequest,c:C)=>handle(r,c,true)
