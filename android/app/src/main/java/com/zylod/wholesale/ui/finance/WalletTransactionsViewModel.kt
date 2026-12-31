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

internal data class LedgerFilters(val type:String="",val direction:String="",val search:String="",val from:String="",val to:String="")
internal data class LedgerPosition(val id:String,val before:String)
internal data class LedgerState(val rows:List<WalletTransactionDto> = emptyList(),val next:LedgerPosition?=null,
    val filters:LedgerFilters=LedgerFilters(),val total:Int=0,val loading:Boolean=true,val code:Int?=null,val retryAppend:Boolean=false)
internal fun ledgerPageResult(before:List<WalletTransactionDto>,page:WalletTransactionsDataDto):Pair<List<WalletTransactionDto>,LedgerPosition?>?{
    if(page.transactions.any{it.id.isNullOrBlank() || !validPostingCurrency(it.currency) || it.status!="recorded"} || page.total<0)return null
    val next=if(page.hasMore) {
        val id=page.nextCursor?.takeIf{it.isNotBlank()}?:return null
        val time=page.nextBefore?.takeIf{it.isNotBlank()}?:return null
        if(page.transactions.lastOrNull()?.id!=id)return null
        LedgerPosition(id,time)
    }else null
    return (before+page.transactions.map{it.copy(currency=originalPostingCurrency(it.currency,it.currencySource))}).distinctBy{it.id} to next
}
/** Active 105 never loads a device-wide financial cache. Entries are retained
 * on a failed next read only while they belong to the same origin and session. */
internal class WalletTransactionsViewModel(private val context:Context):ViewModel(){
    private val mutable=MutableStateFlow(LedgerState())
    val state=mutable.asStateFlow()
    private var job:Job?=null
    private var owner:String?=null
    private var origin:String?=null
    fun isCurrent()=owner!=null && owner==SessionManager.token() && origin!=null && ServerConfig.cached(context)?.let{it==origin}!=false
    fun enter(){load(mutable.value.filters,false,true)}
    fun filter(f:LedgerFilters){load(f,false,false)}
    fun retry(){load(mutable.value.filters,mutable.value.retryAppend,false)}
    fun more(){if(!mutable.value.loading&&mutable.value.next!=null)load(mutable.value.filters,true,false)}
    private fun load(requested:LedgerFilters,more:Boolean,returning:Boolean){
        job?.cancel()
        val token=SessionManager.token()
        if(token==null){owner=null;origin=null;mutable.value=LedgerState(loading=false,code=401);return}
        val prior=mutable.value
        val retained=isCurrent()
        val f=if(returning && owner!=null && !retained)LedgerFilters()else requested
        val canRetain=retained && prior.filters==f && (more||returning)
        if(!canRetain)mutable.value=LedgerState(filters=f) else if(!returning)mutable.value=prior.copy(loading=true,code=null)
        job=viewModelScope.launch{
            var base:String?=null
            var keep=false
            try{
                base=ServerConfig.resolve(context)
                if(SessionManager.token()!=token){enter();return@launch}
                keep=canRetain && origin==base
                if(returning && keep && prior.rows.isNotEmpty() && prior.code==null)return@launch
                val effective=if(returning && origin!=null && origin!=base)LedgerFilters() else f
                owner=token;origin=base
                val after=if(keep && more)prior.next else null
                if(!keep)mutable.value=LedgerState(filters=effective)
                val res=ApiClient.walletApi(base).ledgerPage(after=after?.id,before=after?.before,
                    type=effective.type.ifBlank{null},direction=effective.direction.ifBlank{null},search=effective.search.trim().ifBlank{null},from=effective.from.ifBlank{null},to=effective.to.ifBlank{null})
                if(!isCurrent()){enter();return@launch}
                val envelope=res.body()
                val data=envelope?.data?.takeIf{res.isSuccessful && envelope.success}
                val result=data?.let{ledgerPageResult(if(after==null)emptyList()else prior.rows,it)}
                mutable.value=when{
                    res.code()==401 || res.code()==403->LedgerState(filters=effective,loading=false,code=res.code())
                    data==null || result==null || (after!=null && result.second==after)->(if(keep)prior else LedgerState(filters=effective)).copy(loading=false,code=if(res.isSuccessful)502 else res.code(),retryAppend=after!=null)
                    else->LedgerState(result.first,result.second,effective,data.total,loading=false)
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){
                if(SessionManager.token()!=token || (base!=null && ServerConfig.cached(context)?.let{it!=base}==true))enter()
                else mutable.value=(if(keep)prior else LedgerState(filters=f)).copy(loading=false,code=0,retryAppend=keep&&more)
            }
        }
    }
}
