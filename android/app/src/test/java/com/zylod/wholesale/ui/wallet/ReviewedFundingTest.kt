package com.zylod.wholesale.ui.wallet
import org.junit.Assert.*
import org.junit.Test
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
class ReviewedFundingTest{
 val m:(String,String,Boolean)->String?={k,r,_->Mac.getInstance("HmacSHA256").apply{init(SecretKeySpec(ByteArray(32){3},"HmacSHA256"))}.doFinal((k+":"+r).toByteArray()).joinToString(""){"%02x".format(it)}}
 private val v=FundingView("owner","buyer",true,null,"report_existing_transfer","BDT",10,100000,fundingMethods.toList(),HostedInputs(false,"no_reviewed_beneficiary_or_fee_quote"),FundingEffects(true,false,false,false,false,null,false))
 @Test fun exactAmountsAndIdenticalReference(){assertEquals("50.25",tradeAmount("৫০.২৫০")?.toPlainString());assertNull(tradeAmount("৫০.২৫১"));assertNull(tradeAmount("4e3"));assertNull(FrozenFunding.create(v,"Bank","45","REF-X124",m));assertNull(FrozenFunding.create(v,"bKash","9.99","REF-X124",m));val f=FrozenFunding.create(v,"Nagad","৫০.২৫","ABC-124A",m)!!;assertNotNull(f.reviewed("ABC-124A",m));assertNull(f.reviewed("DEF-124A",m));assertFalse(f.toString().contains("ABC-124A"));assertNull(f.reviewed("ABC-124A"){_,_,_->null})}
 @Test fun reportedIsNotCreditedOrCash(){assertFalse(v.copy(hostedPayment=HostedInputs(true,"no_reviewed_beneficiary_or_fee_quote")).valid("owner","buyer"));val f=FrozenFunding.create(v,"bank_transfer","50.25","TEST-124A",m)!!;val a=FundingOriginal("i","owner","f",50.25,"BDT","bank_transfer","••••124A","pending","owner_reported_wallet_funding","2026-05-01",v.effects);assertTrue(a.same(f));assertFalse(a.copy(ownerId="other").same(f));assertFalse(a.copy(effects=v.effects.copy(walletCredited=true)).same(f));assertFalse(a.copy(reportedReferenceMasked="TEST-124A").same(f))}
}
