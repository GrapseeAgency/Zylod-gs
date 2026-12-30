package com.zylod.wholesale.ui.home

import com.zylod.wholesale.data.api.PriceTierDto
import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.data.api.ProductVariantDto
import org.junit.Assert.*
import org.junit.Test

class HomeProductPricingTest {
    private val basic = ProductDto(
        id = "qa", name = "Wholesale fixture", basePrice = 100.0, moq = 10.0,
        unit = "pcs", stockQuantity = 100.0, priceTiers = emptyList(), variants = emptyList(),
    )

    @Test fun minimumQuantityUsesMatchingPriceTier() {
        val offer = homeOffer(basic.copy(priceTiers = listOf(PriceTierDto(minQty = 10.0, maxQty = 49.0, pricePerUnit = 80.0), PriceTierDto(minQty = 50.0, pricePerUnit = 60.0))))
        assertEquals(80.0, offer.price!!, 0.001)
        assertFalse(offer.from)
        assertEquals("MOQ: 10 pcs", offer.minimumLabel)
    }

    @Test fun minimumQuantityVariantPricesExcludeUnbuyableStock() {
        val offer = homeOffer(basic.copy(variants = listOf(
            ProductVariantDto(id = "incomplete-brief", stockQuantity=50.0, priceOverride=0.5),
            ProductVariantDto(id = "unavailable", variantName="Size", variantValue="S", skuWire=kotlinx.serialization.json.JsonNull, stockQuantity = 2.0, priceOverride = 1.0),
            ProductVariantDto(id = "a", variantName="Size", variantValue="M", skuWire=kotlinx.serialization.json.JsonNull, stockQuantity = 20.0, priceOverride = 90.0),
            ProductVariantDto(id = "b", variantName="Size", variantValue="L", skuWire=kotlinx.serialization.json.JsonNull, stockQuantity = 20.0, priceOverride = 110.0),
        )))
        assertEquals(90.0, offer.price!!, 0.001)
        assertTrue(offer.from)
    }

    @Test fun bundlesUseThePurchaseUnitNotPiecePricing() {
        val offer = homeOffer(basic.copy(bundleSize = 50.0, unit = "pcs", moq = 2.0))
        assertEquals("bundle", offer.orderUnit)
        assertEquals("Bundle of 50 pcs", offer.packageLabel)
        assertEquals("MOQ: 2 bundles", offer.minimumLabel)
        assertEquals(100.0, offer.price!!, 0.001)
    }

    @Test fun cachedBriefOrInvalidPriceDoesNotInventAQuote() {
        assertNull(homeOffer(basic.copy(priceTiers = null)).price)
        assertNull(homeOffer(basic.copy(variants = null)).price)
        assertNull(homeOffer(basic.copy(maxOrderQty = 5.0)).price)
        assertNull(homeOffer(basic.copy(basePrice = 0.0)).price)
        assertNull(homeOffer(basic.copy(stockQuantity = 2.0)).price)
        assertNull(homeOffer(basic.copy(moq = 0.251)).minimumLabel)
        assertNull(homeOffer(basic.copy(moq = 10_001.0, stockQuantity = 20_000.0)).price)
    }
}
