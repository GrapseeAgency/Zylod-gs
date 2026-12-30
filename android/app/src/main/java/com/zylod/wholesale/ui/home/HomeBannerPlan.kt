package com.zylod.wholesale.ui.home

import com.zylod.wholesale.data.api.HomeOfferWindow
import java.net.URLDecoder
import java.net.URLEncoder

enum class HomeOffersAvailability {Unknown,Paused,Live}
internal fun homeProgram(response:HomeOfferWindow?):HomeOffersAvailability=when{
    response?.success!=true->HomeOffersAvailability.Unknown
    response.program?.available==false->HomeOffersAvailability.Paused
    response.program?.available==true || !response.data?.all.isNullOrEmpty()->HomeOffersAvailability.Live
    else->HomeOffersAvailability.Unknown
}
internal enum class BannerSubject{Product,Category,Directory,Catalog,Offers,PausedOffers,Discovery}
internal data class HomeBannerPlan(val page:String,val query:String,val subject:BannerSubject)
/** Do not turn a missing listing ID into an unrelated generic result, an arbitrary page into
 * an implicit action, or a suspended program into a sale. The published banner remains visible. */
internal fun homeBannerPlan(page:String?,rawQuery:String,program:HomeOffersAvailability):HomeBannerPlan?{
    val name=page?.trim()?.takeIf{it.isNotBlank()}?:return null
    val q=linkedMapOf<String,String>()
    try{
        rawQuery.removePrefix("?").split('&').filter{it.isNotBlank()}.forEach{part->
            val k=URLDecoder.decode(part.substringBefore('='),"UTF-8")
            val v=URLDecoder.decode(part.substringAfter('=',""),"UTF-8").trim()
            if(k.isBlank()||v.isBlank()||k.any(Char::isISOControl)||v.any(Char::isISOControl)||q.containsKey(k))return null
            q[k]=v
        }
    }catch(_:IllegalArgumentException){return null}
    fun packed(fields:Map<String,String>)=fields.entries.joinToString("&"){(k,v)->URLEncoder.encode(k,"UTF-8")+"="+URLEncoder.encode(v,"UTF-8").replace("+","%20")}
    return when(name){
        "product-detail"->{
            if(q.keys.any{it !in setOf("id","slug","productId","variantId")})return null
            val keys=listOfNotNull(q["productId"],q["id"]).distinct()
            if(keys.size>1 || (keys.isNotEmpty()&&q["slug"]!=null))return null
            val id=keys.singleOrNull()?:q["slug"]?:return null
            HomeBannerPlan("product-detail",packed(buildMap{put("productId",id);q["variantId"]?.let{put("variantId",it)}}),BannerSubject.Product)
        }
        "category-products","product-list","all-products"->{
            val allowed=setOf("category","categoryId","categorySlug","search","q","brand","supplier","supplierId","minPrice","maxPrice","moq","maxMoq","sortBy","sortOrder","page","limit","clearance","seasonal")
            if(q.keys.any{it !in allowed})return null
            val params=com.zylod.wholesale.ui.catalog.parseCatalogQuery(packed(q),name=="category-products")
            if(!params.valid)return null
            HomeBannerPlan(name,packed(q),if(name=="category-products")BannerSubject.Category else BannerSubject.Catalog)
        }
        "categories","category-browser"->if(q.isEmpty())HomeBannerPlan("category-browser","",BannerSubject.Directory) else null
        "flash-sale","flash-sale-page","deals","flash-deals","daily-deals","hot-deals"->if(q.isNotEmpty())null else if(program==HomeOffersAvailability.Paused)
            HomeBannerPlan("product-list","",BannerSubject.PausedOffers) else HomeBannerPlan(if(name=="flash-sale")"flash-deals" else name,"",BannerSubject.Offers)
        "new-arrivals","trending-products","clearance","seasonal-sale","brand-showcase"->if(q.isEmpty())HomeBannerPlan(name,"",BannerSubject.Discovery) else null
        else->null
    }
}
