package com.zylod.wholesale.ui.search

import org.junit.Assert.*
import org.junit.Test

class PrivateHistoryContractTest {
 @Test fun aPhraseDoesNotIdentifyAnOwnersExactSearch() {
    val r=RecordedQuery("typed","owner","cotton","text","2025-01-01T00:00:00Z",null,"not_independently_verified")
    assertTrue(r.valid("owner","text","typed"));assertFalse(r.valid("owner","voice",null));assertFalse(r.valid("other",null,null))
    assertFalse(r.copy(resultCountEvidence="verified").valid("owner",null,null))
    val m=HistoryMeta("owner","private_account_searches",50,43,"bound",false)
    assertTrue(m.valid("owner","search",20));assertFalse(m.copy(publicSearchPublished=true).valid("owner","search",20));assertFalse(m.valid("owner","viewed",20))
 }
 @Test fun editedSearchPreservesOnlySupportedExactBounds() {
    assertEquals("search=blue%20%26%20red&category=fabric&moq=1.5&minPrice=7.25",replayParameters("""{"category":"fabric","moq":"1.5","minPrice":"7.25"}""","blue & red"))
    listOf("""{"warehouse":"a"}""","""{"minPrice":"5","maxPrice":"3"}""","""{"moq":"0"}""","""{"minPrice":12}""","""{"sortBy":"invented"}""").forEach{assertNull(replayParameters(it,"cotton"))}
 }
 @Test fun frozenSelectionDoesNotCarryPhraseAndCannotConsumeAnotherReceipt(){
    val rv=ClearReview("buyer","search","one","exact",1,true,"a".repeat(64),false,"private_account_only")
    val f=FrozenClear.from(rv)!!;val r=HistoryClearOriginal("buyer","search","one","exact",rv.reviewKey,1,"2025-01-01","private_history_removal",false,false)
    assertTrue(f.matches(r));assertFalse(f.matches(r.copy(kind="viewed")));assertFalse(f.matches(r.copy(itemId="other")));assertFalse(f.matches(r.copy(removedCount=2)));assertFalse(f.matches(r.copy(publicRecordChanged=true)))
    assertNull(FrozenClear.from(rv.copy(recordCount=2)));assertNull(FrozenClear.from(rv.copy(publicRecordChanged=true)))
 }
 @Test fun onlyReachableCurrentPurchasingTermsReceiveABdtPrice(){
    val p=ViewedProduct("sku","Cotton","BDT","pcs",12.0,1.5,true,5.0,null,true,ViewedSupplier("s","Store"),ViewTerms(true,74.55,87.0))
    assertTrue(p.valid());assertFalse(p.copy(currency="USD").valid());assertFalse(p.copy(stockQuantity=1.0).valid())
    assertTrue(p.copy(currency="USD",purchaseTerms=ViewTerms(false,null,null)).valid()); assertFalse(ViewTerms(false,74.55,null).valid())
 }
 @Test fun dhakaWeekStartsSundayAndMidnightIsExclusive(){
    val w=ViewCalendar("this_week","Asia/Dhaka","sunday","2026-06-15","2026-06-13T18:00:00.000Z","2026-06-15T18:00:00.000Z")
    assertTrue(w.valid("this_week","2026-06-15"));assertFalse(w.valid("today",null));assertFalse(w.copy(anchorDay="2026-02-31").valid("this_week",null));assertFalse(w.copy(toExclusive="2026-06-15T17:59:59.999Z").valid("this_week",null))
 }
}
