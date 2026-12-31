package com.zylod.wholesale.ui.delivery
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test
class ShipmentArrangementsTest{
 private val r=ShipmentRoute("o","s");private val at="2027-01-01T00:00:00Z";private val to="2027-01-01T01:00:00Z"
 private val off=SlotRecord("offer","f","o","s","a",at,to,"assigned_driver_offer",null,false,at,1,1,true)
 private val page=SlotIndex("o","s","buyer","shipped","a",null,null,WindowCaps(false,true,"eligible"),listOf(off),null)
 @Test fun explicitDhakaCalendarNeverUsesDeviceZone(){assertEquals(at,dhakaInstant("২০২৭-০১-০১ ০৬:০০"));assertNull(dhakaInstant("2027-02-30 06:00"));assertNull(dhakaInstant("2027-01-01 24:00"))
   val pg=AttemptsIndex("o","s","shipped","driver","a",AttemptCaps(true,"eligible"),attemptReasons.toList(),emptyList(),null)
   assertNull(pg.command(r,"unreported","2027-01-01 06:00",Long.MAX_VALUE));assertNull(pg.command(r,"address_not_located","2027-01-01 06:00",0))
   assertEquals(at,pg.command(r,"address_not_located","2027-01-01 06:00",Long.MAX_VALUE)!!.attemptedAt)}
 @Test fun realOfferAndExpectedVersionOnly(){assertTrue(page.checked(r,"buyer"));assertTrue(page.book(r,off,0)!!["previousBookingId"]==JsonNull)
   assertNull(page.book(r,off.copy(revision=2),0));assertNull(page.book(r,off,whenMs(at)!!))
   assertFalse(page.copy(offers=listOf(off.copy(feeQuote=JsonPrimitive(50)))).checked(r,"buyer"));assertFalse(page.checked(r,"driver"))
   val expired=page.copy(offers=listOf(off.copy(available=false)));assertNull(expired.book(r,expired.offers.single(),0))}
 @Test fun noIndependentAckFeeOrRedeliveryFromReports(){val row=MissedAttempt("id","o","s","a","address_not_located",at,to,"assigned_driver_report",false,false,false,false)
   assertTrue(row.checked(r));assertFalse(row.copy(buyerAcknowledged=true).checked(r));assertFalse(row.copy(attemptedAt=to,filedAt=at).checked(r));assertFalse(row.copy(feeAssessed=true).checked(r))
   val b=off.copy(kind="booking",source="buyer_accepted_driver_window",confirmation="recorded_with_assigned_driver",externalCarrierConfirmed=false,deliveryGuaranteed=false,offerId=off.id,offerRevision=1,filedAt=at)
   assertTrue(b.originalOf(r,page.book(r,off,0)!!));assertFalse(b.copy(offerRevision=2).originalOf(r,page.book(r,off,0)!!));assertFalse(b.copy(deliveryGuaranteed=true).checked(r))}
}
