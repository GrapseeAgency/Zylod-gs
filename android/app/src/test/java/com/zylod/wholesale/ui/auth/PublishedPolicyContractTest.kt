package com.zylod.wholesale.ui.auth

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class PublishedPolicyContractTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val old = RegistrationPolicyDocument(id = "terms-fixture", docType = "terms_of_service", version = "1.0",
        revisionId = "old-revision", titleBn = "পরীক্ষা", contentBn = "পুরনো পরীক্ষামূলক নথি", titleEn = "Fixture terms", contentEn = "Old fixture terms")
    private val privacy = RegistrationPolicyRevision("privacy-fixture", "2.0", "privacy-revision")
    private val receipt = RegistrationConsentReceipt("fixture-receipt", "2026-12-30T17:30:00.000Z", "bn-BD", old.revision()!!, privacy)
    @Test fun sameVersionLabelDoesNotMeanSameRevision() {
        assertEquals(RecordedRevision.CURRENT, recordedRevision(PolicyKind.TERMS, receipt, old))
        assertEquals(RecordedRevision.DIFFERENT, recordedRevision(PolicyKind.TERMS, receipt,
            old.copy(revisionId = "new-revision", contentBn = "নতুন পরীক্ষামূলক নথি")))
        assertEquals(RecordedRevision.NO_CURRENT, recordedRevision(PolicyKind.TERMS, receipt, null))
        assertEquals(RecordedRevision.UNAVAILABLE, recordedRevision(PolicyKind.TERMS, receipt, old.copy(revisionId = null)))
        assertTrue(publishedContentAvailable(PolicyKind.TERMS, old.copy(revisionId = null)))
        assertFalse(old.copy(revisionId = null).usable("terms_of_service"))
    }
    @Test fun archiveMustMatchExactRecordedReceiptAndRevision() {
        val envelope = RegistrationReceiptResponse(true, RegistrationReceiptPayload(receipt, old))
        val decoded = json.decodeFromString(RegistrationReceiptResponse.serializer(), json.encodeToString(RegistrationReceiptResponse.serializer(), envelope))
        assertEquals(old, recordedDocument(PolicyKind.TERMS, receipt, decoded.data))
        assertNull(recordedDocument(PolicyKind.TERMS, receipt, decoded.data!!.copy(document = old.copy(revisionId = "current-revision"))))
        assertNull(recordedDocument(PolicyKind.TERMS, receipt, decoded.data!!.copy(registrationConsent = receipt.copy(id = "different-receipt"))))
        assertNull(recordedDocument(PolicyKind.PRIVACY, receipt, decoded.data))
    }
    @Test fun actualFaqLanguageAndCategory() {
        val fixture = PublishedPolicyFaq("fixture-faq", "privacy_policy", "English question", "English answer")
        assertTrue(fixture.valid("privacy_policy"))
        assertFalse(fixture.valid("terms_of_service"))
        assertFalse(fixture.copy(isActive = false).valid("privacy_policy"))
        assertFalse(fixture.hasBengali())
        assertEquals("English answer", fixture.answer(true))
        val bn = fixture.copy(questionBn = "প্রশ্ন", answerBn = "উত্তর")
        assertEquals("উত্তর", bn.answer(true))
        assertEquals("English answer", bn.answer(false))
        assertEquals("30 Dec 2026", dhakaPolicyDate("2026-12-30T17:59:59.000Z", false, false))
        assertEquals("31 Dec 2026", dhakaPolicyDate("2026-12-30T18:00:00.000Z", false, false))
    }
}
