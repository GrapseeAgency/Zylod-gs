package com.zylod.wholesale.ui.account
import org.junit.Assert.*
import org.junit.Test
class ReviewedAvatarTest{
 private val url="/api/public/avatars/12345678-1234-1234-1234-123456789abc"
 private val img=AvatarPixels(100,100,100,"image/jpeg",false)
 @Test fun cropIsSquareZoomBoundedAndPanIsActual(){assertEquals(AvatarWindow(150,0,100),AvatarCrop().window(400,100));assertEquals(AvatarWindow(350,50,50),AvatarCrop(2f,1f,1f).window(400,100));assertEquals(AvatarWindow(0,0,25),AvatarCrop(9f,-1f,-2f).window(100,200));assertThrows(IllegalArgumentException::class.java){AvatarCrop(Float.NaN).window(10,10)}}
 @Test fun originalNeverMeansCurrentOrPrivateEvidence(){val v=OriginalAvatar("f","u","replace",PhotoBasis(1,null),PhotoBasis(2,url),"a".repeat(64),img,"no_previous_photo","now","owner_reviewed_avatar_change",true,false);assertTrue(v.matches("u",PhotoBasis(1,null),"replace","a".repeat(64)));assertFalse(v.matches("other"));assertFalse(v.matches("u",PhotoBasis(2,url)));assertFalse(v.copy(privateAttachment=true).matches("u"));assertFalse(v.copy(submittedSha256=null).matches("u"));assertTrue(v.copy(operation="remove",previous=PhotoBasis(2,url),result=PhotoBasis(3,null),submittedSha256=null,image=null,publicAtFiling=false).matches("u"))}
 @Test fun unknownLegacyIsNeverVerifiedPublic(){val legacy=CurrentAvatar("u",0,"/legacy","legacy_reference",true,null,null,false);assertTrue(legacy.valid());assertFalse(legacy.copy(publicPhoto=true).valid());assertTrue(CurrentAvatar("u",3,url,"managed_public_avatar",true,true,img,true).valid());assertFalse(CurrentAvatar("u",3,"/api/private/blob","managed_public_avatar",true,true,img,true).valid())}
}
