package com.zylod.wholesale.ui.orders

import org.junit.Assert.*
import org.junit.Test

class BuyerOrderHistoryTest {
    @Test fun serverParentStatusAndPaymentRemainIndependent() {
        val order=BuyerOrderRecord("order",number="PO-1",status="partial",payment="partial",total=29.05,
            shipments=listOf(BuyerOrderShipment("s1","cancelled"),BuyerOrderShipment("s2","delivered")))
        val position=BuyerOrderPosition(1,20,2,1,true,"cursor")
        val valid=BuyerOrderWindow(true,listOf(order),2,position)
        assertEquals(valid,validBuyerOrderWindow(valid,null))
        assertEquals("partial",valid.data.single().status)
        assertEquals("partial",valid.data.single().payment)
        assertNull(validBuyerOrderWindow(valid,"cursor"))
        assertNull(validBuyerOrderWindow(valid.copy(data=listOf(order,order)),null))
    }
    @Test fun missingPaginationOrIdIsNotHonestEmpty() {
        val position=BuyerOrderPosition(1,20,0,0,false)
        assertNotNull(validBuyerOrderWindow(BuyerOrderWindow(true,emptyList(),0,position),null))
        assertNull(validBuyerOrderWindow(BuyerOrderWindow(true,emptyList(),0,null),null))
        assertNull(validBuyerOrderWindow(BuyerOrderWindow(true,listOf(BuyerOrderRecord("",shipments=emptyList())),1,position.copy(total=1)),null))
    }
}
