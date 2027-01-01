package com.zylod.wholesale.ui.finance
import org.junit.Assert.*
import org.junit.Test

class SupplierEarningsEvidenceTest{
 private val unknown=SupplierMeasure(7.25,null,3,2)
 private val split=SupplierMeasure(22.25,22.25,2,0)
 private val none=SupplierMeasure(0.0,0.0,0,0)
 private val w=EarningsWindow("custom","2026-12-10","2026-12-10")
 private val v=SupplierEarnings("BDT",EarningsDates("custom",w.from,w.to,"Asia/Dhaka"),1,2,split,unknown,
    SupplierMeasure(2.05,null,2,1),null,"not_recorded",null,CurrentSellerFunds("current_not_period_end","incompatible","USD",65.01,55.01,null,unknown),false,
    DailyWindow("2026-12-10","2026-12-10","Asia/Dhaka"),listOf(DailyBooked("2026-12-10",22.25,22.25,2,0)))
 @Test fun customDhakaDatesRoundTripWithoutBroadeningScope(){
    assertEquals("2028-02-29",dhakaInput("২০২৮-০২-২৯"));assertNull(dhakaInput("২০২৬-০২-২৯"));assertFalse(w.copy(to="2026-12-09").valid())
    assertEquals(w,reportScope(w.reportQuery()));assertNull(reportScope("from=2026-12-10"));assertNull(reportScope("period=custom&from=2026-12-10&from=2026-12-09&to=2026-12-11"))
 }
 @Test fun noForeignWalletConversionNoInventedFeesOrProfit(){
    assertTrue(v.valid(w));assertFalse(v.copy(netProfit=0.0).valid(w));assertFalse(v.copy(platformCommission=0.0).valid(w))
    assertFalse(v.copy(current=v.current.copy(spendableBDT=0.0)).valid(w));assertFalse(v.copy(postedWalletReleases=unknown.copy(total=7.25)).valid(w))
    assertFalse(v.copy(bookedOrderCount=3).valid(w))
 }
 @Test fun chartDoesNotFillMissingDaysOrSubstituteUnknownWithZero(){
    val range=DailyWindow("2026-12-09","2026-12-11","Asia/Dhaka")
    val rows=listOf(DailyBooked("2026-12-09",0.0,0.0,0,0),DailyBooked("2026-12-10",7.25,null,3,2),DailyBooked("2026-12-11",22.25,22.25,2,0))
    assertTrue(dailyMatches(range,rows));assertFalse(dailyMatches(range,rows.filterIndexed{i,_->i!=1}));assertFalse(dailyMatches(range,rows.reversed()))
 }
 @Test fun archiveRequiresSameOwnPostedAmountAndReleasedEscrow(){
    val posted=SupplierMeasure(7.25,7.25,1,0)
    val row=SettlementRow("order","ORDER","2026-12-10",2,22.25,"paid",listOf("delivered"),null,"not_recorded",7.25,0.0,none,posted,posted,false,"released_to_wallet","actual-ledger-id")
    assertTrue(row.valid("order"));assertFalse(row.valid("different"));assertFalse(row.copy(netPayout=22.25).valid());assertFalse(row.copy(postedProceeds=unknown).valid())
    assertFalse(row.copy(netPayout=null,postedProceeds=unknown).valid());assertTrue(row.copy(netPayout=null,postedProceeds=unknown,walletEntryId=null,status="evidence_incomplete").valid())
 }
 @Test fun settlementSelectionsCannotBeRebrandedAsCommissionStatuses(){
    val post=SupplierMeasure(0.0,null,1,1);val r=SettlementRow("id","O","2026-12-10",1,2.5,"paid",listOf("delivered"),null,"not_recorded",null,0.0,none,none,post,false,"evidence_incomplete",null)
    val s=SettlementSelection("no_record",w);val period=SettlementDates("custom",w.from,w.to,"Asia/Dhaka","latest_owned_non_cancelled_shipment")
    val p=SettlementPage(0,0,"not_recorded",null,emptyList(),false,null,0.0,"no_record",period,false)
    assertTrue(p.valid(null,null,s));assertFalse(p.copy(commissionLifecycleAvailable=true).valid(null,null,s));assertFalse(p.copy(selectedEvidence="all").valid(null,null,s))
    assertFalse(s.copy(evidence="commission_paid").valid());assertFalse(s.accepts(r));assertFalse(s.copy(evidence="posted_bdt").accepts(r))
    assertFalse(p.copy(period=period.copy(dateField="paidAt")).valid(null,null,s));assertFalse(p.copy(period=period.copy(to="2026-12-11")).valid(null,null,s))
 }
 @Test fun localCsvIsARealSummaryWithUnknownTotalsBlank(){
    val csv=supplierReportCsv(v,w);assertTrue(csv.contains("7.25,,3,2"));assertTrue(csv.contains("22.25,22.25,2,0"));assertTrue(csv.contains("2026-12-10"))
    assertFalse(csv.contains("null"));assertFalse(csv.contains("USD,7.25"));assertThrows(IllegalArgumentException::class.java){supplierReportCsv(v,w.copy(to="2026-12-11"))}
 }
}
