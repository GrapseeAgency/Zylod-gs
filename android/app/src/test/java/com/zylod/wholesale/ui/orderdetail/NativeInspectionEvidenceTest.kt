package com.zylod.wholesale.ui.orderdetail

import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class NativeInspectionEvidenceTest {
    @Test fun completedIsNotAPass() {
        val row=BuyerInspectionRow("i","o",inspectorType="self",status="completed",reportUrl="https://example.invalid/test.pdf",scheduledAt="scheduled",completedAt="finished",requestNote="inspect seam",scheduleNote="booked",completionNote="recorded measurements")
        val facts=row.facts()
        assertTrue("Inspection completed · no pass verdict implied" in facts);assertTrue("Completion note: recorded measurements" in facts)
        assertTrue(facts.none {it.contains("passed",ignoreCase=true)});assertEquals(row.reportUrl,row.safeReport())
    }
    @Test fun pendingAndFailedCannotOpenAStaleReportOrCompletedNote() {
        for(s in listOf("pending","scheduled","failed","other")){
            val row=BuyerInspectionRow("i","o",status=s,reportUrl="https://example.invalid/old.pdf",completionNote="earlier note",failureReason="measurement out of range")
            assertNull(row.safeReport());assertFalse(row.facts().any {it.contains("earlier note")})
            assertEquals(s=="failed",row.facts().any {it.contains("measurement out of range")})
        }
    }
    @Test fun unrecordedOrUnusableLinkIsNotAnAvailableReport() {
        for(u in listOf(null,"","file:///local","https://","https://a@unrelated.invalid/x")){
            val row=BuyerInspectionRow("i","o",status="completed",reportUrl=u);assertNull(row.safeReport());assertTrue("No usable report location recorded" in row.facts())
        }
    }
}
