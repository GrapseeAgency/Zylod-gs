package com.zylod.wholesale.ui.wishlist
import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class SavedPurchaseProjectionTest {
 private val product=SaveForLaterProductDto(id="p",name="Rice",basePrice=120.25,currency="BDT",unit="kg",moq=0.30)
 private val row=SaveForLaterRowDto(id="r",productId="p",variantId="std+a",quantity=0.25,product=product)
 @Test fun belowCurrentMoqStillShowsOriginalFractionNotNewRequest(){
    val v=row.savedPurchase();assertEquals("Saved quantity: 0.25",v.saved);assertTrue(v.minimum!!.contains("0.3 kg"));assertTrue(v.minimum.orEmpty().contains("below"))
    assertEquals("Current listing base: ৳120.25 / kg",v.basePrice);assertEquals("Saved option reference: std+a",v.option)
    assertEquals("productId=p&variantId=std%2Ba",v.productQuery)
 }
 @Test fun incompleteRowsNeverBecomeOneOrFreeOrDifferentProduct(){
    val v=SaveForLaterRowDto().savedPurchase();assertNull(v.productQuery);assertEquals("Saved quantity not recorded",v.saved);assertNull(v.minimum)
    assertEquals("Current listing base price unavailable",v.basePrice)
    assertNull(row.copy(product=product.copy(id="different")).savedPurchase().productQuery)
    assertEquals("productId=p",row.copy(variantId=null).savedPurchase().productQuery)
    val foreign=row.copy(product=product.copy(currency="USD",unit="bundle")).savedPurchase()
    assertEquals("Current listing base: USD 120.25 / bundle",foreign.basePrice)
    assertEquals("Current listing base price unavailable",row.copy(product=product.copy(currency=null)).savedPurchase().basePrice)
 }
}
