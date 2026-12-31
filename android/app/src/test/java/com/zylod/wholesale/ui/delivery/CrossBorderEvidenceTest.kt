package com.zylod.wholesale.ui.delivery
import org.junit.Assert.*
import org.junit.Test
class CrossBorderEvidenceTest{
 private val domestic=ShipmentReadLeg("domestic","o","shipped",ShipmentReadSeller("দোকান"),trackingNumber="SUPPLIER-PARCEL-7",tracking=listOf(ShipmentScan("e","packed",note="customs cleared",trackedAt="2026-12-01T12:00:00.000Z")))
 private val other=ShipmentReadLeg("second","o","pending",tracking=emptyList())
 private val order=ShipmentReadOrder("o","TEST","buyer",null,listOf(domestic,other))
 @Test fun onlySelectedOwnerShipment(){assertNull(marketShipmentContext(order,"foreign",ShipmentRoute("o","domestic")));assertNull(marketShipmentContext(order,"buyer",ShipmentRoute("o")));assertNull(marketShipmentContext(order,"buyer",ShipmentRoute("o","missing")));assertEquals("SUPPLIER-PARCEL-7",marketShipmentContext(order,"buyer",ShipmentRoute("o","domestic"))?.domesticReference)}
 @Test fun domesticNoteIsNeverClearance(){val p=marketShipmentContext(order,"buyer",ShipmentRoute("o","domestic"))!!;assertEquals("packed",p.lastMarketplaceEvent?.status);assertNull(marketShipmentContext(order,"buyer",ShipmentRoute("o","second"))!!.lastMarketplaceEvent);val gps=domestic.copy(tracking=listOf(ShipmentScan("g","gps_ping",trackedAt="2026-12-01T12:00:00.000Z")));assertNull(marketShipmentContext(order.copy(subOrders=listOf(gps)),"buyer",ShipmentRoute("o")))}
}
