package com.zylod.wholesale.ui.delivery
import org.junit.Assert.*
import org.junit.Test

class ShipmentFilingsTest{
 private val r=ShipmentRoute("order","ship");private val basis=GoodsBasis("bundle","kg",1.125)
 private val line=OriginalGoodsLine("row","p",2.25,basis,null,.25,2.0);private val rev="v1-"+"a".repeat(64)
 private val page=GoodsPage("order","ship","seller","delivered",rev,DecisionEligibility(true,"eligible"),listOf(line),null)
 @Test fun cumulativeQuantityNotNewDeltaAndNoInventedPack(){
   assertNull(page.decision(mapOf("row" to "০.২৫"),true));assertNull(page.decision(mapOf("row" to ".24"),true))
   assertNull(page.decision(mapOf("row" to "2.251"),true));assertNull(page.decision(mapOf("row" to "2.26"),true))
   assertNull(page.decision(mapOf("wrong" to "1.25"),true));assertNull(page.decision(mapOf("row" to "1.25"),false))
   assertEquals("1.25",page.decision(mapOf("row" to "১.২৫০"),true)!!.lines.single().receivedQuantity)
   assertFalse(page.copy(lines=listOf(line.copy(purchaseBasis=null))).checked(r));assertFalse(page.copy(lines=listOf(line.copy(remaining=1.99))).checked(r))
 }
 @Test fun originalMustMatchReviewedUnitsCumulativeCountAndNoSettlement(){
    val d=page.decision(mapOf("row" to "1.25"),true)!!
    val actual=GoodsReceipt("receipt","buyer_physical_count","order","ship","seller",1,"2026-12-31T00:00:00.000Z",
      listOf(MeasuredGoodsLine("row",2.25,basis,.25,1.25,1.0)),false,false,false)
    assertTrue(actual.matches(page,d));assertFalse(actual.copy(settlementAuthorized=true).matches(page,d))
    assertFalse(actual.copy(lines=listOf(actual.lines.single().copy(newlyReceived=1.25))).checked(r))
    assertFalse(actual.copy(lines=listOf(actual.lines.single().copy(purchaseBasis=GoodsBasis("bundle","kg",24.0)))).matches(page,d))
 }
 @Test fun privateShipmentFeedbackIsNotAPublicReview(){
   val d=ServiceStars("ship",4,5,null,"  review  ")
   val f=FeedbackReceipt("receipt","order","ship","seller",4,5,null,"review","2026-12-31T00:00:00Z","private",false)
   val p=FeedbackPage("order","ship","seller","returned",DecisionEligibility(false,"already_filed"),f,FeedbackModeration("reviewed",null))
   assertTrue(f.matches(d));assertTrue(p.checked(r));assertFalse(p.copy(receipt=f.copy(publicProductReview=true)).checked(r))
   assertFalse(p.checked(ShipmentRoute("order","other")));assertFalse(d.copy(supplierRating=0).valid())
 }
}
