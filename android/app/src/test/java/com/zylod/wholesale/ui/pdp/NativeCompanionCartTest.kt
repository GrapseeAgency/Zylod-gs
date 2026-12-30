package com.zylod.wholesale.ui.pdp

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class NativeCompanionCartTest{
    private val json=Json{ignoreUnknownKeys=true;explicitNulls=false}
    private fun line(id:String,price:Double,qty:Double):PdpCartLine{
        val item=json.parseToJsonElement("""{"id":"$id","name":"Disposable $id","sku":null,"supplierId":"seller","unit":"kg","bundleSize":null,"currency":"BDT","basePrice":$price,"moq":$qty,"stockQuantity":25,"isActive":true,"isApproved":true,"variants":[]}""").jsonObject
        return reviewedPdpLine(json.decodeFromJsonElement(ProductDetailDto.serializer(),item),item,exactQuantityText(qty),null)!!
    }
    @Test fun actualRelatedIdentitiesMustBeUniqueAndAnchorScoped(){
        val root=CompanionIdentity("p","Primary")
        val other=CompanionIdentity("q","Other")
        assertEquals(listOf(root,other),CompanionData(root,listOf(other)).checkedIdentities("p"))
        assertNull(CompanionData(root,listOf(other,other)).checkedIdentities("p"))
        assertNull(CompanionData(root,listOf(root)).checkedIdentities("p"))
        assertNull(CompanionData(root,listOf(other)).checkedIdentities("unrelated"))
    }
    @Test fun partialReceiptAcceptsExactSiblingAndRejectsDriftWithoutReadding(){
        val a=line("a",120.0,0.25);val b=line("b",50.0,2.0)
        val attempt=CompanionAttempt("immutable-key-1234567","a",listOf(a,b))
        val good=PdpCartResult("a",null,"added",0.25,cartQuoteAtAdd=PdpCartQuote("BDT",120.0,30.0,a.expectedItem))
        val bad=PdpCartResult("b",null,"rejected",2.0,reason="Reviewed price changed")
        val reply=PdpCartReply(true,false,PdpCartReceipt("receipt","cart","2026-12-30T00:00:00Z"),listOf(bad,good),"current_at_read")
        assertEquals(listOf(good,bad),reply.checkedCompanionResults(attempt))
        assertEquals(listOf(good,bad),reply.copy(replayed=true,cartProjection="not_read_on_replay").checkedCompanionResults(attempt))
        assertNull(reply.copy(results=listOf(good)).checkedCompanionResults(attempt))
        assertNull(reply.copy(results=listOf(good,good)).checkedCompanionResults(attempt))
        assertNull(reply.copy(results=listOf(good,bad.copy(quantity=3.0))).checkedCompanionResults(attempt))
        val first=json.encodeToJsonElement(PdpCartRequest.serializer(),PdpCartRequest(attempt.lines)).jsonObject
        val recovered=json.encodeToJsonElement(PdpCartRequest.serializer(),PdpCartRequest(attempt.lines,true)).jsonObject
        assertEquals(first["items"],recovered["items"]);assertEquals(JsonPrimitive(true),recovered["recoverOnly"])
    }
}
