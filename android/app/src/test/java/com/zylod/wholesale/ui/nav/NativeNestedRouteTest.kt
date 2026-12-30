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

    @Test fun actualWalletParentsOnly(){
        val route="native/{pageId}?params={params}"
        assertTrue(retainsNativeParent(route,"transaction-history","transaction-detail","id=qa-wallet"))
        assertFalse(retainsNativeParent(route,"transaction-history","transaction-detail","id="))
        assertTrue(retainsNativeParent(route,"transaction-detail","submit-ticket","walletDraft=bb4729ef-380f-481c-9cc9-c5fd297ec0cf"))
        assertFalse(retainsNativeParent(route,"transaction-detail","submit-ticket",""))
        assertTrue(retainsNativeParent(route,"transaction-detail","payment-history",""))
        assertTrue(retainsNativeParent(route,"payment-history","order-invoice","orderId=selected"))
        assertFalse(retainsNativeParent(route,"payment-history","order-invoice",""))
        assertFalse(retainsNativeParent(route,"settings","submit-ticket","walletDraft=bb4729ef-380f-481c-9cc9-c5fd297ec0cf"))
    }

    @Test fun onlySelectedCommercialDocumentDrilldownsRetainTheExactOwner(){
        val route="native/{pageId}?params={params}"
        for(query in listOf("orderId=stored-001","orderId=stored-002&statementScope=supplier")){
            for(parent in listOf("invoice-management","seller-tax-invoices"))
                for(child in listOf("order-invoice","order-receipt","order-invoice-download"))
                    assertTrue(retainsNativeParent(route,parent,child,query))
            assertTrue(retainsNativeParent(route,"order-receipt","order-invoice",query))
            assertTrue(retainsNativeParent(route,"order-invoice","order-invoice-download",query))
        }
        assertFalse(retainsNativeParent(route,"invoice-management","order-invoice","statementScope=supplier"))
        assertFalse(retainsNativeParent(route,"order-invoice-download","order-invoice","orderId=stored-001"))
    }
}
