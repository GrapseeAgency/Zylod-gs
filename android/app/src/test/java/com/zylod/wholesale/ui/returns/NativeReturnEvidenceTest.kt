package com.zylod.wholesale.ui.returns
import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class NativeReturnEvidenceTest {
 private val basis=OrderDetailPurchaseBasis("kg","kg",null)
 private val line=ReturnRequestItemRow(id="r1",orderItemId="line1",quantity=1.25,purchaseBasis=basis)
 private val entry=ReturnRefundRow(id="f1",amount=3.56,status="processed",reference="local reference")
 private val ret=ReturnRequestRow("return",status="approved",items=listOf(line))
 @Test fun onlyActualProcessedRowsCountNotRequestFlagsOrBankArrival(){
  val r=ret.copy(refunds=listOf(entry,entry.copy(id="f2",amount=4.44),entry.copy(id="pending",amount=80.0,status="pending")))
  assertEquals(2,r.refundEvidence().validProcessed);assertTrue(r.refundEvidence().summary.contains("৳8 (2)"));assertTrue(r.refundEvidence().summary.contains("Bank arrival is not confirmed"))
  assertTrue(ret.copy(status="refunded").refundEvidence().summary.contains("no processed"));assertTrue(r.copy(sellerScoped=true).refundEvidence().summary.contains("not supplied"))
  assertEquals(0,ret.copy(refunds=listOf(entry.copy(status="success"))).refundEvidence().validProcessed)
  assertEquals(0,ret.copy(refunds=listOf(entry,entry)).refundEvidence().validProcessed);assertEquals(0,ret.copy(refunds=listOf(entry.copy(amount=null))).refundEvidence().validProcessed)
 }
 @Test fun supplierReturnedAndResellableQuantitiesAreNotLineCountOrRefund(){
  val row=ReturnMeasurement("r1","line1",1.25,.12,basis);val receipt=ReturnReceiptRow(measurementEvidence="recorded",lineMeasurements=listOf(row),itemsRestored=1,restoredValue=100.0)
  assertEquals(listOf("Order line line1: received 1.25 kg · resellable 0.12 kg"),receipt.measurements(ret.items))
  assertTrue(receipt.copy(lineMeasurements=listOf(row.copy(resellableQuantity=0.0))).measurements(ret.items)!!.single().contains("resellable 0 kg"))
  assertNull(receipt.copy(measurementEvidence="unknown").measurements(ret.items));assertNull(receipt.copy(lineMeasurements=listOf(row.copy(receivedQuantity=2.0))).measurements(ret.items))
  assertNull(receipt.copy(lineMeasurements=listOf(row.copy(orderItemId="different"))).measurements(ret.items))
  assertNull(receipt.copy(lineMeasurements=listOf(row,row)).measurements(ret.items))
 }
 @Test fun originalProductOptionAndUnitsAreNotGuessedFromCurrentCatalog(){
  val pack=OrderDetailPurchaseBasis("bundle","pcs",25.0)
  val l=line.copy(purchaseBasis=pack,pickingIdentity=ReturnPickingIdentity("order_time","Original packaging","Blue","recorded_option","BOX-B"))
  assertEquals("Original packaging · Blue · SKU BOX-B · 1.25 bundle (pack of 25 pcs)",l.recordedReturnLabel())
  assertTrue(line.copy(purchaseBasis=null).recordedReturnLabel().contains("original unit not recorded"))
  assertTrue(line.copy(quantity=null).recordedReturnLabel().contains("quantity unknown"))
 }
}
