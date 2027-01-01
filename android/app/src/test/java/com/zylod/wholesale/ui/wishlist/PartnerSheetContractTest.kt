package com.zylod.wholesale.ui.wishlist

import org.junit.Assert.*
import org.junit.Test
import kotlinx.serialization.json.*

class PartnerSheetContractTest{
 private val secret="s".repeat(43)
 @Test fun privateTokenIsFragmentOnlyAndCannotChangeSource(){
   val path="https://zylod.com/?page=shared-wishlist-detail#partner="+secret
   val p=PartnerInvitation.parse(path)!!;assertEquals("https://zylod.com",p.origin);assertFalse(p.toString().contains(secret));val k=OneTimePartnerLinks.put(p);assertFalse(k.contains(secret))
   assertSame(p,OneTimePartnerLinks.take(k));assertNull(OneTimePartnerLinks.take(k))
   listOf("https://other.example/?page=shared-wishlist-detail#partner="+secret,"https://zylod.com.evil/?page=shared-wishlist-detail#partner="+secret,"https://x@zylod.com/?page=shared-wishlist-detail#partner="+secret,path.replace("#partner=","&partner="),path+"&leak=x",path.replace("https:","http:")).forEach{assertNull(PartnerInvitation.parse(it))}
   assertNull(PartnerInvitation.parse("zylod://shared-wishlist-detail#partner="+secret));assertNotNull(PartnerInvitation.parse("zylod://shared-wishlist-detail#partner="+secret,true))
 }
 @Test fun previewsRequireAllReviewedEligibleRowsAndAnExplicitAudience(){
   val d=SheetDecision("o","issue","wishlist",members=listOf("a","b"),days=7)
   val rows=listOf("a","b").map{SheetPreviewRow(it,"sku-"+it,"One","12 pieces",1.5,null)}
   val p=SheetPreview("o","issue","a".repeat(64),false,"wishlist",days=7,showPrices=false,rows=rows,audience="anyone_with_link",privateNotesShared=false,readOnly=true)
   assertTrue(p.valid(d));assertFalse(p.copy(rows=rows.take(1)).valid(d));assertFalse(p.copy(privateNotesShared=true).valid(d));assertFalse(p.copy(linkIssued=true).valid(d));assertNull(d.copy(days=365).intent());assertNull(d.copy(members=listOf("a","a")).intent())
   assertFalse(p.copy(rows=rows.map{it.copy(minimumQuote=MinimumQuote("BDT",1.0,1.0,1.5,"12 pieces"))}).valid(d))
 }
 @Test fun publicImagesNeverSendTheInvitationOrChangeOrigin(){
   val host="https://zylod.com";assertEquals(host+"/images/products/cotton.jpg",partnerMediaUrl(host,"/images/products/cotton.jpg"))
   listOf("/images/products/../private","https://wrong.test/images/products/x","//wrong.test/images/products/x","/private/"+secret,"/images/products/a?token=x","/images/products/a#partner="+secret,"%2f..%2fx").forEach{assertNull(partnerMediaUrl(host,it))}
 }
 @Test fun onlyAnIsolatedGradleEmulatorMayReadItsOwnFixtureInvitation(){
   val host="http://10.0.2.2:3000";assertTrue(partnerFixtureEnabled(true,listOf(host)));assertFalse(partnerFixtureEnabled(false,listOf(host)));assertFalse(partnerFixtureEnabled(true,listOf(host,"https://zylod.com")))
   assertEquals(host,PartnerInvitation.parse("zylod://shared-wishlist-detail#partner="+secret,true)!!.origin)
   assertNotNull(partnerUrl(host,secret,true));assertNull(partnerUrl(host,secret,false));assertNull(partnerUrl("http://127.0.0.1:3000",secret,true));assertNull(partnerUrl("http://10.0.2.3:3000",secret,true))
 }
 @Test fun inactiveGrantCannotTransmitABearerOrBeRestoredAsActive(){
   assertFalse(SelectedPartnerLink("o","a","revoked","date",secret,true).valid("o","a"));assertTrue(SelectedPartnerLink("o","a","expired","date",null,true).valid("o","a"))
   assertNull(partnerUrl("https://random.dev",secret,false));assertNull(partnerUrl("http://127.0.0.1:3000",secret,false))
   assertFalse(PublicPartnerCatalog("anyone_with_link",true,"time",false,listOf(PublicPartnerItem("p","n",null,1.0,"pack",false,null,"current_at_minimum"))).valid())
 }
}
