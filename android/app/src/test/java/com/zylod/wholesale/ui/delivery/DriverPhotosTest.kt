package com.zylod.wholesale.ui.delivery
import org.junit.Assert.*
import org.junit.Test
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
class DriverPhotosTest{
 private val r=ShipmentRoute("o","s")
 private val a=PhotoAccess("/api/delivery/orders/o/proof/p/content?subOrderId=s&grant=abc.def.xyz","2027-01-01T00:00:00Z",true)
 private val p=DriverPhoto("p","o","s","a",1,"","2026-12-01T12:00:00Z","image/jpeg",4,1,1,"assigned_driver_photo",false,false,false,a)
 @Test fun privateGrantsCannotBeRedirectedOrUsedForSibling(){assertEquals("abc.def.xyz",p.grant(r,1));assertNull(p.grant(r,whenMs(a.expiresAt)!!))
  listOf("https://other.invalid"+a.path,"//other.invalid"+a.path,a.path.replace("subOrderId=s","subOrderId=other"),a.path+"&extra=1",a.path.replace("proof/p/","proof/q/")).forEach{assertNull(p.copy(access=a.copy(path=it)).grant(r,1))}
  assertNull(p.copy(access=a.copy(requiresSession=false)).grant(r,1));assertNull(p.copy(source="carrier_photo").grant(r,1))}
 @Test fun originalsAndCapabilitiesDoNotCertifyDelivery(){
  val view=PhotoIndex("o","s","buyer",null,PhotoCapabilities(false,"driver_only",false),listOf(p))
  assertTrue(view.checked(r,"buyer"));assertFalse(view.copy(capabilities=PhotoCapabilities(true,"eligible",false)).checked(r,"buyer"))
  assertFalse(view.copy(assets=listOf(p.copy(signatureRecorded=true))).checked(r,"buyer"))
  assertFalse(p.originalFor(r,"a",""));assertTrue(p.copy(access=null).originalFor(r,"a",""));assertFalse(p.copy(access=null).originalFor(r,"b",""))
 }
 @Test fun exactCanonicalBoundedImageBytesOnly(){
  val data=byteArrayOf(-1,-40,-1,-39);val jpeg="image/jpeg".toMediaType()
  assertArrayEquals(data,p.readContent(data.toResponseBody(jpeg)));assertNull(p.readContent((data+0).toResponseBody(jpeg)))
  assertNull(p.readContent(data.toResponseBody("image/png".toMediaType())));assertNull(p.readContent(byteArrayOf(0,0,0,0).toResponseBody(jpeg)))
 }
}
