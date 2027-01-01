package com.zylod.wholesale.ui.seller

import org.junit.Assert.*
import org.junit.Test

class SellerListingsContractTest {
 private val r=ManagedRow("sku","Cotton",null,"fabric","pcs",12.0,74.55,"BDT",1.25,7.5,true,false,false,"unrecorded",null,null,null,"created","updated")
 private val owner=AuthorStore("shop","Seller","approved")
 @Test fun unrecordedDoesNotMeanRejectedOrHidden(){
   val w=ManagedRows("me",owner,"unrecorded","",1,listOf(r),null,false)
   assertTrue(w.ok("me","unrecorded",""));assertFalse(w.copy(state="rejected").ok("me","rejected",""));assertFalse(w.copy(state="hidden").ok("me","hidden",""))
   assertFalse(r.copy(currency="USD").hasBDTBasis());assertFalse(r.copy(bundleSize=0.5).hasBDTBasis())
 }
 @Test fun togglingVisibilityMustMatchOwnerExpectedFlagAndReceipt(){
   val p=VisibleReview("me",owner,r.id,r,false,false,1,false,false,false,false,"a".repeat(64))
   assertTrue(p.ok("me",owner,r,VisibleIntent("sku",false)))
   assertFalse(p.copy(hardDelete=true).ok("me",owner,r,VisibleIntent("sku",false)))
   val k=VisibleKey.from(p);val original=VisibleOriginal("me","sku","shop","Cotton",true,false,false,"unrecorded",1,"recorded",false,false,false)
   assertTrue(k.matches(original));assertFalse(k.matches(original.copy(catalogFlagsAllowedPublic=true)));assertFalse(k.matches(original.copy(historicalOrderLines=0)))
 }
}
