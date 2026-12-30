package com.zylod.wholesale.ui.discovery

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.*
import org.junit.Test

class DiscoveryCatalogContractTest {
    private fun raw(flags: String = """, "isClearance":true,"isSeasonal":false,"brand":"Fixture Brand" """,
        pricing: String = """"unit":"pcs","bundleSize":12,"currency":"BDT","moq":2,"stockQuantity":10,
        "basePrice":90,"priceTiers":[{"minQty":2,"maxQty":5,"pricePerUnit":74.50}],"variants":[]""") =
        Json.parseToJsonElement("""{"id":"fixture-p","name":"Fixture product","isActive":true,"isApproved":true,$pricing $flags}""").jsonObject

    @Test fun actualFlagsAndPackMinimumAreNeverNominalDiscounts() {
        val clearance = discoveryRow(raw(), DiscoveryMode.CLEARANCE)!!
        assertEquals(74.50, clearance.offer.price!!, 0.0)
        assertEquals("bundle", clearance.offer.orderUnit)
        assertEquals("12", clearance.offer.packQuantity)
        assertEquals("2", clearance.offer.minimumQuantity)
        assertEquals(10.0, clearance.recordedStock!!, 0.0)
        assertNull(discoveryRow(raw(), DiscoveryMode.SEASONAL))
        assertNull(discoveryRow(raw(), DiscoveryMode.BRAND, "Another Brand"))
        assertEquals("Fixture Brand", discoveryRow(raw(), DiscoveryMode.BRAND, "Fixture Brand")!!.brand)
    }
    @Test fun exactBasisFilterNeverComparesBundleToSingleOrKg() {
        val bundled = discoveryRow(raw(), DiscoveryMode.TRENDING)!!
        val kg = discoveryRow(raw(pricing = """"unit":"kg","currency":"BDT","moq":1.25,"stockQuantity":10,"basePrice":5.25,"priceTiers":[],"variants":[]"""), DiscoveryMode.TRENDING)!!
        val filter = DiscoveryFilter(basis = bundled.basis(), minPrice = 70.0, maxPrice = 80.0, maxMoq = 2.0)
        assertTrue(filter.matches(bundled))
        assertFalse(filter.matches(kg))
        assertFalse(filter.copy(maxPrice = 74.0).matches(bundled))
        assertFalse(DiscoveryFilter(maxMoq = 3.0).matches(bundled))
        val split = discoveryRow(raw(pricing = """"unit":"pcs","bundleSize":12,"currency":"BDT","moq":2,
        "stockQuantity":2,"basePrice":90,"priceTiers":[],"variants":[{"id":"a","variantName":"Color","variantValue":"Red","sku":"A","stockQuantity":1},{"id":"b","variantName":"Color","variantValue":"Blue","sku":"B","stockQuantity":1}]"""), DiscoveryMode.CLEARANCE)!!
        assertNull(split.offer.price)
        assertFalse(filter.matches(split))
    }
    @Test fun honestPaginationAndMissingTerms() {
        val noCurrency = discoveryRow(raw(pricing = """"unit":"pcs","moq":2,"stockQuantity":0,"basePrice":90,"priceTiers":[],"variants":[]"""), DiscoveryMode.CLEARANCE)!!
        assertNull(noCurrency.offer.price)
        assertNull(noCurrency.basis())
        assertTrue(validDiscoveryPage(Pagination(1,20,0,0),1))
        assertFalse(validDiscoveryPage(Pagination(1,20,0,0),2))
        assertEquals(listOf("a","b","c"),appendDistinct(listOf("a","b"),listOf("b","c")) { it })
        assertTrue(validBrand(DiscoveryBrandDto("Fixture Brand", 2, DiscoveryBrandProduct("p"))))
        assertFalse(validBrand(DiscoveryBrandDto("Fixture Brand", 2, null)))
        assertEquals(ScheduledStatus.PAUSED, scheduledStatus(ScheduledOfferResponse(true,ScheduledOfferProgram(false))))
        assertEquals(ScheduledStatus.UNKNOWN, scheduledStatus(ScheduledOfferResponse(true,null)))
    }
    @Test fun stableBrandCursorNotNominalPageCapacity() {
        val first = DiscoveryBrandDirectoryPosition(1,24,69,81,3,true,"cursor-a")
        assertTrue(validBrandDirectoryPage(first,1,null))
        assertFalse(validBrandDirectoryPage(first.copy(nextCursor=null),1,null))
        assertFalse(validBrandDirectoryPage(first.copy(page=2),2,"cursor-a"))
        // Cursor remains valid when withdrawals shrink current page totals.
        assertTrue(validBrandDirectoryPage(first.copy(page=3,total=30,totalPages=2,hasMore=false,nextCursor=null),3,"cursor-b"))
        assertFalse(validBrandDirectoryPage(first.copy(hasMore=false),1,null))
    }
}
