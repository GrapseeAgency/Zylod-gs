package com.zylod.wholesale.ui.notifications

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NativeNoticeReferenceTest {
    private val json = Json { ignoreUnknownKeys = true }
    private fun read(fields: String) =
        json.decodeFromString(NativeNotificationDto.serializer(), """{"id":"notice-7",$fields}""").recordedReference()

    @Test fun revisionUsesRecordedTermsNotGenericTicketId() {
        val r = read(""" "type":"system","relatedId":"rfq-7","rfqRevisionTarget":{"evidence":"recorded","rfqId":"rfq-7","quoteId":"q-3","revision":4,"revisionRequestId":"rr-1","event":"revised"} """)
        assertEquals(listOf("RFQ: rfq-7","Quote: q-3","Recorded revision: 4","Revision request: rr-1","Recorded event: revised"), r)
    }
    @Test fun sampleInspectionAndComplaintAreDistinctFromOrderAndTicket() {
        assertEquals(listOf("Sample request: s"), read(""" "type":"order","serviceTarget":{"kind":"sample","id":"s","evidence":"recorded"} """))
        assertEquals(listOf("Inspection: i","Order: o"), read(""" "serviceTarget":{"kind":"inspection","id":"i","orderId":"o","evidence":"legacy_exact_reference"} """))
        assertEquals(listOf("Complaint: c"), read(""" "complaintTarget":{"kind":"complaint","id":"c","evidence":"recorded"} """))
    }
    @Test fun missingAmbiguousOrMalformedRelationsNeverInventARecord() {
        assertNull(read(""" "type":"system","relatedId":"ticket","rfqOutcome":null """))
        val unavailable = listOf("No exact destination available for this notification.")
        assertEquals(unavailable, read(""" "complaintTarget":{},"rfqRevisionTarget":{} """))
        assertEquals(unavailable, read(""" "serviceTarget":"unknown" """))
        assertEquals(unavailable, read(""" "rfqRevisionTarget":{"evidence":"recorded","rfqId":"r","quoteId":"q","revision":"4","revisionRequestId":"p","event":"requested"} """))
    }
    @Test fun historicDecisionIsNotCurrentApproval() {
        assertEquals(listOf("RFQ: r","Quote: q","Recorded revision: 2","Decision: not selected"), read(""" "rfqOutcome":{"rfqId":"r","quoteId":"q","revision":2,"status":"rejected","reason":"not_selected"} """))
    }

    @Test fun readAndRemovalRequireAServerConfirmation() {
        org.junit.Assert.assertTrue(noticeMutationRecorded(true,true))
        for (value in listOf(false,null)) org.junit.Assert.assertFalse(noticeMutationRecorded(true,value))
        for (value in listOf(true,false,null)) org.junit.Assert.assertFalse(noticeMutationRecorded(false,value))
    }

    @Test fun routableRfqEvidenceRetainsExactIdentityAndRecordedRevision() {
        fun ref(fields:String)=json.decodeFromString(NativeNotificationDto.serializer(),"""{"id":"n",$fields}""").recordedNotice()
        val target=ref(""" "rfqRevisionTarget":{"evidence":"recorded","rfqId":"r2","quoteId":"q3","revision":4,"revisionRequestId":"change","event":"declined"} """)
        assertEquals("r2",target?.rfqId);assertEquals("q3",target?.quoteId);assertEquals(4,target?.revision)
        assertNull(ref(""" "rfqRevisionTarget":{"rfqId":"r2","quoteId":"q3"} """)?.rfqId)
        assertNull(ref(""" "serviceTarget":{"kind":"sample","id":"r2","evidence":"recorded"} """)?.rfqId)
    }
}
