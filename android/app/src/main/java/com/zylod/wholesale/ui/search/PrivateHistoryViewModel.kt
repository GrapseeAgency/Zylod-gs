package com.zylod.wholesale.ui.search

import android.content.Context
import android.content.SharedPreferences
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.contactDigest
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

@Serializable private data class GuestRecents(val items:List<String> = emptyList())
internal data class PrivateHistoryState(val kind:String="search",val wireOutcome:String?=null,val owner:String?=null,val guest:Boolean=false,val busy:Boolean=true,val problem:String?=null,
 val queries:List<RecordedQuery> = emptyList(),val views:List<ViewedRecord> = emptyList(),val type:String?=null,val next:String?=null,val total:Int?=null,val retention:Int?=null,
 val period:String="all",val anchor:String?=null,val selected:String?=null,val search:RecordedQuery?=null,val view:ViewedRecord?=null,val preview:ClearReview?=null,val frozen:FrozenClear?=null,val receipt:HistoryClearOriginal?=null,val absent:Boolean=false,val last:Boolean=false,
 val local:List<String> = emptyList(),val guestItem:String?=null,val guestReview:List<String>?=null,val guestCleared:Int?=null)
internal class PrivateHistoryViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(PrivateHistoryState());val state=m.asStateFlow()
 private var job:Job?=null;private var g=0;private var token:String?=null;private var host="";private var api:PrivateHistoryApi?=null;private var pref=""
 fun live()=token!=null&&token==SessionManager.token()&&host.isNotEmpty()&&host==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun active(i:Int)=g==i&&live()
 fun leave(){g++;job?.cancel();token=null;host="";api=null;pref="";m.value=PrivateHistoryState()}
 private fun cause(n:Int)=when(n){401->"login";403->"denied";404->"missing";429->"limited";else->"read"}
 private fun code(r:retrofit2.Response<*>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 private val guestPrefs:SharedPreferences get()=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
 private fun guestItems()=guestPrefs.getString("native_search_recent",null)?.let{ApiClient.json.decodeFromString(GuestRecents.serializer(),it).items.filter{q->q.isNotBlank()&&q.length<=200}.distinct().take(8)}.orEmpty()
 private fun stored(k:String)=ZylodApp.instance.securePrefs.getString(k,null)?.let{ApiClient.json.decodeFromString(FrozenClear.serializer(),it).also{v->require(v.valid()&&v.input.ownerId==m.value.owner&&v.input.kind==m.value.kind)}}
 fun enter(kind:String,id:String?=null,clearAll:Boolean=false,type:String?=null){
    leave();val i=g;m.value=PrivateHistoryState(kind=kind,type=type)
    if(kind !in historyKinds||id!=null&&(clearAll||id.isBlank()||id.length>190)||type!=null&&(kind!="search"||type !in searchKinds)){m.value=m.value.copy(busy=false,problem="scope");return}
    val t=SessionManager.token();if(t==null){val local=if(kind=="search")runCatching{guestItems()}.getOrDefault(emptyList())else emptyList()
        m.value=PrivateHistoryState(kind=kind,guest=true,busy=false,local=local,guestReview=if(clearAll&&kind=="search")local else null,problem=if(id!=null||kind=="viewed")"login"else null);return}
    token=t;job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(i!=g||SessionManager.token()!=t)return@launch;host=b
        val w=isolatedEditWire(b,t){active(i)};val p=w.create(CurrentProfileApi::class.java).profile();if(!active(i))return@launch
        val owner=p.body()?.takeIf{p.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:run{m.value=m.value.copy(busy=false,problem=cause(p.code()));return@launch}
        val a=w.create(PrivateHistoryApi::class.java);api=a;pref="private_history_original_"+contactDigest(b,owner+"|"+kind);m.value=m.value.copy(owner=owner)
        val f=stored(pref);m.value=m.value.copy(frozen=f,last=stored(pref+"_last")!=null)
        when{f!=null->readOriginal(a,i,f);clearAll->preview(a,i,null);else->window(a,i,id,null,type)}
    }catch(e:CancellationException){throw e}catch(_:Exception){if(i==g)m.value=m.value.copy(busy=false,problem="read")}}
 }
 private suspend fun window(a:PrivateHistoryApi,i:Int,id:String?,after:String?,type:String?){
    val s=m.value;val owner=s.owner?:return
    m.value=s.copy(busy=true,selected=id,search=null,view=null,preview=null,problem=null,type=type)
    try{val limit=if(id==null)20 else null
        if(s.kind=="search"){
            val r=a.searches(limit,after,id,type);if(!active(i))return;val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.meta.valid(owner,"search",it.data.size)&&it.data.all{v->v.valid(owner,type,id)}&&it.data.distinctBy{v->v.id}.size==it.data.size}
            if(p==null||after!=null&&p.meta.next==after||id!=null&&p.data.size!=1){m.value=m.value.copy(busy=false,problem=cause(r.code()));return}
            m.value=if(id!=null)m.value.copy(busy=false,search=p.data.single())else m.value.copy(busy=false,queries=((if(after==null)emptyList()else s.queries)+p.data).distinctBy{it.id},next=p.meta.next,total=p.meta.totalMatching,retention=p.meta.retentionLimit)
        }else{
            val period=if(id!=null)"all"else s.period;val anchor=s.anchor.takeIf{after!=null};val r=a.views(limit,after,id,period,anchor);if(!active(i))return;val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.meta.valid(owner,"viewed",it.data.size)&&it.meta.window?.valid(period,anchor)==true&&it.data.all{v->v.valid(id)}&&it.data.distinctBy{v->v.id}.size==it.data.size}
            if(p==null||after!=null&&p.meta.next==after||id!=null&&p.data.size!=1){m.value=m.value.copy(busy=false,problem=cause(r.code()));return}
            m.value=if(id!=null)m.value.copy(busy=false,view=p.data.single())else m.value.copy(busy=false,anchor=p.meta.window?.anchorDay,views=((if(after==null)emptyList()else s.views)+p.data).distinctBy{it.id},next=p.meta.next,total=p.meta.totalMatching,retention=p.meta.retentionLimit)
        }
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,problem="read")}}
 fun read(id:String?=null,type:String?=m.value.type,more:Boolean=false){val s=m.value;val a=api?:return
    if(!live()||s.busy||s.frozen!=null||type!=null&&(type !in searchKinds||s.kind!="search")||more&&(s.next==null||type!=s.type))return
    val i=g;job=viewModelScope.launch{window(a,i,id,if(more)s.next else null,type)}
 }
 fun choosePeriod(v:String){val s=m.value;if(!live()||s.busy||s.kind!="viewed"||v !in viewPeriods||s.frozen!=null)return
    m.value=s.copy(period=v,anchor=null,views=emptyList(),next=null,total=null,selected=null,view=null,problem=null);read()}
 fun back(){val s=m.value;if(s.busy)return
    when{s.frozen!=null->{if(s.receipt!=null||s.absent)finish()};s.preview!=null->{m.value=s.copy(preview=null,problem=null);if(s.total==null&&s.selected==null)read()}
        s.guestReview!=null||s.guestCleared!=null->m.value=s.copy(guestReview=null,guestItem=null,guestCleared=null,problem=null)
        s.selected!=null->if(s.total!=null)m.value=s.copy(selected=null,search=null,view=null,problem=null)else read()}
 }
 fun review(id:String?){
    val s=m.value;if(s.busy||s.frozen!=null)return
    if(s.guest&&SessionManager.token()==null&&s.kind=="search"){
       val all=runCatching{guestItems()}.getOrElse{m.value=s.copy(problem="read");return}
       val records=if(id==null)all else all.filter{it==id}
       m.value=s.copy(local=all,guestItem=id,guestReview=records,guestCleared=null,problem=null);return}
    val a=api?:return;if(!live()||id!=null&&id!=s.selected)return;val i=g;job=viewModelScope.launch{preview(a,i,id)}
 }
 private suspend fun preview(a:PrivateHistoryApi,i:Int,id:String?){
    val s=m.value;val owner=s.owner?:return;m.value=s.copy(busy=true,preview=null,problem=null)
    try{val r=a.preview(s.kind,if(id==null)"all"else"one",id);if(!active(i))return
        val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner,s.kind,id)}?.data
        m.value=m.value.copy(busy=false,preview=p,problem=if(p==null)cause(r.code())else null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,problem="read")}}
 private suspend fun readOriginal(a:PrivateHistoryApi,i:Int,f:FrozenClear){
    val q=f.input
    try{val r=a.original(q.kind,q.scope,q.itemId,f.key);if(!active(i))return
        val ack=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data)}?.data
        val absent=ack==null&&r.code()==404&&code(r)=="HISTORY_RECEIPT_NOT_FOUND"&&stored(pref)==f
        m.value=m.value.copy(busy=false,frozen=f,preview=null,receipt=ack,absent=absent,problem=if(ack==null&&!absent)"original"else null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,problem="original")}}
 fun original(last:Boolean=false){val s=m.value;val a=api?:return;if(!live()||s.busy)return
    val f=runCatching{s.frozen?:if(last)stored(pref+"_last")else stored(pref)}.getOrNull()?:return
    val i=g;m.value=s.copy(busy=true,frozen=f,preview=null,problem=null);job=viewModelScope.launch{readOriginal(a,i,f)}}
 fun confirm(){
    val s=m.value;if(s.busy)return
    if(s.guest&&s.kind=="search"&&SessionManager.token()==null&&s.guestReview!=null){
       val all=runCatching{guestItems()}.getOrElse{m.value=s.copy(problem="read");return}
       val reviewed=if(s.guestItem==null)all else all.filter{it==s.guestItem}
       if(reviewed!=s.guestReview){m.value=s.copy(local=all,guestReview=null,guestItem=null,problem="changed");return}
       if(reviewed.isEmpty())return
       val remain=all.filterNot{it in reviewed};val ok=guestPrefs.edit().putString("native_search_recent",ApiClient.json.encodeToString(GuestRecents.serializer(),GuestRecents(remain))).commit()
       m.value=s.copy(local=if(ok)remain else all,guestReview=null,guestItem=null,guestCleared=if(ok)reviewed.size else null,problem=if(ok)null else "read");return}
    val a=api?:return;val v=s.preview?:return;if(!live()||v.ownerId!=s.owner||s.frozen!=null)return;val f=FrozenClear.from(v)?:return
    val ok=runCatching{stored(pref)==null&&ZylodApp.instance.securePrefs.edit().putString(pref,ApiClient.json.encodeToString(FrozenClear.serializer(),f)).commit()}.getOrDefault(false)
    if(!ok){m.value=s.copy(problem="storage");return}
    val i=g;m.value=s.copy(busy=true,preview=null,frozen=f,problem=null)
    job=viewModelScope.launch{try{val r=a.clear(f.key,f.input);if(!active(i))return@launch
        val ack=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data)}?.data
        if(ack==null){val status=r.code();m.value=m.value.copy(wireOutcome=if(status in 100..599)"post"+status else "post_unknown");readOriginal(a,i,f)}else m.value=m.value.copy(busy=false,receipt=ack)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i)){m.value=m.value.copy(wireOutcome="post_transport");readOriginal(a,i,f)}}}
 }
 fun finish(){val s=m.value;val f=s.frozen?:return;if(!live()||s.busy||s.receipt==null&&!s.absent)return
    val ok=runCatching{val p=stored(pref);require(p==null||p==f);val ed=ZylodApp.instance.securePrefs.edit().remove(pref)
       if(s.receipt!=null)ed.putString(pref+"_last",ApiClient.json.encodeToString(FrozenClear.serializer(),f));ed.commit()}.getOrDefault(false)
    if(ok)enter(s.kind,type=s.type)else m.value=s.copy(problem="storage")
 }
}
