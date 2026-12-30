package com.zylod.wholesale.ui.shipping
import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class ShippingJourneyContractTest{
    private val a=AddressDto(id="shop",userId="buyer",label="Shop",addressLine1="৪ নম্বর সড়ক",city="Dhaka",district="Dhaka",isDefault=true)
    private val b=AddressDto(id="warehouse",userId="buyer",label="Warehouse",district="Gazipur")
    @Test fun noCartSubsetIsInferredAndAmbiguousLinksAreInvalid(){
        assertNull(ShippingRoute.parse("addressId=shop").ids)
        val r=ShippingRoute(listOf("c1","c2"),"shop");assertEquals(r,ShippingRoute.parse(r.query()))
        listOf("addressId=a&addressId=b","cartItemIds=x%2Cx","shippingReview=garbage","addressId=%2Fbad","cartItemIds=","recover=true").forEach{assertTrue(it,ShippingRoute.parse(it).invalid)}
    }
    @Test fun addressSnapshotInvalidatesOnMissingOrChangedNoDefaultFallback(){
        assertEquals("warehouse",resolveCheckoutAddress(listOf(a,b),null,"","warehouse",b).id)
        assertTrue(resolveCheckoutAddress(listOf(a),b,"warehouse","warehouse",b).changed)
        assertTrue(resolveCheckoutAddress(listOf(a,b.copy(district="Chattogram")),null,"","warehouse",b).changed)
        assertNull(checkedAddressBook("other",listOf(a,b)));assertNull(checkedAddressBook("buyer",listOf(a,a)))
        assertEquals(listOf(b),checkedAddressBook("buyer",listOf(b)))
    }
    @Test fun navigationContainsNoAddressTextAndCannotCrossOwnerOriginOrCart(){
        val r=ShippingReview("https://store.test","buyer",a,listOf("l1","l2"))
        val k=ShippingHandoffs.put(r);val full=ShippingRoute(r.ids,a.id,k)
        assertFalse(full.query().contains("Dhaka"));assertFalse(full.query().contains("buyer"))
        assertEquals(r,ShippingHandoffs.get(k,r.base,r.owner,full))
        assertNull(ShippingHandoffs.get(k,r.base,"other",full));assertNull(ShippingHandoffs.get(k,"https://other.test",r.owner,full))
        assertNull(ShippingHandoffs.get(k,r.base,r.owner,full.copy(ids=listOf("l1"))))
    }
    @Test fun sameMethodNameOrFeeIsNotAReviewedShipment(){
        val picked=acceptedShipmentRate("north",FreightRateRecord("rate","zone","method","Delivery",price=21.25))!!
        val old=ShippingReview("https://store.test","buyer",a,listOf("l1"),"basis",listOf(picked))
        val now=CheckoutQuoteOption("method","Delivery",price=21.25,rateId="rate")
        assertEquals("method",restoredShippingMethod(old,a,"basis","north",listOf(now)))
        listOf(now.copy(rateId="other"),now.copy(price=22.25),now.copy(methodId="other")).forEach{assertNull(restoredShippingMethod(old,a,"basis","north",listOf(it)))}
        assertNull(restoredShippingMethod(old,a,"basis","south",listOf(now)));assertNull(restoredShippingMethod(old,b,"basis","north",listOf(now)))
        assertNull(restoredShippingMethod(old,a,"changed cart","north",listOf(now)))
    }
}
