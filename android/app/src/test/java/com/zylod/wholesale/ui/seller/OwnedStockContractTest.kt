package com.zylod.wholesale.ui.seller

import org.junit.Assert.*
import org.junit.Test

class OwnedStockContractTest {
    private val sku=StockSku("cotton","blue","Cotton","C","Colour","Blue","C-B","piece",12.0,true,true,2.5,3.75,8,"marketplace_catalog",3.0,"seller_setting","low",null,"not_recorded",null,false)
    private val loc=WarehouseAmount("wh","Dhaka",true,2.0,2.0)
    private val allocation=StockAllocation("current",listOf(loc),0.5,null,false)
    private val d=StockDetail("owner","shop",sku,allocation)

    @Test fun currentAndHistoricalLocationQuantitiesDoNotMix() {
        assertTrue(d.valid("owner","shop",StockTarget("cotton","blue")))
        assertFalse(d.valid("owner","shop",StockTarget("cotton",null)))
        assertFalse(d.valid("other","shop",sku.id()))
        assertFalse(sku.copy(reservedQuantity=0.0).valid())
        assertFalse(allocation.copy(currentUnallocatedQuantity=0.0).valid(sku))
        assertFalse(allocation.copy(status="needs_reconciliation").valid(sku))
        assertTrue(allocation.copy(status="needs_reconciliation",locations=listOf(loc.copy(currentQuantity=null)),currentUnallocatedQuantity=null).valid(sku))
    }

    @Test fun restockRemainsBoundToReviewedOptionAndReason() {
        val i=RestockIntent("cotton","blue","১.২৫০০","গণনা মিলেছে")
        val v=RestockReview("owner","shop",sku,1.25,i.reason,2.5,3.75,3.75,5.0,false,false,"a".repeat(64))
        assertTrue(v.valid(d,i))
        assertFalse(i.copy(quantity="১.২৫১").valid())
        assertFalse(v.copy(row=sku.copy(variantId="red")).valid(d,i))
        val p=RestockKey.from(v)
        val receipt=RestockOriginal("owner","shop","cotton","blue","Cotton","C","Colour","Blue","C-B","piece",12.0,"reviewed_seller_restock",i.reason,1.25,2.5,3.75,3.75,5.0,8,9,false,false,"2026-12-01T12:00:00Z")
        assertTrue(p.matches(receipt))
        assertFalse(p.matches(receipt.copy(reason="ভিন্ন হিসাব")))
        assertFalse(p.matches(receipt.copy(variantId="red")))
        assertFalse(p.matches(receipt.copy(warehouseCountFiled=true)))
    }
}
