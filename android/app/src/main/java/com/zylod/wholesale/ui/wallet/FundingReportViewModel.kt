package com.zylod.wholesale.ui.wallet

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

internal data class FundingUi(val busy:Boolean=true,val owner:String?=null,val view:FundingView?=null,val pending:FrozenFunding?=null,val original:FundingOriginal?=null,val stateFilter:String="all",val records:List<FundingRecord> = emptyList(),val next:String?=null,val total:Int?=null,val detail:FundingDetail?=null,val absent:Boolean=false,val problem:String?=null)
internal class FundingReportViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(FundingUi());val state=m.asStateFlow();private var count=0;private var job:Job?=null;private var token:String?=null;private var root="";private var storageKey:String?=null;private var api:FundingApi?=null
 fun live()=token!=null&&SessionManager.token()==token&&root.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==root
 fun leave(){count++;job?.cancel();token=null;root="";storageKey=null;api=null;m.value=FundingUi()}
 private fun save(f:FrozenFunding?):Boolean{val k=storageKey?:return false;if(!live())return false;return runCatching{val e=ZylodApp.instance.securePrefs.edit();if(f==null)e.remove(k)else e.putString(k,ApiClient.json.encodeToString(FrozenFunding.serializer(),f));e.commit()}.getOrDefault(false)}
 fun enter(){val g=++count;job?.cancel();token=SessionManager.token();root="";api=null;storageKey=null;ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE).edit().remove("native_topup_claims_cache").apply();val t=token?:run{m.value=FundingUi(false,problem="login");return};m.value=FundingUi()
  job=viewModelScope.launch{try{val origin=ServerConfig.resolve(ctx).trimEnd('/');if(g!=count||SessionManager.token()!=t)return@launch;root=origin;val wire=reviewedOwnerWire(origin,t){live()&&token==t};val p=wire.create(CurrentProfileApi::class.java).profile()
   if(g!=count||!live())return@launch;if(p.code()==401){m.value=FundingUi(false,problem="login");return@launch};val o=p.body()?.takeIf{p.isSuccessful&&it.success&&it.data.valid()}?.data?:error("owner")
   if(o.userType !in setOf("buyer","supplier")){m.value=FundingUi(false,problem="role");return@launch};val a=wire.create(FundingApi::class.java);val k="reviewed_funding_103_"+contactDigest(origin,o.id);val frozen=ZylodApp.instance.securePrefs.getString(k,null)?.let{ApiClient.json.decodeFromString(FrozenFunding.serializer(),it)};require(frozen==null||frozen.valid()&&frozen.ownerId==o.id)
   val v=try{val e=a.eligibility();e.body()?.takeIf{e.isSuccessful&&it.success&&it.data.valid(o.id,o.userType)}?.data}catch(e:CancellationException){throw e}catch(_:Exception){null}
   if(g!=count||!live())return@launch;api=a;storageKey=k;m.value=FundingUi(false,owner=o.id,view=v,pending=frozen,problem=if(v==null)"read"else null);if(frozen!=null)recover()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(g==count)m.value=FundingUi(false,problem="read")}}}
 private fun <T> errorCode(r:Response<T>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 private fun valid(g:Int)=g==count&&live()
 fun submit(method:String,amount:String,ref:String){val s=m.value;val a=api?:return;val v=s.view?:return;if(s.busy||!live()||!v.available||s.original!=null||s.pending!=null&&!s.absent)return
  val f=s.pending?:FrozenFunding.create(v,method,amount,ref,PrivateMoneyDraft::mark);if(f==null){m.value=s.copy(problem="storage");return}
  val body=f.reviewed(ref,PrivateMoneyDraft::mark);if(body==null||method!=f.method||tradeAmount(amount)?.movePointRight(2)?.longValueExact()!=f.poisha){m.value=s.copy(problem="different");return}
  if(!save(f)){m.value=s.copy(problem="storage");return};val g=count;m.value=s.copy(busy=true,pending=f,absent=false,problem=null)
  job=viewModelScope.launch{try{val r=a.file(f.key,body);if(!valid(g))return@launch;val ack=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.same(f)}?.data;if(ack!=null){accept(a,f,ack,g);return@launch}
   val code=errorCode(r);if(r.code() in setOf(403,409,422)&&code in setOf("ACCOUNT_CHANGED","FUNDING_REVIEW_REQUIRED","FUNDING_REFERENCE_ALREADY_RECORDED","verified_contact_required","role_not_supported","wallet_currency_unsupported","wallet_balance_requires_review")){
    if(save(null)){m.value=s.copy(busy=false,pending=null,problem="refused");return@launch}};read(a,f,g)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(valid(g))read(a,f,g)}}}
 fun recover(){val s=m.value;val f=s.pending?:return;val a=api?:return;if(!live()||s.busy)return;val g=count;m.value=s.copy(busy=true);job=viewModelScope.launch{read(a,f,g)}}
 private suspend fun read(a:FundingApi,f:FrozenFunding,g:Int){try{val r=a.original(f.key);if(!valid(g))return;val ack=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.same(f)}?.data;if(ack!=null){accept(a,f,ack,g);return}
  m.value=m.value.copy(busy=false,absent=r.code()==404&&errorCode(r)=="FUNDING_ORIGINAL_NOT_FOUND",problem="unknown")
 }catch(e:CancellationException){throw e}catch(_:Exception){if(valid(g))m.value=m.value.copy(busy=false,problem="unknown")}}
 private suspend fun accept(a:FundingApi,f:FrozenFunding,ack:FundingOriginal,g:Int){val d=try{val r=a.detail(ack.topupId);r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(f.ownerId,ack.topupId)}?.data}catch(e:CancellationException){throw e}catch(_:Exception){null};if(valid(g))m.value=m.value.copy(busy=false,original=ack,detail=d,absent=false,problem=if(d==null)"current"else null)}
 fun finish(){if(live()&&!m.value.busy&&m.value.original!=null&&save(null))enter()}
 fun list(filter:String=m.value.stateFilter,more:Boolean=false){val s=m.value;val o=s.owner?:return;val a=api?:return;val cursor=if(more)s.next?:return else null;if(!live()||s.busy||filter !in fundingStates||s.pending!=null)return;val g=count
  m.value=s.copy(busy=true,detail=null,stateFilter=filter,records=if(more)s.records else emptyList(),next=if(more)cursor else null,total=if(more)s.total else null,problem=null)
  job=viewModelScope.launch{try{val r=a.archive(filter,cursor);if(!valid(g))return@launch
   val page=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(o,filter)&&(cursor==null||it.data.nextCursor!=cursor)}?.data?:error("page")
   m.value=m.value.copy(busy=false,records=((if(more)s.records else emptyList())+page.records).distinctBy{it.id},total=page.matching,next=page.nextCursor)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(valid(g))m.value=m.value.copy(busy=false,problem="archive")}}}
 fun detail(id:String){val s=m.value;val o=s.owner?:return;val a=api?:return;if(!live()||s.busy||s.records.none{it.id==id}||s.pending!=null)return;val g=count;m.value=s.copy(busy=true,detail=null,problem=null)
  job=viewModelScope.launch{try{val r=a.detail(id);val item=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(o,id)}?.data?:error("detail");if(valid(g))m.value=m.value.copy(busy=false,detail=item)}catch(e:CancellationException){throw e}catch(_:Exception){if(valid(g))m.value=m.value.copy(busy=false,problem="detail")}}}
}
