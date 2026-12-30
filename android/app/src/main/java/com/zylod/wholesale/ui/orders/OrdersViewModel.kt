package com.zylod.wholesale.ui.orders

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerialName
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.*

@Serializable internal data class BuyerOrderSupplier(@SerialName("company_name") val name:String?=null)
@Serializable internal data class BuyerOrderShipment(val id:String,val status:String?=null,val supplier:BuyerOrderSupplier?=null)
@Serializable internal data class BuyerOrderRecord(val id:String,@SerialName("order_number") val number:String?=null,
    @SerialName("total_amount") val total:Double?=null,@SerialName("payment_status") val payment:String?=null,val status:String?=null,
    @SerialName("placed_at") val placedAt:String?=null,@SerialName("sub_orders") val shipments:List<BuyerOrderShipment>)
@Serializable internal data class BuyerOrderPosition(val page:Int,val limit:Int,val total:Int,val totalPages:Int,val hasMore:Boolean,val nextCursor:String?=null)
@Serializable internal data class BuyerOrderWindow(val success:Boolean,val data:List<BuyerOrderRecord>,val total:Int,val pagination:BuyerOrderPosition?)
internal interface BuyerOrderHistoryApi{
    @GET("api/orders/my-orders") suspend fun orders(@Query("status") status:String?,@Query("search") search:String?,@Query("limit") limit:Int=20,@Query("cursor") cursor:String?=null):Response<BuyerOrderWindow>
}
internal val buyerOrderStatuses=setOf("all","processing","shipped","partial","delivered","cancelled","returned")
internal fun validBuyerOrderWindow(body:BuyerOrderWindow?,cursor:String?):BuyerOrderWindow?=body?.takeIf{
    val p=it.pagination
    it.success&&p!=null&&p.limit in 1..100&&p.page>0&&p.total==it.total&&p.total>=it.data.size&&
        it.data.size<=p.limit&&it.data.all{row->row.id.isNotBlank()&&row.shipments.all{s->s.id.isNotBlank()}}&&
        it.data.distinctBy{row->row.id}.size==it.data.size&&
        (!p.hasMore&&p.nextCursor==null||p.hasMore&&!p.nextCursor.isNullOrBlank()&&p.nextCursor!=cursor)
}
internal data class OrdersUiState(
    val loading:Boolean=true,val orders:List<BuyerOrderRecord> = emptyList(),val needsAuth:Boolean=false,val error:Boolean=false,
    val staleCursor:Boolean=false,val status:String="all",val search:String="",val total:Int=0,val nextCursor:String?=null,val initialized:Boolean=false,
)
internal class OrdersViewModel(private val context:Context):ViewModel(){
    private val _state=MutableStateFlow(OrdersUiState());val state=_state.asStateFlow()
    private var owner:String?=null;private var origin:String?=null;private var job:Job?=null;private var generation=0
    fun enter(){
        val token=SessionManager.token()
        if(token==null){clearGuest();return}
        if(token!=owner){owner=token;origin=null;_state.value=OrdersUiState();load(false);return}
        if(!_state.value.initialized&&!_state.value.loading)load(false)
    }
    fun checkOwner(){if(SessionManager.token()!=owner)enter()}
    private fun clearGuest(){job?.cancel();++generation;owner=null;origin=null;_state.value=OrdersUiState(loading=false,needsAuth=true,initialized=true)}
    fun filter(status:String,search:String){
        if(status !in buyerOrderStatuses)return
        _state.update{it.copy(status=status,search=search.trim().take(160))}
        load(false)
    }
    fun refresh(){if(SessionManager.token()==null){clearGuest();return};if(owner!=SessionManager.token()){enter();return};load(false)}
    fun more(){val s=_state.value;if(!s.loading&&s.nextCursor!=null&&!s.staleCursor)load(true)}
    fun retry(){if(_state.value.staleCursor||_state.value.orders.isEmpty())refresh()else more()}
    private fun load(append:Boolean){
        val token=SessionManager.token()?:run{clearGuest();return}
        if(token!=owner){enter();return}
        val old=_state.value;val cursor=if(append)old.nextCursor?:return else null
        job?.cancel();val attempt=++generation
        _state.update{it.copy(loading=true,error=false,staleCursor=false,needsAuth=false,orders=if(append)it.orders else emptyList(),nextCursor=if(append)it.nextCursor else null,total=if(append)it.total else 0)}
        job=viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(context).trimEnd('/')
                if(append&&origin!=base){if(attempt==generation)_state.update{it.copy(orders=emptyList(),loading=false,error=true,staleCursor=true,initialized=true)};return@launch}
                val client=OkHttpClient.Builder().addInterceptor{chain->chain.proceed(chain.request().newBuilder().header("Authorization","Bearer "+token).build())}.build()
                val api=Retrofit.Builder().baseUrl(base+"/").client(client).addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build().create(BuyerOrderHistoryApi::class.java)
                val response=api.orders(old.status.takeIf{it!="all"},old.search.takeIf(String::isNotBlank),cursor=cursor)
                if(attempt!=generation||token!=SessionManager.token())return@launch
                if(response.code()==401||response.code()==403){_state.value=OrdersUiState(loading=false,needsAuth=true,initialized=true);return@launch}
                if(response.code()==400&&append){_state.update{it.copy(loading=false,error=true,staleCursor=true,initialized=true)};return@launch}
                val body=validBuyerOrderWindow(response.body()?.takeIf{response.isSuccessful},cursor)?:error("invalid history")
                if(ServerConfig.resolve(context).trimEnd('/')!=base){_state.update{it.copy(orders=emptyList(),loading=false,error=true,initialized=true)};return@launch}
                origin=base
                _state.update{it.copy(orders=((if(append)it.orders else emptyList())+body.data).distinctBy{row->row.id},total=body.total,nextCursor=body.pagination?.nextCursor,loading=false,initialized=true)}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==generation&&token==SessionManager.token())_state.update{it.copy(loading=false,error=true,initialized=true)}}
        }
    }
}
