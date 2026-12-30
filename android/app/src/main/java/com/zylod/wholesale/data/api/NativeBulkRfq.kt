package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.Header
import retrofit2.http.POST
import java.time.LocalDate

interface NativeBulkRfqApi{
    @POST("api/rfq")
    suspend fun file(@Header("Idempotency-Key") key:String,@Body request:BulkRfqRequest):Response<BulkRfqEnvelope>
}
@Serializable data class BulkRfqRequest(
    val title:String,val description:String,val productId:String,val variantId:String?=null,
    val quantity:Double,val unit:String,val deliveryCity:String?=null,val deadline:String?=null,
    val expectedItem:JsonObject,val recoverOnly:Boolean?=null,
)
@Serializable data class BulkRfqAttempt(val key:String,val request:BulkRfqRequest)
@Serializable data class BulkRfqProof(val id:String,val status:String,val createdAt:String)
@Serializable data class BulkRfqRecord(
    val id:String,val title:String,val description:String,val productId:String?=null,val requestedVariantId:String?=null,
    val requestedSkuSnapshot:String?=null,val quantity:Double?=null,val unit:String,val deliveryCity:String?=null,
    val deadline:String?=null,val status:String,val createdAt:String,
)
@Serializable data class BulkRfqEnvelope(val success:Boolean=false,val data:BulkRfqRecord?=null,val filingReceipt:BulkRfqProof?=null,val replayed:Boolean?=null)

internal fun reviewedBulkRfq(product:ProductDetailDto,wire:JsonObject?,variant:String?,rawQuantity:String,description:String,city:String,deadline:String):BulkRfqRequest?{
    if(wire==null||wire.wireText("id")!=product.id||wire["isActive"]!=JsonPrimitive(true)||wire["isApproved"]!=JsonPrimitive(true))return null
    val quantity=parseWholesaleQuantity(rawQuantity)?.takeIf{it<=10000}?:return null
    val item=wire.reviewedSampleItem(variant)?.takeIf{it.wireText("selection")!="listing_with_options"}?:return null
    if(product.variants.isNotEmpty()&&product.selectedVariant(variant)==null)return null
    val unit=item.wireText("unit")?:return null
    val note=description.trim().takeIf{it.isNotBlank()&&it.length<=2000}?:return null
    val area=city.trim().takeIf{it.isNotBlank()}
    if(area!=null&&area.length>100)return null
    val due=deadline.trim().takeIf{it.isNotBlank()}
    if(due!=null&&(!due.matches(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}"))||runCatching{LocalDate.parse(due)}.isFailure))return null
    return BulkRfqRequest(("পাইকারি কোট: "+product.name).take(200),note,product.id,variant,quantity,unit,area,due,item)
}

/** Match the exact recorded request and immutable filing proof. Current RFQ
 * status may legitimately differ on an identical historical recovery. */
internal fun BulkRfqEnvelope.checked(attempt:BulkRfqAttempt):BulkRfqRecord?{
    val p=filingReceipt?:return null
    val row=data?:return null
    val body=attempt.request
    if(!success||replayed==null||p.status!="open"||p.id.isBlank()||p.createdAt.isBlank()||
        row.id!=p.id||row.createdAt!=p.createdAt||row.status !in setOf("open","quoted","awarded","closed","expired","cancelled")||row.title!=body.title||
        row.description!=body.description||row.productId!=body.productId||row.requestedVariantId!=body.variantId||
        row.quantity!=body.quantity||row.unit!=body.unit||row.deliveryCity!=body.deliveryCity||
        row.deadline?.take(10)!=body.deadline)return null
    val sku=row.requestedSkuSnapshot?.let{runCatching{Json.parseToJsonElement(it).jsonObject}.getOrNull()}?:return null
    val normalized=JsonObject(sku+mapOf("selection" to (body.expectedItem["selection"]?:return null)))
    return row.takeIf{normalized.sameSampleTerms(body.expectedItem)}
}
