package com.zylod.wholesale.ui.profile
import org.junit.Assert.*
import org.junit.Test
class VerificationEvidenceTest{
 private fun d(type:String)=DocumentEvidence(type,"not_recorded",null,null,null,false,false,false)
 @Test fun tiesAreNotChosenArbitrarily(){val empty=d("trade_license");assertTrue(empty.valid());assertTrue(empty.copy(source="ambiguous_latest").valid());assertFalse(empty.copy(source="ambiguous_latest",status="verified").valid());assertFalse(empty.copy(privateReferenceRecorded=true).valid());assertFalse(empty.copy(issuerVerified=true).valid())}
 @Test fun confirmedSupplierHasNoIssuerOrExpiryProof(){val s=SupplierEvidence("s","approved",true,null,verificationDocTypes.map(::d),"marketplace_supplier_review",false);assertTrue(s.valid());assertFalse(s.copy(issuerVerified=true).valid());assertFalse(s.copy(status="pending").valid());assertFalse(s.copy(documents=s.documents.drop(1)).valid());assertFalse(ContactEvidence("ranked","verified").valid())}
 @Test fun datesUseDhakaCalendarWithoutInvention(){assertEquals("2027-01-01 05:15",verificationDhakaTime("2026-12-31T23:15:00.000Z"));assertNull(verificationDhakaTime("2026-02-31T20:00:00.000Z"));assertNull(verificationDhakaTime(null))}
}
