package com.zylod.wholesale.ui.wishlist

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.BuildConfig
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.contactDigest
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*

internal data class PartnerPick(val id:String,val product:ShelfProduct)
internal data class GrantUi(val owner:String?=null,val host:String?=null,val stage:String="register",val busy:Boolean=true,val issue:String?=null,
 val source:String="wishlist",val collection:String?=null,val folderName:String?=null,val choices:List<PartnerPick> = emptyList(),val selected:Set<String> = emptySet(),val records:List<PartnerGrant> = emptyList(),val selectedGrant:PartnerGrant?=null,
 val next:String?=null,val total:Int?=null,val days:Int=7,val prices:Boolean=false,val proposal:SheetDecision?=null,val preview:SheetPreview?=null,val frozen:FrozenSheetGrant?=null,val receipt:SheetGrantOriginal?=null,val absent:Boolean=false,val last:Boolean=false)
internal class PartnerSheetViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(GrantUi());val state=m.asStateFlow();private var g=0;private var task:Job?=null;private var token:String?=null;private var host="";private var prefix="";private var api:GrantApi?=null;private var saved:SavedShelfApi?=null;private var folders:PrivateCollectionApi?=null
 fun live()=token!=null&&token==SessionManager.token()&&host.isNotBlank()&&host==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun current(i:Int)=g==i&&live()
 val localFixture get()=BuildConfig.DEBUG&&BuildConfig.SERVER_ENDPOINTS.toList()==listOf("http://127.0.0.1:3000")
 private fun problem(code:Int)=when(code){401->"login";403->"denied";404->"missing";409->"changed";429->"throttle";else->"read"}
 private fun stored(k:String)=ZylodApp.instance.securePrefs.getString(k,null)?.let{ApiClient.json.decodeFromString(FrozenSheetGrant.serializer(),it).also{x->require(x.valid()&&x.owner==m.value.owner)}}
 fun leave(){g++;task?.cancel();token=null;host="";prefix="";api=null;saved=null;folders=null;m.value=GrantUi()}
 fun enter(source:String,collection:String?,prepare:Boolean,sheet:String?=null){
   leave();val i=g;m.value=GrantUi(source=source,collection=collection)
   if(source !in setOf("wishlist","collection")||(source=="collection")!=(collection!=null)||collection!=null&&(collection.isBlank()||collection.length>190)||sheet!=null&&(sheet.isBlank()||sheet.length>190)){m.value=m.value.copy(busy=false,issue="scope");return}
   val t=SessionManager.token()?:run{m.value=m.value.copy(busy=false,issue="login");return};token=t
   task=viewModelScope.launch{try{val base=ServerConfig.resolve(ctx).trimEnd('/');if(i!=g||SessionManager.token()!=t)return@launch;host=base
       val w=reviewedOwnerWire(base,t){current(i)};val p=w.create(CurrentProfileApi::class.java).profile();if(!current(i))return@launch
       val o=p.body()?.takeIf{p.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:run{m.value=m.value.copy(busy=false,issue=problem(p.code()));return@launch}
       api=w.create(GrantApi::class.java);saved=w.create(SavedShelfApi::class.java);folders=w.create(PrivateCollectionApi::class.java);prefix="partner_sheet_original_"+contactDigest(base,o)
       m.value=m.value.copy(owner=o,host=base);val f=stored(prefix);m.value=m.value.copy(last=stored(prefix+"_last")!=null)
       when{f!=null->readOriginal(f,i);sheet!=null->register(false,i,sheet);prepare->choices(false,i);else->register(false,i,null)}
   }catch(e:CancellationException){throw e}catch(_:Exception){if(g==i)m.value=m.value.copy(busy=false,issue="read")}}
 }
 private fun launch(block:suspend(Int)->Unit){val s=m.value;if(!live()||s.busy||s.frozen!=null)return;val i=g;task=viewModelScope.launch{try{block(i)}catch(e:CancellationException){throw e}catch(_:Exception){if(current(i))m.value=m.value.copy(busy=false,issue="read")}}}
 private suspend fun register(more:Boolean,i:Int,id:String?){
    val a=api?:return;val s=m.value;val owner=s.owner?:return;val after=s.next.takeIf{more};m.value=s.copy(busy=true,issue=null,stage=if(id==null)"register"else"grant",preview=null,proposal=null)
    val r=a.list(if(id==null)20 else null,after,id);if(!current(i))return
    val w=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner,id)&&!(after!=null&&it.data.next==after)}?.data
    m.value=if(w==null)m.value.copy(busy=false,issue=problem(r.code()),selectedGrant=null)else if(id!=null)m.value.copy(busy=false,selectedGrant=w.rows.single())else m.value.copy(busy=false,records=((if(more)s.records else emptyList())+w.rows).distinctBy{it.id},next=w.next,selectedGrant=null)
 }
 fun list(id:String?=null,more:Boolean=false){launch{if(!more||m.value.next!=null)register(more,it,id)}}
 private suspend fun choices(more:Boolean,i:Int){
    val s=m.value;val o=s.owner?:return;val after=s.next.takeIf{more};m.value=s.copy(stage="pick",busy=true,issue=null,preview=null,proposal=null)
    val rows:List<PartnerPick>;val next:String?;val total:Int;var name:String?=null
    if(s.source=="wishlist"){val r=saved!!.list("wishlist",20,after);if(!current(i))return;val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(o,"wishlist")}?.data
        if(p==null){m.value=m.value.copy(busy=false,issue=problem(r.code()));return};rows=p.rows.map{PartnerPick(it.id,it.product!!)};next=p.next;total=p.totalMatching
    }else{val folder=s.collection?:return;val r=folders!!.members(folder,20,after);if(!current(i))return;val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(o,folder)}?.data
        if(p==null){m.value=m.value.copy(busy=false,issue=problem(r.code()));return};rows=p.rows.map{PartnerPick(it.id,it.product)};next=p.next;total=p.totalMatching;name=p.collection.name}
    if(after!=null&&after==next){m.value=m.value.copy(busy=false,issue="read");return}
    m.value=m.value.copy(busy=false,choices=((if(more)s.choices else emptyList())+rows).distinctBy{it.id},next=next,total=total,folderName=name,selected=if(more)s.selected else emptySet())
 }
 fun pick(more:Boolean=false){launch{if(!more||m.value.next!=null)choices(more,it)}}
 fun choose(x:PartnerPick){val s=m.value;if(!live()||s.busy||s.stage!="pick"||s.choices.none{it==x}||x.product.publication!="published")return
    m.value=s.copy(selected=if(x.id in s.selected)s.selected-x.id else if(s.selected.size<100)s.selected+x.id else s.selected)}
 fun policy(d:Int,prices:Boolean){val s=m.value;if(live()&&!s.busy&&s.stage=="pick"&&d in setOf(1,7,30))m.value=s.copy(days=d,prices=prices)}
 fun preview(revoke:Boolean=false){val s=m.value;val o=s.owner?:return
    val d=if(revoke){val selected=s.selectedGrant?.takeIf{it.status=="active"&&s.stage=="grant"}?:return;SheetDecision(o,"revoke",sheetId=selected.id)}
      else {if(s.stage!="pick"||shareableOrigin(host,localFixture)==null)return;SheetDecision(o,"issue",s.source,s.collection,s.selected.toList(),s.days,s.prices)}
    val body=d.intent()?:return;launch{i->m.value=s.copy(busy=true,issue=null,preview=null,proposal=null);val r=api!!.preview(body);if(!current(i))return@launch
        val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(d)}?.data
        m.value=if(p==null)m.value.copy(busy=false,issue=problem(r.code()))else m.value.copy(busy=false,stage="review",preview=p,proposal=d)}
 }
 private suspend fun readOriginal(f:FrozenSheetGrant,i:Int){
    val a=api?:return;m.value=m.value.copy(stage="receipt",frozen=f,busy=true,preview=null,proposal=null,receipt=null,issue=null)
    try{val r=a.original(f.key);if(!current(i))return;val v=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data)}?.data
        val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
        val absent=v==null&&r.code()==404&&code=="PARTNER_ORIGINAL_NOT_FOUND"&&stored(prefix)==f
        m.value=m.value.copy(busy=false,receipt=v,absent=absent,issue=if(v==null&&!absent)"original"else null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(current(i))m.value=m.value.copy(busy=false,issue="original")}}
 fun recover(last:Boolean=false){val s=m.value;if(!live()||s.busy)return;val f=runCatching{s.frozen?:if(last)stored(prefix+"_last")else stored(prefix)}.getOrNull()?:return;val i=g;task=viewModelScope.launch{readOriginal(f,i)}}
 fun file(){val s=m.value;val p=s.preview?:return;val d=s.proposal?:return;val f=FrozenSheetGrant.from(d,p)?:return;val body=d.intent()?:return
    if(!live()||s.stage!="review"||s.busy||s.frozen!=null||f.owner!=s.owner)return
    val ok=runCatching{stored(prefix)==null&&ZylodApp.instance.securePrefs.edit().putString(prefix,ApiClient.json.encodeToString(FrozenSheetGrant.serializer(),f)).commit()}.getOrDefault(false)
    if(!ok){m.value=s.copy(issue="storage");return};val i=g;m.value=s.copy(busy=true,stage="receipt",frozen=f,preview=null,proposal=null,receipt=null,issue=null)
    task=viewModelScope.launch{try{val r=api!!.file(f.key,GrantRequest(body,p.reviewKey));if(!current(i))return@launch
        val v=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data)}?.data;if(v==null)readOriginal(f,i)else m.value=m.value.copy(busy=false,receipt=v)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(current(i))readOriginal(f,i)}}}
 fun withActiveLink(id:String,ready:(String)->Unit){val s=m.value;val o=s.owner?:return;if(!live()||s.busy||shareableOrigin(host,localFixture)==null)return
    if(!(s.receipt?.sheetId==id&&s.receipt.currentStatus=="active"||s.selectedGrant?.id==id&&s.selectedGrant.status=="active"))return
    val i=g;m.value=s.copy(busy=true,issue=null);task=viewModelScope.launch{try{val r=api!!.selected(id);if(!current(i))return@launch
        val v=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(o,id)}?.data;val link=v?.linkToken?.let{partnerUrl(host,it,localFixture)}
        m.value=m.value.copy(busy=false,issue=if(link==null)"inactive"else null);if(link!=null&&current(i))ready(link)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(current(i))m.value=m.value.copy(busy=false,issue="read")}}}
 fun finish(){val s=m.value;val f=s.frozen?:return;if(!live()||s.busy||s.receipt==null&&!s.absent)return
    val ok=runCatching{val old=stored(prefix);require(old==null||old==f);val p=ZylodApp.instance.securePrefs.edit().remove(prefix);if(s.receipt!=null)p.putString(prefix+"_last",ApiClient.json.encodeToString(FrozenSheetGrant.serializer(),f));p.commit()}.getOrDefault(false)
    if(ok)enter(s.source,s.collection,false)else m.value=s.copy(issue="storage")}
 fun back(){val s=m.value;if(s.busy)return;when{s.frozen!=null->finish();s.stage=="review"->m.value=s.copy(stage=if(s.proposal?.action=="revoke")"grant"else"pick",proposal=null,preview=null,issue=null)
    s.stage!="register"->list()}}
}
