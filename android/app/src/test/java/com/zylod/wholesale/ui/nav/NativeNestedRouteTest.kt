package com.zylod.wholesale.ui.nav
import org.junit.Assert.*
import org.junit.Test
class NativeNestedRouteTest {
    @Test fun complaintKeepsBothNoticeAndFeedInNativeStack() {
        assertTrue(retainsNativeParent("native/{pageId}","notification-center","notification-detail","id=notice"))
        assertTrue(retainsNativeParent("native/{pageId}","notification-detail","dispute-detail","complaintId=C"))
        assertTrue(retainsNativeParent("native/{pageId}","notification-detail","seller-order-detail","orderId=O&subOrderId=S"))
        assertFalse(retainsNativeParent("web/{pageId}","notification-detail","dispute-detail","complaintId=C"))
        assertFalse(retainsNativeParent("native/{pageId}","notification-detail","settings",""))
    }
    @Test fun existingNestedProcurementRoutesKeepTheirParent(){
        for((parent,page,query) in listOf(Triple("rfq-list","order-detail","orderId=O"),Triple("order-detail","reorder","orderId=O"),
            Triple("sample-orders","my-samples","sampleId=S"),Triple("supplier-orders","seller-order-detail","orderId=O")))
            assertTrue(retainsNativeParent("native/{pageId}",parent,page,query))
        assertFalse(retainsNativeParent("native/{pageId}","sample-orders","my-samples",""))
    }
}
