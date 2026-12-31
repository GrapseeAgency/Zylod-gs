package com.zylod.wholesale.ui.direct

import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.address.addressVersion
import com.zylod.wholesale.ui.paychoice.amountOk
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import okhttp3.RequestBody
import retrofit2.Response
import retrofit2.http.*
import java.util.UUID

internal interface DirectOrderApi {
    @POST("api/orders/create-direct/reviewed-address")
    suspend fun submit(@Header("Idempotency-Key") key:String,@Body original:RequestBody):Response<CheckoutCreateEnvelope>
    @POST("api/orders/create-direct/receipt")
    suspend fun receipt(@Header("Idempotency-Key") key:String,@Body original:RequestBody):Response<CheckoutCreateEnvelope>
}

internal data class ReviewedDirectProduct(val line:PdpCartLine,val weightKg:Double?,val minimum:Double,val photo:String?)
internal data class DirectAddress(val id:String,val revision:String)
internal data class DirectFreight(val method:String,val rate:String,val price:Double)
@Serializable internal data class DirectFiling(val key:String,val body:String)
internal fun directQuote(q:CheckoutQuoteOption):DirectFreight? {
    val rate=q.rateId?.takeIf{it.isNotBlank()}?:return null
    if(q.methodId.isBlank()||q.methodName.isBlank()||!amountOk(q.price))return null
    return DirectFreight(q.methodId,rate,q.price)
}
internal fun directBody(line:PdpCartLine,address:DirectAddress,method:String,freight:DirectFreight?,separate:Boolean):String?=runCatching{
    require(address.id.isNotBlank()&&addressVersion.matches(address.revision))
    require(method in setOf("cod","bank_transfer","mobile_banking","wallet"))
    require((freight==null)==separate)
    require(line.expectedCurrency=="BDT" && line.productId.isNotBlank() && line.quantity.isFinite() &&
        line.quantity>0 && line.quantity<=10000 && parseWholesaleQuantity(exactQuantityText(line.quantity))==line.quantity &&
        line.expectedUnitPrice.isFinite() && line.expectedUnitPrice>0)
    val item=line.expectedItem
    require(item.wireText("productId")==line.productId && item.wireText("supplierId")?.isNotBlank()==true)
    val unit=item.wireText("baseUnit")?.takeIf{it.isNotBlank()}?:error("unit")
    val pack=item.getValue("bundleSize")
    require(pack==JsonNull || (pack as? JsonPrimitive)?.takeUnless{it.isString}?.doubleOrNull?.let{it.isFinite()&&it>1.0}==true)
    require(line.variantId?.let{it.isNotBlank()&&item.wireText("variantId")==it&&item.wireText("selection")=="variant"}
        ?: (item["variantId"]==JsonNull&&item.wireText("selection")=="listing"))
    buildJsonObject{
        put("productId",line.productId);put("quantity",line.quantity)
        line.variantId?.let{ id->
            put("variantId",id)
            put("expectedVariantIdentity",buildJsonObject{
                for ((src,dst) in listOf("variantName" to "variantName","variantValue" to "variantValue")){
                    put(dst,item.wireText(src)?.takeIf{it.isNotBlank()}?:error("variant"))
                }
                val sku=item.getValue("variantSku");require(sku==JsonNull|| (sku as? JsonPrimitive)?.isString==true);put("sku",sku)
            })
        }
        put("expectedUnitPrice",line.expectedUnitPrice)
        put("expectedPurchaseBasis",buildJsonObject{put("unit",unit);put("bundleSize",pack)})
        put("shippingAddressId",address.id);put("expectedShippingAddressRevision",address.revision)
        put("paymentMethod",method)
        if(freight!=null){
            require(freight.method.isNotBlank()&&freight.rate.isNotBlank()&&amountOk(freight.price))
            put("shippingMethodId",freight.method);put("expectedShippingPrice",freight.price)
        } else put("acceptSeparateShipping",true)
    }.toString()
}.getOrNull()

/** Only a random reference travels in navigation. The prior catalog review stays
 * in this process, bound to the original buyer and API origin, for 30 minutes. */
internal object DirectHandoffs{
    private data class Item(val scope:String,val at:Long,val selection:PdpCartLine)
    private val entries=linkedMapOf<String,Item>()
    @Synchronized fun put(scope:String,line:PdpCartLine):String {
        val now=System.nanoTime();entries.entries.removeAll {now-it.value.at>=1_800_000_000_000L}
        while(entries.size>=16)entries.remove(entries.keys.first())
        val id=UUID.randomUUID().toString();entries[id]=Item(scope,now,line);return id
    }
    @Synchronized fun get(id:String,scope:String):PdpCartLine?=entries[id]?.takeIf{it.scope==scope && System.nanoTime()-it.at<1_800_000_000_000L}?.selection
}
