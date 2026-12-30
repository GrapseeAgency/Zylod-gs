package com.zylod.wholesale.ui.cart

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class NativeCartReviewContractTest{
    private val j=Json{ignoreUnknownKeys=true;explicitNulls=false}
    private val rev="cart1:"+"a".repeat(64)
    private val raw="""{"cartId":"owned-cart","suppliers":[{"supplierId":"s1","supplierName":"Same Name","items":[{"id":"line-a","productId":"p","supplierId":"s1","quantity":1,"unitPrice":8.5,"totalPrice":8.5,"reviewedLineRevision":"$rev","product":{"id":"p","name":"Disposable fractional","unit":"kg","bundleSize":null,"moq":0.25,"maxOrderQty":5,"stockQuantity":5,"basePrice":8.5}}]},{"supplierId":"s2","supplierName":"Same Name","items":[{"id":"line-b","productId":"q","supplierId":"s2","quantity":2,"unitPrice":74.5,"totalPrice":149,"product":{"id":"q","name":"Disposable pack","unit":"pcs","bundleSize":12,"moq":2,"stockQuantity":10,"basePrice":74.5}}]}]}"""
    private val cart=j.decodeFromString(ServerCartDto.serializer(),raw)
    private val row=cart.reviewableCartRows()!!.first()
    @Test fun ownedIdsAndSupplierGroupsDoNotMergeSameDisplayName(){
        val rows=cart.reviewableCartRows()!!
        assertEquals(2,groupedCartSupplierIds(rows).size)
        assertEquals(listOf("s1","s2"),groupedCartSupplierIds(rows).map{it.key})
        assertEquals(rev,row.reviewedLineRevision)
        assertNull(cart.copy(suppliers=listOf(cart.suppliers.first().copy(supplierId="wrong"))).reviewableCartRows())
        assertNull(cart.copy(suppliers=listOf(cart.suppliers.first(),cart.suppliers.first())).reviewableCartRows())
        val unavailable=cart.suppliers.first().items.first().copy(unitPrice=null,totalPrice=null)
        val projected=cart.copy(suppliers=listOf(cart.suppliers.first().copy(items=listOf(unavailable)))).reviewableCartRows()!!.single()
        assertNotNull(projected.pricingIssue)
        assertEquals(0.0,projected.unitPrice,0.0)
    }
    @Test fun exactQuoteAndDurableOriginalReceiptCannotDrift(){
        val q=CartQuantityQuote(cartItemId=row.id,productId=row.productId,supplierId=row.supplierId,productName=row.productName,
            unit="kg",currency="BDT",previousQuantity=1.0,previousUnitPrice=8.5,quantity=2.25,unitPrice=8.5,priceSource="base",
            lineGoodsAmount=19.125,moq=.25,maxOrderQty=5.0,stockQuantity=5.0,reviewedLineRevision=rev)
        assertTrue(q.matchesCartReview(row,2.25))
        assertFalse(q.matchesCartReview(row.copy(reviewedLineRevision="cart1:"+"b".repeat(64)),2.25))
        assertFalse(q.matchesCartReview(row.copy(bundleSize=12.0),2.25))
        assertFalse(q.matchesCartReview(row.copy(quantity=1.25),2.25))
        assertFalse(row.sameReviewedCartRow(row.copy(reviewedLineRevision="cart1:"+"b".repeat(64))))
        val attempt=CartQuantityAttempt("immutable-key",q)
        val receipt=q.copy(appliedAt="2026-12-30T00:00:00Z")
        assertEquals(receipt,CartQuantityEnvelope(true,receipt,false).checkedReceipt(attempt))
        assertEquals(receipt,CartQuantityEnvelope(true,receipt,true).checkedReceipt(attempt))
        assertNull(CartQuantityEnvelope(true,receipt.copy(quantity=2.5),true).checkedReceipt(attempt))
        assertNull(CartQuantityEnvelope(true,receipt.copy(unitPrice=9.0),true).checkedReceipt(attempt))
        assertNull(CartQuantityEnvelope(true,q,true).checkedReceipt(attempt))
        val first=j.encodeToJsonElement(CartQuantityRequest.serializer(),attempt.request()).jsonObject
        val recovery=j.encodeToJsonElement(CartQuantityRequest.serializer(),attempt.request(true)).jsonObject
        assertEquals(JsonPrimitive("1"),first["expectedQuantity"])
        assertEquals(JsonPrimitive(true),recovery["recoverOnly"])
        assertEquals(first,JsonObject(recovery-"recoverOnly"))
    }
    @Test fun cartToSavedRequiresExactOriginalReviewAndVerifiedReceipt(){
        val p=CartSavePreview(row.id,"cart",row.productId,row.productName,row.supplierId,unit="kg",purchasingUnit="kg",
            cartQuantity=1.0,existingSavedItemId="saved",previousSavedQuantity=.25,resultingSavedQuantity=1.25,ready=true,reviewKey="f".repeat(64))
        assertTrue(p.matchesCartLine(row));assertTrue(p.canConfirm())
        assertFalse(p.copy(resultingSavedQuantity=1.24).canConfirm())
        assertFalse(p.copy(bundleSize=12.0).matchesCartLine(row))
        val receipt=CartSaveReceipt(row.id,"cart","saved",row.productId,movedQuantity=1.0,previousSavedQuantity=.25,
            resultingSavedQuantity=1.25,unit="kg",reviewKey="f".repeat(64))
        assertTrue(receipt.matchesReview(p))
        assertFalse(receipt.copy(savedItemId="other").matchesReview(p))
        assertFalse(receipt.copy(movedQuantity=.5).matchesReview(p))
    }
}
