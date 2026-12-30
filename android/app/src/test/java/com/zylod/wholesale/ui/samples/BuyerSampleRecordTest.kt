package com.zylod.wholesale.ui.samples

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class BuyerSampleRecordTest {
    private val json=Json {ignoreUnknownKeys=true;explicitNulls=false}
    @Test fun exactSelectedSampleIsNotACharge() {
        val row=json.decodeFromString(BuyerSampleRecord.serializer(),"""{"id":"s","status":"shipped","quantity":1.25,"samplePrice":0,"declaredValueStatus":"declared","valueDeclarationEvidence":"explicit","itemEvidence":"request_snapshot","requestedItem":{"productName":"Original","selection":"variant","variantId":"v","variantName":"Finish","variantValue":"Natural","variantSku":"OPTION-3","unit":"bundle","baseUnit":"piece","bundleSize":6},"product":{"name":"Renamed"},"shippingAddress":{"addressLine1":"Old road","city":"Dhaka","country":"Bangladesh","companyName":"Test buyer","contactName":"Chosen recipient"},"addressEvidence":"request_snapshot"}""")
        assertEquals("Original",row.titleLabel());assertEquals("deliver",row.allowedAction())
        val facts=row.sampleFacts();for(fact in listOf("Requested: 1.25 bundles","Pack of 6 piece per bundle","Option SKU: OPTION-3","Requested option: Finish: Natural","Supplier-declared sample value: ৳0 (not a payment)","Address at request: Old road, Dhaka, Bangladesh","Company at request: Test buyer","Recipient at request: Chosen recipient")) assertTrue(fact,fact in facts)
    }
    @Test fun omittedOrHistoricalZeroDoesNotPromiseFreeOrInferSelection() {
        val row=BuyerSampleRecord("s",quantity=1.01,status="requested",samplePrice=0.0,declaredValueStatus="not_declared",valueDeclarationEvidence="omitted",requestedItem=BuyerSampleTerms(selection="listing_with_options",unit="kg",baseUnit="kg",bundleSize=null),itemEvidence="request_snapshot")
        assertEquals("cancel",row.allowedAction());assertTrue("Requested: 1.01 kg" in row.sampleFacts())
        assertTrue("Listing-level request · no option selected" in row.sampleFacts());assertTrue("No explicit supplier value recorded" in row.sampleFacts())
        val legacy=row.copy(status="delivered",valueDeclarationEvidence="legacy_unknown",itemEvidence="legacy_unknown",shippingAddress=BuyerSampleAddress(addressLine1="New road"),addressEvidence="live_unverified")
        assertNull(legacy.allowedAction());assertTrue(legacy.sampleFacts().any {it.contains("not verified as original")});assertTrue("Original option not recorded" in legacy.sampleFacts())
        assertFalse(legacy.sampleFacts().any {it.contains("free",true) || it.contains("kg")})
    }
    @Test fun buyerCanOnlyCancelRequestedOrConfirmShipped() {
        for(s in listOf("cancelled","delivered","other",null)) assertNull(BuyerSampleRecord("s",status=s).allowedAction())
        val env=json.decodeFromString(BuyerSamplesEnvelope.serializer(),"""{"success":true,"data":{"samples":[]},"pagination":{"page":2,"limit":30,"total":71,"totalPages":3,"hasMore":true,"nextCursor":"actual"}}""")
        assertEquals("actual",env.pagination?.nextCursor);assertEquals(71,env.pagination?.total)
    }
}
