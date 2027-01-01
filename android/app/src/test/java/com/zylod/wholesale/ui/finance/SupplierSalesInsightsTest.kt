package com.zylod.wholesale.ui.finance

import org.junit.Assert.*
import org.junit.Test

class SupplierSalesInsightsTest {
 @Test fun customDhakaPeriodIsInclusiveAndStrict(){
  assertEquals("2024-02-29",dhakaInput("২০২৪-০২-২৯"))
  assertNull(dhakaInput("২০২৫-০২-২৯"))
  assertTrue(verifiedAnalysisWindow(EarningsWindow("custom","2024-01-01","2024-12-31")))
  assertFalse(verifiedAnalysisWindow(EarningsWindow("custom","2024-01-01","2025-01-01")))
  assertFalse(verifiedAnalysisWindow(EarningsWindow("custom","2026-08-02","2026-08-01")))
 }
 @Test fun unmeasuredStagesAreNotZeroOrAnInferredConversion(){
  val c=ShopOrderCohort(4,5,3,1,0)
  val missing=InsightStage(null,"not_measured")
  val d=ShopFunnel(missing,missing,InsightStage(3,"recorded","distinct_parent_with_owned_current_confirmed_shipment_or_explicit_confirmation_event"),2,null)
  assertTrue(c.valid()&&d.valid(c));assertFalse(d.copy(carts=missing.copy(value=0)).valid(c));assertFalse(d.copy(conversionRate=0.75).valid(c));assertFalse(d.copy(confirmedOrders=d.confirmedOrders.copy(value=5)).valid(c))
  val p=ShopCustomers(2,1,1,"distinct_buyers_of_non_cancelled_participating_orders",false)
  assertTrue(p.valid(c,false));assertFalse(p.copy(multipleOrdersWithinPeriod=3).valid(c,false));assertFalse(p.valid(c,true))
 }
}
