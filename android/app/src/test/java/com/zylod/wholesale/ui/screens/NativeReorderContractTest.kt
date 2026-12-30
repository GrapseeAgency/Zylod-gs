package com.zylod.wholesale.ui.screens

import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class NativeReorderContractTest {
    private val terms=RepeatTerms(name="Rice",unit="kg",baseUnit="kg")
    private val item=RepeatItem("line",0.26)
    private val row=RepeatLine("line",historical=terms,current=terms,selectedQuantity=0.26,unitPrice=120.0)
    private val view=RepeatPreview("order","ORDER-2",true,"review",listOf(row),50,"BDT")

    @Test fun aChangedQuantityOrIdentityCantUsePreviousReview() {
        assertTrue(view.matchesSelection("order",listOf(item)))
        assertFalse(view.matchesSelection("other",listOf(item)))
        assertFalse(view.matchesSelection("order",listOf(item.copy(quantity=0.25))))
        assertFalse(view.matchesSelection("order",listOf(item.copy(orderItemId="different"))))
        assertFalse(view.matchesSelection("order",listOf(item,item)))
        assertFalse(view.copy(ready=false).matchesSelection("order",listOf(item)))
        assertFalse(view.copy(reviewKey=null).matchesSelection("order",listOf(item)))
        assertFalse(view.copy(lines=listOf(row.copy(issue="purchase_pack_changed"))).matchesSelection("order",listOf(item)))
        assertFalse(view.copy(lines=listOf(row.copy(current=null))).matchesSelection("order",listOf(item)))
        assertFalse(view.copy(lines=listOf(row.copy(unitPrice=null))).matchesSelection("order",listOf(item)))
    }

    @Test fun explicitDraftRejectsOffGridAndDoesNotAutomaticallySelectOtherRows() {
        val draft=mapOf("line" to RepeatDraft(true,"০.২৬"), "other" to RepeatDraft(false,"5"))
        assertEquals(listOf(item),RepeatUi(original=view,draft=draft).selected())
        for (bad in listOf("0.261","0","10000.01","text","")) {
            assertNull(RepeatUi(original=view,draft=mapOf("line" to RepeatDraft(true,bad))).selected())
        }
        assertNull(RepeatUi(original=view.copy(selectionLimit=0),draft=draft).selected())
    }

    @Test fun confirmationMustMatchWholeActualReceipt() {
        val op=RepeatRequest("add",listOf(item),view.reviewKey,"same-operation")
        val row=RepeatAddedLine("line","cart-line",0.26,1.27,120.0)
        val receipt=RepeatReceipt("order","cart",listOf(row))
        assertTrue(receipt.confirms("order",op))
        assertFalse(receipt.confirms("wrong-order",op))
        assertFalse(receipt.copy(items=listOf(row.copy(addedQuantity=0.25))).confirms("order",op))
        assertFalse(receipt.copy(items=emptyList()).confirms("order",op))
        assertFalse(receipt.copy(items=listOf(row,row)).confirms("order",op))
    }
}
