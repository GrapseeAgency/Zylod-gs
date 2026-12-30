package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*

interface NativeSampleFilingApi {
    @GET("api/products/{id}") suspend fun listing(@Path("id") id:String):Response<SampleCatalogEnvelope>
    @POST("api/samples") suspend fun file(@Header("Idempotency-Key") key:String,@Body request:SampleFilingPayload):Response<SampleFilingReply>
}

@Serializable data class SampleCatalogEnvelope(val success:Boolean=false,val data:JsonObject?=null)
@Serializable data class SampleFilingPayload(val productId:String,val quantity:Double,val variantId:String?=null,
    val shippingAddressId:String?=null,val expectedItem:JsonObject)
@Serializable data class NativeSampleAttempt(val key:String,val payload:SampleFilingPayload,val addressLabel:String?=null)
@Serializable data class SampleFilingResult(val sampleId:String?=null,val status:String?=null,val requestedItem:JsonObject?=null)
@Serializable data class SampleInitialReceipt(val id:String?=null,val status:String?=null,val createdAt:String?=null)
@Serializable data class SampleFilingReply(val success:Boolean=false,val data:SampleFilingResult?=null,
    val filingReceipt:SampleInitialReceipt?=null,val replayed:Boolean?=null)

internal fun JsonObject.wireText(k:String):String?=(get(k) as? JsonPrimitive)?.takeIf {it.isString}?.content
private fun JsonObject.provenNullableText(k:String)=containsKey(k) && (get(k)==JsonNull || wireText(k)!=null)
internal fun JsonObject.sampleVariants():List<JsonObject>?=(this["variants"] as? JsonArray)?.map {it as? JsonObject ?: return null}
internal fun JsonObject.reviewedSampleItem(optionId:String?):JsonObject? {
    val productId=wireText("id")?.takeIf(String::isNotBlank) ?: return null
    val name=wireText("name")?.takeIf(String::isNotBlank) ?: return null
    val supplier=wireText("supplierId")?.takeIf(String::isNotBlank) ?: return null
    val unit=wireText("unit")?.takeIf(String::isNotBlank) ?: return null
    if(!provenNullableText("sku") || !containsKey("bundleSize")) return null
    val rawBundle=get("bundleSize");val size=if(rawBundle==JsonNull) null else (rawBundle as? JsonPrimitive)?.takeUnless {it.isString}?.doubleOrNull?.takeIf {it.isFinite() && it>=1} ?: return null
    val bundle=size?.takeIf {it>1};val variants=sampleVariants() ?: return null
    if(variants.any {it.wireText("id").isNullOrBlank()} || variants.map {it.wireText("id")}.distinct().size!=variants.size) return null
    val v=optionId?.let {id -> variants.singleOrNull {it.wireText("id")==id} ?: return null}
    if(v!=null && (!v.provenNullableText("sku") || v.wireText("variantName").isNullOrBlank() || v.wireText("variantValue").isNullOrBlank())) return null
    return buildJsonObject {
        put("productId",productId);put("productName",name);put("productSku",this@reviewedSampleItem["sku"] ?: JsonNull)
        put("supplierId",supplier);put("variantId",optionId?.let(::JsonPrimitive) ?: JsonNull)
        put("variantName",v?.get("variantName") ?: JsonNull);put("variantValue",v?.get("variantValue") ?: JsonNull);put("variantSku",v?.get("sku") ?: JsonNull)
        put("unit",if(bundle!=null) "bundle" else unit);put("baseUnit",unit);put("bundleSize",bundle?.let(::JsonPrimitive) ?: JsonNull)
        put("selection",if(v!=null) "variant" else if(variants.isNotEmpty()) "listing_with_options" else "listing")
    }
}
internal fun sampleFilingQuantity(raw:String)=parseWholesaleQuantity(raw)?.takeIf {it in 1.0..100.0}
internal fun SampleFilingReply.checkedSampleId(payload:SampleFilingPayload):String? {
    val receipt=filingReceipt ?: return null;val row=data ?: return null
    return receipt.id?.takeIf {it.isNotBlank() && success && replayed!=null && receipt.status=="requested" &&
        !receipt.createdAt.isNullOrBlank() && row.sampleId==it &&
        row.status in setOf("requested","shipped","delivered","cancelled") &&
        row.requestedItem?.sameSampleTerms(payload.expectedItem)==true}
}
// Compare the wire numbers by value: JSON 6 and 6.0 identify the same exact recorded carton.
internal fun JsonObject.sameSampleTerms(other:JsonObject):Boolean {
    val keys=setOf("productId","productName","productSku","supplierId","variantId","variantName","variantValue","variantSku","unit","baseUnit","bundleSize","selection")
    if(!keys.all {containsKey(it) && other.containsKey(it)}) return false
    if(keys.minus("bundleSize").any {get(it)!=other[it]}) return false
    val ours=get("bundleSize");val theirs=other["bundleSize"]
    return if(ours==JsonNull || theirs==JsonNull) ours==theirs
        else (ours as? JsonPrimitive)?.takeUnless {it.isString}?.doubleOrNull?.let {n->n.isFinite() && (theirs as? JsonPrimitive)?.takeUnless {it.isString}?.doubleOrNull==n}==true
}
