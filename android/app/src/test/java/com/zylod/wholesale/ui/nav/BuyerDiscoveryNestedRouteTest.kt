package com.zylod.wholesale.ui.nav

import org.junit.Assert.*
import org.junit.Test

class BuyerDiscoveryNestedRouteTest {
    private val route="native/{pageId}"
    @Test fun nativeSameRecordChildrenPreserveParentButRejectDifferentIdentity() {
        assertTrue(retainsNativeParent(route,"size-guide","size-chart","productId=p%2B1","productId=p%2B1"))
        assertFalse(retainsNativeParent(route,"size-guide","size-chart","productId=p2","productId=p1"))
        assertFalse(retainsNativeParent(route,"size-guide","size-chart","productId=p1",""))
        assertTrue(retainsNativeParent(route,"supplier-products","about-store","supplierId=s","supplierId=s"))
        assertFalse(retainsNativeParent(route,"supplier-products","about-store","supplierId=wrong","supplierId=s"))
        assertTrue(retainsNativeParent(route,"bulk-pricing","wholesale-pricing","productId=p&variantId=v","productId=p"))
        assertTrue(retainsNativeParent(route,"product-specifications","product-qa","productId=p","productId=p"))
    }
    @Test fun selectedListsAndComparisonRetainOnlyActualRecordContext() {
        assertTrue(retainsNativeParent(route,"explore","supplier-listing","supplierId=s",""))
        assertFalse(retainsNativeParent(route,"explore","supplier-listing","",""))
        assertTrue(retainsNativeParent(route,"wholesale-catalog","supplier-products","supplierId=s",""))
        assertTrue(retainsNativeParent(route,"my-orders","order-detail","orderId=o",""))
        assertFalse(retainsNativeParent(route,"my-orders","order-detail","",""))
        assertTrue(retainsNativeParent(route,"order-detail","order-receipt","orderId=o","orderId=o"))
        assertFalse(retainsNativeParent(route,"order-detail","order-receipt","orderId=wrong","orderId=o"))
        assertTrue(retainsNativeParent(route,"similar-products","compare-products","productIds=p%2Cq","productId=p"))
        assertFalse(retainsNativeParent(route,"similar-products","compare-products","productIds=x%2Cy","productId=p"))
        assertFalse(retainsNativeParent("web/{pageId}","my-orders","order-detail","orderId=o",""))
    }
}
