package com.zylod.wholesale.ui.profile
import org.junit.Assert.*
import org.junit.Test
class CurrentProfileTest{
 private val p=OwnerProfile("u","buyer",null,null,null,true,true,"active",false,45,OwnerBuyer("নাম","দোকান","retailer"),null,ProfileStats(1,2,3))
 @Test fun onlyRecordedRoleIdentityAndContact(){assertTrue(p.valid());assertEquals("নাম",p.displayName());assertFalse(p.emailVerified());assertFalse(p.phoneVerified());assertTrue(p.copy(email="a@example.invalid").emailVerified());assertNull(p.copy(buyerProfile=null,email="invented@example.invalid").displayName());assertNull(p.copy(userType="driver").displayName());assertEquals("কোম্পানি",p.copy(userType="supplier",supplierProfile=OwnerSupplier("s","কোম্পানি","pending")).displayName())}
 @Test fun roleDoesNotBorrowOtherUsersShortcuts(){assertEquals(listOf("buyer-orders","address-book","my-wallet","wishlist"),p.quickPages());assertFalse(p.copy(userType="supplier").quickPages().contains("buyer-orders"));assertEquals(listOf("admin-dashboard"),p.copy(userType="admin").quickPages());assertTrue(p.copy(userType="driver").quickPages().isEmpty());assertFalse(p.copy(profileCompletionPct=105).valid())}
 @Test fun publicAvatarHasOnlyProvenSameOriginManagedPath(){val origin="https://example.invalid";val path="/api/public/avatars/12345678-1234-1234-1234-123456789abc";assertEquals(origin+path,publicOwnerAvatar(path,origin));for(bad in listOf("https://other.invalid"+path,"/uploads/avatars/old.png",path+"?secret=t",path+"/extra",path+"#fragment","/api/public/avatars/%2e%2e/proof","http://example.invalid"+path,"https://user@example.invalid"+path))assertNull(bad,publicOwnerAvatar(bad,origin))}
}
