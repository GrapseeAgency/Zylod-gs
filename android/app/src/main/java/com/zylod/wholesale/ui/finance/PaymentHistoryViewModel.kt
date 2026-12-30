package com.zylod.wholesale.ui.finance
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

internal data class PaymentReadFilters(val status:String="",val method:String="",val from:String="",val to:String="")
internal data class PaymentRegisterState(val rows:List<PaymentHistoryRowDto> = emptyList(),val filters:PaymentReadFilters=PaymentReadFilters(),val total:Int=0,val next:LedgerPosition?=null,
    val reading:Boolean=true,val code:Int?=null,val retryAppend:Boolean=false)
internal data class SelectedPayment(val id:String="",val data:PaymentHistoryRowDto?=null,val loading:Boolean=false,val code:Int?=null)
internal fun PaymentHistoryRowDto.validRegisterRecord()=!id.isNullOrBlank()&&!orderId.isNullOrBlank()&&!currency.isNullOrBlank()&&
    receiptState==(if(status=="success")"recorded_success" else "not_a_successful_receipt")
internal fun PaymentHistoryRowDto.hasReceipt()=status=="success" && receiptState=="recorded_success"
internal fun PaymentRegisterPage.position():Pair<Boolean,LedgerPosition?>{
    val m=meta
    if(!success || data==null || m==null || m.scope!="own_purchases" || m.total<0 || data.any{!it.validRegisterRecord()})return false to null
    if(!m.hasMore)return true to null
    val id=m.nextCursor?.takeIf{it.isNotBlank()}?:return false to null
    val t=m.nextBefore?.takeIf{it.isNotBlank()}?:return false to null
    if(id!=data.lastOrNull()?.id || t!=(data.lastOrNull()?.paidAt?:"undated"))return false to null
    return true to LedgerPosition(id,t)
}
internal class PaymentHistoryViewModel(private val context:Context):ViewModel(){
    private val list=MutableStateFlow(PaymentRegisterState());val state=list.asStateFlow()
    private val selected=MutableStateFlow(SelectedPayment());val record=selected.asStateFlow()
    private var listJob:Job?=null;private var detailJob:Job?=null
    private var account:String?=null;private var origin:String?=null
    fun current()=account!=null && account==SessionManager.token() && origin!=null && ServerConfig.cached(context)?.let{it==origin}!=false
    fun enter(){list(list.value.filters,false,true)}
    fun filter(f:PaymentReadFilters){list(f,false,false)}
    fun more(){val s=list.value;if(!s.reading&&s.next!=null)list(s.filters,true,false)}
    fun retry(){val s=list.value;list(s.filters,s.retryAppend,false)}
    fun clearSelection(){detailJob?.cancel();selected.value=SelectedPayment()}
    private fun list(f:PaymentReadFilters,append:Boolean,returning:Boolean){
        listJob?.cancel()
        val token=SessionManager.token();val old=list.value
        if(token==null){clearSelection();account=null;origin=null;list.value=PaymentRegisterState(reading=false,code=401);return}
        val reuse=current() && f==old.filters && (returning||append)
        if(!current())clearSelection()
        if(!reuse)list.value=PaymentRegisterState(filters=f) else if(append)list.value=old.copy(reading=true,code=null)
        listJob=viewModelScope.launch{
            var keep=false
            try{
                val base=ServerConfig.resolve(context)
                if(token!=SessionManager.token()){enter();return@launch}
                keep=reuse && base==origin
                if(returning && keep && old.rows.isNotEmpty() && old.code==null)return@launch
                val actual=if(returning && account!=null && (token!=account||base!=origin))PaymentReadFilters()else f
                val after=old.next.takeIf{append && keep}
                account=token;origin=base
                if(!keep)list.value=PaymentRegisterState(filters=actual)
                val response=ApiClient.financeApi(base).paymentRegister(cursor=after?.id,before=after?.before,status=actual.status.ifBlank{null},method=actual.method.ifBlank{null},from=actual.from.ifBlank{null},to=actual.to.ifBlank{null})
                if(!current()){enter();return@launch}
                val page=response.body();val pos=page?.position()
                list.value=when{
                    response.code()==401||response.code()==403->{clearSelection();PaymentRegisterState(filters=actual,reading=false,code=response.code())}
                    !response.isSuccessful||page==null||pos?.first!=true||(after!=null&&pos.second==after)->(if(keep)old else PaymentRegisterState(filters=actual)).copy(reading=false,code=if(response.isSuccessful)502 else response.code(),retryAppend=after!=null)
                    else->PaymentRegisterState(rows=((if(after==null)emptyList()else old.rows)+page.data.orEmpty()).distinctBy{it.id},filters=actual,total=page.meta!!.total,next=pos.second,reading=false)
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){
                if(token!=SessionManager.token()){enter();return@launch}
                list.value=(if(keep&&current())old else PaymentRegisterState(filters=f)).copy(reading=false,code=0,retryAppend=keep&&append)
            }
        }
    }
    fun choose(id:String){
        clearSelection()
        val token=SessionManager.token();if(token==null || !current() || id.isBlank()){selected.value=SelectedPayment(id,code=if(token==null)401 else 404);return}
        val base=origin!!;selected.value=SelectedPayment(id,loading=true)
        detailJob=viewModelScope.launch{
            try{
                val r=ApiClient.financeApi(base).ownPaymentRecord(id)
                if(token!=SessionManager.token() || !current()){selected.value=SelectedPayment(id,code=401);return@launch}
                val e=r.body();val row=e?.data?.takeIf{r.isSuccessful&&e.success&&it.id==id&&it.validRegisterRecord()}
                selected.value=if(row==null)SelectedPayment(id,code=if(r.isSuccessful)502 else r.code())else SelectedPayment(id,row)
            }catch(e:CancellationException){throw e}catch(_:Exception){selected.value=SelectedPayment(id,code=0)}
        }
    }
}
