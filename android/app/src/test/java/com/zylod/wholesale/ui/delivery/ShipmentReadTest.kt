package com.zylod.wholesale.ui.delivery
import org.junit.Assert.*
import org.junit.Test

class ShipmentReadTest{
 private val start="2026-12-01T04:00:00.000Z"
 private val at="2026-12-01T04:10:00.000Z"
 private val obs="2026-12-01T04:14:00.000Z"
 private val p=LivePing(23.8,90.1,at,7.0)
 private val a=ShipmentReadLeg("s1","o1","shipped",tracking=emptyList())
 private val b=a.copy(id="s2")
 private val o=ShipmentReadOrder("o1","Z-Y","buyer","unpaid",listOf(a,b))
 private val lr=LiveLeg("s1","a1",start,"shipped","fresh",p)
 private val live=ShipmentLive(true,"fresh",obs,"Z-Y","s1",listOf(lr),LivePlace(23.9,90.4),LiveRoute(2000.0,300.0,"local"))
 @Test fun keepExplicitOrderAndSelectedShipment(){assertEquals(ShipmentRoute("o1","s1"),ShipmentRoute.parse("orderId=o1&shipmentId=s1"))
  listOf("orderId=o1&id=o2","orderId=o1&shipmentId=s1&subOrderId=s2","orderId=o1&x=1","orderId=bad%2Fid","").forEach{assertNull(ShipmentRoute.parse(it))}
  assertTrue(o.belongs("o1","buyer"));assertFalse(o.belongs("o1","other"));assertFalse(o.copy(subOrders=listOf(b.copy(orderId="o2"))).belongs("o1","buyer"))}
 @Test fun selectedLegAloneAndFreshnessExpiresWithoutNewRead(){
   assertEquals(PositionKind.FRESH,o.position(a,live,60_000).kind);val stale=o.position(a,live,60_001);assertEquals(PositionKind.STALE,stale.kind);assertNull(stale.route)
   assertNull(o.position(b,live,0).ping);assertNull(o.position(a,live.copy(positionSubOrderId="s2"),0).route)
   assertEquals(PositionKind.WAITING,o.position(b,live.copy(legs=listOf(lr,lr.copy(subOrderId="s2",assignmentId="a2",positionState="waiting_for_position",latestPing=null))),0).kind)
   assertEquals(PositionKind.UNAVAILABLE,o.position(a,live.copy(legs=listOf(lr,lr)),0).kind)
 }
 @Test fun noInventedLocationFromMalformedOrForeignRead(){
  listOf(live.copy(orderNumber="different"),live.copy(legs=listOf(lr.copy(latestPing=p.copy(lat=91.0)))),live.copy(legs=listOf(lr.copy(latestPing=p.copy(recordedAt="2027-01-01T01:00:00Z")))),
    live.copy(legs=listOf(lr.copy(assignedAt="2026-12-01T04:11:00Z")))).forEach{assertEquals(PositionKind.UNAVAILABLE,o.position(a,it,0).kind)}
  assertEquals(PositionKind.INACTIVE,o.copy(subOrders=listOf(a.copy(status="delivered"))).position(a.copy(status="delivered"),live,0).kind)
 }
 @Test fun historicalAcknowledgmentIsNotAnUntimedStatus(){
    assertFalse(a.copy(status="delivered",receiptConfirmed=true).historicalReceipt());assertTrue(a.copy(receiptConfirmed=true,receiptConfirmedAt=at).historicalReceipt())
    val events=listOf(ShipmentScan("b","packed",trackedAt=start),ShipmentScan("a","packed",trackedAt=at));assertEquals(listOf("a","b"),a.copy(tracking=events).scans().map{it.id})
    assertFalse(o.copy(subOrders=listOf(a.copy(tracking=listOf(ShipmentScan("a","gps_ping",trackedAt=at))))).belongs("o1","buyer"))
 }
 @org.junit.Test fun catalogueImageIsBoundToActualProductAndPublicHost(){
 val a=ShipmentArticle("line","p",1.0,product=ShipmentCatalogArticle("p","/images/products/cotton.png"))
 org.junit.Assert.assertEquals("https://fixture.invalid/images/products/cotton.png",a.catalogImage("https://fixture.invalid"))
 org.junit.Assert.assertNull(a.copy(product=a.product!!.copy(id="sibling")).catalogImage("https://fixture.invalid"))
 listOf("https://elsewhere.invalid/a","//other.invalid/x","https://x@fixture.invalid/a","/api/private/x","file:///tmp/a").forEach{raw->org.junit.Assert.assertNull(a.copy(product=ShipmentCatalogArticle("p",raw)).catalogImage("https://fixture.invalid"))}
 }
}
