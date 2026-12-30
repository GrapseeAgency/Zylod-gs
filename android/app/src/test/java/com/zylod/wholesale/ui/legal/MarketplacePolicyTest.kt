package com.zylod.wholesale.ui.legal

import com.zylod.wholesale.data.api.RegistrationPolicyDocument
import com.zylod.wholesale.data.api.PublishedPolicyFaq
import org.junit.Assert.*
import org.junit.Test

class MarketplacePolicyTest {
    @Test fun onlyExactVersionedPublishedDocumentCanBeDisplayed() {
        val doc=RegistrationPolicyDocument(id="d",docType="return_policy",version="v1",revisionId="r1",titleEn="Original",contentEn="Recorded body")
        assertEquals(doc,exactMarketDocument("return_policy",doc))
        assertNull(exactMarketDocument("shipping_policy",doc))
        assertNull(exactMarketDocument("return_policy",doc.copy(revisionId=null)))
        assertEquals("Recorded body",doc.displayedContent(true))
        assertFalse(doc.bengaliAvailable())
        assertFalse(PublishedPolicyFaq("x","payment_terms",questionEn="q",answerEn="a").valid("return_policy"))
    }
    @Test fun existingCookieRecordIsNotInferredFromAnInconsistentValue() {
        val record=CookiePreferenceRecord("c","analytics",true,false,"2026-01-01")
        assertEquals(record,exactCookieRecord(record))
        assertNull(exactCookieRecord(record.copy(consentType="all")))
        assertNull(exactCookieRecord(record.copy(consentedAt="")))
    }
}
