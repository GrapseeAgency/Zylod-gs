package com.zylod.wholesale.ui.wishlist

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.contactDigest
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import retrofit2.Response

internal data class OwnerShelfState(val kind:String="wishlist",val busy:Boolean=true,val owner:String?=null,val rows:List<ShelfRow> = emptyList(),
 val shops:List<FollowedShop> = emptyList(),val total:Int?=null,val next:String?=null,val detail:SavedShelfDetail?=null,val selected:String?=null,
 val pending:FrozenShelfRemoval?=null,val receipt:RemovedSavedRecord?=null,val absent:Boolean=false,val refused:Boolean=false,
 val problem:String?=null,val sort:String="recent",val query:String="",val notice:FrozenNotice?=null,val noticeReceipt:NoticeOriginal?=null,
 val noticeTrace:String?=null,val noticeAbsent:Boolean=false,val hasNotice:Boolean=false,val category:String?=null,val facets:List<ShelfFacet> = emptyList(),val facetNext:String?=null,val facetError:Boolean=false)
internal class OwnerShelfViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(OwnerShelfState());val state=m.asStateFlow();private var g=0;private var job:Job?=null
 private var token:String?=null;private var host:String?=null;private var prefKey:String?=null;private var api:SavedShelfApi?=null
 fun live()=token!=null&&token==SessionManager.token()&&host!=null&&host==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun active(i:Int)=g==i&&live()
 fun leave(){g++;job?.cancel();token=null;host=null;prefKey=null;api=null;m.value=OwnerShelfState()}
 private fun code(r:Response<*>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 private fun problem(status:Int)=when(status){401->"login";403->"denied";404->"missing";429->"throttled";else->"read"}
 fun enter(kind:String,selected:String?=null,sort:String="recent",query:String="",category:String?=null){
    leave();val i=g;m.value=OwnerShelfState(kind=kind,sort=sort,query=query,selected=selected,category=category)
    if(kind !in shelfKinds+"suppliers"||selected!=null&&(selected.isBlank()||selected.length>190||kind=="suppliers")||sort !in setOf("recent","rating","listings")||query.length>(if(kind=="suppliers")160 else 100)||query.any(Char::isISOControl)||category!=null&&(kind !in setOf("wishlist","products","later")||category.isBlank()||category.length>190)){m.value=m.value.copy(busy=false,problem="scope");return}
    val t=SessionManager.token()?:run{m.value=m.value.copy(busy=false,problem="login");return};token=t
    job=viewModelScope.launch{try{
       val b=ServerConfig.resolve(ctx).trimEnd('/');if(g!=i||t!=SessionManager.token())return@launch;host=b
       val w=isolatedEditWire(b,t){active(i)};val p=w.create(CurrentProfileApi::class.java).profile()
       if(!active(i))return@launch;val owner=p.body()?.takeIf{p.isSuccessful&&it.success&&it.data.valid()}?.data?.id
       if(owner==null){m.value=m.value.copy(busy=false,problem=problem(p.code()));return@launch}
       val a=w.create(SavedShelfApi::class.java);api=a;val key="owner_saved_register_"+contactDigest(b,owner+"|"+kind);prefKey=key
       val f=ZylodApp.instance.securePrefs.getString(key,null)?.let{ApiClient.json.decodeFromString(FrozenShelfRemoval.serializer(),it)}
       require(f==null||f.valid()&&f.request.kind==kind&&f.request.ownerId==owner)
       val n=if(kind=="categories")readNotice(key+"_choice")else null;require(n==null||n.valid()&&n.request.ownerId==owner)
       m.value=m.value.copy(owner=owner,pending=f,notice=n,hasNotice=kind=="categories"&&ZylodApp.instance.securePrefs.contains(key+"_last_choice"))
       when{n!=null->originalNotice(a,n,i);f!=null->readOriginal(f,a,i);selected!=null->detail(selected,a,i);else->load(a,i,false)}
    }catch(e:CancellationException){throw e}catch(_:Exception){if(g==i)m.value=m.value.copy(busy=false,problem="read")}}
 }
 fun refresh(more:Boolean=false){val s=m.value;val a=api?:return
    if(!live()||s.busy||s.pending!=null||s.notice!=null||more&&s.next==null)return
    val i=g;job=viewModelScope.launch{load(a,i,more)}
 }
 private suspend fun load(a:SavedShelfApi,i:Int,more:Boolean){
    val s=m.value;val who=s.owner?:return;val after=s.next.takeIf{more};m.value=s.copy(busy=true,problem=null,selected=null,detail=null)
    try{
       if(s.kind=="suppliers"){
          val r=a.suppliers(s.sort,s.query.trim().ifEmpty{null},after);if(!active(i))return
          val v=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data
          m.value=if(v==null||v.nextCursor!=null&&v.nextCursor==after)m.value.copy(busy=false,problem=problem(r.code()))else
             m.value.copy(busy=false,shops=((if(more)s.shops else emptyList())+v.items).distinctBy{it.relationshipId},next=v.nextCursor,total=v.total)
       }else{
          val r=a.list(s.kind,20,after,s.query.ifBlank{null},s.category);if(!active(i))return;val v=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(who,s.kind,s.query,s.category)}?.data
          m.value=if(v==null||v.next!=null&&after==v.next)m.value.copy(busy=false,problem=problem(r.code()))else
             m.value.copy(busy=false,rows=((if(more)s.rows else emptyList())+v.rows).distinctBy{it.id},next=v.next,total=v.totalMatching)
          if(!more&&v!=null&&s.kind in setOf("wishlist","products"))loadFacets(a,i,false)
       }
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,problem="read")}
 }
 fun open(id:String){val a=api?:return;if(!live()||m.value.busy||m.value.pending!=null||id.isBlank())return;val i=g;job=viewModelScope.launch{detail(id,a,i)}}
 private suspend fun loadFacets(a:SavedShelfApi,i:Int,append:Boolean){
    val s=m.value;val owner=s.owner?:return;val after=s.facetNext.takeIf{append}
    m.value=s.copy(busy=true,facetError=false)
    try{val r=a.facets(s.kind,s.query.ifBlank{null},after);if(!active(i))return
        val v=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner,s.kind,s.query)&&!(after!=null&&it.data.next==after)}?.data
        m.value=if(v==null)m.value.copy(busy=false,facetError=true)else m.value.copy(busy=false,facets=((if(append)s.facets else emptyList())+v.rows).distinctBy{it.categoryId},facetNext=v.next)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,facetError=true)}
 }
 fun moreFacets(){val s=m.value;val a=api?:return;if(!live()||s.busy||s.facetNext==null&&!s.facetError)return;val i=g;job=viewModelScope.launch{loadFacets(a,i,s.facetNext!=null)}}
 private suspend fun detail(id:String,a:SavedShelfApi,i:Int){
    val s=m.value;val who=s.owner?:return;m.value=s.copy(busy=true,selected=id,detail=null,problem=null)
    try{val r=a.one(s.kind,id);if(!active(i))return;val d=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(who,s.kind,id)}?.data
        m.value=m.value.copy(busy=false,detail=d,problem=if(d==null)problem(r.code())else null)}
    catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,problem="read")}
 }
 fun list(){val s=m.value;if(s.pending!=null||s.busy)return
    if(s.total!=null)m.value=s.copy(selected=null,detail=null,problem=null)else refresh()}
 private fun save(f:FrozenShelfRemoval?):Boolean{
    val k=prefKey?:return false;if(!live())return false
    return runCatching{val prefs=ZylodApp.instance.securePrefs;val old=prefs.getString(k,null)?.let{ApiClient.json.decodeFromString(FrozenShelfRemoval.serializer(),it)}
       if(old!=null&&old.key!=(f?.key?:m.value.pending?.key))return false
       val e=prefs.edit();if(f==null)e.remove(k)else e.putString(k,ApiClient.json.encodeToString(FrozenShelfRemoval.serializer(),f));e.commit()}.getOrDefault(false)
 }
 fun remove(reviewed:SavedShelfDetail){
    val s=m.value;val a=api?:return;if(!live()||s.busy||s.detail!==reviewed||s.receipt!=null||s.refused||s.pending!=null&&!s.absent)return
    val new=FrozenShelfRemoval.from(reviewed)?:return;val f=s.pending?:new
    if(f.request!=new.request||f.entity!=new.entity||!save(f)){m.value=s.copy(problem="changed");return}
    val i=g;m.value=s.copy(busy=true,pending=f,absent=false,problem=null)
    job=viewModelScope.launch{try{val r=a.remove(f.key,f.request);if(!active(i))return@launch
       val ack=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data)}?.data
       if(ack!=null){m.value=m.value.copy(busy=false,receipt=ack,problem=null);return@launch}
       val known=r.code() in setOf(404,409) && code(r) in setOf("REVIEWED_SELECTION_CHANGED","SAVED_RECORD_NOT_FOUND","ORIGINAL_SELECTION_CHANGED")
       readOriginal(f,a,i,known)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))readOriginal(f,a,i)}}
 }
 private suspend fun readOriginal(f:FrozenShelfRemoval,a:SavedShelfApi,i:Int,refused:Boolean=false){
    try{val r=a.original(f.request.kind,f.request.itemId,f.key);if(!active(i))return
       val ack=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data)}?.data
       if(ack!=null){m.value=m.value.copy(busy=false,receipt=ack,problem=null);return}
       val absent=r.code()==404 && code(r)=="REMOVAL_RECEIPT_NOT_FOUND"
       m.value=m.value.copy(busy=false,absent=absent,refused=absent&&refused,problem=if(absent&&refused)"changed"else "unknown")
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,problem="unknown")}
 }
 fun recover(){val f=m.value.pending?:return;val a=api?:return;if(!live()||m.value.busy)return
    val i=g;val refused=m.value.refused;m.value=m.value.copy(busy=true);job=viewModelScope.launch{readOriginal(f,a,i,refused)}}
 fun reviewAgain(){val s=m.value;val f=s.pending?:return;val a=api?:return;if(!live()||s.busy||!s.absent||s.refused)return
    val i=g;job=viewModelScope.launch{detail(f.request.itemId,a,i);if(active(i)){val d=m.value.detail
       if(d!=null&&(d.row.removalReview!=f.request.review||d.row.entity!=f.entity))m.value=m.value.copy(refused=true,problem="changed")
       else if(d==null&&m.value.problem=="missing")m.value=m.value.copy(refused=true,problem="changed")}}}
 private fun readNotice(key:String)=ZylodApp.instance.securePrefs.getString(key,null)?.let{ApiClient.json.decodeFromString(FrozenNotice.serializer(),it)}
 private suspend fun originalNotice(a:SavedShelfApi,n:FrozenNotice,i:Int){
    try{val r=a.noticeOriginal(n.request.itemId,n.key);if(!active(i))return;m.value=m.value.copy(noticeTrace=(m.value.noticeTrace?.substringBefore("_get")?:"previous")+"_get"+r.code())
       val ack=r.body()?.takeIf{r.isSuccessful&&it.success&&n.matches(it.data)}?.data
       val absent=ack==null&&r.code()==404&&code(r)=="ORIGINAL_SETTING_NOT_FOUND"
       m.value=m.value.copy(busy=false,notice=n,noticeReceipt=ack,noticeAbsent=absent,problem=if(ack!=null||absent)null else "noticeRead")
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,problem="noticeRead")}
 }
 fun recoverNotice(){val s=m.value;val a=api?:return;val k=prefKey?:return
    if(!live()||s.busy||s.kind!="categories"||s.pending!=null)return
    val n=runCatching{s.notice?:readNotice(k+"_last_choice")}.getOrNull()?.takeIf{it.valid()&&it.request.ownerId==s.owner}?:return
    val i=g;m.value=s.copy(busy=true,notice=n,noticeAbsent=false,noticeReceipt=null,problem=null)
    job=viewModelScope.launch{originalNotice(a,n,i)}
 }
 fun setNotice(v:SavedShelfDetail){val s=m.value;val a=api?:return;val k=prefKey?:return
    if(!live()||s.busy||s.kind!="categories"||s.pending!=null||s.notice!=null||s.detail!==v||s.owner!=v.ownerId)return
    val n=FrozenNotice.review(v)?:return
    val stored=runCatching{readNotice(k+"_choice")==null && ZylodApp.instance.securePrefs.edit().putString(k+"_choice",ApiClient.json.encodeToString(FrozenNotice.serializer(),n)).commit()}.getOrDefault(false)
    if(!stored){m.value=s.copy(problem="noticeRead");return}
    val i=g;m.value=s.copy(busy=true,notice=n,noticeReceipt=null,noticeAbsent=false,problem=null)
    job=viewModelScope.launch{try{val r=a.notice(n.key,n.request);if(!active(i))return@launch;m.value=m.value.copy(noticeTrace="post"+r.code())
       val receipt=r.body()?.takeIf{r.isSuccessful&&it.success&&n.matches(it.data)}?.data
       if(receipt==null)originalNotice(a,n,i)else m.value=m.value.copy(busy=false,noticeReceipt=receipt)
    }catch(e:CancellationException){throw e}catch(e:Exception){if(active(i)){m.value=m.value.copy(noticeTrace=if(e is java.io.IOException)"transport"else"response");originalNotice(a,n,i)}}}
 }
 fun closeNotice(){val s=m.value;val n=s.notice?:return;val k=prefKey?:return
    if(!live()||s.busy||s.noticeReceipt==null&&!s.noticeAbsent)return
    val stored=runCatching{val pending=readNotice(k+"_choice");require(pending==null||pending==n)
       val edit=ZylodApp.instance.securePrefs.edit().remove(k+"_choice")
       if(s.noticeReceipt!=null)edit.putString(k+"_last_choice",ApiClient.json.encodeToString(FrozenNotice.serializer(),n))
       edit.commit()}.getOrDefault(false)
    if(stored)enter(s.kind,n.request.itemId,sort=s.sort,query=s.query,category=s.category)
 }
 fun finish(){val s=m.value;if(!live()||s.busy || s.receipt==null && !(s.refused&&s.absent)||!save(null))return;enter(s.kind,sort=s.sort,query=s.query,category=s.category)}
}
