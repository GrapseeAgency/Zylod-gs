package com.zylod.wholesale.ui.samples

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.orderdetail.parseBuyerId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.Job
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.*
import java.util.UUID

data class SampleFilingState(val loading:Boolean=false,val busy:Boolean=false,val listing:JsonObject?=null,
    val options:List<JsonObject> = emptyList(),val optionId:String?=null,val quantity:String="1",
    val addresses:List<AddressDto> = emptyList(),val addressId:String?=null,val addressWarning:String?=null,
    val pending:NativeSampleAttempt?=null,val review:NativeSampleAttempt?=null,val receipt:String?=null,
    val currentStatus:String?=null,val existing:String?=null,val error:String?=null,val unavailable:Boolean=false)

internal fun AddressDto.sampleAddressLabel()=listOfNotNull(label,addressLine1,addressLine2,city,district,postalCode,country).filter(String::isNotBlank).distinct().joinToString(", ")

class SampleFilingViewModel(private val app:Context):ViewModel() {
    private val mutable=MutableStateFlow(SampleFilingState())
    val state=mutable.asStateFlow()
    private val prefs=app.getSharedPreferences("native_buyer_sample_attempts",Context.MODE_PRIVATE)
    private data class Scope(val owner:String,val token:String,val base:String) {
        val storage get()="attempt:"+android.net.Uri.encode(base)+":"+android.net.Uri.encode(owner)
    }
    private companion object { val journalGate=Mutex() }
    private var scope:Scope?=null
    private var job:Job?=null
    private fun current(base:String):Scope? {
        val token=SessionManager.token() ?: return null;val raw=SessionManager.userJson() ?: return null
        val owner=parseBuyerId(raw)?.takeIf(String::isNotBlank) ?: return null
        if(runCatching {ApiClient.json.decodeFromString(UserProfileSeed.serializer(),raw).userType}.getOrNull()!="buyer") return null
        return Scope(owner,token,base.trimEnd('/'))
    }
    private fun still(s:Scope)=ServerConfig.cached(app)?.let(::current)==s
    private fun invalidScope(){scope=null;mutable.value=SampleFilingState(error="Your session changed. Reopen the page.",unavailable=true)}
    private fun api(base:String)=ApiClient.retrofit(base).create(NativeSampleFilingApi::class.java)
    private suspend fun stored(s:Scope):NativeSampleAttempt?=withContext(Dispatchers.IO){prefs.getString(s.storage,null)?.let {ApiClient.json.decodeFromString(NativeSampleAttempt.serializer(),it)}}
    private suspend fun reserve(sc:Scope,attempt:NativeSampleAttempt):NativeSampleAttempt=journalGate.withLock {
        stored(sc) ?: run {
            check(withContext(Dispatchers.IO){prefs.edit().putString(sc.storage,ApiClient.json.encodeToString(NativeSampleAttempt.serializer(),attempt)).commit()})
            attempt
        }
    }
    private suspend fun clearIfCurrent(sc:Scope,key:String):Boolean=journalGate.withLock {
        val known=stored(sc)
        when {known==null -> true;known.key!=key -> false;else -> withContext(Dispatchers.IO){prefs.edit().remove(sc.storage).commit()}}
    }
    fun start(id:String?,selected:String?) {
        job?.cancel();scope=null;mutable.value=SampleFilingState(loading=true)
        job=viewModelScope.launch {
            try {
                val base=ServerConfig.resolve(app);val sc=current(base)
                if(sc==null){mutable.value=SampleFilingState(unavailable=true,error=if(id!=null) "Sign in with your buyer account to request a sample." else null);return@launch}
                scope=sc
                val pending=stored(sc)
                if(pending!=null){mutable.value=SampleFilingState(pending=pending);return@launch}
                if(id.isNullOrBlank()){mutable.value=SampleFilingState();return@launch}
                val response=api(base).listing(id)
                val listing=response.body()?.takeIf {response.isSuccessful && it.success}?.data
                if(!still(sc)){invalidScope();return@launch}
                if(listing?.wireText("id")!=id || listing.reviewedSampleItem(null)==null || listing["isActive"]!=JsonPrimitive(true) || listing["isApproved"]!=JsonPrimitive(true)){
                    mutable.value=SampleFilingState(unavailable=true,error="This listing or its original purchase basis could not be verified.");return@launch
                }
                val options=listing.sampleVariants().orEmpty()
                // A removed selected option must not fall back silently to a listing-only request.
                val missing=selected!=null && listing.reviewedSampleItem(selected)==null
                var warning:String?=null
                val addresses=try {
                    val a=ApiClient.addressesApi(base).list()
                    a.body()?.takeIf {a.isSuccessful && it.success}?.data?.filter {it.userId==sc.owner && !it.id.isNullOrBlank()} ?: error("Address lookup failed")
                } catch(c:CancellationException){throw c} catch(_:Exception){warning="Address book could not be verified. Retry or explicitly coordinate delivery separately.";emptyList()}
                if(!still(sc)){invalidScope();return@launch}
                mutable.value=SampleFilingState(listing=listing,options=options,optionId=if(missing) null else selected,
                    addresses=addresses,addressWarning=warning,error=if(missing) "The previously selected option changed. Choose an option or explicitly use the listing." else null,
                    unavailable=missing)
            } catch(c:CancellationException){throw c} catch(_:Exception){mutable.value=SampleFilingState(unavailable=true,error="Could not load your sample request. Refresh before filing.")}
        }
    }
    fun setQuantity(raw:String){if(!mutable.value.busy && mutable.value.pending==null) mutable.update {it.copy(quantity=raw,review=null,error=null)}}
    fun option(id:String?){if(!mutable.value.busy && mutable.value.pending==null) mutable.update {it.copy(optionId=id,review=null,unavailable=false,error=null)}}
    fun address(id:String?){if(!mutable.value.busy && mutable.value.pending==null) mutable.update {it.copy(addressId=id,review=null,error=null)}}
    fun review() {
        val st=mutable.value;val sc=scope ?: return
        if(st.busy || st.pending!=null || st.unavailable || !still(sc)) return
        val item=st.listing?.reviewedSampleItem(st.optionId) ?: return
        val quantity=sampleFilingQuantity(st.quantity) ?: return
        val address=st.addressId?.let {id->st.addresses.singleOrNull {it.id==id} ?: return}
        val id=item.wireText("productId") ?: return
        mutable.update {it.copy(review=NativeSampleAttempt(UUID.randomUUID().toString(),SampleFilingPayload(id,quantity,st.optionId,address?.id,item),address?.sampleAddressLabel()),error=null)}
    }
    fun dismissReview(){if(!mutable.value.busy) mutable.update {it.copy(review=null)}}
    fun discard(){
        val sc=scope?.takeIf(::still) ?: return;val st=mutable.value
        if(st.busy || st.pending==null) return
        mutable.update {it.copy(busy=true)}
        job=viewModelScope.launch {
            val known=runCatching {stored(sc)}.getOrNull()
            if(!still(sc)){invalidScope();return@launch}
            val cleared=known?.key==st.pending.key && clearIfCurrent(sc,st.pending.key)
            mutable.value=if(cleared) SampleFilingState(error="Earlier local attempt set aside. Check your history before making another request.")
                else st.copy(busy=false,error="Could not set aside this retry key; the original request has not been changed.")
        }
    }
    fun send() {
        val st=mutable.value;val sc=scope?.takeIf(::still) ?: run {invalidScope();return}
        val attempt=st.pending ?: st.review ?: return
        if(st.busy) return
        mutable.update {it.copy(busy=true,error=null,existing=null)}
        job=viewModelScope.launch {
            try {
                val base=ServerConfig.resolve(app);if(current(base)!=sc){invalidScope();return@launch}
                val saved=stored(sc)
                if(saved!=null && saved!=attempt){mutable.value=SampleFilingState(pending=saved,error="Review the earlier unfinished request first.");return@launch}
                if(saved==null){
                    // Before the very first POST, recheck the actual selected buyer address entry.
                    val addressId=attempt.payload.shippingAddressId
                    if(addressId!=null){
                        val r=ApiClient.addressesApi(base).list();val a=r.body()?.takeIf {r.isSuccessful && it.success}?.data?.singleOrNull {it.id==addressId && it.userId==sc.owner}
                        if(a==null || a.sampleAddressLabel()!=attempt.addressLabel){mutable.value=st.copy(busy=false,review=null,error="The selected address changed. Refresh and review the current destination.");return@launch}
                    }
                    if(!still(sc)){invalidScope();return@launch}
                }
                val booked=reserve(sc,attempt)
                if(booked!=attempt){mutable.value=SampleFilingState(pending=booked,error="An earlier request is already awaiting verification.");return@launch}
                if(!still(sc)){invalidScope();return@launch}
                mutable.update {it.copy(review=null,pending=attempt)}
                val reply=api(base).file(attempt.key,attempt.payload)
                if(!still(sc)){invalidScope();return@launch}
                val body=reply.body();val id=body?.takeIf {reply.isSuccessful}?.checkedSampleId(attempt.payload)
                if(id!=null) {
                    val cleared=clearIfCurrent(sc,attempt.key)
                    mutable.value=SampleFilingState(receipt=id,currentStatus=body.data?.status,pending=if(cleared) null else attempt)
                } else {
                    val error=runCatching {ApiClient.json.parseToJsonElement(reply.errorBody()?.string().orEmpty()).jsonObject}.getOrNull()
                    val existing=error?.wireText("sampleId")?.takeIf(String::isNotBlank)
                    mutable.update {it.copy(busy=false,existing=existing,error=error?.wireText("error")?.takeIf(String::isNotBlank) ?: "No verified filing receipt. Recover the same request; do not submit a new one.") }
                }
            } catch(c:CancellationException){throw c} catch(_:Exception){
                if(!still(sc)){invalidScope();return@launch}
                val pending=runCatching {stored(sc)}.getOrNull()
                mutable.update {it.copy(busy=false,pending=pending,review=null,error=if(pending!=null) "Result not verified. Recover this exact request or check your sample history." else "Request not sent. Review the details and try again.")}
            }
        }
    }
}
