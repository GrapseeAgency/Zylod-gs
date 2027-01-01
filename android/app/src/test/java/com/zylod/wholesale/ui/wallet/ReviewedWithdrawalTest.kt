package com.zylod.wholesale.ui.wallet

import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test
import java.security.MessageDigest

class ReviewedWithdrawalTest {
    private val marker:(String,String,Boolean)->String?={key,body,_->MessageDigest.getInstance("SHA-256").digest((key+body).toByteArray()).joinToString(""){"%02x".format(it)}}
    private val b=WithdrawalBasis("owner","buyer","current_withdrawal_review","1".repeat(64),"recorded","BDT",180.02,180.02,15.02,165.0,5.01,10.01,50,false,false,false)
    private fun dest(number:String="00001234",name:String="প্রাপক",bank:String="Example")=WithdrawalDestination.from("bank",number,name,bank)!!
    @Test fun noNewHoldFromPreflightOrForeignCurrency(){
        assertTrue(b.valid("owner","buyer"));assertFalse(b.copy(holdCreated=true).valid("owner","buyer"))
        assertFalse(b.copy(destinationVerified=true).valid("owner","buyer"));assertFalse(b.copy(available=165.01).valid("owner","buyer"));assertFalse(b.valid("other","buyer"))
        val foreign=b.copy(state="incompatible",currency="USD",snapshot=null,balance=null,available=null)
        assertTrue(foreign.valid("owner","buyer"));assertNull(foreign.amount("50"));assertNull(b.copy(balance=50.0001).amount("50"))
        assertNull(b.copy(state="not_opened",available=null).amount("50"));assertNotEquals(railPath("buyer"),railPath("supplier"))
    }
    @Test fun exactBanglaPoishaMinimumAndAvailability(){
        assertEquals(5001L,b.amount("৫০.০১"));assertEquals(16500L,b.amount("১৬৫.০০"))
        listOf("৪৯.৯৯","৫০.০০১","১৬৫.০১","-50","50e2","NaN").forEach { assertNull(b.amount(it)) }
    }
    @Test fun opaqueRetainedIntentCannotBeReusedForSameSuffixOrChangedHolder(){
        val d=dest("০০০০১২৩৪");val frozen=FrozenWithdrawal.freeze(b,"৫০.০১",d,marker)!!
        val token=Json.encodeToString(FrozenWithdrawal.serializer(),frozen)
        listOf("00001234","প্রাপক","Example").forEach { assertFalse(token.contains(it)) }
        assertEquals("1234",frozen.suffix);assertNotNull(frozen.reviewed(dest(),marker))
        assertNull(frozen.reviewed(dest("99991234"),marker));assertNull(frozen.reviewed(dest(name="অন্য"),marker))
        assertNull(frozen.reviewed(dest(bank="Other"),marker));assertNull(frozen.reviewed(dest()){_,_,_->null})
        assertNull(WithdrawalDestination.from("wire","111111","Owner",""));assertNull(WithdrawalDestination.from("bank","11111","Owner",""))
    }
    @Test fun immutableReceiptIncludesBothPostFilingTotals(){
        val frozen=FrozenWithdrawal.freeze(b,"৫০.০১",dest(),marker)!!
        val ack=WithdrawalOriginal("original",50.01,"pending",65.03,114.99)
        assertTrue(ack.matches(frozen));assertFalse(ack.copy(status="completed").matches(frozen))
        assertFalse(ack.copy(onHoldAfter=65.04).matches(frozen));assertFalse(ack.copy(availableAfter=115.0).matches(frozen))
    }
    @Test fun currentStatusIsNotProofOfTransfer(){
        val p=WithdrawalCurrent("id",50.01,"BDT","bank_transfer","completed","ref","2026-12-01",null)
        val d=WithdrawalDetail("buyer","withdrawal_filing",p,null);assertTrue(d.valid("buyer","id"));assertFalse(d.valid("supplier","id"))
        val e=WithdrawalAttestation(50.01,"BDT","bank_transfer","ref","2026-12-01","2026-12-02","operator_attested")
        assertTrue(d.copy(transferEvidence=e).valid("buyer","id"));assertFalse(d.copy(transferEvidence=e.copy(amount=50.02)).valid("buyer","id"))
        assertFalse(d.copy(filing=p.copy(status="pending"),transferEvidence=e).valid("buyer","id"))
    }
}
