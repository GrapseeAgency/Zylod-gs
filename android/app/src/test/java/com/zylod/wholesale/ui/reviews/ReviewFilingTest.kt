package com.zylod.wholesale.ui.reviews

import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class ReviewFilingTest{
    private val photo="/uploads/review-media/r-"+"c".repeat(64)+".jpg"
    private val sample=BuyerReviewDraft(4,"","  পণ্য ঠিক ছিল  ",photos=listOf(photo))
    private val body=sample.body("cotton")!!
    private val receipt=NativeReviewRecord("one","cotton",4,"","পণ্য ঠিক ছিল","",listOf(photo),false,"2026-12-30T12:00:00Z")
    @Test fun requiresExplicitRatingAndOneTextNotBoth(){
        assertEquals(ReviewDraftIssue.Stars,BuyerReviewDraft(comment="text").issue());assertEquals(ReviewDraftIssue.Text,BuyerReviewDraft(stars=1).issue())
        assertEquals(ReviewDraftIssue.Length,BuyerReviewDraft(2,comment="x".repeat(4001)).issue());assertNotNull(BuyerReviewDraft(1,"headline").body("x"))
        assertEquals("পণ্য ঠিক ছিল",body.comment);assertEquals("",body.title);assertNull(sample.copy(stars=6).body("cotton"))
    }
    @Test fun photoReceiptBelongsToExactUserProductBytesAndKey(){
        val r=ReviewPhotoReceipt(photo,"image/jpeg",31,"buyer","cotton","req")
        fun match(p:ReviewPhotoReceipt)=acceptedReviewPhoto("https://store.example","cotton","buyer","req",31,p)
        assertEquals(photo,match(r));listOf(r.copy(uploadedBy="other"),r.copy(productId="other"),r.copy(uploadKey=null),
            r.copy(type="image/png"),r.copy(size=30),r.copy(url="https://another.example$photo")).forEach{assertNull(match(it))}
        assertEquals(ReviewDraftIssue.Photos,sample.copy(photos=listOf(photo,photo)).issue())
    }
    @Test fun newAndHistoricalReceiptRequireExactOriginalFields(){
        val r=NativeReviewReplyEnvelope(true,receipt,false)
        assertEquals(receipt,checkedReviewReceipt(201,r,body));assertNull(checkedReviewReceipt(201,r,body.copy(recoverOnly=true)))
        assertEquals(receipt,checkedReviewReceipt(200,r.copy(replayed=true),body.copy(recoverOnly=true)))
        listOf(receipt.copy(title=null),receipt.copy(rating=5),receipt.copy(comment="other"),receipt.copy(productId="wrong"),
            receipt.copy(images=emptyList()),receipt.copy(verifiedPurchase=null),receipt.copy(durability=null)).forEach{assertNull(checkedReviewReceipt(201,r.copy(data=it),body))}
    }
    @Test fun ordinaryExistingReviewAndPendingDraftAreNotSuccessfulFileAcknowledgements(){
        val existing=receipt.copy(title=null,comment="historical combined text",durability=null)
        assertEquals(existing,checkedOwnRoot("cotton",existing));assertNull(checkedOwnRoot("another",existing))
        assertNull(checkedReviewReceipt(200,NativeReviewReplyEnvelope(true,existing,null),body))
        assertFalse(maySendNewReview("pending",true,sample));assertFalse(maySendNewReview(null,false,sample));assertTrue(maySendNewReview(null,true,sample))
    }
}
