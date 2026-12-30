package com.zylod.wholesale.ui.address

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.shipping.checkedAddressBook
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.UUID
import java.security.MessageDigest

internal enum class AddressProblem{Login,Denied,Invalid,Unavailable,Missing,Unsupported,Changed,InvalidForm,NoChange,Unknown,Absent,Refused,Limited,Linked,Storage}
internal data class EditorUi(val busy:Boolean=true,val read:Boolean=false,val book:List<AddressDto> = emptyList(),val version:String?=null,
 val original:AddressDto?=null,val saved:PrivateAddressDraft=PrivateAddressDraft(),val reviewed:AddressActionWire?=null,
 val issue:AddressProblem?=null,val badField:String?=null,val canRetry:Boolean=false,val needsRefresh:Boolean=false,val currentConfirmed:Boolean=false){
 val fields get()=addressFields(original)+saved.edits
}
internal class AddressEditorViewModel(private val ctx:Context,private val target:AddressDestination):ViewModel(){
 private val _s=MutableStateFlow(EditorUi());val state=_s.asStateFlow()
 private var generation=0;private var task:Job?=null;private var token:String?=null;private var owner:String?=null;private var api:AddressEditApi?=null;private var storeKey:String?=null
 private fun active(g:Int)=generation==g&&token!=null&&token==SessionManager.token()
 private fun setIssue(p:AddressProblem){_s.value=EditorUi(busy=false,issue=p)}
 private fun persist(saved:PrivateAddressDraft,sync:Boolean=false):Boolean{
  val k=storeKey?:return false
  return runCatching{val e=ZylodApp.instance.securePrefs.edit().putString(k,ApiClient.json.encodeToString(PrivateAddressDraft.serializer(),saved));if(sync)e.commit()else {e.apply();true}}.getOrDefault(false)
 }
 private suspend fun current(api:AddressEditApi,who:String):Pair<String,List<AddressDto>>?{
  val response=api.book();val payload=response.body()?.takeIf{it.success&&response.isSuccessful}?:return null
  val rows=checkedAddressBook(who,payload.data)?:return null
  val revision=payload.bookRevision?.takeIf(bookVersion::matches)?:return "" to rows
  if(rows.any{!addressVersion.matches(it.revision.orEmpty())})return "" to rows
  return revision to rows
 }
 fun load(){
  val g=++generation;task?.cancel();val t=SessionManager.token();token=t;owner=null;storeKey=null;api=null;_s.value=EditorUi()
  if(target.invalid){setIssue(AddressProblem.Invalid);return};if(t==null){setIssue(AddressProblem.Login);return}
  task=viewModelScope.launch{
   try{
    val base=ServerConfig.resolve(ctx)
    val transport=Retrofit.Builder().baseUrl(base.trimEnd('/')+"/").client(OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
     .addInterceptor{ch->check(SessionManager.token()==t);ch.proceed(ch.request().newBuilder().header("Authorization","Bearer "+t).build())}.build())
     .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
    val r=transport.create(ProfileApi::class.java).me()
    if(!active(g))return@launch
    if(r.code()==401){setIssue(AddressProblem.Login);return@launch}
    if(r.code()==429){setIssue(AddressProblem.Limited);return@launch}
    val me=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?:error("Profile")
    if(me.id.isBlank()||me.userType !in setOf("buyer","supplier","admin")){setIssue(AddressProblem.Denied);return@launch}
    val service=transport.create(AddressEditApi::class.java)
    val k="native_address_draft_v1_"+MessageDigest.getInstance("SHA-256").digest(listOf(base,me.id,target.kind,target.id.orEmpty()).joinToString(""){it.length.toString()+":"+it}.toByteArray()).joinToString(""){"%02x".format(it)}
    val raw=ZylodApp.instance.securePrefs.getString(k,null)
    val saved=raw?.let{ApiClient.json.decodeFromString(PrivateAddressDraft.serializer(),it)}?:PrivateAddressDraft()
    val pair=current(service,me.id)
    if(!active(g))return@launch
    storeKey=k;api=service;owner=me.id
    val rows=pair?.second.orEmpty();val selected=rows.singleOrNull{it.id==target.id}
    val problem=when{saved.pending!=null->AddressProblem.Unknown;saved.receipt!=null->null;pair==null->AddressProblem.Unavailable
     target.kind=="edit"&&selected==null->AddressProblem.Missing;pair.first.isEmpty()->AddressProblem.Unsupported;else->null}
    _s.value=EditorUi(busy=false,read=pair!=null,version=pair?.first,book=rows,original=selected,saved=saved,issue=problem,currentConfirmed=matchesCurrent(saved.receipt,rows,pair!=null))
   }catch(e:CancellationException){throw e}catch(_:Exception){if(g==generation)setIssue(if(active(g))AddressProblem.Unavailable else AddressProblem.Login)}
  }
 }
 private fun matchesCurrent(r:AddressReceipt?,rows:List<AddressDto>,read:Boolean):Boolean{
  if(r==null||!read)return false
  val row=rows.singleOrNull{it.id==r.addressId}
  return if(r.deleted==true)row==null else row?.revision==r.revision&&row.isDefault==r.isDefault
 }
 private fun editable(s:EditorUi)=active(generation)&&!s.busy&&s.read&&!s.version.isNullOrBlank()&&!s.needsRefresh&&s.saved.pending==null&&s.saved.receipt==null&&(target.kind=="create"||target.kind=="edit"&&s.original!=null)
 fun edit(key:String,value:String){
  val s=_s.value;if(!editable(s)||key !in addressCaps||value.length>addressCaps.getValue(key))return
  val edits=if(value==addressFields(s.original)[key])s.saved.edits-key else s.saved.edits+(key to value)
  val n=s.saved.copy(edits=edits)
  if(persist(n))_s.value=s.copy(saved=n,reviewed=null,issue=null,badField=null) else _s.value=s.copy(issue=AddressProblem.Storage)
 }
 fun setDefault(yes:Boolean){val s=_s.value;if(!editable(s)||s.original?.isDefault==true)return;val n=s.saved.copy(makeDefault=yes)
  if(persist(n))_s.value=s.copy(saved=n,reviewed=null,issue=null) else _s.value=s.copy(issue=AddressProblem.Storage)}
 fun review(action:String){
  val s=_s.value;if(!editable(s))return
  if(action!=target.kind && !(target.kind=="edit"&&action in setOf("default","delete")))return
  val bad=if(action in setOf("create","edit"))inputIssue(s.fields)else null
  if(bad!=null){_s.value=s.copy(issue=AddressProblem.InvalidForm,badField=bad);return}
  val b=reviewedAction(action,s.original,s.version!!,s.saved.edits,s.saved.makeDefault)
  _s.value=s.copy(reviewed=b,issue=if(b==null)AddressProblem.NoChange else null,badField=null)
 }
 fun cancelReview(){val s=_s.value;if(!s.busy&&s.saved.pending==null)_s.value=s.copy(reviewed=null)}
 fun send(recover:Boolean=false){
  val s=_s.value;val service=api?:return;val me=owner?:return;val g=generation;if(!active(g)||s.busy||s.saved.receipt!=null)return
  val existing=s.saved.pending
  if(recover && existing==null || !recover && existing!=null && !s.canRetry)return
  val attempt=existing?:run{val b=s.reviewed?:return;FrozenAddress(UUID.randomUUID().toString(),b)}
  val local=s.saved.copy(pending=attempt)
  if(!persist(local,true)){_s.update{it.copy(issue=AddressProblem.Storage)};return}
  _s.value=s.copy(busy=true,saved=local,reviewed=null,canRetry=false,issue=null)
  task=viewModelScope.launch{
   try{
    val body=attempt.body.copy(recoverOnly=recover);val response=service.file(attempt.key,body)
    if(!active(g))return@launch
    val receipt=acceptedAddressReceipt(response.code(),response.body(),body)
    if(receipt!=null){
     val saved=PrivateAddressDraft(receipt=receipt)
     if(!persist(saved,true)){_s.update{it.copy(busy=false,issue=AddressProblem.Unknown)};return@launch}
     val fresh=try{current(service,me)}catch(e:CancellationException){throw e}catch(_:Exception){null}
     if(!active(g))return@launch
     _s.value=EditorUi(busy=false,read=fresh!=null,book=fresh?.second.orEmpty(),version=fresh?.first,original=fresh?.second?.singleOrNull{it.id==target.id},
      saved=saved,currentConfirmed=matchesCurrent(receipt,fresh?.second.orEmpty(),fresh!=null));return@launch
    }
    val code=runCatching{ApiClient.json.parseToJsonElement(response.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
    if(recover && response.code()==409 && code=="filing_not_found"){
     _s.update{it.copy(busy=false,issue=AddressProblem.Absent,canRetry=true)};return@launch
    }
    val definitive=when{
     response.code()==409 && code in setOf("address_changed","address_book_changed")->AddressProblem.Changed
     response.code()==409 && code=="warehouse_address_in_use"->AddressProblem.Linked
     response.code()==400 && code=="invalid_address"->AddressProblem.Refused
     response.code()==404 && code=="address_not_found"->AddressProblem.Missing
     else->null
    }
    if(definitive!=null && !recover){
     val keep=local.copy(pending=null);if(!persist(keep,true)){_s.update{it.copy(busy=false,issue=AddressProblem.Unknown)};return@launch}
     _s.update{it.copy(busy=false,saved=keep,issue=definitive,needsRefresh=true)};return@launch
    }
    _s.update{it.copy(busy=false,issue=if(response.code()==429)AddressProblem.Limited else AddressProblem.Unknown)}
   }catch(e:CancellationException){throw e}catch(_:Exception){if(active(g))_s.update{it.copy(busy=false,issue=AddressProblem.Unknown)}}
  }
 }
 fun acknowledgeReceipt():Boolean{
  val s=_s.value;return active(generation)&&!s.busy&&s.saved.receipt!=null&&s.saved.pending==null&&persist(PrivateAddressDraft(),true)
 }
 fun resetSaved(){
  val s=_s.value
  if(!active(generation)||s.busy||s.saved.pending!=null&&!s.canRetry)return
  // An unsuccessful receipt lookup cannot prove a concurrent delayed POST will never finish.
  // Keep the original key for every uncertain filing; only confirmed receipts can start a fresh form.
  if(s.saved.pending!=null || s.saved.receipt==null)return
  if(persist(PrivateAddressDraft(),true))load()
 }
}
