package com.zylod.wholesale.ui.notifications

import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class ComplaintNoticeTargetTest {
    private fun reference(json:String)=NativeNotificationDto("n",complaintTarget=Json.parseToJsonElement(json)).recordedNotice()!!
    @Test fun buyerOpensRecordedComplaintAndNeverGenericSupport(){
        val r=reference("""{"kind":"complaint","id":"case+a","evidence":"recorded"}""")
        assertEquals("case+a",r.complaintId);assertEquals("dispute-detail" to "complaintId=case%2Ba",buyerComplaintLink("buyer",r.complaintId!!))
        assertNull(buyerComplaintLink("supplier","case+a"));assertNull(buyerComplaintLink("buyer",""))
    }
    @Test fun supplierOnlySeesExactShipmentFromActualSupplierOrder(){
        val r=reference("""{"kind":"shipment","orderId":"o","shipmentId":"s 1","evidence":"legacy_exact_reference"}""")
        assertNull(r.complaintId);assertEquals("seller-order-detail" to "orderId=o&subOrderId=s%201",supplierComplaintLink("supplier",r.complaintOrder!!,r.complaintShipment!!,"o",listOf("other","s 1")))
        assertNull(supplierComplaintLink("buyer","o","s","o",listOf("s")))
        assertNull(supplierComplaintLink("supplier","o","s","o",listOf("other")));assertNull(supplierComplaintLink("supplier","o","s","different",listOf("s")))
    }
    @Test fun noGuessFromNoticeOnlyAmbiguousOrPartial(){
        for(j in listOf("""{"kind":"notice_only","evidence":"recorded"}""","""{"kind":"shipment","orderId":"o","evidence":"recorded"}""",
            """{"kind":"complaint","id":"c","orderId":"o","shipmentId":"s","evidence":"recorded"}""","""{"kind":"complaint","id":"c","evidence":"unknown"}""")){
            val r=reference(j);assertNull(r.complaintId);assertNull(r.complaintShipment)
        }
    }
}
