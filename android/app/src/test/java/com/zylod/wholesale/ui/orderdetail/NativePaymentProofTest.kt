package com.zylod.wholesale.ui.orderdetail

import com.zylod.wholesale.data.api.OrderDetailOrder
import com.zylod.wholesale.data.api.OrderDetailPayment
import com.zylod.wholesale.data.api.OrderDetailSubOrder
import java.math.BigDecimal
import org.junit.Assert.*
import org.junit.Test

class NativePaymentProofTest {
    private val pending=OrderDetailPayment("p","bank_transfer",10.0,"pending","receipt-1")
    private val order=OrderDetailOrder("o", orderNumber="ZY-1", buyerId="buyer", totalAmount=29.05,paymentStatus="unpaid",subOrders=listOf(OrderDetailSubOrder("sub",status="placed")))
    @Test fun useOnlyPositiveExactEnteredAmountWithinOutstanding() {
        val r=order.proofBalance()
        assertEquals(0,BigDecimal("29.05").compareTo(r));assertEquals(10.0,proofAmount("১০.০০",r)!!,0.0)
        assertEquals(0.05,proofAmount(".05",r)!!,0.0)
        for(x in listOf("","0","-1.00","10.001","29.06","1e1","NaN"))assertNull(proofAmount(x,r))
        assertNull(proofAmount("10",null))
    }
    @Test fun pendingReferenceOrEmptyIntentNeverCountsAsReceived(){
        val orphan=pending.copy(id="draft",transactionId=null)
        val prior=order.copy(payments=listOf(pending,orphan));assertEquals(0,BigDecimal("29.05").compareTo(prior.proofBalance()))
        assertTrue(pending.isSubmittedProof());assertFalse(orphan.isSubmittedProof())
        assertEquals(0,BigDecimal("19.05").compareTo(prior.copy(paymentStatus="partial",payments=listOf(pending.copy(status="success"),orphan)).proofBalance()))
        assertNull(order.copy(subOrders=listOf(OrderDetailSubOrder("sub",status="cancelled"))).proofBalance());assertNull(order.copy(paymentStatus="refunded").proofBalance())
        assertNull(order.copy(payments=listOf(pending.copy(status="success",amount=Double.NaN))).proofBalance())
    }
    @Test fun onlyExactStoredReferenceMethodAmountAndOptionalReceiptIdCount(){
        val o=order.copy(payments=listOf(pending));assertEquals(pending,o.matchProof("receipt-1",10.0,"bank_transfer","p"))
        assertNull(o.matchProof("receipt-1",29.05,"bank_transfer"));assertNull(o.matchProof("other",10.0,"bank_transfer"))
        assertNull(o.matchProof("receipt-1",10.0,"cod"));assertNull(o.matchProof("receipt-1",10.0,"bank_transfer","other"))
        assertNull(o.copy(payments=listOf(pending.copy(status="failed"))).matchProof("receipt-1",10.0,"bank_transfer"))
        assertNull(o.copy(payments=listOf(pending,pending.copy(id="other"))).matchProof("receipt-1",10.0,"bank_transfer"))
    }
    @Test fun codRequiresActualIntentAndCompletedNoncancelledDelivery(){
        val intent=pending.copy(method="cod",transactionId=null);val delivered=OrderDetailSubOrder("s",status="delivered")
        assertFalse(order.copy(payments=listOf(intent)).codProofEligible());assertFalse(order.copy(subOrders=listOf(delivered)).codProofEligible())
        val received=order.copy(subOrders=listOf(delivered,OrderDetailSubOrder("s2",status="cancelled")),payments=listOf(intent))
        assertTrue(received.codProofEligible());assertFalse(received.copy(subOrders=listOf(delivered,OrderDetailSubOrder("s2",status="shipped"))).codProofEligible())
        assertFalse(received.copy(payments=listOf(intent.copy(transactionId="recorded"))).codProofEligible())
    }
}
