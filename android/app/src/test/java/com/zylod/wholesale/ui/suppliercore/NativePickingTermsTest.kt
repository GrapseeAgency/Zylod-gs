package com.zylod.wholesale.ui.suppliercore

import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class NativePickingTermsTest {
    @Test fun recordedOptionsOfOneListingRemainDistinctAfterCatalogRename() {
        val basis=OrderDetailPurchaseBasis("kg","kg",null)
        fun line(label:String,sku:String)=pickingFacts(SellerPickingIdentity("order_time","Original rice",label,"recorded_option","PARENT",sku,sku),"New catalog name",basis,0.26,31.2)
        val first=line("Grade: Natural","NAT");val second=line("Grade: Standard","STD")
        assertTrue(first.containsAll(listOf("Original rice","Recorded option: Grade: Natural","Recorded SKU: NAT","Ordered: 0.26 kg","Line goods: ৳31.2")))
        assertTrue(second.contains("Recorded SKU: STD"))
        assertTrue(first.contains("Listing SKU: PARENT"))
        assertFalse(first.any{it.contains("New catalog") || it=="Recorded SKU: PARENT"})
        assertTrue(pickingFacts(null,"Current only",null,0.25,null).containsAll(listOf("Original option not recorded","Original SKU not recorded","Ordered: 0.25 · original unit unknown")))
    }

    @Test fun unrelatedUnitsAndDifferentPackSizesAreNeverSummed() {
        val s=SellerQuantitySummary(4,1,listOf(SellerQuantityGroup("kg","kg",null,"0.26",1),
            SellerQuantityGroup("bundle","pcs",25.0,"2",1),SellerQuantityGroup("bundle","pcs",50.0,"1",1)))
        assertEquals(listOf("0.26 kg","2 bundles (25 pcs each)","1 bundle (50 pcs each)","1 line(s) without comparable original units"),s.displayGroups())
    }

    @Test fun specificShipmentNeverFallsThroughToAnother() {
        val one=SellerPickShipment("s1");val two=SellerPickShipment("s2")
        val order=SellerPickOrder("o1",subOrders=listOf(one,two))
        assertEquals(listOf(two),order.shipmentsFor("o1","s2"))
        assertNull(order.shipmentsFor("o2","s2"));assertNull(order.shipmentsFor("o1","missing"))
    }
}
