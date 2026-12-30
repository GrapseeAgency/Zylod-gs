package com.zylod.wholesale.ui.pdp

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class NativePdpCartTest {
    private val json=Json{ignoreUnknownKeys=true;explicitNulls=false}
    private val wire=json.parseToJsonElement("""
        {"id":"product","name":"Disposable fractional item","sku":null,"supplierId":"supplier",
         "unit":"kg","bundleSize":null,"currency":"BDT","basePrice":100,"moq":0.25,"stockQuantity":0.3,
         "maxOrderQty":0.3,"isActive":true,"isApproved":true,
         "variants":[{"id":"option","variantName":"Grade","variantValue":"Natural","sku":"Exact-SKU","stockQuantity":0.3,"priceOverride":120}]}
    """.trimIndent()).jsonObject
    private fun typed(raw:JsonObject)=json.decodeFromJsonElement(ProductDetailDto.serializer(),raw)
    private fun replace(raw:JsonObject,key:String,value:JsonElement)=JsonObject(raw+mapOf(key to value))
    private fun line(raw:JsonObject=wire,qty:String="0.25",option:String?="option")=
        reviewedPdpLine(typed(raw),raw,qty,option)
    @Test fun exactPdpReviewAndWirePayload() {
        val l=line()!!
        assertEquals("option",l.variantId)
        assertEquals(0.25,l.quantity,0.0)
        assertEquals(120.0,l.expectedUnitPrice,0.0)
        assertEquals("Exact-SKU",l.expectedItem["variantSku"]!!.jsonPrimitive.content)
        assertEquals(JsonNull,l.expectedItem["productSku"])
        assertNull(line(qty="0.31"));assertNull(line(qty="0.251"));assertNull(line(option=null))
        assertNull(line(JsonObject(wire-"sku")))
        assertNull(line(replace(wire,"currency",JsonPrimitive("USD"))))
        assertNull(line(replace(wire,"bundleSize",JsonPrimitive(0.5))))
        val first=json.encodeToJsonElement(PdpCartRequest.serializer(),PdpCartRequest(listOf(l))).jsonObject
        val later=json.encodeToJsonElement(PdpCartRequest.serializer(),PdpCartRequest(listOf(l),true)).jsonObject
        assertEquals(JsonPrimitive("BDT"),first["items"]!!.jsonArray.single().jsonObject["expectedCurrency"])
        assertFalse(first.containsKey("recoverOnly"))
        assertEquals(first["items"],later["items"])
        assertEquals(JsonPrimitive(true),later["recoverOnly"])
    }
    @Test fun realChangedOptionPackPriceRequireFreshReview() {
        val original=line()!!
        val option=wire["variants"]!!.jsonArray.single().jsonObject
        val repriced=replace(wire,"variants",JsonArray(listOf(replace(option,"priceOverride",JsonPrimitive(125)))))
        val renamed=replace(wire,"variants",JsonArray(listOf(replace(option,"variantValue",JsonPrimitive("Revised")))))
        val repack=replace(wire,"bundleSize",JsonPrimitive(12))
        assertFalse(original.sameReview(line(repriced)!!))
        assertFalse(original.sameReview(line(renamed)!!))
        assertFalse(original.sameReview(line(repack)!!))
        assertTrue(original.sameReview(line()!!))
    }
    @Test fun exactReceiptAndNoSilentReaddition() {
        val l=line()!!;val attempt=PdpCartAttempt("original-key-123456789",l)
        val receipt=PdpCartReceipt("receipt","cart","2026-12-30T00:00:00Z")
        val quote=PdpCartQuote("BDT",120.0,36.0,l.expectedItem)
        val merged=PdpCartResult("product","option","merged",0.30,0.05,cartQuoteAtAdd=quote)
        val reply=PdpCartReply(true,true,receipt,listOf(merged),"not_read_on_replay")
        assertEquals(merged,reply.checkedResult(attempt))
        assertEquals(merged,reply.copy(replayed=false,cartProjection="current_at_read").checkedResult(attempt))
        assertNull(reply.copy(replayed=false).checkedResult(attempt))
        assertNull(reply.copy(filingReceipt=null).checkedResult(attempt))
        assertNull(reply.copy(cartProjection="current_at_read").checkedResult(attempt))
        assertNull(reply.copy(results=listOf(merged.copy(variantId="other"))).checkedResult(attempt))
        assertNull(reply.copy(results=listOf(merged.copy(quantity=0.29))).checkedResult(attempt))
        assertNull(reply.copy(results=listOf(merged.copy(cartQuoteAtAdd=quote.copy(currency="USD")))).checkedResult(attempt))
        val rejected=PdpCartResult("product","option","rejected",0.25,reason="Reviewed price changed",
            details=buildJsonObject{put("code","cart_review_changed")})
        assertEquals(rejected,reply.copy(results=listOf(rejected)).checkedResult(attempt))
    }
}
