package com.zylod.wholesale.ui.seller
import com.zylod.wholesale.ui.account.*
import org.junit.Assert.*
import org.junit.Test

class SellerVerificationEvidenceTest{
 private val kind="bank_statement";private val review=DocBasis("owner","company",kind,"not_recorded",null,"a".repeat(64),"approved",true,true,false)
 private fun view()=SellerDocRegister("owner","company","Business","approved",null,"marketplace_approved",false,null,null,sellerRequiredDocs,sellerOptionalDocs,taxFileMax,taxImageTypes.toList(),true,listOf(review),0,emptyList(),null)
 @Test fun absentAndTiedEvidenceCannotBecomeVerifiedDocuments(){
   val v=view();assertTrue(v.valid("owner",kind,null));assertFalse(v.copy(issuerVerified=true).valid("owner",kind,null));assertFalse(v.copy(badgeTier="gold").valid("owner",kind,null));assertFalse(v.copy(verificationStatus="pending").valid("owner",kind,null))
   val d=SellerDoc("x",kind,"rejected","time","day","Blurry",4,"/api/supplier/verification/x/file",true,false)
   assertTrue(d.valid(kind));assertFalse(d.copy(privateFileRoute="https://foreign.example/doc").valid(kind));assertFalse(review.copy(currentEvidence="ambiguous_latest",latest=d).valid("owner","company"))
 }
 @Test fun onlyExplicitPrivateUploadFromCurrentOwnerCanClaimTheReceipt(){
   val img=byteArrayOf(-119,80,78,71,13,10,26,10,0,1,4);val f=PendingSellerDoc.from(view(),review,img)!!
   assertTrue(f.same(img));assertFalse(f.same(img.copyOf().also{it[it.lastIndex]=1}));assertNull(PendingSellerDoc.from(view().copy(privateStorageAvailable=false),review,img))
   assertFalse(f.copy(review=f.review.copy(acceptPrivateMarketplaceReview=false)).valid())
   val o=SellerDocOriginal("owner","company","doc",kind,"pending","approved","under_review",img.size,"image/png","time",true,false,false)
   assertTrue(o.matches(f));assertFalse(o.copy(statusAtFiling="verified").matches(f));assertFalse(o.copy(publiclyPublished=true).matches(f));assertFalse(o.copy(ownerId="buyer").matches(f))
 }
}
