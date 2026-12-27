package com.zylod.wholesale.data.api

import org.junit.Assert.*
import org.junit.Test

class WholesaleQuantityTest {
    @Test fun exactDecimalsAndBanglaDigitsAreAcceptedNotRounded() {
        assertEquals(2.5, parseWholesaleQuantity("২.৫০")!!, 0.0)
        assertEquals(0.25, parseWholesaleQuantity(".25")!!, 0.0)
        assertEquals(0.01, parseWholesaleQuantity("0.01")!!, 0.0)
        assertNull(parseWholesaleQuantity("2.555"))
        assertNull(parseWholesaleQuantity("2e2"))
        assertNull(parseWholesaleQuantity("-2"))
        assertNull(parseWholesaleQuantity("0"))
    }

    @Test fun fractionalMinimumAndStockAreNeverCeiled() {
        assertNull(wholesaleQuantityIssue("0.25", 0.25, 0.3, 0.3))
        assertNotNull(wholesaleQuantityIssue("0.31", 0.25, 0.3, 0.4))
        assertEquals("0.3", adjustedWholesaleQuantity("0.29", 0.25, 0.3, 0.01, 1))
        assertEquals("0.25", adjustedWholesaleQuantity("0.25", 0.25, 0.3, 0.01, -1))
        assertEquals(0.29, wholesaleQuantityCap(0.299, null), 0.0)
    }

    @Test fun integerListingsRemainExactAndRespectMax() {
        assertEquals("50", adjustedWholesaleQuantity("49", 10.0, 50.0, 1.0, 1))
        assertNull(wholesaleQuantityIssue("10", 10.0, 100.0, 20.0))
        assertNotNull(wholesaleQuantityIssue("21", 10.0, 100.0, 20.0))
        assertNotNull(wholesaleQuantityIssue("10001", 10.0, 20000.0, null))
    }

    @Test fun priceUsesCoveringTierNotNearestPastTierOrFalseDiscount() {
        val tiers=listOf(PriceTierDto(minQty=2.5, maxQty=3.0, pricePerUnit=90.0))
        assertEquals(90.0, wholesaleUnitPrice(100.0, null, tiers, 2.5), 0.0)
        assertEquals(100.0, wholesaleUnitPrice(100.0, null, tiers, 3.01), 0.0)
        assertEquals(105.0, wholesaleUnitPrice(100.0, 105.0, tiers, 2.5), 0.0)
        assertEquals("bundle", wholesaleOrderUnit("pcs", 50.0))
        assertEquals("Bundle of 50 pcs", wholesaleBundleLabel("pcs", 50.0))
    }

    @Test fun selectedVariantAndParentStockBothBoundPurchase() {
        val product=ProductDetailDto(id="p",name="Fixture",moq=.25,stockQuantity=.3,
            variants=listOf(ProductVariantDto(id="v",variantName="Grade",variantValue="Natural",stockQuantity=1.0,skuWire=null)),maxOrderQty=.3)
        assertNotNull(product.purchaseIssue("0.25", null))
        assertNull(product.purchaseIssue("0.25", "v"))
        assertNotNull(product.purchaseIssue("0.31", "v"))
        assertEquals(.3, product.purchaseStock("v"), 0.0)
    }
    @Test fun actualSelectedPdpIdentityRequiredBeforeAddOrBuyNow() {
        val good=ProductVariantDto(id="v",variantName="Grade",variantValue="Natural",stockQuantity=1.0,skuWire=null)
        val product=ProductDetailDto(id="p",name="Fixture",moq=.25,stockQuantity=.3,variants=listOf(good),maxOrderQty=.3)
        assertNull(product.purchaseIssue("0.25","v"))
        for (bad in listOf(good.copy(skuWire=kotlinx.serialization.json.JsonObject(emptyMap())),good.copy(variantName=null),good.copy(variantValue=""),good.copy(skuWire=kotlinx.serialization.json.JsonPrimitive(45))))
            assertEquals(CART_VARIANT_UNAVAILABLE,product.copy(variants=listOf(bad)).purchaseIssue("0.25","v"))
        assertNull(product.copy(variants=emptyList()).purchaseIssue("0.25",null))
    }
    @Test fun cartRepricingPreservesVariantOverrideAndBaseFallback() {
        val item=CartItemData(id="line",productId="p",productName="Fixture",supplierId="s",quantity=.25,
            unitPrice=120.0,baseUnitPrice=100.0,variantUnitPrice=120.0,moq=.25,
            priceTiers=listOf(PriceTierDto(minQty=.25,maxQty=.29,pricePerUnit=90.0)))
        assertEquals(31.2, calculatePrice(item,.26), .0001)
        val withoutOverride=item.copy(variantUnitPrice=null,unitPrice=90.0)
        assertEquals(30.0, calculatePrice(withoutOverride,.3), .0001)
    }

    @Test fun mappedServerCartRetainsBundleAndBothStockLimits() {
        val mapped=ServerCartItemDto(id="c",productId="p",variantId="v",quantity=.25,supplierId="s",
            product=ServerCartProductDto(id="p",basePrice=100.0,moq=.25,unit="pcs",bundleSize=50.0,stockQuantity=.3,
                priceTiers=listOf(PriceTierDto(minQty=.25,pricePerUnit=80.0))),
            variant=ServerCartVariantDto(priceOverride=120.0,stockQuantity=.5,id="v",productId="p",variantName="Grade",variantValue="Natural",skuWire=null)).toCartItemData("Fixture")!!
        assertEquals(.25,mapped.quantity,0.0)
        assertEquals(.3,mapped.stockQuantity!!,0.0)
        assertEquals(120.0,mapped.unitPrice,0.0)
        assertEquals("bundle",mapped.purchaseUnit)
        assertEquals(50.0,mapped.bundleSize!!,0.0)
    }

}
