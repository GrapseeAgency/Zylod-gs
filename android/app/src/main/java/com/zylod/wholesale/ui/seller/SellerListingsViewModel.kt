package com.zylod.wholesale.ui.seller

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import com.zylod.wholesale.ui.account.contactDigest
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*

internal data class SellerListingsState(val busy:Boolean=true,val error:String?=null,val owner:String?=null,val store:AuthorStore?=null,val mode:String="list",val filter:String="all",val query:String="",val rows:List<ManagedRow> = emptyList(),val total:Int?=null,val next:String?=null,
 val selected:ManagedRow?=null,val preview:VisibleReview?=null,val key:VisibleKey?=null,val original:VisibleOriginal?=null,val absent:Boolean=false,val from:Int=0)
internal class SellerListingsViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(SellerListingsState());val state=m.asStateFlow();private var g=0;private var t:String?=null;private var base="";private var job:Job?=null;private var api:SellerListingsApi?=null;private var pref=""
 private val prefs get()=ZylodApp.instance.securePrefs
 fun live()=t!=null&&t==SessionManager.token()&&base.isNotBlank()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun active(i:Int)=i==g&&live()
 private fun why(code:Int)=when(code){401->"login";403->"denied";404->"missing";409->"changed";422->"selection";429->"limit";else->"unconfirmed"}
 private fun machine(r:retrofit2.Response<*>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject.word("code")}.getOrNull()
 fun leave(){g++;job?.cancel();t=null;base="";api=null;pref="";m.value=SellerListingsState()}
 override fun onCleared(){leave();super.onCleared()}
 private fun saved()=prefs.getString(pref,null)?.let{ApiClient.json.decodeFromString(VisibleKey.serializer(),it)}
 fun enter(exact:String?=null,filter:String="all",query:String=""){leave();val i=g
    if(exact!=null&&!authorId(exact)||filter !in listingStates||query.trim().length>120){m.value=SellerListingsState(busy=false,error="scope");return}
    val token=SessionManager.token()?:run{m.value=SellerListingsState(busy=false,error="login");return};t=token
    job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(i!=g||token!=SessionManager.token())return@launch;base=b;val w=isolatedEditWire(b,token){active(i)}
       val r=w.create(CurrentProfileApi::class.java).profile();if(!active(i))return@launch
       val profile=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data
       if(profile==null||profile.userType!="supplier"){m.value=SellerListingsState(busy=false,error=if(profile==null)why(r.code())else "denied");return@launch}
       pref="zylod_visibility_filing_"+contactDigest(b,profile.id);m.value=m.value.copy(owner=profile.id,filter=filter,query=query.trim());val a=w.create(SellerListingsApi::class.java);api=a
       val k=saved();if(k!=null){require(k.valid()&&k.owner==profile.id);original(i,a,k)}else read(i,a,exact,false)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(i==g)m.value=m.value.copy(busy=false,error="unconfirmed")}}}
 private fun call(block:suspend(Int,SellerListingsApi)->Unit){val a=api?:return;if(!live()||m.value.busy)return;val i=g;m.value=m.value.copy(busy=true,error=null);job=viewModelScope.launch{try{block(i,a)}catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,error="unconfirmed")}}}
 private suspend fun read(i:Int,a:SellerListingsApi,id:String?,more:Boolean){val s=m.value;val o=s.owner?:return
    val f=if(id==null)s.filter else "all";val q=if(id==null)s.query else "";val after=if(more)s.next else null
    val r=if(id==null)a.rows(state=f,q=q.takeIf{it.isNotBlank()},limit=20,after=after)else a.exact(id);if(!active(i))return
    val w=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.ok(o,f,q,id)&&(s.store==null||s.store==it.data.supplier)}?.data
    if(w==null){m.value=s.copy(busy=false,error=if(r.isSuccessful)"scope"else why(r.code()),selected=null,preview=null,mode=if(id==null)"list"else "actions");return}
    if(id!=null){m.value=s.copy(busy=false,store=w.supplier,selected=w.rows.single(),mode="actions",preview=null,error=null);return}
    if(more&&(w.next!=null&&w.next==after||w.rows.any{v->s.rows.any{it.id==v.id}})){m.value=s.copy(busy=false,error="changed");return}
    val rows=(if(more)s.rows else emptyList())+w.rows;m.value=s.copy(busy=false,error=null,store=w.supplier,rows=rows,total=w.total,next=w.next,selected=null,preview=null,mode="list",from=if(more)s.rows.size else 0)
 }
 fun apply(filter:String,q:String){val s=m.value;if(!live()||s.busy||s.key!=null||filter !in listingStates||q.trim().length>120)return
    m.value=s.copy(query=q.trim(),filter=filter,rows=emptyList(),total=null,next=null,from=0,selected=null,preview=null,mode="list");call{i,a->read(i,a,null,false)}}
 fun showFilter(){val s=m.value;if(live()&&!s.busy&&s.key==null&&s.owner!=null)m.value=s.copy(mode="filters",preview=null,selected=null,error=null)}
 fun backToList(){val s=m.value;if(!live()||s.busy||s.key!=null)return;if(s.total==null)apply(s.filter,s.query)else m.value=s.copy(mode="list",error=null,selected=null,preview=null)}
 fun more(){val s=m.value;if(s.key==null&&s.mode=="list"&&s.next!=null)call{i,a->read(i,a,null,true)}}
 fun previousPage(){val s=m.value;if(!s.busy&&s.from>0)m.value=s.copy(from=(s.from-20).coerceAtLeast(0))}
 fun nextPage(){val s=m.value;if(s.busy)return;if(s.from+20<s.rows.size)m.value=s.copy(from=s.from+20)else more()}
 fun select(id:String){val s=m.value;if(s.key==null&&authorId(id))call{i,a->read(i,a,id,false)}}
 fun review(){val s=m.value;val row=s.selected?:return;val o=s.owner?:return;val shop=s.store?:return;if(s.mode!="actions"||s.key!=null)return;val intent=VisibleIntent(row.id,!row.isActive)
    call{i,a->val r=a.preview(intent);if(!active(i))return@call;val v=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.ok(o,shop,row,intent)}?.data
      m.value=if(v==null)m.value.copy(busy=false,error=if(r.isSuccessful)"changed"else why(r.code()))else m.value.copy(busy=false,mode="confirm",preview=v)}}
 fun cancel(){val s=m.value;if(live()&&!s.busy&&s.key==null)m.value=s.copy(preview=null,mode="actions",error=null)}
 private suspend fun original(i:Int,a:SellerListingsApi,k:VisibleKey){m.value=m.value.copy(key=k,mode="original",busy=true,preview=null,original=null,absent=false)
    try{val r=a.original(k.key);if(!active(i))return;val x=r.body()?.takeIf{r.isSuccessful&&it.success&&k.matches(it.data)}?.data;val none=x==null&&r.code()==404&&machine(r)=="VISIBILITY_ORIGINAL_NOT_FOUND";m.value=m.value.copy(busy=false,original=x,absent=none,error=if(x==null&&!none)"original"else null)}
    catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,error="original")}}
 fun confirm(){val s=m.value;val v=s.preview?:return;val row=s.selected?:return;if(s.mode!="confirm"||s.key!=null||s.owner==null||s.store==null||!v.ok(s.owner,s.store,row,VisibleIntent(row.id,!row.isActive)))return
    call{i,a->val k=VisibleKey.from(v);if(!runCatching{saved()==null&&prefs.edit().putString(pref,ApiClient.json.encodeToString(VisibleKey.serializer(),k)).commit()}.getOrDefault(false)){m.value=m.value.copy(busy=false,error="storage");return@call}
       m.value=m.value.copy(key=k,mode="original",preview=null);val code=try{a.file(k.key,VisibleFile(v.productId,v.targetActive,v.reviewRevision)).code()}catch(e:CancellationException){throw e}catch(_:Exception){null};if(active(i)){original(i,a,k);if(active(i)&&m.value.absent&&code!=null&&code>=400)m.value=m.value.copy(error=why(code))}}}
 fun recover(){val k=m.value.key?:return;call{i,a->original(i,a,k)}}
 fun finish(){val s=m.value;val k=s.key?:return;if(!live()||s.busy||s.original==null&&!s.absent)return
    val ok=runCatching{saved()==k&&prefs.edit().remove(pref).commit()}.getOrDefault(false);if(ok)enter(k.product)else m.value=s.copy(error="storage")}
}
