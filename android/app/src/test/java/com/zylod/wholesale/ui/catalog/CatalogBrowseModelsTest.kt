package com.zylod.wholesale.ui.catalog

import com.zylod.wholesale.data.api.PriceTierDto
import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.data.api.ProductVariantDto
import org.junit.Assert.*
import org.junit.Test

class CatalogBrowseModelsTest {
    private val server = "https://zylod.com"

    @Test fun cacheScopeIncludesExactCategorySearchBrandAndServer() {
        val first = BrowseCatalogQuery("agriculture-food", categoryRequired = true)
        assertTrue(first.valid)
        assertEquals(first.cacheKey(server), first.cacheKey("$server/"))
        val keys = listOf(
            first.cacheKey(server),
            first.copy(category = "electronics").cacheKey(server),
            first.copy(search = "rice").cacheKey(server),
            first.copy(brand = "Brand").cacheKey(server),
            first.cacheKey("https://preview.example"),
            first.copy(categoryRequired = false).cacheKey(server),
        )
        assertEquals(keys.size, keys.toSet().size)
        assertFalse(BrowseCatalogQuery(null, categoryRequired = true).valid)
        assertTrue(BrowseCatalogQuery(null, categoryRequired = false).valid)
        assertNotEquals(BrowseCatalogQuery("a", "bc").cacheKey(server), BrowseCatalogQuery("ab", "c").cacheKey(server))
    }

    @Test fun fractionalMinimumAndExactTierNeverBecomeIntegerOrBasePrice() {
        val item = ProductDto("rice", "Rice", basePrice = 100.0, unit = "kg", moq = 0.25,
            stockQuantity = 0.6, maxOrderQty = 0.3, currency = "BDT",
            priceTiers = listOf(PriceTierDto(minQty = 0.25, maxQty = 0.29, pricePerUnit = 90.0)),
            variants = emptyList())
        val terms = browseCardTerms(item)
        assertEquals("MOQ: 0.25 kg", terms.minimumLabel)
        assertEquals("৳90 / kg", terms.priceLabel)
        assertNull(terms.note)
    }

    @Test fun bundlePriceAndMinimumArePerPurchasingBundle() {
        val item = ProductDto("lot", "Wholesale lot", basePrice = 120.0, unit = "pcs", bundleSize = 50.0,
            moq = 2.0, stockQuantity = 10.0, currency = "BDT",
            priceTiers = listOf(PriceTierDto(minQty = 2.0, maxQty = 4.0, pricePerUnit = 100.0)),
            variants = emptyList())
        val terms = browseCardTerms(item)
        assertEquals("Bundle of 50 pcs", terms.packageLabel)
        assertEquals("MOQ: 2 bundles", terms.minimumLabel)
        assertEquals("৳100 / bundle", terms.priceLabel)
    }

    @Test fun onlyRealAvailableVariantsContributeToFromPrice() {
        val item = ProductDto("lot", "Grade lot", basePrice = 105.0, unit = "kg", moq = 0.25,
            stockQuantity = 0.6, currency = "BDT", priceTiers = emptyList(),
            variants = listOf(
                ProductVariantDto("unavailable", variantName="Grade",variantValue="Unavailable",skuWire=kotlinx.serialization.json.JsonPrimitive("A"),stockQuantity = 0.1, priceOverride = 1.0),
                ProductVariantDto("natural", variantName="Grade",variantValue="Natural",skuWire=kotlinx.serialization.json.JsonPrimitive("N"),stockQuantity = 0.3, priceOverride = 120.0),
                ProductVariantDto("standard", variantName="Grade",variantValue="Standard",skuWire=kotlinx.serialization.json.JsonPrimitive("S"),stockQuantity = 0.3, priceOverride = 110.0),
            ))
        val terms = browseCardTerms(item)
        assertEquals("From ৳110 / kg", terms.priceLabel)
        assertEquals("Choose buying variant", terms.note)
        // Actual purchasable variants require their recorded identity. An omitted
        // name/value/SKU cannot become an unqualified cheap alternative.
        assertNull(browseCardTerms(item.copy(variants=listOf(ProductVariantDto("not-recorded",stockQuantity=2.0,priceOverride=.01)))).priceLabel)
    }

    @Test fun briefOrUnavailableProductDoesNotInventPriceOrAvailability() {
        val brief = ProductDto("lot", "Brief", basePrice = 1.0, unit = "kg", moq = 0.25, stockQuantity = 0.6)
        assertNull(browseCardTerms(brief).priceLabel)
        val noStock = brief.copy(stockQuantity = 0.1, priceTiers = emptyList(), variants = emptyList())
        assertNull(browseCardTerms(noStock).priceLabel)
        assertEquals("Below minimum stock", browseCardTerms(noStock).note)
        val noVariantStock = brief.copy(priceTiers = emptyList(), variants = listOf(ProductVariantDto("only", stockQuantity = 0.1)))
        assertNull(browseCardTerms(noVariantStock).priceLabel)
        assertEquals("No variant meets the minimum", browseCardTerms(noVariantStock).note)
    }
}
