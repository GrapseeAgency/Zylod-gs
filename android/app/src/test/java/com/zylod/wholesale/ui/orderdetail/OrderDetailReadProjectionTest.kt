package com.zylod.wholesale.ui.orderdetail

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class OrderDetailReadProjectionTest {
    private val json=Json { ignoreUnknownKeys=true; coerceInputValues=true; explicitNulls=false }
    @Test fun explicitSeparateMissingAndRecordedZeroAreDistinct() {
        val shipments=json.decodeFromString(OrderDetailEnvelope.serializer(),"""{"success":true,"data":{"id":"order","subOrders":[
            {"id":"separate","shippingCost":null,"status":"pending"},
            {"id":"waived","shippingCost":0,"status":"pending"},
            {"id":"unknown","status":"pending"},
            {"id":"priced","shippingCost":22.25,"status":"pending"},
            {"id":"cancelled","shippingCost":99,"status":"cancelled"}
        ]}}""").data!!
        assertEquals(listOf(ShipmentFreightKind.SEPARATE,ShipmentFreightKind.QUOTED_ZERO,ShipmentFreightKind.UNKNOWN,
            ShipmentFreightKind.QUOTED_AMOUNT,ShipmentFreightKind.CANCELLED),shipments.subOrders.map { it.freightKind() })
        val all=shipments.freightSummary()
        assertEquals("৳22.25",all.amountLabel); assertEquals(1,all.separateCount);assertEquals(1,all.unknownCount)
        assertEquals(4,all.activeCount);assertEquals(2,all.recordedCount);assertFalse(all.zeroFullyRecorded)
        assertTrue(all.notes.any { it.contains("not included") });assertTrue(all.notes.any { it.contains("not recorded") })
        assertEquals("Separate, not included",shipments.copy(subOrders=listOf(shipments.subOrders[0])).freightSummary().amountLabel)
        val zero=shipments.copy(subOrders=listOf(shipments.subOrders[1])).freightSummary()
        assertEquals("৳0",zero.amountLabel);assertTrue(zero.zeroFullyRecorded)
        assertEquals("Not recorded",shipments.copy(subOrders=listOf(shipments.subOrders[2])).freightSummary().amountLabel)
        assertEquals("No active shipment",shipments.copy(subOrders=listOf(shipments.subOrders.last())).freightSummary().amountLabel)
    }
    @Test fun immutablePackNeverUsesCurrentCatalogUnitOrRoundsQuantity() {
        val item=OrderDetailItem("line","product",2.0,105.25,210.5,
            product=OrderDetailProductBrief("product","Actual current listing",unit="pcs"),
            purchaseBasis=OrderDetailPurchaseBasis("bundle","pcs",25.0))
        val read=item.readLine(null)
        assertEquals("Pack of 25 pcs per bundle",read.basis!!.description)
        assertEquals("2 bundles",read.quantityLabel);assertEquals("৳105.25 / bundle",read.priceBasisLabel)
        val missing=item.copy(purchaseBasis=null).readLine(null)
        assertNull(missing.basis);assertEquals("2",missing.quantityLabel);assertTrue(missing.priceBasisLabel.endsWith("original unit unknown"))
        val plain=item.copy(quantity=.251,unitPrice=112.125,purchaseBasis=OrderDetailPurchaseBasis("kg","kg",null)).readLine(null)
        assertEquals("0.251 kg",plain.quantityLabel);assertEquals("৳112.125 / kg",plain.priceBasisLabel)
        val absentPack=json.decodeFromString(OrderDetailPurchaseBasis.serializer(),"""{"unit":"kg","baseUnit":"kg"}""")
        assertNull(absentPack.recordedBasis())
        assertNull(OrderDetailPurchaseBasis("bundle","pcs",0.0).recordedBasis())
    }
    private val offer=RfqOfferDto(productId="p",productName="Original rice",productSku="RICE",supplierId="seller",
        variantId="v",variantName="Grade",variantValue="Standard",variantSku="STD",unit="kg",baseUnit="kg",bundleSize=null,
        quantity=.25,pricePerUnit=116.2,totalPrice=29.05)
    private val item=OrderDetailItem("line","p",.25,116.2,29.05,OrderDetailProductBrief("p","Current rice",unit="pcs"),
        OrderDetailVariantBrief("v","Grade","Current option"),OrderDetailPurchaseBasis("kg","kg",null))
    private val procurement=OrderDetailProcurement("verified_at_conversion",OrderDetailProcurementRequest("rfq","Exact request","sku"),
        OrderDetailProcurementQuote("q",2,"seller",29.05,5),"2026-12-27T00:00:00Z",listOf(OrderDetailProcurementLine("line",null,offer)))
    private val order=OrderDetailOrder("order",subOrders=listOf(OrderDetailSubOrder("shipment","seller",items=listOf(item),shippingCost=null)),procurement=procurement)
    @Test fun verifiedNegotiatedSourceShowsOriginalCatalogIdentityAndReviewedRevision() {
        val source=order.readProcurement()!!
        assertTrue(source.verified)
        assertEquals(2,source.source.quote!!.revision)
        val line=item.readLine(source.verifiedOffers["line"])
        assertEquals("Original rice",line.productLabel);assertEquals("Grade: Standard",line.optionLabel)
        assertEquals("SKU RICE · Variant SKU STD",line.skuLabel);assertEquals("0.25 kg",line.quantityLabel)
        assertEquals("৳116.2 / kg",line.priceBasisLabel)
        val requestOnly=order.copy(procurement=procurement.copy(evidence="request_link_only",quote=null,lines=emptyList())).readProcurement()!!
        assertFalse(requestOnly.verified)
        assertEquals("Catalog option: Grade: Current option",item.readLine(requestOnly.verifiedOffers["line"]).optionLabel)
        assertFalse(order.copy(procurement=procurement.copy(lines=listOf(OrderDetailProcurementLine("line",null,offer.copy(pricePerUnit=99.0))))).readProcurement()!!.verified)
        assertFalse(order.copy(procurement=procurement.copy(lines=listOf(OrderDetailProcurementLine("wrong-line",null,offer)))).readProcurement()!!.verified)
        assertFalse(order.copy(procurement=procurement.copy(quote=procurement.quote!!.copy(revision=null))).readProcurement()!!.verified)
        assertNull(order.copy(procurement=null).readProcurement())
    }
    @Test fun statementUsesRecordedDiscountCollectionsAndFreightObligation() {
        val input="""{"id":"order","documentType":"order_statement","subtotal":1000,"shipping":0,"discount":100,"total":900,"verifiedReceived":400,"verifiedRefunded":0,"netReceived":400,"netCharge":900,"balanceDue":500}"""
        val receipt=json.decodeFromString(OrderDetailReceipt.serializer(),input)
        val rows=receipt.statementRows(order).toMap()
        assertEquals("৳1000",rows["Goods subtotal"]);assertEquals("−৳100",rows["Recorded discount"])
        assertEquals("No recorded freight charge",rows["Marketplace freight"]);assertTrue(rows["Delivery"]!!.contains("separately"))
        assertEquals("৳900",rows["Recorded order charge"]);assertEquals("৳400",rows["Verified received"]);assertEquals("৳500",rows["Balance due"])
        val zero=order.copy(subOrders=order.subOrders.map { it.copy(shippingCost=0.0) })
        assertEquals("৳0",receipt.statementRows(zero).toMap()["Quoted marketplace freight"])
        assertFalse(receipt.statementRows(order.copy(id="other")).toMap().containsKey("Delivery"))
        assertFalse(receipt.copy(documentType="supplier_order_statement").statementRows(order).toMap().containsKey("Verified received"))
        assertEquals("—",receipt.copy(balanceDue=null).statementRows(order).toMap()["Balance due"])
        val adjusted=receipt.copy(discount=0.0,otherCharge=25.0,total=1025.0,verifiedReceived=700.0,verifiedRefunded=100.0,netReceived=600.0,netCharge=925.0,balanceDue=325.0).statementRows(order).toMap()
        assertEquals("৳25",adjusted["Other recorded charge"]);assertEquals("৳100",adjusted["Verified refunded"])
        assertEquals("৳600",adjusted["Net received"]);assertEquals("৳925",adjusted["Net order charge"]);assertEquals("৳325",adjusted["Balance due"])
    }
}
