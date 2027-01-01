import {publicShopAccount} from '@/lib/public-shop-account'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { storeRatingSummary } from '@/lib/store-rating-summary'

const fresh={'Cache-Control':'private, no-store'}

/** Public listing profile, not the seller's private business/account record. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id:string }> }) {
  try {
    const {id}=await params
    const seller=await db.supplierProfiles.findFirst({
      where:{id,...publicShopAccount},
      select:{id:true,companyName:true,verificationStatus:true,createdAt:true,
        warehouseAddress:{select:{city:true,district:true}},
        warehouseLocations:{where:{isActive:true},select:{city:true,district:true}},
        supplierReviews:{orderBy:[{createdAt:'desc'},{id:'desc'}],take:10,
          select:{id:true,rating:true,comment:true,createdAt:true}},
        _count:{select:{products:{where:{isActive:true,isApproved:true}}}}},
    })
    if(!seller)return NextResponse.json({error:'Supplier not found'},{status:404,headers:fresh})
    return NextResponse.json({success:true,data:{
      id:seller.id, publicShopEligibility:'active_supplier_profile', companyName:seller.companyName, verificationStatus:seller.verificationStatus,
      ...(await storeRatingSummary(seller.id)), productCount:seller._count.products,
      warehouseCity:seller.warehouseAddress?.city||'',warehouseDistrict:seller.warehouseAddress?.district||'',
      additionalLocations:seller.warehouseLocations, createdAt:seller.createdAt,memberSince:seller.createdAt,
      reviews:seller.supplierReviews.map(r=>({...r,buyer:{name:'Anonymous'}})),
    }},{headers:fresh})
  }catch{return NextResponse.json({error:'Could not load supplier profile.'},{status:503,headers:fresh})}
}
