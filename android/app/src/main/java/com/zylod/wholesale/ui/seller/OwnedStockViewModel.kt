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

internal data class StockState(val busy:Boolean=true,val issue:String?=null,val owner:String?=null,val shop:String?=null,val stage:String="register",val filter:String="all",val query:String="",val rows:List<StockSku> = emptyList(),val total:Int?=null,val next:String?=null,val from:Int=0,
 val detail:StockDetail?=null,val events:List<StockEvent> = emptyList(),val historyNext:String?=null,val historyTotal:Int?=null,val historyFrom:Int=0,val intent:RestockIntent?=null,val review:RestockReview?=null,val frozen:RestockKey?=null,val original:RestockOriginal?=null,val absent:Boolean=false)
internal class OwnedStockViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(StockState());val state=m.asStateFlow();private var g=0;private var token:String?=null;private var base="";private var job:Job?=null;private var api:OwnedStockApi?=null;private var pref=""
 private val prefs get()=ZylodApp.instance.securePrefs
 fun live()=token!=null&&token==SessionManager.token()&&base.isNotBlank()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun active(i:Int)=i==g&&live()
 fun leave(){g++;job?.cancel();token=null;base="";pref="";api=null;m.value=StockState()}
 override fun onCleared(){leave();super.onCleared()}
 private fun why(c:Int)=when(c){400,422->"terms";401->"login";403->"denied";404->"missing";409->"changed";429->"limit";else->"unconfirmed"}
 private fun originalCode(r:retrofit2.Response<*>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject.word("code")}.getOrNull()
 private fun stored()=prefs.getString(pref,null)?.let{ApiClient.json.decodeFromString(RestockKey.serializer(),it)}
 fun enter(t:StockTarget?=null,view:String="register",f:String="all",q:String=""){leave();val i=g
    if(t!=null&&!t.valid()||view !in setOf("register","low","detail","restock","warehouse","history")||f !in stockFilters||q.trim().length>120||t==null&&view !in setOf("register","low")){m.value=StockState(busy=false,issue="scope");return}
    val key=SessionManager.token()?:run{m.value=StockState(busy=false,issue="login");return};token=key
    job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(i!=g||key!=SessionManager.token())return@launch;base=b;val w=isolatedEditWire(b,key){active(i)}
       val r=w.create(CurrentProfileApi::class.java).profile();if(!active(i))return@launch;val o=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data
       if(o==null||o.userType!="supplier"){m.value=StockState(busy=false,issue=if(o==null)why(r.code())else "denied");return@launch}
       pref="zylod_owned_stock_"+contactDigest(b,o.id);val a=w.create(OwnedStockApi::class.java);api=a;m.value=m.value.copy(owner=o.id,filter=if(view=="low")"low"else f,query=q.trim())
       val k=stored();if(k!=null){require(k.valid()&&k.owner==o.id);original(i,a,k)}else if(t==null)register(i,a,false)else detail(i,a,t,if(view in setOf("restock","warehouse","history"))view else "detail")
    }catch(e:CancellationException){throw e}catch(_:Exception){if(i==g)m.value=m.value.copy(busy=false,issue="unconfirmed")}}}
 private fun call(task:suspend(Int,OwnedStockApi)->Unit){val a=api?:return;if(!live()||m.value.busy)return;val i=g;m.value=m.value.copy(busy=true,issue=null);job=viewModelScope.launch{try{task(i,a)}catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,issue="unconfirmed")}}}
 private suspend fun register(i:Int,a:OwnedStockApi,more:Boolean){val s=m.value;val owner=s.owner?:return;val after=if(more)s.next else null;val r=a.window(s.filter,s.query.takeIf{it.isNotBlank()},20,after);if(!active(i))return
    val x=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner,s.shop,s.filter,s.query)}?.data;if(x==null){m.value=s.copy(busy=false,issue=why(r.code()));return}
    if(more&&(x.next!=null&&x.next==after||x.rows.any{v->s.rows.any{it.id()==v.id()}})){m.value=s.copy(busy=false,issue="changed");return}
    m.value=s.copy(busy=false,issue=null,shop=x.supplierProfileId,stage=if(s.filter=="low"||s.filter=="out")"low"else "register",rows=if(more)s.rows+x.rows else x.rows,total=x.totalMatching,next=x.next,from=if(more)s.rows.size else 0,detail=null,review=null,intent=null)}
 fun filter(f:String,q:String){val s=m.value;if(!live()||s.busy||s.frozen!=null||f !in stockFilters||q.trim().length>120)return
    m.value=s.copy(filter=f,query=q.trim(),rows=emptyList(),total=null,from=0,next=null,detail=null,review=null,intent=null);call{i,a->register(i,a,false)}}
 fun turn(forward:Boolean){val s=m.value;if(s.busy||s.frozen!=null)return;if(!forward){m.value=s.copy(from=(s.from-20).coerceAtLeast(0));return};if(s.from+20<s.rows.size)m.value=s.copy(from=s.from+20)else if(s.next!=null)call{i,a->register(i,a,true)}}
 private suspend fun detail(i:Int,a:OwnedStockApi,t:StockTarget,v:String){val s=m.value;val r=a.exact(t.productId,t.variantId);if(!active(i))return;val owner=s.owner?:return
    val d=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner,s.shop,t)}?.data;if(d==null){m.value=s.copy(busy=false,stage="detail",detail=null,issue=why(r.code()));return}
    m.value=s.copy(busy=false,stage=v,detail=d,shop=d.supplierProfileId,issue=null,intent=null,review=null,events=emptyList(),historyTotal=null,historyNext=null,historyFrom=0)
    if(v=="history"){m.value=m.value.copy(busy=true);history(i,a,false)}}
 fun select(t:StockTarget,v:String="detail"){if(m.value.frozen!=null||!t.valid()||v !in setOf("detail","restock","warehouse","history"))return;call{i,a->detail(i,a,t,v)}}
 private suspend fun history(i:Int,a:OwnedStockApi,more:Boolean){val s=m.value;val d=s.detail?:return;val t=d.row.id();val cursor=if(more)s.historyNext else null
    val r=a.events(t.productId,t.variantId,20,cursor);if(!active(i))return;val h=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(d.ownerId,d.supplierProfileId,t)}?.data
    if(h==null||more&&(h.next!=null&&h.next==cursor||h.rows.any{x->s.events.any{it.id==x.id&&it.line==x.line}})){m.value=s.copy(busy=false,issue=why(r.code()));return}
    m.value=s.copy(busy=false,issue=null,events=if(more)s.events+h.rows else h.rows,historyTotal=h.totalMatching,historyNext=h.next,historyFrom=if(more)s.events.size else 0)}
 fun historyTurn(forward:Boolean){val s=m.value;if(s.stage!="history"||s.busy)return;if(!forward)m.value=s.copy(historyFrom=(s.historyFrom-20).coerceAtLeast(0))else if(s.historyFrom+20<s.events.size)m.value=s.copy(historyFrom=s.historyFrom+20)else if(s.historyNext!=null)call{i,a->history(i,a,true)}}
 fun back(){val s=m.value;if(!live()||s.busy||s.frozen!=null)return
    when(s.stage){"review"->m.value=s.copy(stage="restock",review=null,issue=null); "history","restock","warehouse"->m.value=s.copy(stage="detail",intent=null,review=null,issue=null);else->filter(s.filter,s.query)}}
 fun preview(q:String,reason:String){val s=m.value;val d=s.detail?:return;val t=d.row.id();val b=RestockIntent(t.productId,t.variantId,q.trim(),reason.trim());if(s.frozen!=null||s.stage!="restock"||d.row.catalogQuantity==null)return
    if(!b.valid()){m.value=s.copy(issue="terms");return}
    call{i,a->val r=a.preview(b);if(!active(i))return@call;val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(d,b)}?.data;m.value=if(p==null)m.value.copy(busy=false,issue=if(r.isSuccessful)"changed"else why(r.code()))else m.value.copy(busy=false,stage="review",intent=b,review=p)}}
 private suspend fun original(i:Int,a:OwnedStockApi,k:RestockKey){m.value=m.value.copy(busy=true,stage="original",frozen=k,original=null,absent=false,review=null,intent=null)
    try{val r=a.receipt(k.key);if(!active(i))return;val x=r.body()?.takeIf{r.isSuccessful&&it.success&&k.matches(it.data)}?.data;val none=x==null&&r.code()==404&&originalCode(r)=="RESTOCK_ORIGINAL_NOT_FOUND";m.value=m.value.copy(busy=false,original=x,absent=none,issue=if(x==null&&!none)"original"else null)}
    catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,issue="original")}}
 fun confirm(){val s=m.value;val d=s.detail?:return;val p=s.review?:return;val b=s.intent?:return;if(s.frozen!=null||s.stage!="review"||!p.valid(d,b))return
    call{i,a->val k=RestockKey.from(p);if(!runCatching{stored()==null&&prefs.edit().putString(pref,ApiClient.json.encodeToString(RestockKey.serializer(),k)).commit()}.getOrDefault(false)){m.value=m.value.copy(busy=false,issue="storage");return@call}
       m.value=m.value.copy(frozen=k,stage="original",review=null,intent=null);val outcome=try{a.file(k.key,RestockFile(b.productId,b.variantId,b.quantity,b.reason,p.reviewRevision)).code()}catch(e:CancellationException){throw e}catch(_:Exception){null};if(active(i)){original(i,a,k);if(active(i)&&m.value.absent&&outcome!=null&&outcome>=400)m.value=m.value.copy(issue=why(outcome))}}}
 fun recover(){val k=m.value.frozen?:return;call{i,a->original(i,a,k)}}
 fun finish(){val s=m.value;val k=s.frozen?:return;if(!live()||s.busy||s.original==null&&!s.absent)return;val ok=runCatching{stored()==k&&prefs.edit().remove(pref).commit()}.getOrDefault(false)
    if(ok)enter(k.target,"detail")else m.value=s.copy(issue="storage")}
}
