package com.zylod.wholesale.ui.orderdetail

import com.zylod.wholesale.data.api.OrderDetailOrder
import com.zylod.wholesale.data.api.ProfileMeDto
import org.junit.Assert.*
import org.junit.Test

class OrderDetailReadOwnershipTest {
    @Test fun exactBuyerOrderRequiresActiveBuyerAndExactRequestedIdentity() {
        val profile=ProfileMeDto("buyer",userType="buyer",accountStatus="active")
        val order=OrderDetailOrder("order",buyerId="buyer")
        assertEquals(order,exactBuyerOrderRead(profile,"order",order))
        assertNull(exactBuyerOrderRead(profile,"other",order))
        assertNull(exactBuyerOrderRead(profile,"order",order.copy(buyerId="other")))
        assertNull(exactBuyerOrderRead(profile.copy(userType="supplier"),"order",order))
        assertNull(exactBuyerOrderRead(profile.copy(accountStatus="suspended"),"order",order))
        assertNull(exactBuyerOrderRead(null,"order",order))
    }
    @Test fun mixedFinalShipmentNeverCancelsOrDeliversWholeOrder() {
        assertEquals("partial",canonicalOrderDetailStatus(listOf("cancelled","delivered")))
        assertEquals("partial",canonicalOrderDetailStatus(listOf("returned","pending")))
        assertEquals("returned",canonicalOrderDetailStatus(listOf("returned","returned")))
        assertEquals("packed",canonicalOrderDetailStatus(listOf("packed","packed")))
        assertEquals("confirmed",canonicalOrderDetailStatus(listOf("packed","pending")))
    }
}
