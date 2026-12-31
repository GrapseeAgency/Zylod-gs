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

internal data class LedgerDetail(val row:WalletTransactionDetailDto?=null,val loading:Boolean=false,val code:Int?=null)
internal class TransactionDetailViewModel(private val context:Context):ViewModel(){
    private val mutable=MutableStateFlow(LedgerDetail(loading=true))
    val state=mutable.asStateFlow()
    private var job:Job?=null
    private var owner:String?=null
    private var origin:String?=null
    private var draftId:String?=null
    private var draftToken:String?=null
    private var draftOrigin:String?=null
    private var issueText=""
    fun issueFor(id:String):String=issueText.takeIf{
        draftId==id && draftToken!=null && draftToken==SessionManager.token() && draftOrigin!=null && ServerConfig.cached(context)==draftOrigin
    }.orEmpty()
    fun editIssue(id:String,value:String):Boolean{
        val row=mutable.value.row?:return false
        if(!current(row,id) || value.length>2000)return false
        draftId=id;draftToken=owner;draftOrigin=origin;issueText=value;return true
    }
    fun current(d:WalletTransactionDetailDto,reference:String)=d.id==reference && d===mutable.value.row &&
        owner!=null && owner==SessionManager.token() && origin!=null && ServerConfig.cached(context)?.let{it==origin}!=false
    fun load(id:String){
        job?.cancel();owner=null;origin=null
        val token=SessionManager.token()
        if(draftId!=id || draftToken!=token || draftOrigin!=ServerConfig.cached(context)){
            draftId=null;draftToken=null;draftOrigin=null;issueText=""
        }
        if(id.isBlank() || token==null){mutable.value=LedgerDetail(code=if(token==null)401 else 404);return}
        mutable.value=LedgerDetail(loading=true)
        job=viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(context)
                val res=ApiClient.walletApi(base).transaction(id)
                if(SessionManager.token()!=token || ServerConfig.cached(context)?.let{it!=base}==true){load(id);return@launch}
                val e=res.body()
                val row=e?.data?.takeIf{res.isSuccessful && e.success && it.id==id && it.referenceNumber==id && validPostingCurrency(it.currency) && it.status=="recorded"}
                if(row==null){mutable.value=LedgerDetail(code=if(res.isSuccessful)502 else res.code());return@launch}
                val stamped=originalPostingCurrency(row.currency,row.currencySource);val safe=if(stamped==null)row.copy(currency=null,paymentMethod=null,fee=null,evidence=null)else row.copy(currency=stamped)
                owner=token;origin=base;mutable.value=LedgerDetail(row=safe)
            }catch(e:CancellationException){throw e}catch(_:Exception){mutable.value=LedgerDetail(code=0)}
        }
    }
}
fun transactionIdFromQuery(query:String?):String?{
    val raw=query?.trim().orEmpty()
    if(raw.isBlank())return null
    val encoded=raw.removePrefix("?").split('&').firstOrNull{it.substringBefore('=')=="id"}?.substringAfter('=',"")
    return (encoded?:raw.takeIf{'=' !in it})?.let{android.net.Uri.decode(it)}?.takeIf{it.isNotBlank()}
}
