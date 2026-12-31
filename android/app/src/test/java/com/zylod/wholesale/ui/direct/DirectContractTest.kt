package com.zylod.wholesale.ui.direct

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test
import retrofit2.http.POST

class DirectContractTest {
 private val a=DirectAddress("fixture-addr","adr1:7:"+ "a".repeat(64))
 private val item=Json.parseToJsonElement("""{"productId":"p","productName":"তুলা","productSku":"P","supplierId":"s","variantId":"v","variantName":"Grade","variantValue":"নীল","variantSku":null,"unit":"bundle","baseUnit":"piece","bundleSize":12,"selection":"variant"}""").jsonObject
 private val line=PdpCartLine("p","v",5.25,item,74.5,"BDT")
 @Test fun publishesOnlyRealSelectableTermsAndNeverCartOrBuyerChosenTotals(){
    val body=Json.parseToJsonElement(directBody(line,a,"mobile_banking",DirectFreight("road","rate-1",21.25),false)!!).jsonObject
    assertEquals("p",body["productId"]?.jsonPrimitive?.content);assertEquals(5.25,body["quantity"]?.jsonPrimitive?.double)
    assertEquals(JsonPrimitive(12),body["expectedPurchaseBasis"]?.jsonObject?.get("bundleSize"))
    assertEquals("piece",body["expectedPurchaseBasis"]?.jsonObject?.get("unit")?.jsonPrimitive?.content)
    assertEquals(JsonNull,body["expectedVariantIdentity"]?.jsonObject?.get("sku"))
    assertEquals("নীল",body["expectedVariantIdentity"]?.jsonObject?.get("variantValue")?.jsonPrimitive?.content)
    assertEquals(a.revision,body["expectedShippingAddressRevision"]?.jsonPrimitive?.content)
    assertFalse(body.containsKey("cartItemIds")||body.containsKey("totalAmount")||body.containsKey("acceptSeparateShipping"))
 }
 @Test fun absentQuoteIsNotFreeAndEveryFirstOrderNeedsReviewedAddress(){
    assertNull(directBody(line,a,"wallet",null,false));assertNull(directBody(line,a,"bank_transfer",DirectFreight("road","rate",21.25),true))
    assertNull(directBody(line,a.copy(revision=""),"cod",null,true))
    assertNull(directBody(line.copy(variantId="sibling"),a,"cod",null,true))
    assertNull(directBody(line.copy(expectedCurrency="USD"),a,"cod",null,true))
    val body=Json.parseToJsonElement(directBody(line,a,"cod",null,true)!!).jsonObject
    assertEquals(JsonPrimitive(true),body["acceptSeparateShipping"]);assertFalse(body.containsKey("expectedShippingPrice"))
 }
 @Test fun oneOpaqueReferenceCannotRestoreAnotherAccountOrOriginOrSilentlySubstituteAnotherSku(){
    val id=DirectHandoffs.put("originA/buyer1",line)
    assertEquals(line,DirectHandoffs.get(id,"originA/buyer1"));assertNull(DirectHandoffs.get(id,"originB/buyer1"))
    assertNull(DirectHandoffs.get(id,"originA/buyer2"));assertNull(DirectHandoffs.get("not-stored","originA/buyer1"))
    val entry=DirectEntry("p","v","5.25",id);assertEquals(entry,DirectEntry.parse(entry.query()))
 }
 @Test fun directWriterCannotFallBackToCartAndReceiptCannotFallBackToEitherWriter(){
    val paths=DirectOrderApi::class.java.declaredMethods.associate{it.name to it.getAnnotation(POST::class.java).value}
    assertEquals(mapOf("submit" to "api/orders/create-direct/reviewed-address","receipt" to "api/orders/create-direct/receipt"),paths)
 }
}
