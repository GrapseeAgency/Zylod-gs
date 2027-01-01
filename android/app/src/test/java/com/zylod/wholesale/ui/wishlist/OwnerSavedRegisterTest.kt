package com.zylod.wholesale.ui.wishlist
import org.junit.Assert.*
import org.junit.Test
class OwnerSavedRegisterTest{
 private val min=MinimumQuote("BDT",74.55,87.0,1.5,"12 pcs / pack")
 private val p=ShelfProduct("p","published","Shirt","SKU",null,null,"BDT",1.5,"pcs",12.0,"12 pcs / pack",true,min,"current_at_minimum")
 private val w=ShelfRow("saved","2026-01-01","explicit_product_save",product=p,selection="listing_only",removalReview="f".repeat(64))
 private val q=SavedLineQuote("BDT",74.55,1.5,111.83,"12 pcs / pack")
 @Test fun noVariantOrQuantityIsInventedOnSimpleProductSave(){
    assertTrue(w.valid("wishlist","saved"));assertFalse(w.copy(storedVariantId="blue").valid("wishlist"))
    assertFalse(w.copy(quantity=1.5).valid("products"));assertFalse(w.copy(removalReview=null).valid("wishlist","saved"))
    assertFalse(p.copy(listedCurrency="USD").valid());assertFalse(p.copy(moq=1.0).valid())
 }
 @Test fun selectedSavedLineRequiresItsActualOptionQuantityAndPoisha(){
    val later=ShelfRow("l","now","saved_for_later",product=p,storedVariantId="blue",quantity=1.5,savedQuote=q,moveReviewAvailable=true)
    assertTrue(later.valid("later"));assertFalse(later.copy(storedVariantId=null).valid("later"));assertFalse(later.copy(savedQuote=q.copy(goods=111.82)).valid("later"))
    assertTrue(later.copy(savedQuote=null,moveReviewAvailable=false,moveBlocker="option unavailable").valid("later"))
 }
 @Test fun unpublishedRowsCannotReturnHiddenCatalogOrQuote(){
    val hidden=p.copy(publication="not_approved",name=null,sku=null,image=null,supplier=null,listedCurrency=null,moq=null,unit=null,bundleSize=null,purchasingUnit=null,requiresVariant=null,minimumQuote=null,quoteState="not_approved")
    assertTrue(hidden.valid());assertFalse(hidden.copy(name="private draft").valid());assertFalse(hidden.copy(minimumQuote=min).valid())
 }
 @Test fun sourceAndOwnerRemainBoundAcrossOriginalRemovalRecovery(){
    val d=SavedShelfDetail("owner","products",w,false,false);val f=FrozenShelfRemoval.from(d)!!
    val r=RemovedSavedRecord("owner","products","saved","p",w.removalReview!!,"buyer_saved_record_removed","now",false,false)
    assertTrue(f.matches(r));assertFalse(f.matches(r.copy(kind="wishlist")));assertFalse(f.matches(r.copy(entityId="other")));assertFalse(f.matches(r.copy(cartChanged=true)))
    val page=SavedShelfPage("owner","products",listOf(w),1,null,false,false);assertTrue(page.valid("owner","products"));assertFalse(page.valid("other","products"));assertFalse(page.copy(automaticCartAdd=true).valid("owner","products"))
 }
}
