import {NextResponse} from 'next/server'
import {cachedPublicCategoryDirectory} from '@/lib/public-category-directory'

export async function GET(){
  try{
    const {data,source}=await cachedPublicCategoryDirectory()
    return NextResponse.json({success:true,data,meta:{snapshot:source,counts:'direct_public_listings'}})
  }catch(error){
    console.error('Categories error:',error)
    return NextResponse.json({error:'Category directory unavailable'},{status:503})
  }
}
