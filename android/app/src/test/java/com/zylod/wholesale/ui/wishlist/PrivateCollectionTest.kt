package com.zylod.wholesale.ui.wishlist

import org.junit.Assert.*
import org.junit.Test
import kotlinx.serialization.json.*

class PrivateCollectionTest{
 private val folder=PrivateFolder("id","নমুনা",null,"PRIVATE",1,"2026-01-01","a".repeat(64),false)
 @Test fun preserveIntentFieldsAndBanglaTextWithoutInventingPublicPrivacy(){
    val create=FolderEdit("o","create",name="  চাল  ");val b=create.body()!!
    assertEquals(JsonNull,b["collectionId"]);assertEquals(JsonNull,b["revision"]);assertEquals(JsonNull,b["description"]);assertEquals("চাল",b.getValue("name").jsonPrimitive.content)
    assertFalse("share" in b);assertNull(create.copy(name="  ").body());assertNull(create.copy(name="🪡".repeat(51)).body());assertNotNull(create.copy(name="🪡".repeat(50)).body())
 }
 @Test fun selectExactMembershipAndAnIndivisibleProductSet(){
    assertNull(FolderEdit("o","add",folder,chosen=listOf("blue","blue")).body());assertNull(FolderEdit("o","remove",folder,memberId="").body())
    val a=FolderEdit("o","add",folder,chosen=listOf("z","a"));assertEquals(a.freeze()!!.expectedHash,a.copy(chosen=listOf("a","z")).freeze()!!.expectedHash)
    assertNull(a.copy(folder=folder.copy(revision=null)).freeze());assertEquals(listOf("a","z"),a.body()!!.getValue("productIds").jsonArray.map{it.jsonPrimitive.content})
 }
 @Test fun historicalReceiptCannotAuthorizeAnUnrelatedDecision(){
    val f=FolderEdit("o","create",name="N").freeze()!!;val r=FolderOriginal("o","id","create",f.expectedHash,"PRIVATE",0,0,"2026-01-01",false,false)
    assertTrue(f.matches(r));assertFalse(f.matches(r.copy(shareLinkIssued=true)));assertFalse(f.matches(r.copy(ownerId="x")));assertFalse(f.matches(r.copy(privacyAtFiling="SHARED")))
    assertFalse(f.matches(r.copy(intentHash="b".repeat(64))));assertFalse(f.matches(r.copy(recordCountAfter=3)))
 }
}
