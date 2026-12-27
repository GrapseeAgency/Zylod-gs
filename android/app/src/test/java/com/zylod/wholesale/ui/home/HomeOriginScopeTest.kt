package com.zylod.wholesale.ui.home

import com.zylod.wholesale.data.api.ApiEnvelope
import com.zylod.wholesale.data.api.CategoryDto
import com.zylod.wholesale.data.api.ProductDto
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class HomeOriginScopeTest {
    @Test fun oldHostRefreshAndAppendCannotWinAfterSwitch() {
        val scope = HomeOriginScope()
        val first = scope.begin()
        assertTrue(scope.bind(first, "http://127.0.0.1:3001"))
        assertTrue(scope.accepts(first, "http://127.0.0.1:3001/"))
        val second = scope.begin()
        assertTrue(scope.bind(second, "http://127.0.0.1:3002/"))
        assertFalse(scope.accepts(first, "http://127.0.0.1:3001"))
        assertFalse(scope.bind(first, "http://127.0.0.1:3001"))
        assertFalse(scope.accepts(second, "http://127.0.0.1:3001"))
        assertTrue(scope.accepts(second, "http://127.0.0.1:3002"))
        assertEquals("http://127.0.0.1:3002", scope.base)
    }

    @Test fun newerRefreshOnSameHostAlsoInvalidatesOlderQueriesAndWrites() {
        val scope = HomeOriginScope()
        val first = scope.begin()
        scope.bind(first, "https://catalog.example")
        val next = scope.begin()
        scope.bind(next, "https://catalog.example/")
        assertFalse(scope.accepts(first, "https://catalog.example"))
        assertTrue(scope.accepts(next, "https://catalog.example"))
        assertTrue(scope.bind(next, null))
        assertFalse(scope.accepts(next, "https://catalog.example"))
    }

    @Test fun cacheKeysAreScopedByOriginAndNeverUseFormerGlobalKey() {
        val local = homeCacheKey("http://127.0.0.1:3001/")
        assertEquals(local, homeCacheKey("http://127.0.0.1:3001"))
        assertNotEquals(local, homeCacheKey("http://127.0.0.1:3002"))
        assertNotEquals(local, homeCacheKey("https://127.0.0.1:3001"))
        assertNotEquals("native_home_cache", local)
        assertTrue(local.matches(Regex("native_home_v2_[a-f0-9]{64}")))
    }

    @Test fun relativeImagesFollowTheirOwnCatalogOriginNotAnotherHost() {
        assertEquals("http://127.0.0.1:3001/media/same.png", resolveHomeImage("/media/same.png", "http://127.0.0.1:3001/"))
        assertEquals("http://127.0.0.1:3002/media/same.png", resolveHomeImage("/media/same.png", "http://127.0.0.1:3002"))
        assertEquals("https://cdn.example/photo.png", resolveHomeImage("https://cdn.example/photo.png", "http://127.0.0.1:3002"))
        assertNull(resolveHomeImage("/media/same.png", null))
    }

    @Test fun knownEmptyCatalogRemainsEmptyAndFailuresDoNotMasqueradeAsEmpty() {
        val identity: (ProductDto) -> Pair<String, String> = { it.id to it.name }
        assertEquals(emptyList<ProductDto>(), knownHomeRows(ApiEnvelope(success = true, data = emptyList()), identity))
        assertNull(knownHomeRows(ApiEnvelope<List<ProductDto>>(success = false, data = emptyList()), identity))
        assertNull(knownHomeRows(ApiEnvelope<List<ProductDto>>(success = true), identity))
        assertNull(knownHomeRows(ApiEnvelope(success = true, data = listOf(ProductDto("", ""))), identity))
        val saved = Json.decodeFromString(HomeSnapshot.serializer(), Json.encodeToString(HomeSnapshot.serializer(), HomeSnapshot()))
        assertTrue(saved.products.isEmpty())
        assertTrue(saved.categories.isEmpty())
    }

    @Test fun actualRowsRetainFractionalTermsAndDeduplicateOnlyActualIdentity() {
        val product = ProductDto("bulk-fiber", "Measured bulk fiber", basePrice = 120.0, unit = "kg", moq = 0.25, stockQuantity = 3.26)
        val actual = knownHomeRows(ApiEnvelope(success = true, data = listOf(product, product.copy(name = "Repeated key"), ProductDto("", "Bad row")))) { it.id to it.name }
        assertEquals(listOf(product), actual)
        val category = CategoryDto("natural-fiber", "Natural fiber", productCount = null)
        val categories = knownHomeRows(ApiEnvelope(success = true, data = listOf(category))) { it.id to it.name }
        val snapshot = HomeSnapshot(categories = categories.orEmpty(), products = actual.orEmpty())
        val decoded = Json.decodeFromString(HomeSnapshot.serializer(), Json.encodeToString(HomeSnapshot.serializer(), snapshot))
        assertEquals(0.25, decoded.products.single().moq, 0.0)
        assertEquals(3.26, decoded.products.single().stockQuantity, 0.0)
        assertNull(decoded.categories.single().productCount)
    }
}
