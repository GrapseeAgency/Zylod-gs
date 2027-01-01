package com.zylod.wholesale.ui.seller

import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class ReviewedListingEditContractTest {
 private val p=Json.parseToJsonElement("""{"id":"listing","supplierId":"store","name":"Cotton","categoryId":"fabric","category":{"name":"Fabric"},"description":"Woven cotton","unit":"pcs","bundleSize":12,"moq":1.25,"basePrice":100,"currency":"BDT","stockQuantity":3.75,"isActive":true,"isApproved":false,"inventoryRevision":4,"updatedAt":"2026-12-01T00:00:00.000Z","images":[],"videos":[],"variants":[{"id":"red","productId":"listing","variantName":"Colour","variantValue":"Red","stockQuantity":3.75}],"priceTiers":[{"id":"tier","productId":"listing","minQty":2,"pricePerUnit":90}],"specifications":[{"id":"cotton","productId":"listing","sortOrder":0,"specName":"Material","specValue":"Cotton"}]}""").jsonObject
 private val c=EditCurrent("owner",AuthorStore("store","Woven","approved"),p)
 @Test fun foreignChildAndCurrencyNeverBecomeAnEditableSource(){
   assertTrue(c.ok("owner","listing"));assertFalse(c.ok("owner","other"))
   assertFalse(c.copy(product=JsonObject(p+("currency" to JsonPrimitive("USD")))).ok("owner","listing"))
   val alien=JsonArray(listOf(JsonObject(p.entriesFor("variants")!!.single()+("productId" to JsonPrimitive("other")))))
   assertNull(EditTerms.from(c.copy(product=JsonObject(p+("variants" to alien)))))
 }
 @Test fun editKeepsIdsAndSourceVersionWhileRemovalIsExplicit(){
   val d=EditTerms.from(c)!!;val b=d.body(c)!!
   assertEquals("red",b.entriesFor("variants")!!.single().word("id"));assertEquals("tier",b.entriesFor("priceTiers")!!.single().word("id"));assertEquals("cotton",b.entriesFor("specifications")!!.single().word("id"))
   assertEquals("4",b.word("expectedInventoryRevision"));assertEquals(p.word("updatedAt"),b.word("expectedUpdatedAt"));assertEquals(true,b.bit("isActive"))
   assertNull(d.copy(bands=listOf(d.bands.single().copy(id="other"))).body(c))
   assertNull(d.copy(options=listOf(d.options.single().copy(value=com.zylod.wholesale.ui.suppliercore.SupplierFormsVariantRow()))).body(c))
   assertTrue(d.copy(specs=emptyList()).body(c)!!.entriesFor("specifications")!!.isEmpty())
 }
}
