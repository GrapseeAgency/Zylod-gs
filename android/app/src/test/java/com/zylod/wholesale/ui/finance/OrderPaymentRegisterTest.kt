package com.zylod.wholesale.ui.finance
import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class OrderPaymentRegisterTest{
    private val pending=PaymentHistoryRowDto(id="record",orderId="order",amount=5.25,orderTotal=15.0,orderStatus="paid",status="pending",currency="BDT",receiptState="not_a_successful_receipt")
    @Test fun parentPaidNeverTurnsPendingOrFailedAttemptIntoReceipt(){
        assertTrue(pending.validRegisterRecord());assertFalse(pending.hasReceipt())
        assertFalse(pending.copy(status="failed").hasReceipt())
        assertFalse(pending.copy(receiptState="recorded_success").validRegisterRecord())
        assertTrue(pending.copy(status="success",receiptState="recorded_success").hasReceipt())
    }
    @Test fun validateOwnerModeAndUndatedPageAnchor(){
        val page=PaymentRegisterPage(true,listOf(pending),PaymentRegisterMeta(45,true,"record","undated","own_purchases"))
        assertEquals(true to LedgerPosition("record","undated"),page.position())
        assertFalse(page.copy(meta=page.meta!!.copy(nextBefore="2026-06-11")).position().first)
        assertFalse(page.copy(meta=page.meta!!.copy(scope=null)).position().first)
        assertFalse(page.copy(data=listOf(pending.copy(id=null))).position().first)
    }
}
