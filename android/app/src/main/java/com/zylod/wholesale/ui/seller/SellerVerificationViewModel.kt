package com.zylod.wholesale.ui.seller

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.*
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*

internal data class SellerDocUi(val page:String="overview",val owner:String?=null,val type:String?=null,val id:String?=null,val register:SellerDocRegister?=null,
 val rows:List<SellerDoc> = emptyList(),val next:String?=null,val stage:String="register",val busy:Boolean=true,val error:String?=null,
 val mime:String?=null,val bytes:Int?=null,val image:Bitmap?=null,val pending:PendingSellerDoc?=null,val original:SellerDocOriginal?=null,val absent:Boolean=false,val previous:Boolean=false)
internal class SellerVerificationViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(SellerDocUi());val state=m.asStateFlow();private var seq=0;private var task:Job?=null;private var token:String?=null;private var base="";private var slot="";private var api:SellerVerificationApi?=null;private var content:ByteArray?=null
 fun live()=token!=null&&token==SessionManager.token()&&base.isNotBlank()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun ok(i:Int)=i==seq&&live()
 private fun forget(){content?.fill(0);content=null}
 fun leave(){seq++;task?.cancel();forget();token=null;base="";slot="";api=null;m.value=SellerDocUi()}
 private fun stale(code:Int)=when(code){401->"login";403->"role";404->"missing";409->"changed";413->"large";415,422->"format";429->"throttle";503->"unavailable";else->"read"}
 private fun stored(key:String):PendingSellerDoc?=ZylodApp.instance.securePrefs.getString(key,null)?.let{ApiClient.json.decodeFromString(PendingSellerDoc.serializer(),it).also{p->require(p.valid()&&p.review.ownerId==m.value.owner)}}
 fun enter(page:String,type:String?,id:String?){
   leave();val i=seq;m.value=SellerDocUi(page=page,type=type,id=id)
   if(page !in setOf("overview","archive","upload","badge")||type!=null&&type !in sellerDocTypes||id!=null&&(id.isBlank()||id.length>190)){m.value=m.value.copy(busy=false,error="scope");return}
   val t=SessionManager.token()?:kotlin.run{m.value=m.value.copy(busy=false,error="login");return};token=t
   task=viewModelScope.launch{try{val h=ServerConfig.resolve(ctx).trimEnd('/');if(seq!=i||SessionManager.token()!=t)return@launch;base=h
      val w=reviewedOwnerWire(h,t){ok(i)};val rr=w.create(CurrentProfileApi::class.java).profile();if(!ok(i))return@launch;val o=rr.body()?.takeIf{rr.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:kotlin.run{m.value=m.value.copy(busy=false,error=stale(rr.code()));return@launch}
      slot="seller_private_doc_"+contactDigest(h,o);api=w.create(SellerVerificationApi::class.java);m.value=m.value.copy(owner=o)
      val f=stored(slot);m.value=m.value.copy(previous=stored(slot+"_last")!=null);if(f!=null)recoverOriginal(f,i)else read(i,false)
   }catch(e:CancellationException){throw e}catch(_:Exception){if(seq==i)m.value=m.value.copy(busy=false,error="read")}}
 }
 private fun launchAction(f:suspend(Int)->Unit){if(!live()||m.value.busy||m.value.pending!=null)return;val i=seq;task=viewModelScope.launch{try{f(i)}catch(e:CancellationException){throw e}catch(_:Exception){if(ok(i))m.value=m.value.copy(busy=false,error="read")}}}
 private suspend fun read(i:Int,more:Boolean){
   val s=m.value;val o=s.owner?:return;val api=api?:return;val after=s.next.takeIf{more};val r=api.read(s.type,if(s.id==null)20 else null,after,s.id);if(!ok(i))return
   val v=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(o,s.type,s.id)&&(after==null||it.data.next!=after)&&(!more||it.data.supplierProfileId==s.register?.supplierProfileId)}?.data
   m.value=if(v==null)s.copy(busy=false,error=stale(r.code()),rows=emptyList(),register=null)else s.copy(busy=false,error=null,register=v,rows=((if(more)s.rows else emptyList())+v.rows).distinctBy{it.id},next=v.next,stage=if(s.id!=null)"detail"else if(s.page=="upload")"select"else"register")
 }
 fun next(){val s=m.value;if(s.next==null||s.id!=null)return;launchAction{i->m.value=s.copy(busy=true);read(i,true)}}
 private fun checkedBitmap(data:ByteArray):Bitmap?{
   val o=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(data,0,data.size,o)
   if(o.outWidth<=0||o.outHeight<=0||o.outWidth.toLong()*o.outHeight>24_000_000L)return null
   var scale=1;while(maxOf(o.outWidth,o.outHeight)/scale>1400)scale*=2
   return BitmapFactory.decodeByteArray(data,0,data.size,BitmapFactory.Options().apply{inSampleSize=scale})
 }
 fun pick(uri:Uri?){if(uri==null)return;val s=m.value;val v=s.register?:return;if(uri.scheme!="content"||s.type==null||s.stage!="select"||!v.privateStorageAvailable)return
   launchAction{i->forget();m.value=s.copy(busy=true,error=null,mime=null,bytes=null,image=null)
      val b=withContext(Dispatchers.IO){ctx.contentResolver.openInputStream(uri)?.use{readTaxImage(it,v.maximumBytes)}};if(!ok(i)){b?.fill(0);return@launchAction}
      val mime=b?.let(::evidenceMime);val bitmap=b?.takeIf{mime in v.acceptedMimeTypes}?.let{withContext(Dispatchers.Default){checkedBitmap(it)}};if(!ok(i)){b?.fill(0);return@launchAction}
      if(b==null||mime==null||bitmap==null){b?.fill(0);m.value=m.value.copy(busy=false,error="format");return@launchAction}
      content=b;m.value=m.value.copy(busy=false,mime=mime,bytes=b.size,image=bitmap,error=null)}
 }
 fun review(){val s=m.value;val v=s.register?:return;if(!live()||s.busy||s.stage!="select"||s.type==null||content==null||!v.privateStorageAvailable)return
    m.value=s.copy(stage="review",error=null)}
 fun cancelReview(){val s=m.value;if(!s.busy&&s.pending==null)m.value=s.copy(stage="select",error=null)}
 fun submit(confirmed:Boolean){
   val s=m.value;val v=s.register?:return;val b=content?:return;val review=v.reviews.singleOrNull()?:return
   if(!confirmed||!live()||s.busy||s.stage!="review"||s.pending!=null)return
   val f=PendingSellerDoc.from(v,review,b)?:return
   val i=seq;val a=api?:return;val data=b.copyOf();m.value=s.copy(busy=true,error=null)
   task=viewModelScope.launch{try{
      val fresh=a.read(s.type,1);if(!ok(i))return@launch
      val now=fresh.body()?.takeIf{fresh.isSuccessful&&it.success&&it.data.valid(f.review.ownerId,s.type,null)}?.data
      if(now==null||!now.privateStorageAvailable||now.reviews.singleOrNull()!=review){forget();m.value=m.value.copy(busy=false,stage="select",mime=null,bytes=null,image=null,error="changed");return@launch}
      val wrote=runCatching{stored(slot)==null&&ZylodApp.instance.securePrefs.edit().putString(slot,ApiClient.json.encodeToString(PendingSellerDoc.serializer(),f)).commit()}.getOrDefault(false)
      if(!wrote){m.value=m.value.copy(busy=false,error="storage");return@launch}
      forget();m.value=m.value.copy(pending=f,image=null,mime=null,bytes=null,stage="original")
      try{val r=a.submit(f,data);if(!ok(i))return@launch
        val orig=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.matches(f)}?.data;if(orig!=null){m.value=m.value.copy(original=orig,busy=false);return@launch}
      }catch(e:CancellationException){throw e}catch(_:Exception){}
      if(ok(i))recoverOriginal(f,i)
   }catch(e:CancellationException){throw e}catch(_:Exception){if(ok(i)){if(m.value.pending==f)recoverOriginal(f,i)else m.value=m.value.copy(busy=false,error="read")}}finally{data.fill(0)}}
 }
 private suspend fun recoverOriginal(f:PendingSellerDoc,i:Int){val a=api?:return;m.value=m.value.copy(pending=f,stage="original",original=null,image=null,busy=true,absent=false,error=null)
   try{val r=a.original(f.key);if(!ok(i))return;val b=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.matches(f)}?.data
      m.value=m.value.copy(busy=false,original=b,absent=r.code()==404,error=if(b==null&&r.code()!=404)"original"else null)
   }catch(e:CancellationException){throw e}catch(_:Exception){if(ok(i))m.value=m.value.copy(busy=false,error="original")}}
 fun recover(last:Boolean=false){val s=m.value;if(!live()||s.busy)return;val f=(if(last)runCatching{stored(slot+"_last")}.getOrNull() else s.pending)?:return;val i=seq;task=viewModelScope.launch{recoverOriginal(f,i)}}
 fun finish(){val s=m.value;val f=s.pending?:return;if(!live()||s.busy||s.original==null&&!s.absent)return
    val ok=runCatching{val old=stored(slot);require(old==null||old==f);val ed=ZylodApp.instance.securePrefs.edit().remove(slot);if(s.original!=null)ed.putString(slot+"_last",ApiClient.json.encodeToString(PendingSellerDoc.serializer(),f));ed.commit()}.getOrDefault(false)
    if(ok)enter("overview",null,null)else m.value=s.copy(error="storage")}
 fun openFile(){val s=m.value;val doc=s.rows.singleOrNull()?:return;if(s.stage!="detail"||doc.id!=s.id||doc.privateFileRoute==null)return
    launchAction{i->m.value=s.copy(busy=true,image=null,error=null);val r=api!!.privateImage(doc.id);if(!ok(i)){r.body()?.close();return@launchAction}
      val b=withContext(Dispatchers.IO){r.body()?.use{body->
        val mime=body.contentType()?.let{it.type+"/"+it.subtype};if(!r.isSuccessful||mime !in taxImageTypes||body.contentLength()>taxFileMax.toLong()||r.headers()["Cache-Control"]?.contains("no-store")!=true)return@use null
        val data=body.byteStream().use{readTaxImage(it,taxFileMax)}?:return@use null
        if(evidenceMime(data)!=mime||doc.byteLength!=null&&doc.byteLength!=data.size.toLong()){data.fill(0);null}else data
      }}
      val decoded=b?.let{try{withContext(Dispatchers.Default){checkedBitmap(it)}}finally{it.fill(0)}};if(!ok(i))return@launchAction
      m.value=m.value.copy(busy=false,image=decoded,stage=if(decoded==null)"detail"else"image",error=if(decoded==null)"file"else null)}
 }
 fun closeFile(){if(!m.value.busy)m.value=m.value.copy(image=null,stage="detail",error=null)}
}
