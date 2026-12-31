package com.zylod.wholesale.ui.delivery
import org.junit.Assert.*
import org.junit.Test
class ShipmentPickupTest{
 private val p=CollectionPoint("pt",2,"পয়েন্ট","ঢাকা","ঢাকা","ঠিকানা",null,null,null,PickupSeller("seller","প্রকাশক"),"supplier_published_collection_point",false,false,false)
 private val o=PickupOffer("offer",3,"pt",2,p,"supplier_offered_for_this_shipment",false,false,false,false,false,false)
 private val r=ShipmentRoute("order","sub")
 private val f=PickupFiling("f","order","sub","offer",3,"pt",2,p,null,"2026-12-01T01:00:00Z","buyer_pickup_preference",false,false,false,false,false,false)
 @Test fun privateAddressNeverSubstitutedForPoint(){assertTrue(p.valid());assertFalse(p.copy(source="public_warehouse").valid());assertFalse(p.copy(stockDisclosed=true).valid());assertFalse(p.copy(coordinates=PickupCoordinates(91.0,10.0)).valid());assertFalse(p.copy(capacity=PickupCapacity(3,"supplier_declaration",true)).valid())}
 @Test fun preferenceBelongsToExactShipmentAndOffer(){assertTrue(o.valid());assertTrue(f.matches(r,o.terms("sub",null)));assertFalse(f.matches(r,o.terms("other",null)));assertFalse(f.matches(r,o.copy(offerRevision=4).terms("sub",null)));assertFalse(f.matches(r,o.terms("sub","another")));assertFalse(f.copy(readyForCollection=true).valid(r));assertFalse(o.copy(pointRevision=1).valid())}
 @Test fun unknownIsNotZeroOrSchedule(){assertTrue(p.copy(capacity=PickupCapacity(0,"supplier_declaration",false)).valid());assertNull(p.capacity);assertTrue(p.copy(openingHours=PickupHours("Asia/Dhaka",listOf(PickupShift(7,"20:00","24:00")),"supplier_declaration")).valid());assertFalse(p.copy(openingHours=PickupHours("UTC",emptyList(),"supplier_declaration")).valid());assertFalse(PickupDirectory(false,listOf(p),null,"explicit_supplier_publication",false).valid(null))}
}
