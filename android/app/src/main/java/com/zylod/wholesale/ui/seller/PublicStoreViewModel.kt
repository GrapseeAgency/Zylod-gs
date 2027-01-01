package com.zylod.wholesale.ui.seller

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.Json
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

internal data class ShopState(val selected:String?=null,val origin:String?=null,val shop:PublicStore?=null,val busy:Boolean=true,val issue:String?=null,val ownerResolved:Boolean=false,val reviews:List<StoreReview> = emptyList(),val reviewCount:Int?=null,val next:String?=null,val reviewProblem:Boolean=false,val reviewing:Boolean=false)
internal class PublicStoreViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ShopState());val state=m.asStateFlow();private var generation=0;private var job:Job?=null;private var session:String?=null;private var base:String?=null
 fun live()=base!=null&&session==SessionManager.token()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 private var client:PublicStoreApi?=null
 fun leave(){client=null;generation++;job?.cancel();base=null;session=null;m.value=ShopState()}
 fun enter(id:String?,valid:Boolean){
    leave();val g=generation;val t=SessionManager.token();session=t;m.value=ShopState(selected=id)
    if(!valid||id!=null&&!storeId(id)){m.value=m.value.copy(busy=false,issue="scope");return}
    if(id==null&&t==null){m.value=m.value.copy(busy=false,issue="login");return}
    fun error(s:Int)=when(s){401->"login";403->"denied";404->"missing";429->"throttle";else->"read"}
    job=viewModelScope.launch{try{
       val b=ServerConfig.resolve(ctx).trimEnd('/');if(g!=generation||t!=SessionManager.token())return@launch;base=b
       val api=if(t==null)publicShopWire(b).create(PublicStoreApi::class.java) else reviewedOwnerWire(b,t){g==generation&&live()}.create(PublicStoreApi::class.java)
       val actual=if(id!=null)id else{
          val r=api.ownerPointer();if(g!=generation||!live())return@launch;val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data
          if(p==null){m.value=m.value.copy(busy=false,issue=error(r.code()));return@launch};p.id
       }
       val r=api.selected(actual);if(g!=generation||!live())return@launch
       val data=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(actual)&&(!it.data.publicContact.canCurrentViewerInquire||t!=null)}?.data
       client=api;m.value=ShopState(actual,b,data,false,if(data==null)error(r.code())else null,id==null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(g==generation)m.value=ShopState(id,busy=false,issue="read")}}
 }
 fun loadReviews(more:Boolean=false){
    val s=m.value;val p=s.shop?:return;val api=client?:return;if(!live()||s.reviewing||more&&s.next==null)return
    val g=generation;val after=s.next.takeIf{more};m.value=s.copy(reviewing=true,reviewProblem=false)
    job=viewModelScope.launch{try{val r=api.reviews(p.id,after);if(g!=generation||!live())return@launch
       val w=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()&&!(after!=null&&it.data.nextCursor==after)}?.data
       m.value=if(w==null)m.value.copy(reviewing=false,reviewProblem=true)else m.value.copy(reviewing=false,reviews=((if(more)s.reviews else emptyList())+w.items).distinctBy{it.id},next=w.nextCursor,reviewCount=w.total)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(g==generation)m.value=m.value.copy(reviewing=false,reviewProblem=true)}}
 }
}
internal fun publicShopWire(base:String):Retrofit=Retrofit.Builder().baseUrl(base.trimEnd('/')+"/")
 .client(OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false).cache(null).build())
 .addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build()
