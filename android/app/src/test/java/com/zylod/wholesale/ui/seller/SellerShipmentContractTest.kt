package com.zylod.wholesale.ui.seller

import org.junit.Assert.*
import org.junit.Test

class SellerShipmentContractTest {
    private val ref=ShipmentRef("order","own-shipment")
    private val identity=ShipmentPick("order_time","Cotton","Indigo","recorded_option","ORIGINAL","INDIGO","INDIGO")
    private val basis=ShipmentBasis("bundle","pcs",12.0)
    private val line=ShipmentLine("line","cotton","blue",1.5,74.55,111.83,identity,basis)
    private val quantities=ShipmentCounts(1,0,listOf(ShipmentGroup("bundle","pcs",12.0,"1.5",1)))
    private val row=ShopShipment(ref.orderId,ref.shipmentId,"shop","ORDER-1","pending","2026-12-01","2026-12-01",111.83,0.0,null,null,"unpaid","unpaid_cod_recorded","parent_flag_not_seller_settlement",null,"confirmed",null,quantities,false,false,false,false,lines=listOf(line))
    @Test fun doNotPickChangedSkuOrMixParentAndSellerEvidence(){
        assertTrue(row.valid("shop",true))
        assertNull(row.recordedFreight)
        assertFalse(row.valid("neighbor",true))
        assertFalse(row.copy(independentCarrierScan=true).valid("shop",true))
        assertFalse(row.copy(lines=listOf(line.copy(purchaseBasis=null))).valid("shop",true))
        assertFalse(row.copy(lines=listOf(line.copy(pickingIdentity=identity.copy(variantLabel=null,optionEvidence="unknown")))).valid("shop",true))
        assertTrue(row.copy(nextMilestone=null,nextMilestoneUnavailable="original_picking_unconfirmed",lines=listOf(line.copy(pickingIdentity=null))).valid("shop",true))
    }
    @Test fun selectingAnOriginalCannotEstablishRefundOrIndependentHandoff(){
        val d=ExactShipment("owner","shop",row);val b=MilestoneIntent("order","own-shipment","confirmed","Receipt note")
        val v=MilestoneReview("seller_milestone_review","owner","shop",row,b,"pending","confirmed",null,false,false,false,false,"a".repeat(64))
        assertTrue(v.valid(d,b));assertFalse(v.valid(d,b.copy(trackingNumber="waybill")))
        val k=ShipmentOriginalKey.milestone(v);val receipt=MilestoneOriginal("owner","shop","order","own-shipment","ORDER-1","pending","confirmed","seller_milestone_original","participating_seller","Receipt note",null,"2026-12-01","event",listOf(line),false,false,false,false)
        assertTrue(receipt.matches(k));assertFalse(receipt.copy(note="Not the reviewed note").matches(k));assertFalse(receipt.copy(originalPickingLines=listOf(line.copy(quantity=1.25))).matches(k));assertFalse(receipt.copy(supplierProfileId="other").matches(k))
    }
    @Test fun rollbackUsesTheExactOriginalOptionAndQuantities(){
        val x=RestoreLine(line.id,line.productId,line.variantId,identity,basis,1.5,3.75,5.25,2.5,4.0,1.5,0.0,2)
        assertTrue(x.matches(line));assertFalse(x.copy(optionAfter=4.5).matches(line));assertFalse(x.copy(variantId="red").matches(line));assertFalse(x.copy(purchaseBasis=basis.copy(bundleSize=24.0)).matches(line))
    }
}
