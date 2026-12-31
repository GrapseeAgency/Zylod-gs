package com.zylod.wholesale.ui.account
import org.junit.Test
import org.junit.Assert.*
import kotlinx.serialization.json.*
class ContactReferencesTest{
 private val effects=HandleEffects(true,false,false,false,false,false)
 private val basis=ContactBasis(3,"7".repeat(64))
 private val row=ContactRef("old-id","google","person@example.invalid",null,true)
 private val owner=ContactRefs("one",basis,listOf(row),true,0,4,effects)
 @Test fun legacyAndPrivacy(){assertTrue(owner.valid("one"));assertFalse(owner.valid("other"));assertFalse(owner.copy(accounts=listOf(row,row)).valid("one"));assertFalse(owner.copy(effects=effects.copy(providerIdentityVerified=true)).valid("one"));assertFalse(owner.canAdd("google",row.handle));assertNull(owner.copy(storageReadable=false,remainingCapacity=0).selected("old-id"));assertFalse(owner.copy(accounts=listOf(row.copy(id=null,removable=false))).accounts[0].removable)}
 @Test fun doNotResendChangedInput(){val k="0123456789abcdef";val cmd=PendingReference(k,"one",basis,"add","google",digest=contactDigest(k,"private-alias"));assertNull(cmd.body("private-other"));assertFalse(Json.encodeToString(PendingReference.serializer(),cmd).contains("private-alias"));assertEquals(setOf("action","expected","ownerId","acknowledgeContactOnly","provider","handle"),cmd.body("private-alias")!!.keys);val r=ContactFiling("filing","one","add","new-id","google",4,"2026-01-01T00:00:00Z","owner_contact_handle_change",effects);assertTrue(r.valid(cmd));assertFalse(r.copy(effects=effects.copy(alternateLoginProven=true)).valid(cmd));assertFalse(r.copy(ownerId="other").valid(cmd));val del=PendingReference(k,"one",basis,"remove","google","old-id");assertEquals(setOf("action","expected","ownerId","acknowledgeContactOnly","entryId"),del.body()!!.keys);assertFalse(r.copy(action="remove").valid(del))}
 @Test fun maskedOnly(){assertNull(maskedContact(null));assertEquals("••••",maskedContact("foo"));assertEquals("••••42",maskedContact("+8801555555542"));assertFalse(maskedContact("private@example.invalid")!!.contains("private"));assertFalse(maskedContact("private@example.invalid")!!.contains("example"))}
}
