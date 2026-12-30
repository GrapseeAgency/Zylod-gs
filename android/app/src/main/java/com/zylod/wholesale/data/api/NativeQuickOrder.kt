package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query

interface NativeQuickOrderApi{
    @GET("api/products/by-sku")
    suspend fun sku(@Query("sku") code:String,@Query("quantity") quantity:String?=null,
        @Query("productId") product:String?=null,@Query("variantId") variant:String?=null,
        @Query("supplierId") supplier:String?=null,@Query("page") page:Int=1):Response<QuickSkuEnvelope>
    @GET("api/products")
    suspend fun names(@Query("search") query:String,@Query("limit") limit:Int=20,@Query("page") page:Int=1):Response<QuickCatalogEnvelope>
}
@Serializable data class QuickCatalogEnvelope(val success:Boolean=false,val data:List<QuickCatalogProduct> = emptyList(),val pagination:QuickCatalogPagination?=null)
@Serializable data class QuickCatalogPagination(val page:Int,val limit:Int,val totalPages:Int)
@Serializable data class QuickCatalogProduct(val id:String,val name:String,val thumbnailUrl:String?=null)
@Serializable data class QuickSkuEnvelope(val success:Boolean=false,val data:QuickSkuLookup?=null)
@Serializable data class QuickSkuLookup(
    val querySku:String,val state:String,val options:List<QuickSkuOption> = emptyList(),val line:QuickSkuOption?=null,
    val page:Int,val pageSize:Int,val hasMore:Boolean,val pricingBasis:String,
)
@Serializable data class QuickSkuOption(
    val productId:String,val variantId:String?=null,val supplierId:String,val supplierName:String,
    val productName:String,val slug:String?=null,val thumbnailUrl:String?=null,val productSku:String?=null,val variantSku:String?=null,
    val variantName:String?=null,val variantValue:String?=null,val matchedBy:String,
    val unit:String,val baseUnit:String,val bundleSize:Double?=null,val purchaseBasisKnown:Boolean,val currency:String,
    val moq:Double,val maxOrderQty:Double?=null,val availableStock:Double,
    val quantity:Double?=null,val unitPrice:Double?=null,val priceSource:String?=null,val appliedTierId:String?=null,
    val lineTotal:Double?=null,val issue:String?=null,
)
internal fun exactAsciiSkuMatch(a:String,b:String):Boolean{
    fun fold(s:String)=s.map{c->if(c in 'A'..'Z')c.lowercaseChar()else c}.joinToString("")
    return fold(a)==fold(b)
}
internal fun QuickSkuOption.matchesCode(code:String):Boolean=
    productId.isNotBlank()&&supplierId.isNotBlank()&&productName.isNotBlank()&&
        when(matchedBy){"product_sku"->productSku?.let{exactAsciiSkuMatch(it,code)}==true
            "variant_sku"->variantId!=null&&variantSku?.let{exactAsciiSkuMatch(it,code)}==true
            else->false}
internal fun QuickSkuOption.sameOption(other:QuickSkuOption):Boolean=
    productId==other.productId&&variantId==other.variantId&&supplierId==other.supplierId
internal fun QuickSkuLookup.checked(code:String,pageIndex:Int,selection:QuickSkuOption?=null):Boolean=
    exactAsciiSkuMatch(querySku,code)&&page==pageIndex&&pageSize==25&&pricingBasis=="catalog_quantity_before_cart_merges_discounts_or_shipping"&&
        when(state){
            "choose"->line==null&&options.isNotEmpty()&&options.size<=25&&
                options.all{it.matchesCode(code)}&&options.map{it.productId to it.variantId}.distinct().size==options.size&&selection==null
            "resolved"->options.isEmpty()&&line?.matchesCode(code)==true&&pageIndex==1&&!hasMore&&
                (selection==null||line.sameOption(selection))
            else->false
        }

internal fun QuickSkuOption.reviewedLine():PdpCartLine?{
    if(!purchaseBasisKnown||currency!="BDT"||issue!=null||!validRecordedCartBasis(baseUnit,bundleSize))return null
    if(unit!=(if(bundleSize!=null&&bundleSize>1)"bundle" else baseUnit))return null
    if(bundleSize!=null&&bundleSize<=1)return null
    if(variantId!=null&&(variantId.isBlank()||variantName.isNullOrBlank()||variantValue.isNullOrBlank()))return null
    if(variantId==null&&(variantName!=null||variantValue!=null||variantSku!=null))return null
    val qty=quantity?.takeIf{parseWholesaleQuantity(exactQuantityText(it))==it&&it<=10000}?:return null
    if(wholesaleQuantityIssue(exactQuantityText(qty),moq,availableStock,maxOrderQty)!=null)return null
    val price=unitPrice?.takeIf{it.isFinite()&&it>0}?:return null
    if(lineTotal?.takeIf{it.isFinite()&&it>=0}==null||priceSource.isNullOrBlank())return null
    val item=buildJsonObject{
        put("productId",productId);put("productName",productName);put("productSku",productSku?.let(::JsonPrimitive)?:JsonNull)
        put("supplierId",supplierId);put("variantId",variantId?.let(::JsonPrimitive)?:JsonNull)
        put("variantName",variantName?.let(::JsonPrimitive)?:JsonNull);put("variantValue",variantValue?.let(::JsonPrimitive)?:JsonNull)
        put("variantSku",variantSku?.let(::JsonPrimitive)?:JsonNull);put("unit",unit);put("baseUnit",baseUnit)
        put("bundleSize",bundleSize?.let(::JsonPrimitive)?:JsonNull);put("selection",if(variantId!=null)"variant" else "listing")
    }
    return PdpCartLine(productId,variantId,qty,item,price,"BDT")
}
