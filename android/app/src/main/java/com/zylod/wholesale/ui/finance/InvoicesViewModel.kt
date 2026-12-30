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

internal data class ArchiveState(val rows:List<CommercialSummary> = emptyList(),val next:CommercialPosition?=null,
    val status:String="all",val recent:Boolean=false,val loading:Boolean=true,val error:Int?=null,val retryAppend:Boolean=false)
internal class InvoicesViewModel(private val context:Context,val supplier:Boolean):ViewModel(){
    private val mutable=MutableStateFlow(ArchiveState())
    val state=mutable.asStateFlow()
    private var job:Job?=null
    // Never persist a commercial archive under a device-wide key.
    private var credential:String?=null
    private var origin:String?=null
    fun enter(){
        if(SessionManager.token()==null){job?.cancel();credential=null;origin=null;mutable.value=ArchiveState(loading=false,error=401);return}
        val s=mutable.value
        load(s,false,keepOnReturn=true)
    }
    fun filter(status:String,recent:Boolean){
        if(status !in setOf("all","paid","partial","awaiting_payment","refunded"))return
        load(ArchiveState(status=status,recent=recent),false)
    }
    fun refresh(){load(mutable.value,false)}
    fun retry(){val s=mutable.value;load(s,s.retryAppend && s.next!=null)}
    fun more(){val s=mutable.value;if(!s.loading && s.next!=null)load(s,true)}
    private fun load(input:ArchiveState,requestedAppend:Boolean,keepOnReturn:Boolean=false){
        job?.cancel()
        val token=SessionManager.token()
        if(token==null){enter();return}
        // Resolve the configured origin off the UI thread before retaining records.
        val priorToken=credential
        val cached=ServerConfig.cached(context)
        val sameAccount=priorToken==token && (cached==null || origin==cached)
        val initial=if(sameAccount)input else ArchiveState(status=if(priorToken==null)input.status else "all",recent=priorToken==null && input.recent)
        if(!sameAccount || !keepOnReturn)mutable.value=initial.copy(loading=true,error=null)
        job=viewModelScope.launch{
            var s=initial
            var append=false
            try{
                val base=ServerConfig.resolve(context)
                val same=origin==base && priorToken==token
                if(SessionManager.token()!=token){enter();return@launch}
                if(keepOnReturn && same && s.rows.isNotEmpty() && s.error==null)return@launch
                if(!same && sameAccount)s=ArchiveState()
                credential=token;origin=base
                append=requestedAppend && same
                val cursor=s.next.takeIf{append}
                mutable.value=s.copy(loading=true,error=null)
                val res=ApiClient.financeApi(base).statementArchive(s.status,if(supplier)"supplier" else "management",20,cursor?.nextCursor,cursor?.nextBefore,if(s.recent)"last30" else null)
                if(SessionManager.token()!=token || ServerConfig.cached(context)?.let{it!=base}==true){enter();return@launch}
                val page=if(res.isSuccessful)res.body()?.let{archivePage(if(append)s.rows else emptyList(),it,supplier)} else null
                mutable.value=when{
                    res.code()==401 || res.code()==403 -> ArchiveState(status=s.status,recent=s.recent,loading=false,error=res.code())
                    page==null || (cursor!=null&&cursor==page.second) -> s.copy(loading=false,error=if(res.isSuccessful)502 else res.code(),retryAppend=append)
                    else -> s.copy(rows=page.first,next=page.second,loading=false,error=null,retryAppend=false)
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){
                if(SessionManager.token()!=token)enter() else mutable.value=s.copy(loading=false,error=0,retryAppend=append)
            }
        }
    }
}
