package com.zylod.wholesale.ui.sellerops

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class SellerArchiveTermsTest {
    private val json=Json { ignoreUnknownKeys=true }

    @Test fun oldPaidBookingsCannotBecomeRecognizedCashOrACount() {
        val legacy=json.decodeFromString(SellerOpsRevenueSummary.serializer(),"""{"gross":210.4,"recognized":121.05}""")
        assertNull(legacy.recognizedRevenueBDT);assertNull(legacy.totalLines)
        assertNull(legacy.paidOrderLineValueBDT)
        val now=json.decodeFromString(SellerOpsRevenueSummary.serializer(),
            """{"grossLineValueBDT":210.4,"paidOrderLineValueBDT":121.05,"recognizedRevenueBDT":null,"totalLines":501}""")
        assertEquals(210.4,now.grossLineValueBDT!!,0.0)
        assertEquals(121.05,now.paidOrderLineValueBDT!!,0.0)
        assertNull(now.recognizedRevenueBDT);assertEquals(501,now.totalLines)
    }

    @Test fun currentCustomerBookingsAreNotTransferredFromLegacySpend() {
        val old=json.decodeFromString(SellerOpsCustomersSummary.serializer(),"""{"lifetimeValue":125.5}""")
        assertNull(old.bookedMerchandiseBDT)
        val row=json.decodeFromString(SellerOpsCustomerRow.serializer(),"""{"bookedMerchandiseBDT":0,"totalSpent":999}""")
        assertEquals(0.0,row.bookedMerchandiseBDT!!,0.0)
    }

    @Test fun archiveContinuationUsesTheExplicitReturnedPage() {
        val p=SellerArchivePage(1,50,501,11,true)
        assertEquals(2,p.nextAfter(1));assertNull(p.nextAfter(2))
        assertEquals(11,p.copy(page=10).nextAfter(10))
        assertNull(p.copy(page=11,hasMore=false).nextAfter(11))
        assertNull(p.copy(total=0,totalPages=0,hasMore=false).nextAfter(1))
    }
}
