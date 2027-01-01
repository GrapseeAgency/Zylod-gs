package com.zylod.wholesale.ui.finance
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test
import java.security.MessageDigest

class AttemptPrivateProofTest{
 private val v=ProofView("owner","at","ord","ORDER","pending","PRIVATE-REF","bank_transfer",9.25,"BDT",true,proofAudience,null)
 private val img=byteArrayOf(-1,-40,-1,0,9)
 private fun marker(k:String,s:String,write:Boolean):String=MessageDigest.getInstance("SHA-256").digest((k+s).toByteArray()).joinToString(""){"%02x".format(it)}
 private val receipt=FiledProof("proof","at","ord","PRIVATE-REF","bank_transfer",9.25,"BDT","private note",ProofImage("image/jpeg",80,13,12,"/api/payments/attempts/at/proof/image?orderId=ord"),"2026-12-01T00:00:00Z",proofAudience,"buyer_supplied_evidence",false,false,false)
 @Test fun allowsOnlyExactOwnerPendingReviewedMethodWithAudience(){
    assertTrue(v.valid("owner","at","ord"));assertFalse(v.valid("other","at","ord"));assertFalse(v.valid("owner","at","stale"))
    assertNull(ProofDraft.from(v.copy(status="failed"),"memo",null,true));assertNull(ProofDraft.from(v.copy(method="card"),"memo",null,true))
    assertNull(ProofDraft.from(v.copy(reference=""),"memo",null,true));assertNull(ProofDraft.from(v,"note",null,false))
 }
 @Test fun refusesEmptyOrUnsupportedMediaAndOversizeBeforeUpload(){
    assertNull(ProofDraft.from(v," ",null,true));assertNull(ProofDraft.from(v,"a".repeat(601),null,true))
    assertNull(ProofDraft.from(v,"","<svg>".toByteArray(),true));assertNull(ProofDraft.from(v,"",ByteArray(proofImageLimit+1),true));assertNotNull(ProofDraft.from(v,"",img,true))
 }
 @Test fun recoveryKeyNeverContainsPrivateInputsAndRefusesEditedDraft(){
    val d=ProofDraft.from(v,"private note",img,true)!!;val f=ProofKey.freeze(d,::marker)!!
    assertTrue(f.accepts(d,::marker));assertFalse(f.accepts(ProofDraft.from(v,"different",img,true)!!,::marker))
    assertFalse(f.accepts(ProofDraft.from(v,"private note",img.copyOf().also{it[4]=2},true)!!,::marker))
    assertFalse(f.accepts(ProofDraft.from(v.copy(amount=9.26),"private note",img,true)!!,::marker))
    val saved=Json.encodeToString(ProofKey.serializer(),f);assertFalse(saved.contains("private note"));assertFalse(saved.contains("PRIVATE-REF"))
    assertTrue(Json.decodeFromString(ProofKey.serializer(),saved).matches(receipt,::marker))
    assertFalse(f.matches(receipt.copy(note="different"),::marker));assertFalse(f.matches(receipt.copy(image=null),::marker));assertFalse(f.matches(receipt.copy(reference="DIFFERENT"),::marker))
 }
 @Test fun receiptCannotAssertChargeSettlementOrWiderAudience(){
    assertTrue(receipt.valid("at","ord"));assertFalse(receipt.copy(chargeInitiated=true).valid("at","ord"))
    assertFalse(receipt.copy(settlementConfirmed=true).valid("at","ord"));assertFalse(receipt.copy(paymentStatusChanged=true).valid("at","ord"))
    assertFalse(receipt.copy(audience="public").valid("at","ord"));assertFalse(receipt.copy(image=receipt.image!!.copy(width=99999)).valid("at","ord"))
 }
}
