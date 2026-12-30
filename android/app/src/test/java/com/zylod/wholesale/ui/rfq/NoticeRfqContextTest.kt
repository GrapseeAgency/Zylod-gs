package com.zylod.wholesale.ui.rfq

import com.zylod.wholesale.data.api.RfqDetailDto
import com.zylod.wholesale.data.api.RfqDetailQuoteDto
import org.junit.Assert.*
import org.junit.Test

class NoticeRfqContextTest {
    @Test fun previousRevisionIsEvidenceNotAReplacementForCurrentQuotes() {
        val detail=RfqDetailDto(id="rfq-3",buyerId="buyer",title="Bulk rice",status="quoted",quotes=listOf(
            RfqDetailQuoteDto(id="other",rfqId="rfq-3",revision=1,status="pending"),
            RfqDetailQuoteDto(id="exact",rfqId="rfq-3",revision=5,status="pending"))).toRfqDetail()
        val ref=NoticeRfqRequest("rfq-3","exact",4)
        val actual=detail.forNotice(ref)!!
        assertEquals(listOf("exact","other"),actual.quotes.map {it.id})
        assertEquals(5,actual.quotes.first().revision)
        assertEquals(4,ref.recordedRevision)
        assertEquals("rfq-3",actual.noticeRow().id)
        assertEquals(2,actual.noticeRow().quoteCount)
        assertNull(detail.forNotice(ref.copy(quoteId="missing")))
        assertNull(detail.forNotice(ref.copy(rfqId="other-request")))
    }
}
