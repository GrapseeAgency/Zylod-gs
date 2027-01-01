package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.ui.suppliercore.*
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class ApprovedListingContractTest{
 private val owner=AuthorGate("owner",AuthorStore("shop","Woven","approved"),"BDT","pending_marketplace_moderation",false)
 private val f=ListingDraft(SupplierFormsFormFields(name="বোনা তোয়ালে",categoryId="leaf",description="নীল",brand="ব্র্যান্ড",unit="pcs",bundleSize="১২",moq="১.২৫",basePrice="১২৩.৭৫",stockQuantity="৩.৭৫"),
     tiers=listOf(SupplierFormsTierRow("২","","১১৫.২৫")),specifications=listOf(AuthorSpec("উপাদান","তুলা"),AuthorSpec("রং","নীল")))
 @Test fun declaredContractRejectsDuplicatedNamesAndFractionalPoisha(){
    assertNotNull(f.body("owner","shop"))
    assertNull(f.copy(specifications=listOf(AuthorSpec(" Size ","৫০"),AuthorSpec("ＳＩＺＥ","৬০"))).body("owner","shop"))
    assertNull(f.copy(form=f.form.copy(basePrice="১.০০১")).body("owner","shop"))
    assertNull(f.copy(tiers=listOf(SupplierFormsTierRow("২","৫","৯৮"),SupplierFormsTierRow("৫","","৮৭"))).body("owner","shop"))
 }
 @Test fun falseOrChangedReviewIsNotAFiling(){
    val body=f.body("owner","shop")!!;val p=AuthorPreview("owner",owner.supplier,listOf(AuthorCategory("root","সুতা",null),AuthorCategory("leaf","তোয়ালে","root")),body,"a".repeat(64),owner.listingAfterFiling,false)
    assertTrue(p.valid(owner,body));assertFalse(p.copy(published=true).valid(owner,body))
    assertFalse(p.copy(categoryPath=p.categoryPath.reversed()).valid(owner,body));assertFalse(p.valid(owner,JsonObject(body+("stockQuantity" to JsonPrimitive(99)))))
    assertNotEquals(ListingKey.from(p).termsHash,ListingKey.from(p.copy(payload=JsonObject(body+("specifications" to JsonArray(body.getValue("specifications").jsonArray.reversed()))))).termsHash)
 }
 @Test fun uploadedFileOriginalCannotBecomeAReceiptForAnotherAssetOrListing(){
    val a=ApprovedAsset("owner","shop","asset-test.jpg","/uploads/products/asset-test.jpg","image","image/jpeg",64,40,"image_normalized_metadata_removed","2026-01-01",true,false,"reviewed_public_asset")
    val key=AssetKey("owner","shop","key_original_123456","image/jpeg",64)
    assertTrue(key.matches(a));assertFalse(key.matches(a.copy(inputSizeBytes=65)));assertFalse(key.matches(a.copy(assetId="other.jpg")));assertFalse(key.matches(a.copy(supplierProfileId="other")));assertFalse(key.matches(a.copy(listingAttached=true)))
    assertNotNull(f.copy(media=listOf(a)).body("owner","shop"));assertNull(f.copy(media=listOf(a,a)).body("owner","shop"))
 }
}
