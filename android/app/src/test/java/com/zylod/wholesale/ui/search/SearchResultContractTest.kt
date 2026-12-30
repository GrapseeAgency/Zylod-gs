package com.zylod.wholesale.ui.search

import com.zylod.wholesale.ui.discovery.*
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.*
import org.junit.Test

class SearchResultContractTest {
    private val prefix = """{"id":"listing","name":"Fixture","unit":"pcs","bundleSize":12,"currency":"BDT","moq":2,"stockQuantity":9,"basePrice":99,
        "priceTiers":[],"variants":[{"id":"chosen","variantName":"Grade","variantValue":"A","sku":"FIXTURE-A","stockQuantity":4,"priceOverride":74.5},
        {"id":"sibling","variantName":"Grade","variantValue":"B","sku":"FIXTURE-B","stockQuantity":5,"priceOverride":49.5}]"""
    private fun row(match: String): DiscoveryProduct = discoveryRow(Json.parseToJsonElement(prefix + match + "}").jsonObject, DiscoveryMode.TRENDING)!!
    @Test fun uniqueSkuUsesOnlyRealMatchedVariantPriceAndIdentity() {
        val unique = row(""","optionSkuMatch":{"sku":"FIXTURE-A","count":1,"option":{"id":"chosen","variantName":"Grade","variantValue":"A"},"purchaseTerms":{"available":true,"min":74.5,"max":74.5}}""")
        assertEquals("chosen",unique.optionMatch!!.variantId)
        assertEquals(74.5,unique.offer.price!!,0.0)
        assertFalse(unique.offer.from)
        val ambiguous = row(""","optionSkuMatch":{"sku":"FIXTURE-A","count":2,"option":null,"purchaseTerms":{"available":true,"min":49.5,"max":74.5}}""")
        assertNull(ambiguous.optionMatch!!.variantId)
        assertNull(ambiguous.offer.price)
        val unconfirmed = row(""","optionSkuMatch":{"sku":"FIXTURE-A","count":1,"option":{"id":"sibling","variantName":"Grade","variantValue":"B"},"purchaseTerms":{"available":true,"min":49.5,"max":49.5}}""")
        assertNull(unconfirmed.optionMatch!!.variantId)
        assertNull(unconfirmed.offer.price)
    }
    @Test fun compatibleLoadedRowsOnlyAndCanonicalLiteralTerm() {
        val parent = row("")
        assertEquals(49.5,parent.offer.price!!,0.0)
        val unique = row(""","optionSkuMatch":{"sku":"FIXTURE-A","count":1,"option":{"id":"chosen","variantName":"Grade","variantValue":"A"},"purchaseTerms":{"available":true,"min":74.5,"max":74.5}}""")
        val kg = parent.copy(offer=parent.offer.copy(orderUnit="kg",packQuantity=null,baseUnit="kg"))
        assertEquals(listOf(parent,unique),rankedSearchRows(listOf(unique,kg,parent),SearchSort.PRICE_LOW,parent.basis()))
        assertTrue(rankedSearchRows(listOf(parent),SearchSort.PRICE_LOW,null).isEmpty())
        assertEquals("বাসমতি চাল",canonicalSearchQuery("  বাসমতি   চাল "))
        assertEquals("FiXTuRe-A",canonicalSearchQuery("  FiXTuRe-A "))
    }
}
