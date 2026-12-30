package com.zylod.wholesale.ui.samples

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class BuyerSamplesState(val rows: List<BuyerSampleRecord> = emptyList(), val next:String?=null,
    val total:Int?=null, val status:String?=null, val exact:String?=null, val loading:Boolean=true,
    val busy:Boolean=false, val error:String?=null, val report:String?=null)

class BuyerSamplesViewModel(private val app:Context): ViewModel() {
    private val mutable=MutableStateFlow(BuyerSamplesState())
    val state=mutable.asStateFlow()
    private var job:Job?=null
    private var product:String?=null
    private data class Owner(val id:String,val token:String,val base:String)
    private var shown:Owner?=null
    private fun current(base:String):Owner? {
        val token=SessionManager.token()?.takeIf(String::isNotBlank) ?: return null
        val user=SessionManager.userJson()?.let {runCatching { ApiClient.json.decodeFromString(UserProfileSeed.serializer(),it) }.getOrNull()} ?: return null
        val id=com.zylod.wholesale.ui.orderdetail.parseBuyerId(SessionManager.userJson()) ?: return null
        return if(user.userType=="buyer") Owner(id,token,base.trimEnd('/')) else null
    }
    private fun still(owner:Owner)=ServerConfig.cached(app)?.let {current(it)}==owner
    private fun api(base:String)=ApiClient.retrofit(base).create(BuyerSamplesApi::class.java)
    fun open(id:String?,productId:String?) {
        job?.cancel();shown=null;product=productId?.takeIf(String::isNotBlank)
        mutable.value=BuyerSamplesState(exact=id?.takeIf(String::isNotBlank));load()
    }
    fun filter(status:String?) {
        if(mutable.value.busy || mutable.value.exact!=null) return
        job?.cancel();mutable.value=BuyerSamplesState(status=status);load()
    }
    fun load(more:Boolean=false,report:String?=null) {
        if(mutable.value.busy) return
        val old=mutable.value
        val cursor=if(more) old.next ?: return else null
        val expected=shown
        job?.cancel()
        mutable.value=if(more) old.copy(loading=true,error=null) else BuyerSamplesState(status=old.status,exact=old.exact,report=report)
        job=viewModelScope.launch {
            try {
                val base=ServerConfig.resolve(app);val owner=current(base)
                if(owner==null || (more && owner!=expected)) {
                    shown=null;mutable.value=BuyerSamplesState(loading=false,error="Sign in with your buyer account and refresh.",exact=old.exact,status=old.status);return@launch
                }
                val response=api(base).list(id=old.exact,productId=product,status=old.status,cursor=cursor)
                check(still(owner))
                val body=response.body()?.takeIf {response.isSuccessful && it.success} ?: error("Read failed")
                val data=body.data ?: error("Missing result")
                check(data.samples.all { it.id.isNotBlank() && (old.exact==null || it.id==old.exact) && (old.status==null || it.status==old.status) })
                val rows=((if(more) old.rows else emptyList())+data.samples).distinctBy {it.id}
                val pos=body.pagination
                val next=pos?.nextCursor?.takeIf {pos.hasMore && it.isNotBlank() && it!=cursor}
                if(pos?.hasMore==true && next==null) error("Invalid continuation")
                shown=owner;mutable.value=BuyerSamplesState(rows,next,pos?.total,old.status,old.exact,loading=false,report=report)
            } catch(c:CancellationException){throw c}
            catch(_:Exception) {
                mutable.value=if(more && expected!=null && still(expected)) old.copy(loading=false,error="Could not load more requests. Try again.")
                    else BuyerSamplesState(loading=false,exact=old.exact,status=old.status,error="Could not verify your sample requests. Check your connection and refresh.",report=report)
            }
        }
    }
    fun confirm(row:BuyerSampleRecord) {
        val old=mutable.value;val action=row.allowedAction() ?: return
        if(old.busy || old.loading || old.rows.none {it==row}) return
        val owner=shown?.takeIf(::still) ?: run {open(old.exact,product);return}
        mutable.value=old.copy(busy=true,error=null,report=null)
        job=viewModelScope.launch {
            var message="Could not confirm the change. Check the current request before trying again."
            try {
                val base=ServerConfig.resolve(app);check(current(base)==owner)
                val service=api(base)
                val checkRow=service.list(id=row.id,limit=1)
                val reviewed=checkRow.body()?.takeIf {checkRow.isSuccessful && it.success}?.data?.samples?.singleOrNull()
                if(reviewed!=row || !still(owner)) message="This request changed. Review the current details first."
                else {
                    val response=service.change(row.id,BuyerSampleAction(action))
                    val actual=response.body()?.takeIf {response.isSuccessful && it.success}?.data?.sample
                    if(actual?.id==row.id && actual.status==(if(action=="deliver") "delivered" else "cancelled"))
                        message=if(action=="deliver") "Sample receipt confirmed." else "Sample request cancelled."
                }
            } catch(c:CancellationException){throw c} catch(_:Exception){ /* read back before showing status */ }
            if(!still(owner)){shown=null;mutable.value=BuyerSamplesState(loading=false,error="Your account changed. Reopen your samples.");return@launch}
            mutable.value=old.copy(busy=false)
            load(report=message)
        }
    }
}
