package com.zylod.wholesale.data.api

import org.junit.Assert.*
import org.junit.Test

class BarcodeCatalogTest {
    private val product = ProductDto(id = "real-product", name = "Actual wholesale lot", moq = 0.25,
        variants = listOf(ProductVariantDto(id = "real-variant", stockQuantity = 0.3, priceOverride = 120.0)))
    private val matched = BarcodeCatalogMatch(matchedBy = "variant_sku", variantId = "real-variant",
        availableStock = 0.3, orderUnit = "kg",
        terms = BarcodeCatalogTerms(quantity = 0.25, unitPrice = 120.0, lineTotal = 30.0))

    @Test fun acceptsOnlyVerifiedRealVariantIdentityAndTerms() {
        val result = BarcodeCatalogEnvelope(success = true, state = "found", data = product, match = matched).exactMatch()
        assertEquals("real-product", result?.first?.id)
        assertEquals("real-variant", result?.second?.variantId)
        assertEquals(0.25, result?.second?.terms?.quantity ?: -1.0, 0.0)
        assertEquals(120.0, result?.second?.terms?.unitPrice ?: -1.0, 0.0)
    }

    @Test fun legacyFuzzyDataIsNotAnExactMatch() {
        assertNull(BarcodeCatalogEnvelope(success = true, data = product).exactMatch())
        assertNull(BarcodeCatalogEnvelope(success = true, state = "found", data = product).exactMatch())
    }

    @Test fun ambiguousOrMissingCodeNeverBecomesAProduct() {
        for (state in listOf("ambiguous", "not_found", "unknown", null)) {
            assertNull(BarcodeCatalogEnvelope(success = true, state = state, data = product, match = matched).exactMatch())
        }
        assertNull(BarcodeCatalogEnvelope(success = true, state = "found", data = null, match = matched).exactMatch())
    }

    @Test fun rejectsWrongOrMissingVariantIdentity() {
        for (variantId in listOf("another-product-variant", "", null)) {
            assertNull(BarcodeCatalogEnvelope(success = true, state = "found", data = product,
                match = matched.copy(variantId = variantId)).exactMatch())
        }
    }

    @Test fun parentProductDoesNotInventVariantSelection() {
        val parent = matched.copy(matchedBy = "product_sku", variantId = null,
            terms = BarcodeCatalogTerms(quantity = 0.25, issue = "variant_required"))
        val result = BarcodeCatalogEnvelope(success = true, state = "found", data = product, match = parent).exactMatch()
        assertNotNull(result)
        assertNull(result?.second?.variantId)
        assertNull(result?.second?.terms?.unitPrice)
        assertNull(BarcodeCatalogEnvelope(success = true, state = "found", data = product,
            match = matched.copy(matchedBy = "product_id")).exactMatch())
    }
}
