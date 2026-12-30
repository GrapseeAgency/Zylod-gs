package com.zylod.wholesale.ui.screens

import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.*
import org.junit.Test

class NativeQuantityPricingTest {
    private val basis="catalog_quantity_before_cart_merges_discounts_or_shipping"
    private val item=buildJsonObject{put("productId","p");put("variantId","v")}
    private val source=QuantityPricing(QuantityProduct("p","Synthetic","BDT","piece",12.0,2.0,20.0),
        listOf(QuantityTier("t1",2.0,5.0,74.50),QuantityTier("t2",6.0,null,60.0)),
        listOf(QuantityVariant("v","Size","M","V",20.0,null)),QuantityStock(20.0,"selected_variant"),
        QuantityQuote(5.0,"p","v","BDT","bundle","piece",12.0,74.50,372.50,null,"t1","tier",item,basis))
    @Test fun quoteIdentityAndInclusiveTierAreExact() {
        assertEquals(source,exactQuantityPrice(source,"p","v",5.0))
        assertNull(exactQuantityPrice(source,"p","sibling",5.0))
        assertNull(exactQuantityPrice(source,"p","v",5.01))
        assertTrue(readyQuantityQuote(source))
        assertFalse(readyQuantityQuote(source.copy(quote=source.quote.copy(quantity=5.01))))
        assertFalse(readyQuantityQuote(source.copy(quote=source.quote.copy(currency="USD"))))
    }
    @Test fun variantOverrideCannotClaimTier() {
        val q=source.copy(variantOptions=listOf(QuantityVariant("v","Size","M","V",20.0,90.0)),
            quote=source.quote.copy(unitPrice=90.0,lineTotal=450.0,priceSource="variant_override",appliedTierId=null))
        assertTrue(readyQuantityQuote(q))
        assertFalse(readyQuantityQuote(q.copy(quote=q.quote.copy(appliedTierId="t1"))))
        assertFalse(readyQuantityQuote(q.copy(quote=q.quote.copy(reviewedItem=null))))
    }
}
