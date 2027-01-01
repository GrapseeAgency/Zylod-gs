package com.zylod.wholesale.ui.seller
import com.zylod.wholesale.ui.account.*
import org.junit.Assert.*
import org.junit.Test

class SellerApplicationContractTest{
 private val policies=applicationPolicies.map{AppPolicy(it,true,"id-"+it,"1","Policy","নীতি","Current terms","প্রকাশিত নীতি","revision-"+it)}
 private fun book()=AppBook("buyer","buyer","+880000004321",sellerRequiredDocs,applicationTypes,true,taxFileMax,taxImageTypes.toList(),true,false,policies,null,emptyList(),false,null)
 private val bytes=byteArrayOf(-119,80,78,71,13,10,26,10,0,1)
 private val fields=ApplicantFields("কোম্পানি","মালিক","wholesaler","ঢাকা","পরীক্ষার ঠিকানা")
 @Test fun missingSourceCannotOpenAnApplication(){
  val v=book();assertTrue(v.canReview());assertFalse(v.copy(privateStorageAvailable=false).canReview());assertFalse(v.copy(verifiedPhone=null).canReview());assertFalse(v.copy(policies=listOf(AppPolicy("terms_of_service",false))+policies.drop(1)).canReview())
  assertNull(appIntent(v,fields,"bn-BD","bank_statement",bytes));assertNull(appIntent(v,fields.copy(company=""),"bn-BD","trade_license",bytes));assertNotNull(appIntent(v,fields,"bn-BD","trade_license",bytes))
 }
 @Test fun sourceConsentCannotClaimImmediateRoleOrPublicDocument(){
  val v=book();val i=appIntent(v,fields,"bn-BD","trade_license",bytes)!!;val p=AppPreview("buyer","open_application",null,"a".repeat(64),i,v.verifiedPhone!!,null,policies.map{it.stamp()!!},RoleAfterApproval("supplier",fields.company,false,false),true,false,false,false,false)
  assertTrue(p.valid(v,i));assertFalse(p.copy(willGrantRole=true).valid(v,i));assertFalse(p.copy(policyRevisions=p.policyRevisions.drop(1)).valid(v,i));assertFalse(p.copy(afterApproval=p.afterApproval.copy(publicIdentityDocuments=true)).valid(v,i))
  val f=AppFrozen.create(v,p,i)!!;assertTrue(f.valid());assertFalse(f.toString().contains(fields.company));assertFalse(f.toString().contains(v.verifiedPhone!!))
  val r=AppOriginal("buyer","application","doc","trade_license",bytes.size,"open_application","awaiting_marketplace_review",false,true,p.policyRevisions,"time",false,false,false,false,true)
  assertTrue(r.matches(f));assertFalse(r.copy(publiclyListed=true).matches(f));assertFalse(r.copy(reopenedPriorAcceptedEvidence=true).matches(f));assertFalse(r.copy(ownerId="someone").matches(f))
 }
}
