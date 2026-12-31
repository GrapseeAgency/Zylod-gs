package com.zylod.wholesale.data.api
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test
class ProfileDisplayEvidenceTest {
 @Test fun unmeasuredSupplierIsNotSixtyPercentAndHasNoInventedContact(){
    val me=Json{ignoreUnknownKeys=true}.decodeFromString(ProfileMeDto.serializer(),"""{"id":"s","userType":"supplier","fullName":"emailLocal","isProfileComplete":null,"profileCompletionPct":null,"profileCompletionScope":"not_measured","supplierProfile":{"companyName":"Store","contactPersonName":"Historical account-holder label","verificationStatus":"pending"}}""")
    val seed=me.toUserProfileSeed();assertNull(seed.profileCompletionPct);assertNull(seed.isProfileComplete);assertNull(seed.fullName);assertEquals("Store",seed.companyName)
 }
 @Test fun buyerCompletionOnlyWhenStoredAndNoFallbackIdentity(){
   val me=ProfileMeDto("b","buyer",email="infer@example.invalid",fullName="infer",buyerProfile=BuyerProfileBrief(fullName="নাম",businessName="দোকান"),profileCompletionPct=60,isProfileComplete=false)
   assertEquals(60,me.toUserProfileSeed().profileCompletionPct);assertEquals("নাম",me.toUserProfileSeed().fullName);assertEquals("দোকান",me.toUserProfileSeed().businessName)
   val cleared=me.copy(buyerProfile=null,avatarUrl=null,profileCompletionPct=null,isProfileComplete=null).toUserProfileSeed()
   assertNull(cleared.fullName);assertNull(cleared.avatarUrl);assertNull(cleared.profileCompletionPct)
 }
}
