package com.zylod.wholesale.ui.wishlist
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class ShelfWorksheetTest{
 private val item=buildJsonObject{put("productId","cloth");put("productName","Cotton");put("supplierId","s");put("variantId","ink");put("variantSku","INK");put("selection","variant");put("baseUnit","pcs");put("unit","12 pcs per pack");put("bundleSize",12)}
 private val opt=WorksheetOption("ink","Color","Ink","INK",3.5,74.55,item)
 private val p=WorksheetProduct("cloth","s","Cotton",null,"BDT","pcs",12.0,7.0,1.5,null,80.0,true,true,true,null,listOf(opt),emptyList())
 private val src=WorksheetSource("wish","owner","cloth",p)
 private val b=src.line("owner","ink","১.৫০")!!
 @Test fun explicitOptionAndExactMeasuredQuantityCannotBeSubstituted(){
    assertNull(src.line("owner",null,"1.5"));assertNull(src.line("other","ink","1.5"));assertNull(src.line("owner","ink","1.49"));assertNull(src.line("owner","ink","3.51"))
    assertNull(src.copy(product=p.copy(bundleSize=0.5)).line("owner","ink","1.5"));assertNull(src.copy(product=p.copy(isApproved=false)).line("owner","ink","1.5"))
    assertEquals("111.83",shelfGoods(b.expectedUnitPrice,b.quantity).toPlainString())
 }
 @Test fun ambiguousTierOrDifferentSupplierCannotBecomeAReviewedLine(){
    val overlap=p.copy(buyingOptions=listOf(opt.copy(priceOverride=null)),priceTiers=listOf(WorksheetTier(1.0,2.0,60.0),WorksheetTier(1.5,3.0,55.0)))
    assertNull(src.copy(product=overlap).line("owner","ink","1.5"));assertNull(src.copy(product=p.copy(supplierId="other")).line("owner","ink","1.5"))
    assertNull(FrozenSheet.from("owner",listOf(b,b)))
 }
 @Test fun originalOutcomesKeepExactSavedRowsAndMergedQuantity(){
    val f=FrozenSheet.from("owner",listOf(b))!!;val r=SheetOutcome("wish","cloth","ink","merged",3.0,1.5,"cart-line")
    val ok=SheetReply(true,true,SheetFiling("receipt","cart","recorded-at"),listOf(r),"not_read_on_replay")
    assertTrue(ok.matches(f,true));assertFalse(ok.copy(replayed=false).matches(f,true));assertFalse(ok.copy(results=listOf(r.copy(wishlistItemId="re-added"))).matches(f,true))
    assertFalse(ok.copy(results=listOf(r.copy(quantity=1.5))).matches(f,true));assertFalse(ok.copy(results=emptyList()).matches(f,true))
 }
}
