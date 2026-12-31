package com.zylod.wholesale.ui.delivery
import java.time.LocalDate
import org.junit.Assert.*
import org.junit.Test
import kotlinx.serialization.json.JsonPrimitive
class OrderDatePreferenceTest{
 val today=LocalDate.parse("2026-12-31")
 private val x=DateTerms("2027-01-01","morning","নোট")
 private val a=OriginalDateRequest("r","r","o","O-1","2026-12-31T18:00:00Z","2027-01-01","2027-01-01","recorded","morning","নোট","pending","not_confirmed","2026-12-31T12:12:00Z",1,"original_buyer_date_preference",false,false,null)
 @Test fun validCalendarAndPeriodOnly(){assertEquals(x,dateTerms("২০২৭-০১-০১","morning"," নোট ",today));assertNull(dateTerms("2026-12-31","morning","",today))
  assertNull(dateTerms("2027-02-29","morning","",today));assertNull(dateTerms("2027-01-01","evening","",today));assertNull(dateTerms("2027-01-01","morning","x".repeat(501),today))}
 @Test fun historicalReceiptNeverRebrandsPreferenceAsBooking(){assertTrue(a.matches("o",x));assertFalse(a.copy(source="current_request").matches("o",x))
  assertFalse(a.copy(appointmentBooked=true).matches("o",x));assertFalse(a.copy(carrierConfirmed=true).matches("o",x));assertFalse(a.copy(feeQuote=JsonPrimitive(0)).matches("o",x));assertFalse(a.matches("wrong",x));assertFalse(a.matches("o",x.copy(instructions="other")))}
 @Test fun missingHistoricalCalendarDoesNotBorrowTimestamp(){val current=CurrentDateRequest("r",a.requestedDate,null,null,"legacy_unknown","morning",null,"superseded",null,a.createdAt)
  assertNull(current.originalDay());assertNull(current.copy(requestedCalendarDate="2027-01-01",submittedCalendarInput="2027-01-02",calendarDateEvidence="recorded").originalDay())
  assertEquals("2027-01-01",current.copy(requestedCalendarDate="2027-01-01",submittedCalendarInput="2027-01-01",calendarDateEvidence="recorded").originalDay())}
}
