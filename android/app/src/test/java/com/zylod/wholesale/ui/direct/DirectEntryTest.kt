package com.zylod.wholesale.ui.direct

import java.math.BigDecimal
import org.junit.Assert.*
import org.junit.Test

class DirectEntryTest {
 @Test fun exactSelectionIncludesFractionalBengaliQuantityAndSpecificVariant(){
    val entry=DirectEntry.parse("productId=qa-1&quantity=০.২৫&variantId=নীল+১")!!
    assertEquals(DirectEntry("qa-1","নীল+১","0.25"),entry)
    assertEquals(entry,DirectEntry.parse(entry.query()))
 }
 @Test fun malformedOrAmbiguousContextNeverBuysAnything(){
    for(q in listOf("","productId=x","productId=x&quantity=0","productId=x&quantity=1.005",
      "productId=x&quantity=10001","productId=x&quantity=1&quantity=2","productId=x&quantity=1&variantId=",
      "productId=x&quantity=1&cartItemIds=x","productId=x&quantity=1&directReview=wrong","productId=ab%2Fcd&quantity=1"))
        assertNull(q,DirectEntry.parse(q))
 }
 @Test fun freightUsesMeasuredPackWeightWithoutASecondPackMultiplier(){
    assertEquals("0.03525",directWeight(.25,.141)?.toPlainString())
    assertNull(directWeight(.25,null))
    assertNull(directWeight(.25,.0001))
 }
 @Test fun quoteBasisAndPayableAreNotTheSameNumber(){
    val goods=directGoods(1.25,10.02)!!
    assertEquals("12.525",goods.toPlainString())
    assertNull(directMaximum(goods,null))
    assertEquals(BigDecimal("12.53"),directMaximum(goods,0.0))
    assertEquals(BigDecimal("33.78"),directMaximum(goods,21.25))
    assertNull(directMaximum(goods,1.001))
 }
}
