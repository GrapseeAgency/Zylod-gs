package com.zylod.wholesale.ui.samples
import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class SampleFilingTermsTest {
    val json=Json{ignoreUnknownKeys=true;explicitNulls=false}
    val listing=json.parseToJsonElement("""{"id":"p","name":"Original","sku":"P-4","supplierId":"s","unit":"bag","bundleSize":6,"variants":[{"id":"v","variantName":"Grade","variantValue":"Natural","sku":"V-4"}]}""").jsonObject
    @Test fun exactSampleRangeAndStringGrid() {
        assertEquals(1.25,sampleFilingQuantity("১.২৫")!!,0.0)
        for(s in listOf("1.251","0.99","100.01","Infinity","","1e2")) assertNull(s,sampleFilingQuantity(s))
        assertEquals(100.0,sampleFilingQuantity("100")!!,0.0)
    }
    @Test fun checkedVariantPackAndListingOnlyAreDifferent() {
        val item=listing.reviewedSampleItem("v")!!;val none=listing.reviewedSampleItem(null)!!
        assertEquals("V-4",item.wireText("variantSku"));assertEquals("bundle",item.wireText("unit"));assertEquals("bag",item.wireText("baseUnit"))
        assertEquals("listing_with_options",none.wireText("selection"));assertEquals(JsonNull,none["variantId"])
        assertFalse(item.sameSampleTerms(none));assertNull(listing.reviewedSampleItem("no-such-option"))
        assertNull(JsonObject(listing-"bundleSize").reviewedSampleItem("v"))
        assertNull(JsonObject(listing-"sku").reviewedSampleItem(null))
    }
    @Test fun anExplicitNullCartonIsAnActualBaseUnitNotMissingEvidence() {
        val single=JsonObject(listing+("bundleSize" to JsonNull)+("sku" to JsonNull))
        val item=single.reviewedSampleItem("v")!!
        assertEquals("bag",item.wireText("unit"));assertEquals(JsonNull,item["bundleSize"]);assertEquals(JsonNull,item["productSku"])
    }
    @Test fun onlyOriginalImmutableReceiptConfirmsEvenAfterTheRequestShips() {
        val item=listing.reviewedSampleItem("v")!!;val p=SampleFilingPayload("p",1.25,"v","address",item)
        val result=SampleFilingReply(true,SampleFilingResult("sample","shipped",JsonObject(item+("bundleSize" to JsonPrimitive(6)))),SampleInitialReceipt("sample","requested","2026-12-30T00:01:00Z"),true)
        assertEquals("sample",result.checkedSampleId(p))
        assertNull(result.copy(filingReceipt=null).checkedSampleId(p));assertNull(result.copy(data=result.data!!.copy(sampleId="other")).checkedSampleId(p))
        assertNull(result.checkedSampleId(p.copy(expectedItem=JsonObject(item+("variantSku" to JsonPrimitive("substitute"))))))
        val attempt=NativeSampleAttempt("stable-to-recover-37",p,"Chosen address")
        assertEquals(attempt,json.decodeFromString(NativeSampleAttempt.serializer(),json.encodeToString(NativeSampleAttempt.serializer(),attempt)))
    }
}
