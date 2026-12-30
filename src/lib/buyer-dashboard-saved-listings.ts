import {db} from './db'
import {catalogCardTerms} from './search-listing-terms'
import {isUsableReviewedPurchaseBasis} from './purchase-basis-precondition'

/** A saved relationship does not promise that an option can meet the MOQ, or even that the listing is still published. */
export async function buyerDashboardSavedListings(buyerId:string){
  const rows=await db.wishlists.findMany({where:{buyerId},take:5,orderBy:[{createdAt:'desc'},{id:'desc'}],
    select:{id:true,createdAt:true,product:{select:{id:true,name:true,isActive:true,isApproved:true,basePrice:true,currency:true,
      unit:true,bundleSize:true,moq:true,maxOrderQty:true,stockQuantity:true,thumbnailUrl:true,
      supplier:{select:{companyName:true,user:{select:{accountStatus:true}}}},
      images:{take:1,orderBy:[{sortOrder:'asc'},{id:'asc'}],select:{imageUrl:true}},
      priceTiers:{orderBy:[{minQty:'asc'},{id:'asc'}],select:{minQty:true,maxQty:true,pricePerUnit:true}},
      variants:{select:{stockQuantity:true,priceOverride:true}}}}}})
  return rows.map(row=>{
    const p=row.product,published=p.isActive&&p.isApproved&&p.supplier.user.accountStatus==='active'
    const terms=published?catalogCardTerms(p):null,validBasis=published&&isUsableReviewedPurchaseBasis(p)
    return {id:row.id,createdAt:row.createdAt.toISOString(),published,productId:published?p.id:null,name:published?p.name:null,
      supplier:published?p.supplier.companyName:null,thumbnailUrl:published?(p.thumbnailUrl||p.images[0]?.imageUrl||null):null,
      currency:published?p.currency:null,unit:validBasis?p.unit:null,bundleSize:validBasis?p.bundleSize:null,
      moq:validBasis?p.moq:null,requiresVariant:published&&p.variants.length>0,purchaseTerms:terms}
  })
}
