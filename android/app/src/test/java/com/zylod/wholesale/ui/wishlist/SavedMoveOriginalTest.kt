package com.zylod.wholesale.ui.wishlist
import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject

class SavedMoveOriginalTest{
 private val key="c".repeat(64)
 private val r=SavedMoveReview(savedItemId="saved",productId="cloth",variantId="blue",unit="pcs",bundleSize=12.0,purchasingUnit="12 pieces / pack",currency="BDT",ready=true,
    savedQuantity=1.5,requestedQuantity=1.5,previousCartQuantity=0.0,cartQuantity=1.5,currentUnitPrice=74.55,cartLineGoods=111.83,reviewKey=key)
 private val receipt=SavedMoveReceipt("saved","cloth","blue",1.5,1.5,0.0,1.5,74.55,111.83,"cart","line","pcs",12.0,key)
 @Test fun neverInjectsANullQuantityIntoTheOwnerBoundPreview(){
    val json=Json{encodeDefaults=true}
    val blank=json.parseToJsonElement(json.encodeToString(SavedMoveBody.serializer(),SavedMoveBody("preview"))).jsonObject
    assertEquals(setOf("action"),blank.keys)
    val reviewed=json.parseToJsonElement(json.encodeToString(SavedMoveBody.serializer(),SavedMoveBody("confirm","1.5",key))).jsonObject
    assertEquals(setOf("action","quantity","reviewKey"),reviewed.keys)
 }
 @Test fun fractionalPackRoundedAtFullLineNotEachPiece(){
    assertTrue(r.authorizable());assertEquals("1.5",savedMoveQuantity("১.৫০"));assertFalse(r.copy(cartLineGoods=111.82).authorizable())
    assertFalse(r.copy(currency="USD").authorizable());assertFalse(r.copy(reviewKey="unscoped").authorizable())
 }
 @Test fun oldRowOriginalCannotMasqueradeAsNewCartActivity(){
    val o=SavedMoveOriginal(true,"owner",true,receipt,SavedMoveFiling("saved-to-cart:saved","2026-12-01T02:00:00Z"),false,false)
    assertTrue(o.verifies("owner",r));assertFalse(o.copy(ownerId="other").verifies("owner",r));assertFalse(o.copy(savedRegisterChanged=true).verifies("owner",r))
    assertFalse(o.copy(data=receipt.copy(cartQuantity=3.0)).verifies("owner",r));assertFalse(o.copy(data=receipt.copy(variantId="red")).verifies("owner",r))
 }
}
