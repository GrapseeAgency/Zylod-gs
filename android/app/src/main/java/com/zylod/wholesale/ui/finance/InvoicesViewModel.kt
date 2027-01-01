package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class ArchiveState(val rows:List<CommercialSummary> = emptyList(),val next:CommercialPosition?=null,
    val filters:StatementFilters=StatementFilters(),val loading:Boolean=true,val error:Int?=null,val retryAppend:Boolean=false,
    val totalMatching:Int?=null){
    val status get()=filters.status
    val recent get()=filters.period=="last30"
}
internal class InvoicesViewModel(private val context:Context,val supplier:Boolean):ViewModel(){
 private val mutable=MutableStateFlow(ArchiveState());val state=mutable.asStateFlow()
 private var g=0;private var job:Job?=null;private var token:String?=null;private var base:String?=null;private var initial:StatementFilters?=null
 fun live()=token!=null&&SessionManager.token()==token&&base!=null&&ServerConfig.cached(context)==base
 fun leave(){g++;job?.cancel();token=null;base=null;initial=null;mutable.value=ArchiveState()}
 fun enter(query:StatementFilters?){
    val old=initial;val same=old==query && live();if(!same)leave()
    initial=query
    if(query==null){mutable.value=ArchiveState(loading=false,error=404);return}
    if(SessionManager.token()==null){mutable.value=ArchiveState(loading=false,error=401);return}
    if(same && mutable.value.rows.isNotEmpty() && mutable.value.error==null)return
    load(if(same)mutable.value else ArchiveState(filters=query),false)
 }
 fun filter(f:StatementFilters){if(f.valid() && initial!=null)load(ArchiveState(filters=f),false)}
 fun refresh(){if(live())load(mutable.value,false)else enter(initial)}
 fun retry(){val s=mutable.value;if(live())load(s,s.retryAppend&&s.next!=null)else enter(initial)}
 fun more(){val s=mutable.value;if(live() && !s.loading && s.next!=null)load(s,true)}
 private fun load(start:ArchiveState,append:Boolean){
    g++;val now=g;job?.cancel();val t=SessionManager.token()
    if(t==null){mutable.value=ArchiveState(loading=false,error=401);return}
    token=t;mutable.value=start.copy(loading=true,error=null)
    job=viewModelScope.launch{try{
       val resolved=ServerConfig.resolve(context)
       if(now!=g||t!=SessionManager.token())return@launch
       if(base!=null && base!=resolved){val q=initial;leave();enter(q);return@launch}
       base=resolved
       val api=reviewedOwnerWire(resolved,t){now==g&&live()}.create(CommercialStatementReads::class.java)
       val q=start.filters;val c=start.next.takeIf{append}
       val res=api.statementArchive(q.status,if(supplier)"supplier" else "purchases",20,c?.nextCursor,c?.nextBefore,q.period,from=q.from,to=q.to,orderNumber=q.orderNumber)
       if(now!=g||!live())return@launch
       val b=res.body();val total=b?.meta?.totalMatching;val page=if(res.isSuccessful && b!=null && total!=null && total>=0 && b.data?.all{q.orderNumber==null || it.orderNumber==q.orderNumber}==true)
           archivePage(if(append)start.rows else emptyList(),b,supplier) else null
       mutable.value=when{
          res.code() in setOf(401,403)->ArchiveState(filters=q,loading=false,error=res.code())
          page==null || c!=null&&c.nextCursor==page.second?.nextCursor && c.nextBefore==page.second?.nextBefore->start.copy(loading=false,error=if(res.isSuccessful)502 else res.code(),retryAppend=append)
          else->start.copy(rows=page.first,next=page.second,totalMatching=total,loading=false,error=null,retryAppend=false)
       }
    }catch(e:CancellationException){throw e}catch(_:Exception){if(now==g&&SessionManager.token()==t)mutable.value=start.copy(loading=false,error=0,retryAppend=append)}}
 }
}
