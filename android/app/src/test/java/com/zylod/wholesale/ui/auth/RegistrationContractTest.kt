package com.zylod.wholesale.ui.auth

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.*
import org.junit.Test

class RegistrationContractTest {
    private val terms = RegistrationPolicyDocument(
        id = "terms-fixture", docType = "terms_of_service", version = "fixture-1",
        revisionId = "revision-a", titleBn = "পরীক্ষা", contentBn = "পরীক্ষামূলক নথি",
        titleEn = "Fixture", contentEn = "Test document",
    )
    private val privacy = terms.copy(id = "privacy-fixture", docType = "privacy_policy",
        revisionId = "revision-b", titleBn = null, contentBn = null)
    @Test fun completeCurrentReviewRequired() {
        assertNull(reviewedRegistrationConsent(terms, privacy, false))
        assertNull(reviewedRegistrationConsent(terms.copy(revisionId = null), privacy, true))
        assertNull(reviewedRegistrationConsent(privacy, terms, true))
        assertNull(reviewedRegistrationConsent(terms, privacy.copy(contentEn = ""), true))
        val accepted = reviewedRegistrationConsent(terms, privacy, true)!!
        assertEquals("bn-BD", accepted.uiLanguage)
        assertEquals("revision-a", accepted.terms.revisionId)
        assertFalse(privacy.bengaliAvailable())
        assertEquals("Test document", privacy.displayedContent())
        assertEquals("Test document", terms.displayedContent(false))
    }
    @Test fun proofAndConsentWireFieldsAndMatchingReceipt() {
        val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
        val accepted = reviewedRegistrationConsent(terms, privacy, true, "en")!!
        val response = json.decodeFromString(OtpVerifyResponse.serializer(), """{"success":true,"verified":true,"registrationProof":"fixture-proof"}""")
        val request = RegisterRequest("buyer", "email", email = "buyer@example.invalid",
            registrationProof = response.registrationProof, registrationConsent = accepted)
        val wire = json.parseToJsonElement(json.encodeToString(RegisterRequest.serializer(), request)).jsonObject
        assertEquals("\"fixture-proof\"", wire["registrationProof"].toString())
        assertEquals("true", wire["registrationConsent"]!!.jsonObject["accepted"].toString())
        assertEquals("\"revision-b\"", wire["registrationConsent"]!!.jsonObject["privacy"]!!.jsonObject["revisionId"].toString())
        val receipt = RegistrationConsentReceipt("receipt-fixture", "2026-12-30T17:00:00.000Z", "en", accepted.terms, accepted.privacy)
        val result = json.decodeFromString(RegisterResponse.serializer(), json.encodeToString(RegisterResponse.serializer(),
            RegisterResponse(success = true, registrationConsent = receipt)))
        assertTrue(result.registrationConsent!!.matches(accepted))
        assertFalse(receipt.copy(terms = receipt.terms.copy(revisionId = "new")).matches(accepted))
    }
    @Test fun canonicalContactAndServerExpiry() {
        assertEquals("+8801712345678", normalizedBuyerContact("০১৭১২৩৪৫৬৭৮", true))
        assertEquals("+8801712345678", normalizedBuyerContact("+৮৮০ ১৭১২৩৪৫৬৭৮", true))
        assertEquals("buyer@example.invalid", normalizedBuyerContact(" Buyer@EXAMPLE.INVALID ", false))
        assertNull(normalizedBuyerContact("017", true))
        assertNull(normalizedBuyerContact("buyer example.invalid", false))
        val expiry = "2026-12-30T17:05:00.000Z"
        val now = 1798650000000L
        val exact = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
            timeZone = java.util.TimeZone.getTimeZone("UTC")
        }.parse(expiry)!!.time
        val send = OtpSendResponse(success = true, expiresAt = expiry)
        assertEquals(30_000L, challengeDuration(send, exact - 30_000L))
        assertNull(challengeDuration(send, exact))
        assertNull(challengeDuration(send.copy(success = false), now))
        assertNull(challengeDuration(send.copy(expiresAt = null), now))
    }
}
