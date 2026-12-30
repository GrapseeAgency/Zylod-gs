package com.zylod.wholesale.ui.address

import com.zylod.wholesale.data.api.AddressDto
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import java.net.URLDecoder

internal val addressCaps=linkedMapOf("contactName" to 180,"contactPhone" to 60,"district" to 160,"upazila" to 160,"city" to 160,"postalCode" to 40,"addressLine1" to 500,"addressLine2" to 500,"label" to 120,"companyName" to 240,"country" to 160)
private val mandatory=setOf("contactName","contactPhone","district","city","postalCode","addressLine1","label","country")
internal val addressVersion=Regex("adr1:[1-9][0-9]{0,15}:[0-9a-f]{64}")
internal val bookVersion=Regex("book1:[0-9a-f]{64}")
internal fun validId(s:String?)=s!=null&&s.length in 1..128&&s.none{it.isWhitespace()||it.isISOControl()||it in "/?&#"}
internal data class AddressDestination(val kind:String,val id:String?=null,val invalid:Boolean=false){
 companion object {fun parse(page:String,raw:String):AddressDestination{
  val q=raw.removePrefix("?").split('&').filter(String::isNotEmpty)
  val entries=q.filter{it.substringBefore('=') in setOf("addressId","id")}
  if(entries.isEmpty())return AddressDestination(if(page=="address-book")"book" else if(page=="edit-address")"edit" else "create",invalid=page=="edit-address")
  val id=if(entries.size==1 && entries.single().contains('='))runCatching{URLDecoder.decode(entries.single().substringAfter('='),"UTF-8")}.getOrNull() else null
  return AddressDestination("edit",id,invalid=!validId(id)||page=="address-book")
 }}
}
internal fun addressFields(row:AddressDto?)=mapOf("contactName" to row?.contactName.orEmpty(),"contactPhone" to row?.contactPhone.orEmpty(),
 "district" to row?.district.orEmpty(),"upazila" to row?.upazila.orEmpty(),"city" to row?.city.orEmpty(),"postalCode" to row?.postalCode.orEmpty(),
 "addressLine1" to row?.addressLine1.orEmpty(),"addressLine2" to row?.addressLine2.orEmpty(),"label" to row?.label.orEmpty(),
 "companyName" to row?.companyName.orEmpty(),"country" to (row?.country?.takeIf(String::isNotBlank)?:"Bangladesh"))
internal fun inputIssue(fields:Map<String,String>):String?{
 for((k,max) in addressCaps){
  val s=fields[k].orEmpty().trim()
  if(s.length>max||k in mandatory&&s.isEmpty())return k
  if(k=="contactPhone" && !(s.count{it.isDigit()} in 7..15 && s.all{it.isDigit() || it in "+ ()-"}))return k
 }
 return null
}
@Serializable internal data class AddressBookWire(val success:Boolean=false,val data:List<AddressDto>?=null,val bookRevision:String?=null)
@Serializable internal data class AddressActionWire(val action:String,val addressId:String?=null,val expectedRevision:String?=null,val expectedBookRevision:String?=null,val address:JsonObject?=null,val recoverOnly:Boolean=false)
@Serializable internal data class AddressReceipt(val action:String="",val addressId:String="",val revision:String="",val isDefault:Boolean?=null,val deleted:Boolean?=null,val defaultAddressId:String?=null)
@Serializable internal data class AddressReceiptWire(val success:Boolean=false,val data:AddressReceipt?=null,val replayed:Boolean?=null)
@Serializable internal data class FrozenAddress(val key:String,val body:AddressActionWire)
@Serializable internal data class PrivateAddressDraft(val edits:Map<String,String> = emptyMap(),val makeDefault:Boolean=false,val pending:FrozenAddress?=null,val receipt:AddressReceipt?=null)
internal fun reviewedAction(action:String,original:AddressDto?,revision:String,edits:Map<String,String>,makeDefault:Boolean):AddressActionWire?{
 if(!bookVersion.matches(revision)||action !in setOf("create","edit","default","delete")||action=="create" && original!=null)return null
 if(action!="create" && (original==null||!validId(original.id)||!addressVersion.matches(original.revision.orEmpty())))return null
 val text=addressFields(original)+edits
 val body=when(action){
  "default"->if(original?.isDefault==true)return null else null
  "delete"->null
  else->{
   if(inputIssue(text)!=null||edits.keys.any{it !in addressCaps})return null
   buildJsonObject{
    for((key,value) in text){
     val v=value.trim()
     if(action=="create"){if(v.isNotEmpty())put(key,v)}
     else if(key in edits && v!=addressFields(original)[key].orEmpty().trim()){if(v.isEmpty())put(key,JsonNull)else put(key,v)}
    }
    if(makeDefault && original?.isDefault!=true)put("isDefault",true)
   }.takeIf{it.isNotEmpty()}?:return null
  }
 }
 return AddressActionWire(action,original?.id,original?.revision,revision,body)
}
internal fun acceptedAddressReceipt(status:Int,result:AddressReceiptWire?,sent:AddressActionWire):AddressReceipt?{
 if(result?.success!=true||result.replayed==null||status!=(if(sent.action=="create"&&!result.replayed)201 else 200)||sent.recoverOnly&&!result.replayed)return null
 val r=result.data?:return null
 if(r.action!=sent.action||!validId(r.addressId)||sent.addressId!=null&&sent.addressId!=r.addressId||!addressVersion.matches(r.revision)||
  r.isDefault==null||r.deleted!=(sent.action=="delete")||r.defaultAddressId!=null&&!validId(r.defaultAddressId))return null
 if(r.isDefault!=(r.defaultAddressId==r.addressId)||r.deleted==true && r.isDefault || sent.action=="default"&&!r.isDefault ||
   sent.address?.get("isDefault")?.jsonPrimitive?.booleanOrNull==true && !r.isDefault)return null
 return r
}
