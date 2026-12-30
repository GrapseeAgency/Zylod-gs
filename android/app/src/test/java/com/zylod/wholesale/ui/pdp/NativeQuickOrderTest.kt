package com.zylod.wholesale.ui.pdp

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class NativeQuickOrderTest{
    private fun opt(product:String="p",supplier:String="s",variant:String?="v")=QuickSkuOption(
        productId=product,variantId=variant,supplierId=supplier,supplierName="Supplier",productName="Disposable pack",
        productSku="BOX",variantSku=if(variant!=null)"Blue-01" else null,variantName=if(variant!=null)"Color"else null,
        variantValue=if(variant!=null)"Blue"else null,matchedBy=if(variant!=null)"variant_sku"else "product_sku",
        unit="bundle",baseUnit="pcs",bundleSize=12.0,purchaseBasisKnown=true,currency="BDT",moq=2.0,availableStock=20.0,
        quantity=2.25,unitPrice=8.5,priceSource="base",lineTotal=19.13)
    private val basis="catalog_quantity_before_cart_merges_discounts_or_shipping"
    @Test fun onlyExactCodeAndExplicitIdentityAreAccepted(){
        val a=opt();val b=opt("other","other-s","other-v")
        val choice=QuickSkuLookup("blue-01","choose",listOf(a,b),page=1,pageSize=25,hasMore=false,pricingBasis=basis)
        assertTrue(choice.checked("BLUE-01",1))
        assertFalse(choice.checked("Blue",1))
        assertFalse(choice.checked("BŁUE-01",1))
        assertFalse(choice.copy(options=listOf(a,a)).checked("Blue-01",1))
        val resolved=QuickSkuLookup("blue-01","resolved",line=a,page=1,pageSize=25,hasMore=false,pricingBasis=basis)
        assertTrue(resolved.checked("Blue-01",1,a))
        assertFalse(resolved.checked("Blue-01",1,b))
        assertFalse(resolved.copy(pricingBasis="assumed").checked("Blue-01",1))
    }
    @Test fun exactPackVariantAndPriceAreSerializedWithoutGuessing(){
        val a=opt();val line=a.reviewedLine()!!
        assertEquals(2.25,line.quantity,0.0);assertEquals(8.5,line.expectedUnitPrice,0.0)
        assertEquals("bundle",line.expectedItem.wireText("unit"))
        assertEquals("Blue-01",line.expectedItem.wireText("variantSku"))
        assertEquals(JsonPrimitive(12.0),line.expectedItem["bundleSize"])
        assertNull(a.copy(quantity=2.251).reviewedLine())
        assertNull(a.copy(purchaseBasisKnown=false).reviewedLine())
        assertNull(a.copy(currency="USD").reviewedLine())
        assertNull(a.copy(availableStock=1.0).reviewedLine())
        assertNull(a.copy(unitPrice=null).reviewedLine())
        assertNull(a.copy(issue="insufficient_stock").reviewedLine())
        assertNull(a.copy(variantId=null).reviewedLine())
    }
    @Test fun sharedQuickAttemptCannotDoubleClaimOneCartId(){
        val a=opt().reviewedLine()!!;val b=opt("p2","s2","v2").reviewedLine()!!
        val attempt=CompanionAttempt("original-quick-order-key","p",listOf(a,b),"quick-order")
        val good=PdpCartResult("p","v","added",2.25,cartItemId="cart-line-a")
        val sibling=PdpCartResult("p2","v2","added",2.25,cartItemId="cart-line-b")
        val response=PdpCartReply(true,true,PdpCartReceipt("r","c","2026-12-30T00:00:00Z"),listOf(good,sibling),"not_read_on_replay")
        assertEquals(listOf(good,sibling),response.checkedCompanionResults(attempt))
        assertNull(response.copy(results=listOf(good,sibling.copy(cartItemId="cart-line-a"))).checkedCompanionResults(attempt))
        val rejected=PdpCartResult("p2","v2","rejected",2.25,reason="Price changed")
        assertEquals(listOf(good,rejected),response.copy(results=listOf(good,rejected)).checkedCompanionResults(attempt))
    }
}
