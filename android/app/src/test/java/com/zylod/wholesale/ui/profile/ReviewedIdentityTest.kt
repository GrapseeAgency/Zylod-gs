package com.zylod.wholesale.ui.profile
import org.junit.Assert.*
import org.junit.Test
class ReviewedIdentityTest{
 private val b=IdentityFields("u","buyer",mapOf("fullName" to "পুরনো","businessName" to null,"businessType" to "retailer"),listOf("fullName","businessName","businessType"),knownBusinessTypes.toList(),null,false)
 @Test fun exactlyReviewedChangedFieldsOnly(){assertTrue(b.valid());assertNull(b.command(EditProfileFocus.BUSINESS,b.draft(EditProfileFocus.BUSINESS),false));val d=b.draft(EditProfileFocus.BUSINESS)+("businessName" to "  নতুন  ");val c=b.command(EditProfileFocus.BUSINESS,d,false)!!;assertEquals(mapOf("businessName" to IdentityChange(null,"নতুন")),c.changes);assertNull(b.command(EditProfileFocus.BUSINESS,d+("phone" to "x"),false));assertNull(b.command(EditProfileFocus.GENERAL,mapOf("fullName" to ""),false));assertNull(b.command(EditProfileFocus.BUSINESS,d+("businessType" to "invented"),false));assertNull(b.command(EditProfileFocus.BUSINESS,d,true))}
 @Test fun selectedBusinessMayClearToActualNull(){val f=b.copy(values=b.values+("businessName" to "পূর্ব"));assertEquals(IdentityChange("পূর্ব",null),f.command(EditProfileFocus.BUSINESS,f.draft(EditProfileFocus.BUSINESS)+("businessName" to ""),false)?.changes?.get("businessName"))}
 @Test fun supplierSpecificConfirmationAndOriginal(){val s=IdentityFields("s","supplier",mapOf("companyName" to "আগে"),listOf("companyName"),emptyList(),"approved",true);val v=mapOf("companyName" to "নতুন");assertTrue(s.valid());assertNull(s.command(EditProfileFocus.GENERAL,v,false));val cmd=s.command(EditProfileFocus.GENERAL,v,true)!!
 val o=IdentityOriginal("id","s","supplier","owner_reviewed_profile_identity",cmd.changes,true,"approved","under_review","time");assertTrue(o.valid("s",cmd));assertFalse(o.valid("buyer",cmd));assertFalse(o.copy(acceptedSupplierVerificationReview=false).valid("s",cmd));assertFalse(o.copy(changes=mapOf("phone" to IdentityChange(null,"new"))).valid("s"))}
}
