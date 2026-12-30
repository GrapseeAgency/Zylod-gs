package com.zylod.wholesale.ui.rfq

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.*
import org.junit.Test

class RfqPurchaseContractTest {
    private val sku=RfqOfferDto(productId="p",productName="Measured rice",productSku="R",supplierId="s",variantId="v",variantName="Grade",variantValue="A",variantSku="R-A",unit="kg",baseUnit="kg",bundleSize=null)
    private val line=sku.copy(quantity=.25,pricePerUnit=120.0,totalPrice=30.0)
    private val quote=RfqDetailQuoteDto(id="q",rfqId="r",supplierId="s",revision=2,offerMode="sku",offer=line,pricePerUnit=120.0,totalPrice=30.0,status="accepted")
    private val detail=RfqDetailDto(id="r",buyerId="b",title="Rice",productId="p",requestedSku=sku,quantity=.25,unit="kg",status="awarded",quotes=listOf(quote))
    @Test fun markedSingleRoundsHalfPoishaExactlyWhileOriginalSingleRemainsReviewable() {
        val measured=line.copy(quantity=1.25,pricePerUnit=10.02,totalPrice=12.53,lineTotalRule="integer_hundredths_v1")
        fun agreed(l:RfqOfferDto,total:Double=l.totalPrice!!,requested:Double=1.25)=
            detail.copy(quantity=requested,quotes=listOf(quote.copy(offer=l,pricePerUnit=l.pricePerUnit,totalPrice=total))).conversionTerms()
        assertEquals(12.53,agreed(measured)!!.totalAmount,0.0)
        assertNull(agreed(measured.copy(totalPrice=12.52)))
        val old=measured.copy(lineTotalRule=null,totalPrice=12.52)
        assertEquals(12.52,agreed(old)!!.totalAmount,0.0);assertNull(agreed(old.copy(totalPrice=12.53)))
        assertNull(agreed(measured.copy(pricePerUnit=10.021)))
        assertNull(agreed(measured.copy(quantity=1.251),requested=1.251))
        assertNull(agreed(measured,12.531));assertNull(agreed(measured,requested=1.251))
        assertNull(agreed(measured.copy(lineTotalRule="unknown_future_rule")))
        val original=Json.decodeFromString(RfqOfferDto.serializer(),"""{"productId":"p"}""")
        assertNull(original.lineTotalRule)
        val archived=Json.decodeFromString(RfqOfferDto.serializer(),"""{"productId":"p","lineTotalRule":"integer_hundredths_v1"}""")
        assertEquals("integer_hundredths_v1",archived.lineTotalRule)
    }
    @Test fun exactSingleAndRevision() {
        val terms=detail.toRfqDetail().conversionTerms!!
        assertEquals("b",terms.buyerId);assertEquals(2,terms.revision);assertEquals(listOf(line),terms.lines)
        assertEquals(30.0,terms.totalAmount,0.0);assertFalse(terms.basket)
        assertTrue(rfqOfferDescription(line).contains("0.25 kg"));assertEquals("৳30.125",rfqMoney(30.125))
        assertNotEquals(terms,detail.copy(quotes=listOf(quote.copy(revision=3))).toRfqDetail().conversionTerms)
        for (bad in listOf(quote.copy(revision=null),quote.copy(offer=line.copy(variantSku="other")),quote.copy(totalPrice=31.0),quote.copy(offer=null))) {
            assertNull(detail.copy(quotes=listOf(bad)).toRfqDetail().conversionTerms)
        }
        assertNull(detail.copy(quotes=listOf(quote,quote.copy(id="q2"))).toRfqDetail().conversionTerms)
        assertNull(detail.copy(convertedOrderId="order").toRfqDetail().conversionTerms)
    }
    @Test fun completeExactAndSourcingBasket() {
        val a=line.copy(requestItemId="a")
        val b=RfqOfferDto(productId="p2",productName="Soap",supplierId="s",unit="bundle",baseUnit="pcs",bundleSize=50.0,quantity=2.0,pricePerUnit=100.0,totalPrice=200.0,requestItemId="b")
        val items=listOf(RfqItemDto(id="a",quantity=.25,unit="kg",requestedSku=sku),RfqItemDto(id="b",quantity=2.0,unit="bundle",requestedSku=b))
        val q=quote.copy(offerMode="basket",offer=null,lines=listOf(b,a),pricePerUnit=null,totalPrice=230.0)
        val d=detail.copy(requestMode="basket",items=items,quotes=listOf(q))
        assertEquals(listOf(a,b),d.toRfqDetail().conversionTerms!!.lines)
        assertNull(d.copy(quotes=listOf(q.copy(lines=listOf(a,a)))).toRfqDetail().conversionTerms)
        assertNull(d.copy(quotes=listOf(q.copy(lines=listOf(a,b.copy(bundleSize=25.0))))).toRfqDetail().conversionTerms)
        val sourcing=d.copy(requestMode="sourcing-basket",items=listOf(items[0].copy(requestedSku=null,requestedBaseUnit="kg",requestedBundleSize=null),items[1].copy(requestedSku=null,requestedBaseUnit="pcs",requestedBundleSize=50.0)))
        assertNotNull(sourcing.toRfqDetail().conversionTerms)
        assertTrue(sourcing.toRfqDetail().quotes.single().modeLabel!!.contains("sourcing requirements"))
        assertNull(sourcing.copy(items=sourcing.items.map { it.copy(requestedBundleSize=2.0) }).toRfqDetail().conversionTerms)
    }
    @Test fun pendingAwardOnlyFromReviewedDetailAndInquiryHasNoConversion() {
        val pending=quote.copy(status="pending")
        val d=detail.copy(status="quoted",quotes=listOf(pending))
        assertTrue(d.toRfqDetail().quotes.single().canAccept);assertTrue(d.toRfqDetail().quotes.single().canReject)
        assertFalse(d.copy(quotes=listOf(pending.copy(revision=null))).toRfqDetail().quotes.single().canAccept)
        assertFalse(d.copy(quotes=listOf(pending.copy(offer=null))).toRfqDetail().quotes.single().canAccept)
        val inquiry=pending.copy(offerMode="inquiry",offer=null)
        assertTrue(d.copy(quotes=listOf(inquiry)).toRfqDetail().quotes.single().canAccept)
        val legacyAdvisory = pending.copy(offerMode=null,offer=null)
        assertTrue(d.copy(quotes=listOf(legacyAdvisory)).toRfqDetail().quotes.single().canAccept)
        assertNull(detail.copy(quotes=listOf(legacyAdvisory.copy(status="accepted"))).toRfqDetail().conversionTerms)
        val accepted=detail.copy(quotes=listOf(inquiry.copy(status="accepted"))).toRfqDetail()
        assertFalse(accepted.convertible);assertTrue(accepted.conversionUnavailableReason!!.contains("Inquiry-only"))
    }
    @Test fun legacyOnlyActualLinkedSimpleUnit() {
        val plain=line.copy(variantId=null,variantName=null,variantValue=null,variantSku=null)
        val q=quote.copy(offerMode=null,offer=null,legacyOffer=plain)
        val d=detail.copy(requestedSku=null,quotes=listOf(q))
        assertTrue(d.toRfqDetail().conversionTerms!!.legacy)
        assertNull(d.copy(productId=null).toRfqDetail().conversionTerms)
        assertNull(d.copy(quotes=listOf(q.copy(legacyOffer=line))).toRfqDetail().conversionTerms)
    }
    @Test fun strictWireRequestsAndActualBasketResponse() {
        val json=Json { explicitNulls=false;ignoreUnknownKeys=true;coerceInputValues=true }
        val award=json.parseToJsonElement(json.encodeToString(RfqAwardRequest.serializer(),RfqAwardRequest("accept",2))).jsonObject
        assertEquals(setOf("action","expectedRevision"),award.keys);assertEquals("2",award["expectedRevision"]!!.jsonPrimitive.content)
        val convert=json.parseToJsonElement(json.encodeToString(RfqConvertRequest.serializer(),RfqConvertRequest("address",true))).jsonObject
        assertEquals(setOf("shippingAddressId","shippingAgreedSeparately"),convert.keys)
        val response=json.decodeFromString(RfqConvertDataDto.serializer(),"""{"orderId":"o","orderNumber":"ORD","totalAmount":30,"lines":[{"requestItemId":"a","productId":"p","variantId":"v","quantity":0.25,"unit":"kg","baseUnit":"kg","bundleSize":null,"pricePerUnit":120,"totalPrice":30}]}""")
        assertEquals("o",response.orderId);assertEquals(.25,response.lines!!.single().quantity!!,0.0)
        assertNull(response.lines!!.single().bundleSize)
        val unknown=json.decodeFromString(RfqOfferDto.serializer(),"""{"productId":"p","productName":"actual","supplierId":"s","unit":"kg","baseUnit":"kg"}""")
        assertTrue(unknown.bundleSize!!.isNaN())
        assertNull(detail.copy(quotes=listOf(quote.copy(offer=line.copy(bundleSize=unknown.bundleSize)))).toRfqDetail().conversionTerms)
    }
}
