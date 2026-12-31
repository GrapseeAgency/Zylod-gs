package com.zylod.wholesale.ui.checkout

import org.junit.Assert.*
import org.junit.Test

class ConfirmationEvidenceTest{
 private val date="2026-12-30T10:00:00.000Z"
 private val proof=ConfirmationWalletDebit("wallet_ledger","tx-1","order-1","p1",31.25,"BDT",date)
 private val wallet=ConfirmationPayment("p1","wallet",31.25,"success","recorded-ref",date,proof)
 private val order=ConfirmationOrder("order-1","ZQA-17","buyer-a",31.25,"paid",date,listOf(wallet),listOf(ConfirmationShipment("ship-a","order-1","confirmed")))
 @Test fun queryAndOwnerStayExact(){
   listOf("orderId=order-1","id=order-1","order-1","?orderId=order-1").forEach{assertEquals("order-1",confirmationId(it))}
   listOf("","orderId=a&id=b","orderId=a%2Fb","/another","unknown=a","orderId=../other").forEach{assertNull(confirmationId(it))}
   assertTrue(order.belongs("order-1","buyer-a"));assertFalse(order.belongs("order-2","buyer-a"))
   assertFalse(order.belongs("order-1","buyer-b"));assertFalse(order.copy(subOrders=listOf(ConfirmationShipment("a","order-x",null))).belongs("order-1","buyer-a"))
 }
 @Test fun walletIsNotPaidFromStatusOrPaymentIdAlone(){
   assertEquals(ConfirmationMoney.PAID,order.evidence().kind)
   val altered=listOf(null,proof.copy(orderId="another"),proof.copy(paymentId="p2"),proof.copy(amount=31.24),
     proof.copy(currency="USD"),proof.copy(walletTransactionId=""),proof.copy(recordedAt="yesterday"),proof.copy(source="estimate"))
   altered.forEach{v->val e=order.copy(payments=listOf(wallet.copy(walletDebitEvidence=v))).evidence()
      assertEquals(ConfirmationMoney.UNCONFIRMED,e.kind);assertTrue(e.matched.isEmpty())}
   val both=listOf(wallet,wallet.copy(id="p2",walletDebitEvidence=proof.copy(paymentId="p2")));assertTrue(order.copy(payments=both).evidence().matched.isEmpty())
 }
 @Test fun fullPartialPendingFailedAndRefundEvidenceDoNotCollapse(){
   val bank=wallet.copy(method="bank_transfer",walletDebitEvidence=null)
   val pending=bank.copy(status="pending",paidAt=null,transactionId="manual-filed")
   assertEquals(ConfirmationMoney.PAID,order.copy(payments=listOf(bank,pending)).evidence().kind)
   assertEquals(ConfirmationMoney.PARTIAL,order.copy(paymentStatus="partially_paid",payments=listOf(bank.copy(amount=12.25))).evidence().kind)
   val mixed=order.copy(paymentStatus="unpaid",payments=listOf(pending)).evidence()
   assertEquals(ConfirmationMoney.MANUAL_PENDING,mixed.kind);assertTrue(mixed.matched.isEmpty())
   assertEquals(ConfirmationMoney.COD_UNPAID,order.copy(paymentStatus="unpaid",payments=listOf(pending.copy(method="cod",transactionId=null))).evidence().kind)
   assertEquals(ConfirmationMoney.UNCONFIRMED,order.copy(payments=listOf(bank.copy(paidAt=null))).evidence().kind)
   assertEquals(ConfirmationMoney.UNCONFIRMED,order.copy(payments=listOf(bank.copy(status="failed"))).evidence().kind)
   assertEquals(ConfirmationMoney.REFUND_RECORDED,order.copy(paymentStatus="refunded").evidence().kind)
 }
 @Test fun undoDoesNotGuessCreditOrShipmentAndSumsExactRecordedAmounts(){
   val b=wallet.copy(method="mobile_banking",amount=10.15,walletDebitEvidence=null)
   assertEquals(ConfirmationMoney.PAID,order.copy(payments=listOf(b,b.copy(id="p2",amount=21.10))).evidence().kind)
   assertEquals(ConfirmationMoney.UNCONFIRMED,order.copy(payments=listOf(b.copy(amount=31.251))).evidence().kind)
   assertFalse(order.copy(payments=listOf(b,b)).belongs("order-1","buyer-a"))
 }
}
