package com.zylod.wholesale.ui.pdp

import com.zylod.wholesale.data.api.ProductDetailDto
import org.junit.Assert.*
import org.junit.Test

class NativePdpRefreshTest {
    private val product = ProductDetailDto(id="rice", slug="natural-rice-kilo", name="Natural rice", unit="kg", moq=0.25, basePrice=120.0)
    private val ready = PdpUiState(loading=false, product=product, selectedVariantId="natural",
        quantityInput="0.26", authed=true, buyNowRequested=true, buyNowQuery="prior draft")

    @Test fun withdrawnListingIsUnavailableEvenWhenAlreadyDisplayed() {
        for (status in listOf(404,410)) for (before in listOf(ready,PdpUiState())) {
            val next=before.refreshFailed("rice", status)
            assertNull(next.product)
            assertFalse(next.purchaseReady)
            assertEquals("This listing is no longer available.", next.error)
            assertFalse(next.loading)
            assertFalse(next.buyNowRequested)
            assertNull(next.buyNowQuery)
        }
    }

    @Test fun transientFailureKeepsOnlyTheMatchingDraftForRetry() {
        for (status in listOf(null,408,429,500,502,503)) {
            val next=ready.refreshFailed("rice", status)
            assertTrue(next.staleListing)
            assertFalse(next.purchaseReady)
            assertSame(product,next.product)
            assertEquals("0.26",next.quantityInput)
            assertEquals("natural",next.selectedVariantId)
            assertTrue(next.authed)
            assertFalse(next.buyNowRequested)
            assertNull(next.buyNowQuery)
            assertNull(next.error)
            assertNull(ready.refreshFailed("different",status).product)
            assertNull(PdpUiState().refreshFailed("rice",status).product)
        }
        assertTrue(ready.purchaseReady)
        assertFalse(ready.copy(checkingListing=true).purchaseReady)
        assertSame(product,ready.refreshFailed("natural-rice-kilo",503).product)
        assertNull(ready.refreshFailed("rice",400).product)
    }

    @Test fun aSharedListingDoesNotPromiseTheSendersSelectionOrPrice() {
        assertEquals("Natural rice\nhttps://example.invalid/product/rice",
            productShareText("Natural rice","https://example.invalid/product/rice"))
    }
}
