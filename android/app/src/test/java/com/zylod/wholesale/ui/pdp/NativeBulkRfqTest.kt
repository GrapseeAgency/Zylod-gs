package com.zylod.wholesale.ui.pdp

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class NativeBulkRfqTest{
    private val j=Json{ignoreUnknownKeys=true;explicitNulls=false}
    private val wire=j.parseToJsonElement("""{"id":"p","name":"Disposable pack","sku":"P","supplierId":"s","unit":"pcs","bundleSize":12,"currency":"BDT","basePrice":75,"moq":2,"stockQuantity":2,"isActive":true,"isApproved":true,"variants":[{"id":"v","variantName":"Color","variantValue":"Blue","sku":"Blue-SKU","stockQuantity":2}]}""").jsonObject
    private val dto=j.decodeFromJsonElement(ProductDetailDto.serializer(),wire)
    @Test fun explicitQuoteNotAnOrderAllowsRequestedQuantityBeyondStock(){
        val a=reviewedBulkRfq(dto,wire,"v","৫.২৫","Need quoted supply","Dhaka","2027-01-10")!!
        assertEquals(5.25,a.quantity,0.0);assertEquals("bundle",a.unit)
        assertEquals("Blue-SKU",a.expectedItem.wireText("variantSku"))
        assertEquals(JsonPrimitive(12.0),a.expectedItem["bundleSize"])
        assertNull(reviewedBulkRfq(dto,wire,null,"5.25","Need quoted supply","",""))
        assertNull(reviewedBulkRfq(dto,wire,"unknown","5.25","Need quoted supply","",""))
        assertNull(reviewedBulkRfq(dto,wire,"v","5.251","Need quoted supply","",""))
        assertNull(reviewedBulkRfq(dto,wire,"v","10000.01","Need quoted supply","",""))
        assertNull(reviewedBulkRfq(dto,wire,"v","5.25"," ","",""))
        assertNull(reviewedBulkRfq(dto,wire,"v","5.25","Need quoted supply","","2027-02-30"))
    }
    @Test fun exactHistoricalRequestMatchesSnapshotNotCurrentListing(){
        val a=reviewedBulkRfq(dto,wire,"v","5.25","Need quoted supply","Dhaka","2027-01-10")!!
        val attempt=BulkRfqAttempt("immutable-rfq-key-1234",a)
        val snapshot=JsonObject(a.expectedItem-"selection").toString()
        val record=BulkRfqRecord("rfq",a.title,a.description,a.productId,a.variantId,snapshot,a.quantity,a.unit,a.deliveryCity,
            "2027-01-10T00:00:00.000Z","closed","2026-12-30T00:00:00.000Z")
        val proof=BulkRfqProof("rfq","open",record.createdAt)
        val reply=BulkRfqEnvelope(true,record,proof,true)
        assertEquals(record,reply.checked(attempt))
        assertNull(reply.copy(data=record.copy(quantity=5.24)).checked(attempt))
        assertNull(reply.copy(data=record.copy(requestedSkuSnapshot=snapshot.replace("Blue-SKU","Other-SKU"))).checked(attempt))
        assertNull(reply.copy(filingReceipt=null).checked(attempt))
        assertNull(reply.copy(data=record.copy(deadline="2027-01-11T00:00:00.000Z")).checked(attempt))
        val raw=j.encodeToJsonElement(BulkRfqRequest.serializer(),a).jsonObject
        val recover=j.encodeToJsonElement(BulkRfqRequest.serializer(),a.copy(recoverOnly=true)).jsonObject
        assertEquals(raw,JsonObject(recover-"recoverOnly"))
    }
}
