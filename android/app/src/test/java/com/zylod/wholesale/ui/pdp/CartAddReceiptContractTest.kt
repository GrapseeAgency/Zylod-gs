package com.zylod.wholesale.ui.pdp

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class CartAddReceiptContractTest{
    private val j=Json{ignoreUnknownKeys=true}
    @Test fun immutableReceiptRemainsDistinctFromCurrentObservedLine(){
        val raw=j.parseToJsonElement("""{"id":"p","name":"Disposable product","sku":null,"supplierId":"s","unit":"pcs","bundleSize":12,"currency":"BDT","basePrice":75,"moq":2,"stockQuantity":10,"isActive":true,"isApproved":true,"variants":[]}""").jsonObject
        val line=reviewedPdpLine(j.decodeFromJsonElement(ProductDetailDto.serializer(),raw),raw,"2",null)!!
        val receipt=PdpCartReceipt("r","c","2026-12-30T00:00:00Z")
        val result=PdpCartResult("p",null,"added",2.0,cartQuoteAtAdd=PdpCartQuote("BDT",75.0,150.0,line.expectedItem))
        val record=RecordedCartAction(receipt,line,result,true,observedCartItemId="observed")
        assertTrue(record.checked())
        assertNull(record.result.cartItemId)
        assertEquals("observed",record.observedCartItemId)
        assertTrue(record.copy(result=result.copy(cartItemId="returned")).checked())
        assertFalse(record.copy(result=result.copy(cartItemId="")).checked())
        assertFalse(record.copy(result=result.copy(productId="other")).checked())
        assertFalse(record.copy(result=result.copy(quantity=3.0)).checked())
        val rejection=PdpCartResult("p",null,"rejected",2.0,reason="Terms changed")
        assertTrue(record.copy(result=rejection,observedCartItemId=null).checked())
    }
}
