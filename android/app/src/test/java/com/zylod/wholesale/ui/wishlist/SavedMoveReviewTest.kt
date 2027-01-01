package com.zylod.wholesale.ui.wishlist
import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class SavedMoveReviewTest {
 private val row=SaveForLaterRowDto("save","buyer","p","v",1.25)
 private val r=SavedMoveReview(savedItemId="save",productId="p",variantId="v",savedQuantity=1.25,requestedQuantity=2.5,unit="pcs",bundleSize=12.0,purchasingUnit="bundle (12 pcs)",currency="BDT",
    previousCartQuantity=2.25,cartQuantity=4.75,currentUnitPrice=100.0,cartLineGoods=475.0,ready=true,reviewKey="a".repeat(64))
 private val ack=SavedMoveReceipt("save","p","v",1.25,2.5,2.25,4.75,100.0,475.0,"cart","line","pcs",12.0,"a".repeat(64))
 @Test fun exactSkuAndExplicitReplacementOnly(){
    assertTrue(r.matches(row,"2.5"));assertFalse(r.matches(row,null));assertFalse(r.matches(row.copy(variantId="other"),"2.5"))
    assertEquals("2.5",savedMoveQuantity("২.৫০"));assertNull(savedMoveQuantity("2.501"));assertNull(savedMoveQuantity("0"))
    assertTrue(r.authorizable());assertFalse(r.copy(currency="USD").authorizable());assertFalse(r.copy(ready=false).authorizable())
    assertFalse(r.copy(reviewKey=null).authorizable());assertFalse(r.copy(cartQuantity=2.5).authorizable())
 }
 @Test fun originalMustBeAnOwnerScopedReadForThisTransfer(){
    val original=SavedMoveOriginal(true,"buyer",true,ack,SavedMoveFiling("saved-to-cart:save","2026-11-16T01:00:00Z"),false,false)
    assertTrue(original.verifies("buyer",r));assertFalse(original.verifies("other",r));assertFalse(original.copy(cartChanged=true).verifies("buyer",r))
    assertFalse(original.copy(filingReceipt=SavedMoveFiling("cart-to-saved:save","now")).verifies("buyer",r))
    assertFalse(r.copy(cartLineGoods=450.0).authorizable());assertFalse(r.copy(reviewKey="short").authorizable())
 }
 @Test fun onlyExactCartReceiptCounts(){
    assertTrue(ack.verifies(r));assertFalse(ack.copy(addedQuantity=1.25).verifies(r));assertFalse(ack.copy(variantId=null).verifies(r))
    assertFalse(ack.copy(bundleSize=25.0).verifies(r));assertFalse(ack.copy(currentUnitPrice=80.0).verifies(r));assertFalse(ack.copy(cartItemId=null).verifies(r))
    assertFalse(ack.copy(reviewKey="different").verifies(r));assertFalse(ack.copy(cartLineGoods=250.0).verifies(r))
 }
}
