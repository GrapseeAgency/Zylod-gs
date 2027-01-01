package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.ui.finance.*
import org.junit.Assert.*
import org.junit.Test

class VerifiedConsoleTest{
 private val shop=ConsoleStore("store","নিজের দোকান","approved",null,null,0)
 private val day=DailyBooked("2026-12-12",20.75,20.75,2,0)
 private val measure=SupplierMeasure(0.0,0.0,0,0)
 private fun overview()=VerifiedConsole("one",shop,"overview","2026-12-12T08:00:00Z","Asia/Dhaka",true,"verified_supplier_profile_records",ConsoleDay(day.day,day,1,2,"non_cancelled_own_shipments_placed_on_dhaka_date"),ConsoleChart("booked_goods_and_freight_not_cash",DailyWindow(day.day,day.day,"Asia/Dhaka"),listOf(day)),ConsoleStock(50,40,13),3,2,7,ConsoleNoticesCount(5,4),ConsoleSettlement(measure,measure,false),ConsoleSnapshot("read_snapshot",false))
 @Test fun ordersShipmentsBookingsAndCashRemainDifferent(){
   val d=overview();assertTrue(d.valid("one"));assertFalse(d.valid("two"));assertFalse(d.copy(supplier=shop.copy(verificationStatus="pending")).valid("one"))
   assertFalse(d.copy(today=d.today.copy(bookedParentOrders=3)).valid("one"));assertFalse(d.copy(live=ConsoleSnapshot("push",true)).valid("one"))
   assertFalse(d.copy(settlement=d.settlement.copy(bankArrivalConfirmed=true)).valid("one"));assertFalse(d.copy(today=d.today.copy(bookedGoodsAndFreight=day.copy(total=0.0))).valid("one"))
   val partial=day.copy(knownAmount=2.15,total=null,unknownCount=1);assertTrue(d.copy(today=d.today.copy(bookedGoodsAndFreight=partial),chart=d.chart.copy(rows=listOf(partial))).valid("one"))
 }
 @Test fun wholeOwnerAndSelectedShipmentAreRequired(){
   val v=ConsoleRow("selected",title="Order update",body="Packed",type="shipment",createdAt="at",isRead=false,orderNumber="A",orderId="o",shipmentId="own-part")
   val list=ConsoleRegister("one",shop,"notices","at","Asia/Dhaka",true,"notifications_linked_to_owned_shipments",12,listOf(v),null)
   assertTrue(list.valid("one","notices","selected"));assertFalse(list.valid("other","notices","selected"));assertFalse(list.valid("one","notices","different"));assertFalse(list.copy(rows=listOf(v.copy(shipmentId=null))).valid("one","notices","selected"));assertFalse(list.copy(next="page").valid("one","notices","selected"))
 }
 @Test fun thresholdCarriesActualUnitAndFallbackSource(){
   val alert=ConsoleRow("p","Product",null,1.5,"pcs",12.0,"12 pcs",2.5,"listing","low",false)
   assertTrue(alert.valid("alerts"));assertFalse(alert.copy(stockQuantity=3.0).valid("alerts"));assertFalse(alert.copy(thresholdSource="assumed").valid("alerts"));assertFalse(alert.copy(unit=null).valid("alerts"))
 }
}
