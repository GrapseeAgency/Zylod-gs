package com.zylod.wholesale.ui.finance

import org.junit.Assert.*
import org.junit.Test
import kotlinx.serialization.json.JsonPrimitive

class OwnerMoneyEvidenceTest{
 private val report=PaymentAttempt("ref","po","PO-1",22.06,"BDT","bank_transfer","failed","old-bank-reference",null,178.02,
    "paid","not_a_successful_receipt","2026-12-10","2026-12-11","manual_report_rejected",null,false,false,false)
 private val refund=RefundEvidence("r","po","PO-1","ret","R-1",22.06,"BDT","bank_transfer","ext","processed","2026-12-10",null,null,false)
 @Test fun orderPaidDoesNotTurnRejectedReferenceIntoPayment(){
    assertTrue(report.valid("ref","po","failed"));assertFalse(report.valid(orderScope="other"));assertFalse(report.valid(view="pending"))
    assertFalse(report.copy(automaticRetryAllowed=true).valid());assertFalse(report.copy(chargeInitiated=true).valid())
    assertFalse(report.copy(bankDeclineReason="insufficient funds").valid());assertFalse(report.copy(status="success").valid())
 }
 @Test fun datesAndGatewayMustComeFromEvidence(){
    assertFalse(report.copy(reviewedAt=null).valid());assertFalse(report.copy(transactionId=null).valid())
    assertTrue(report.copy(reviewedAt=null,submittedAt=null,evidenceState="failure_source_unconfirmed").valid())
    assertTrue(report.copy(evidenceState="gateway_failure_recorded").valid());assertFalse(report.copy(evidenceState="gateway_success_recorded").valid())
 }
 @Test fun refundRecordIsNotAutomaticallyPostedOrReceived(){
    assertTrue(refund.valid("r","po","ret"));assertFalse(refund.valid(returnScope="other"));assertFalse(refund.copy(bankArrivalConfirmed=true).valid())
    assertFalse(refund.copy(walletCreditEvidence=JsonPrimitive("same-amount-only")).valid())
    val e=RefundAttestation("operator_attestation",22.06,"BDT","bank_transfer","ext","2026-12-11","2026-12-12")
    assertTrue(refund.copy(externalTransferEvidence=e).valid());assertFalse(refund.copy(externalTransferEvidence=e.copy(reference="near")).valid())
    assertFalse(refund.copy(status="pending",externalTransferEvidence=e).valid())
 }
 @Test fun malformedOrAmbiguousScopeNeverExpandsToAllRecords(){
    assertEquals(EvidenceScope("pending","a",null,null),parseEvidenceScope("pending","orderId=a&register=attempts"))
    assertEquals("x",parseEvidenceScope("refund","returnRequestId=x&refundId=r")?.ret)
    listOf("orderId=","id=a&orderId=b","orderId=a&orderId=b","attemptId=../bad","returnRequestId=r","x=y","register=other").forEach{assertNull(parseEvidenceScope("failed",it))}
    assertFalse(EvidencePage(0,true,null).valid(0));assertTrue(EvidencePage(101,true,"cursor").valid(20))
 }
}
