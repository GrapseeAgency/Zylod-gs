package com.zylod.wholesale.ui.address

import com.zylod.wholesale.data.api.AddressDto
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test
class AddressEditorContractTest{
 private val a="adr1:2:"+"a".repeat(64);private val b="book1:"+"b".repeat(64)
 private val row=AddressDto(id="shop",userId="buyer",label="দোকান",contactName="প্রাপক",contactPhone="০১৭১২৩৪৫৬৭৮",addressLine1="রাস্তা",city="ঢাকা",district="ঢাকা",upazila="উত্তরা",postalCode="১২০০",country="Bangladesh",revision=a)
 @Test fun existing_target_must_not_become_blank_create(){
  assertTrue(AddressDestination.parse("edit-address","").invalid)
  assertTrue(AddressDestination.parse("edit-address","addressId=a&id=b").invalid)
  assertTrue(AddressDestination.parse("add-address","addressId=").invalid)
  assertEquals("shop",AddressDestination.parse("edit-address","id=shop").id)
 }
 @Test fun only_changed_fields_go_into_the_reviewed_patch(){
  val body=reviewedAction("edit",row,b,mapOf("upazila" to "","label" to "গুদাম"),false)!!
  assertEquals(setOf("label","upazila"),body.address!!.keys);assertEquals(JsonNull,body.address["upazila"])
  assertEquals(a,body.expectedRevision);assertEquals(b,body.expectedBookRevision)
  assertNull(reviewedAction("edit",row,b,emptyMap(),false));assertNull(reviewedAction("edit",row.copy(revision=null),b,mapOf("city" to "New"),false))
  assertNull(reviewedAction("create",null,b,mapOf("label" to "New"),false))
 }
 @Test fun default_and_delete_have_no_address_text_and_need_the_current_book(){
  val body=reviewedAction("default",row,b,emptyMap(),false)!!;assertNull(body.address)
  assertNull(reviewedAction("default",row.copy(isDefault=true),b,emptyMap(),false));assertNull(reviewedAction("delete",row,"",emptyMap(),false))
  val done=AddressReceipt("default","shop",a,true,false,"shop")
  assertEquals(done,acceptedAddressReceipt(200,AddressReceiptWire(true,done,false),body))
  assertNull(acceptedAddressReceipt(200,AddressReceiptWire(true,done.copy(defaultAddressId="elsewhere"),false),body))
  assertNull(acceptedAddressReceipt(200,AddressReceiptWire(true,done,false),body.copy(recoverOnly=true)))
 }
 @Test fun deletion_retains_only_a_valid_receipt_never_a_false_default(){
  val body=reviewedAction("delete",row,b,emptyMap(),false)!!
  val gone=AddressReceipt("delete","shop",a,false,true,"warehouse")
  assertEquals(gone,acceptedAddressReceipt(200,AddressReceiptWire(true,gone,true),body.copy(recoverOnly=true)))
  assertNull(acceptedAddressReceipt(200,AddressReceiptWire(true,gone.copy(addressId="another"),true),body))
  assertNull(acceptedAddressReceipt(200,AddressReceiptWire(true,gone.copy(defaultAddressId="shop"),true),body))
 }
}
