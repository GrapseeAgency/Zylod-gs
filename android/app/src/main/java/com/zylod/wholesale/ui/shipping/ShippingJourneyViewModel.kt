package com.zylod.wholesale.ui.shipping

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.*
import com.zylod.wholesale.ui.logistics.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.math.BigDecimal

internal enum class ShippingProblem{Login,Role,Invalid,NeedAddress,Changed,Unavailable,Cart,Limited}
internal data class GroupRates(val supplier:String,val name:String,val count:Int,val weight:BigDecimal?,val goods:BigDecimal?,val result:FreightResult?)
internal data class ShippingJourneyUi(val busy:Boolean=true,val problem:ShippingProblem?=null,val addresses:List<AddressDto> = emptyList(),
    val selected:String?=null,val groups:List<GroupRates> = emptyList(),val picks:Map<String,ReviewedFreight> = emptyMap(),val read:Boolean=false){
    val chosenAddress get()=addresses.singleOrNull{it.id==selected}
}
internal class ShippingJourneyViewModel(private val context:Context,private val route:ShippingRoute,private val methods:Boolean):ViewModel(){
    private val _s=MutableStateFlow(ShippingJourneyUi());val state=_s.asStateFlow()
    private var generation=0;private var job:Job?=null;private var token:String?=null
    private var owner:String?=null;private var base:String?=null;private var wire:Retrofit?=null
    private var fingerprint:String?=null
    private fun active(g:Int)=generation==g&&token!=null&&SessionManager.token()==token
    private fun fail(p:ShippingProblem){_s.value=ShippingJourneyUi(busy=false,problem=p)}
    private suspend fun rows(transport:Retrofit,who:String):List<AddressDto>?{
        val r=transport.create(AddressesApi::class.java).list()
        if(!r.isSuccessful||r.body()?.success!=true)return null
        return checkedAddressBook(who,r.body()?.data)
    }
    fun load(){
        val prior=_s.value;val previousBuyer=owner;val previousBase=base
        val g=++generation;job?.cancel();val t=SessionManager.token();token=t;owner=null;base=null;wire=null;fingerprint=null
        _s.value=ShippingJourneyUi()
        if(t==null){fail(ShippingProblem.Login);return};if(route.invalid){fail(ShippingProblem.Invalid);return}
        job=viewModelScope.launch{
            try{
                val origin=ServerConfig.resolve(context)
                val http=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
                    .addInterceptor{ch->check(t==SessionManager.token());ch.proceed(ch.request().newBuilder().header("Authorization","Bearer "+t).build())}.build()
                val transport=Retrofit.Builder().baseUrl(origin.trimEnd('/')+"/").client(http)
                    .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
                val profile=transport.create(ProfileApi::class.java).me()
                if(!active(g))return@launch
                if(profile.code()==401){fail(ShippingProblem.Login);return@launch}
                if(profile.code()==429){fail(ShippingProblem.Limited);return@launch}
                val me=profile.body()?.takeIf{profile.isSuccessful && it.success}?.data?:error("Profile")
                if(me.userType!="buyer"||me.id.isBlank()){fail(ShippingProblem.Role);return@launch}
                val book=rows(transport,me.id)?:error("Address book")
                if(!active(g))return@launch
                val old=prior.chosenAddress?.takeIf{previousBuyer==me.id&&previousBase==origin}
                val hand=ShippingHandoffs.get(route.handoff,origin,me.id,route)
                val requested=route.addressId?:old?.id
                val selected=when{
                    route.handoff!=null && hand==null->ResolvedAddress("",true)
                    requested!=null->resolveCheckoutAddress(book,null,"",requested,hand?.address?:old?.takeIf{it.id==requested})
                    methods->ResolvedAddress("")
                    else->ResolvedAddress(book.singleOrNull{it.isDefault}?.id.orEmpty())
                }
                owner=me.id;base=origin;wire=transport
                val next=ShippingJourneyUi(busy=false,problem=if(selected.changed)ShippingProblem.Changed else null,addresses=book,
                    selected=selected.id.takeIf(String::isNotBlank),read=true)
                _s.value=next
                if(!methods||selected.changed)return@launch
                if(next.chosenAddress==null){_s.update{it.copy(problem=ShippingProblem.NeedAddress)};return@launch}
                if(route.ids==null)return@launch // Never assume the whole cart or a 1 kg parcel.
                _s.update{it.copy(busy=true)}
                val resp=transport.create(CartApi::class.java).getCart()
                if(!active(g))return@launch
                val cart=resp.body()?.takeIf{resp.isSuccessful&&it.success}?.data
                val selectedCart=cart?.let{checkoutServerSelection(it,route.ids)}
                if(selectedCart==null || selectedCart.error!=null||selectedCart.items.isEmpty()){
                    _s.update{it.copy(busy=false,problem=ShippingProblem.Cart)};return@launch
                }
                val items=selectedCart.items;val district=next.chosenAddress?.district?.takeIf(String::isNotBlank)
                val fp=checkoutCartFingerprint(items)
                val rateApi=transport.create(FreightEstimateApi::class.java)
                val groups=items.groupBy{it.supplierId}.map{(sup,lines)->
                    val weight=checkoutGroupExactWeight(lines);val goods=checkoutGroupExactSubtotal(lines)
                    val quote=if(weight==null||goods==null||district==null)null else try{
                        val input=FreightInputs(district,weight.toDouble(),goods.toDouble())
                        val result=rateApi.quote(input.district,input.weight,input.subtotal)
                        freightResult(input,result.code(),result.body())
                    }catch(e:CancellationException){throw e}catch(_:Exception){FreightResult.Failed}
                    GroupRates(sup,lines.first().supplierName,lines.size,weight,goods,quote)
                }
                if(!active(g))return@launch
                fingerprint=fp
                _s.update{it.copy(busy=false,groups=groups)}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(generation==g)fail(if(SessionManager.token()==t)ShippingProblem.Unavailable else ShippingProblem.Login)}
        }
    }
    fun chooseAddress(id:String){if(!methods&&!_s.value.busy&&_s.value.addresses.any{it.id==id})
        _s.update{it.copy(selected=id,problem=null)}}
    fun chooseRate(supplier:String,rateId:String?){
        val s=_s.value;if(!active(generation)||s.busy||!methods)return
        if(rateId==null){_s.update{it.copy(picks=it.picks-supplier)};return}
        val rates=s.groups.singleOrNull{it.supplier==supplier}?.result as? FreightResult.Quoted?:return
        val choice=rates.rows.singleOrNull{it.rateId==rateId}?.let{acceptedShipmentRate(supplier,it)}?:return
        _s.update{it.copy(picks=it.picks+(supplier to choice))}
    }
    fun continueWithAddress(open:(String,String)->Unit){
        val s=_s.value;val addr=s.chosenAddress?:return;val transport=wire?:return;val me=owner?:return;val origin=base?:return;val g=generation
        if(!active(g)||s.busy||methods&& (route.ids==null||fingerprint==null || s.groups.isEmpty()))return
        _s.update{it.copy(busy=true)}
        job=viewModelScope.launch{
            try{
                val book=rows(transport,me)?:error("Book");if(!active(g))return@launch
                if(book.singleOrNull{it.id==addr.id}!=addr){
                    _s.value=ShippingJourneyUi(busy=false,problem=ShippingProblem.Changed,addresses=book,read=true);return@launch
                }
                val snapshot=ShippingReview(origin,me,addr,route.ids,if(methods)fingerprint else null,
                    if(methods)s.picks.values.toList() else emptyList())
                val k=ShippingHandoffs.put(snapshot);_s.update{it.copy(busy=false)}
                open(if(methods)"checkout" else "delivery-method",ShippingRoute(route.ids,addr.id,k).query())
            }catch(e:CancellationException){throw e}catch(_:Exception){if(active(g))_s.update{it.copy(busy=false,problem=ShippingProblem.Unavailable)}}
        }
    }
}
