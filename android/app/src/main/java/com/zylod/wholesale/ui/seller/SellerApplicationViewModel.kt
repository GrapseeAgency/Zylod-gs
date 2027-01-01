package com.zylod.wholesale.ui.seller

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.*
import com.zylod.wholesale.ui.finance.*
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*

internal data class ApplicantUi(val owner:String?=null,val book:AppBook?=null,val records:List<AppDoc> = emptyList(),val next:String?=null,val id:String?=null,
 val fields:ApplicantFields=ApplicantFields(),val banks:List<BankRefRow>?=null,val docType:String="trade_license",val stage:String="landing",val busy:Boolean=true,val issue:String?=null,
 val image:Bitmap?=null,val mime:String?=null,val bytes:Int?=null,val preview:AppPreview?=null,val frozen:AppFrozen?=null,val original:AppOriginal?=null,val absent:Boolean=false,val last:Boolean=false)
internal class SellerApplicationViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ApplicantUi());val state=m.asStateFlow();private var seq=0;private var task:Job?=null;private var token:String?=null;private var origin="";private var slot="";private var a:SellerApplicantApi?=null;private var bank:BankRefApi?=null;private var picture:ByteArray?=null
 fun live()=token!=null&&token==SessionManager.token()&&origin.isNotBlank()&&origin==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun current(i:Int)=seq==i&&live()
 private fun clearImage(){picture?.fill(0);picture=null}
 fun leave(){seq++;task?.cancel();clearImage();origin="";slot="";token=null;a=null;bank=null;m.value=ApplicantUi()}
 override fun onCleared(){leave();super.onCleared()}
 private fun err(code:Int,body:String?=null):String{val tag=runCatching{ApiClient.json.parseToJsonElement(body.orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
    return when(tag){"ALREADY_SUPPLIER"->"supplier";"VERIFIED_MOBILE_REQUIRED"->"phone";"SELLER_POLICIES_UNAVAILABLE"->"policies";"PRIVATE_REVIEW_STORAGE_UNAVAILABLE"->"storage";"APPLICATION_CLOSED"->"closed";"EXISTING_SUPPLIER_PROFILE_REQUIRES_REVIEW"->"existing";else->when(code){401->"login";403->"denied";404->"missing";409->"changed";413,415->"file";422->"fields";429->"throttle";else->"read"}}}
 private fun saved(key:String):AppFrozen?=ZylodApp.instance.securePrefs.getString(key,null)?.let{ApiClient.json.decodeFromString(AppFrozen.serializer(),it).also{f->require(f.valid()&&f.owner==m.value.owner)}}
 fun enter(mode:String="landing",id:String?=null){leave();val i=seq;m.value=ApplicantUi(stage=mode,id=id)
    if(mode !in setOf("landing","fields","documents","history")||id!=null&&(mode!="history"||id.isBlank()||id.length>190)){m.value=m.value.copy(busy=false,issue="missing");return}
    val t=SessionManager.token()?:kotlin.run{m.value=m.value.copy(busy=false,issue="login");return};token=t
    task=viewModelScope.launch{try{val h=ServerConfig.resolve(ctx).trimEnd('/');if(seq!=i||SessionManager.token()!=t)return@launch;origin=h
       val w=reviewedOwnerWire(h,t){current(i)};val p=w.create(CurrentProfileApi::class.java).profile();if(!current(i))return@launch;val o=p.body()?.takeIf{p.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:kotlin.run{m.value=m.value.copy(busy=false,issue=err(p.code()));return@launch}
       a=w.create(SellerApplicantApi::class.java);bank=w.create(BankRefApi::class.java);slot="seller_application_original_"+contactDigest(h,o);m.value=m.value.copy(owner=o);m.value=m.value.copy(last=saved(slot+"_last")!=null)
       val f=saved(slot);if(f!=null)original(f,i)else fetch(i,true)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(seq==i)m.value=m.value.copy(busy=false,issue="read")}}
 }
 private suspend fun fetch(i:Int,first:Boolean){
   val s=m.value;val o=s.owner?:return;val api=a?:return;val cursor=if(first)null else s.next?:return
   val r=api.book(if(s.id==null)20 else null,cursor,s.id);if(!current(i))return
   val b=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(o,s.id)&&(cursor==null||it.data.next!=cursor)}?.data
   if(b==null){m.value=s.copy(busy=false,book=null,records=emptyList(),next=null,issue=err(r.code(),r.errorBody()?.string()));return}
   val v=b.application;val fields=if(first&&v!=null)ApplicantFields(v.companyName,v.ownerName,v.businessType,v.district,v.area,v.bankReferenceId)else s.fields
   var stage=if(s.id!=null)"exact"else s.stage;if(stage in setOf("fields","documents")&&!b.canReview())stage="landing"
   if(stage=="documents"&&!fields.valid())stage="fields"
   m.value=s.copy(busy=false,book=b,records=((if(first)emptyList()else s.records)+b.documents).distinctBy{it.id},next=b.next,fields=fields,stage=stage,issue=null)
   if(stage=="documents")banks(i)
 }
 private fun launchStep(f:suspend(Int)->Unit){val s=m.value;if(!live()||s.busy||s.frozen!=null)return;val i=seq;task=viewModelScope.launch{try{f(i)}catch(e:CancellationException){throw e}catch(_:Exception){if(current(i))m.value=m.value.copy(busy=false,issue="read")}}}
 fun nextHistory(){if(m.value.next==null)return;launchStep{i->m.value=m.value.copy(busy=true);fetch(i,false)}}
 fun fields(x:ApplicantFields){val s=m.value;if(live()&&!s.busy&&s.stage in setOf("landing","fields")&&s.book?.canReview()==true&&s.frozen==null)m.value=s.copy(fields=x,issue=null)}
 fun begin(){val s=m.value;if(live()&&!s.busy&&s.book?.canReview()==true&&s.frozen==null)m.value=s.copy(stage="fields",issue=null)}
 fun documents(){val s=m.value;if(!live()||s.busy||s.stage!="fields"||s.frozen!=null)return;if(!s.fields.valid()){m.value=s.copy(issue="fields");return};launchStep{i->m.value=s.copy(stage="documents",busy=true,issue=null);banks(i)}}
 private suspend fun banks(i:Int){val r=try{bank?.book()}catch(e:CancellationException){throw e}catch(_:Exception){null};if(!current(i))return
    val records=r?.body()?.takeIf{r.isSuccessful&&it.success}?.data?.let(::checkedBankRows)
    m.value=m.value.copy(banks=records,busy=false)}
 fun chooseBank(id:String?){val s=m.value;if(live()&&!s.busy&&s.stage=="documents"&&(id==null||s.banks?.any{it.id==id}==true))m.value=s.copy(fields=s.fields.copy(bank=id),preview=null,issue=null)}
 fun chooseType(t:String){val s=m.value;if(!live()||s.busy||s.stage!="documents"||t !in sellerRequiredDocs||s.book?.application==null&&t!="trade_license")return;clearImage();m.value=s.copy(docType=t,image=null,mime=null,bytes=null,preview=null,issue=null)}
 fun chooseImage(uri:Uri?){val s=m.value;val v=s.book?:return;if(uri==null||uri.scheme!="content"||s.stage!="documents"||!v.canReview())return
   launchStep{i->clearImage();m.value=s.copy(busy=true,image=null,mime=null,bytes=null,preview=null,issue=null)
      val b=withContext(Dispatchers.IO){ctx.contentResolver.openInputStream(uri)?.use{readTaxImage(it,v.maximumBytesPerImage)}};if(!current(i)){b?.fill(0);return@launchStep}
      val mime=b?.let(::evidenceMime);val bitmap=b?.takeIf{mime in v.acceptedMimeTypes}?.let{withContext(Dispatchers.Default){boundedPrivateImage(it)}};if(!current(i)){b?.fill(0);return@launchStep}
      if(b==null||mime==null||bitmap==null){b?.fill(0);m.value=m.value.copy(busy=false,issue="file");return@launchStep};picture=b;m.value=m.value.copy(busy=false,image=bitmap,mime=mime,bytes=b.size)}
 }
 fun preview(lang:String){val s=m.value;val v=s.book?:return;val b=picture?:return;val i=appIntent(v,s.fields,lang,s.docType,b)?:return
   launchStep{g->m.value=s.copy(busy=true,issue=null);val r=a!!.preview(i);if(!current(g))return@launchStep
       val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(v,i)}?.data;m.value=m.value.copy(busy=false,stage=if(p==null)"documents"else"review",preview=p,issue=if(p==null)err(r.code(),r.errorBody()?.string())else null)}
 }
 fun submit(privateConsent:Boolean,policiesConsent:Boolean,roleConsent:Boolean){
   val s=m.value;val v=s.book?:return;val p=s.preview?:return;val b=picture?:return
   if(!live()||s.busy||s.stage!="review"||s.frozen!=null||!privateConsent||!policiesConsent||!roleConsent)return
   val f=AppFrozen.create(v,p,p.intent)?:return;val i=seq;val api=a?:return;val copy=b.copyOf()
   m.value=s.copy(busy=true);task=viewModelScope.launch{try{
      val source=api.book(1);if(!current(i))return@launch;val new=source.body()?.takeIf{source.isSuccessful&&it.success&&it.data.valid(f.owner)}?.data
      val offered=if(new?.canReview()==true)api.preview(p.intent)else null;if(!current(i))return@launch
      if(new==null||offered?.body()?.takeIf{offered.isSuccessful&&it.success&&it.data.valid(new,p.intent)}?.data!=p){m.value=m.value.copy(busy=false,stage="documents",preview=null,book=new?:v,issue="changed");return@launch}
      val stored=runCatching{saved(slot)==null&&ZylodApp.instance.securePrefs.edit().putString(slot,ApiClient.json.encodeToString(AppFrozen.serializer(),f)).commit()}.getOrDefault(false)
      if(!stored){m.value=m.value.copy(busy=false,issue="local");return@launch}
      clearImage();m.value=m.value.copy(frozen=f,stage="original",mime=null,image=null,bytes=null,preview=null)
      try{val reply=api.submit(f,new,p,p.intent,copy);if(!current(i))return@launch;val receipt=reply.body()?.takeIf{reply.isSuccessful&&it.success&&it.data.matches(f)}?.data
         if(receipt!=null){m.value=m.value.copy(busy=false,original=receipt);return@launch}
      }catch(e:CancellationException){throw e}catch(_:Exception){}
      if(current(i))original(f,i)
   }catch(e:CancellationException){throw e}catch(_:Exception){if(current(i)){if(m.value.frozen==f)original(f,i)else m.value=m.value.copy(busy=false,issue="read")}}finally{copy.fill(0)}}
 }
 private suspend fun original(f:AppFrozen,i:Int){val api=a?:return;m.value=m.value.copy(frozen=f,stage="original",original=null,image=null,busy=true,absent=false,issue=null)
    try{val r=api.original(f.key);if(!current(i))return;val orig=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.matches(f)}?.data;m.value=m.value.copy(busy=false,original=orig,absent=r.code()==404,issue=if(orig==null&&r.code()!=404)"read"else null)}
    catch(e:CancellationException){throw e}catch(_:Exception){if(current(i))m.value=m.value.copy(busy=false,issue="read")}}
 fun recover(previous:Boolean=false){val s=m.value;if(!live()||s.busy)return;val f=(if(previous)runCatching{saved(slot+"_last")}.getOrNull()else s.frozen)?:return;val i=seq;task=viewModelScope.launch{original(f,i)}}
 fun finish(){val s=m.value;val f=s.frozen?:return;if(!live()||s.busy||s.original==null&&!s.absent)return
    val yes=runCatching{val old=saved(slot);require(old==null||old==f);val ed=ZylodApp.instance.securePrefs.edit().remove(slot);if(s.original!=null)ed.putString(slot+"_last",ApiClient.json.encodeToString(AppFrozen.serializer(),f));ed.commit()}.getOrDefault(false)
    if(yes)enter()else m.value=s.copy(issue="local")}
 fun back(){val s=m.value;if(s.busy||s.frozen!=null)return;when(s.stage){"fields"->m.value=s.copy(stage="landing",issue=null);"documents"->m.value=s.copy(stage="fields",issue=null);"review"->m.value=s.copy(stage="documents",preview=null,issue=null);"image"->m.value=s.copy(stage="exact",image=null);else->enter()}}
 fun openImage(){val s=m.value;val doc=s.records.singleOrNull()?.takeIf{it.id==s.id}?:return;if(s.stage!="exact")return
    launchStep{i->m.value=s.copy(busy=true);val r=a!!.privateImage(doc.id);if(!current(i)){r.body()?.close();return@launchStep}
      val image=withContext(Dispatchers.IO){r.body()?.use{body->if(!r.isSuccessful||r.headers()["Cache-Control"]?.contains("no-store")!=true||body.contentType()?.let{it.type+"/"+it.subtype}!=doc.mimeType)return@use null
         val b=body.byteStream().use{readTaxImage(it,taxFileMax)}?:return@use null;try{if(b.size==doc.byteLength&&evidenceMime(b)==doc.mimeType)boundedPrivateImage(b)else null}finally{b.fill(0)}}}
      if(current(i))m.value=m.value.copy(busy=false,stage=if(image==null)"exact"else"image",image=image,issue=if(image==null)"file"else null)}
 }
}
