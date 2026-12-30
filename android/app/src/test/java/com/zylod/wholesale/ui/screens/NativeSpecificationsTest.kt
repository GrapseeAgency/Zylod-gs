package com.zylod.wholesale.ui.screens

import com.zylod.wholesale.data.api.ProductDetailDto
import com.zylod.wholesale.data.api.SpecItemDto
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class NativeSpecificationsTest {
    @Test fun onlyExactPublicProductKeepsSupplierRecordedSpecs() {
        val published = ProductDetailDto("p1","Synthetic textile")
        val data = NativeSpecs(NativeSpecOwner("p1"),listOf(NativeSpecRow("s1","Material","Cotton")),mapOf("Material" to listOf(SpecItemDto("Material","Cotton"))))
        assertEquals(data,exactSpecs(published,data))
        assertNull(exactSpecs(published.copy(isApproved=false),data))
        assertNull(exactSpecs(published.copy(isActive=false),data))
        assertNull(exactSpecs(published.copy(id="p2"),data))
    }
    @Test fun recordedExpiryAndMissingValuesNeverBecomeVerifiedClaims() {
        val records = Json { ignoreUnknownKeys = true }.decodeFromString<NativeCertificates>(
            """{"data":[{"id":"c1","certName":"Synthetic","expiresAt":"2020-01-01","status":"expired","documentUrl":"https://example.invalid/cert"}],"count":1}""")
        assertEquals("expired",records.data.single().status)
        assertEquals("2020-01-01",records.data.single().expiresAt)
        assertNull(records.data.single().issuedBy)
        assertNull(records.data.single().certNumber)
    }
}
