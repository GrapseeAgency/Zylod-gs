package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class EvidenceUi(val busy:Boolean=true,val ready:Boolean=false,val problem:String?=null,val attempts:List<PaymentAttempt> = emptyList(),
    val refunds:List<RefundEvidence> = emptyList(),val total:Int?=null,val next:String?=null,val attempt:PaymentAttempt?=null,
    val refund:RefundEvidence?=null,val selected:String?=null)

internal class OwnerEvidenceViewModel(private val ctx:Context):ViewModel(){
    private val m=MutableStateFlow(EvidenceUi());val state=m.asStateFlow()
    private var gen=0;private var job:Job?=null;private var token:String?=null;private var origin="";private var a:OwnerMoneyEvidenceApi?=null
    private var scope:EvidenceScope?=null
    fun live()=token!=null && token==SessionManager.token() && origin.isNotBlank() && ServerConfig.cached(ctx)?.trimEnd('/')==origin
    private fun current(g:Int)=g==gen && live()
    fun leave(){gen++;job?.cancel();token=null;origin="";a=null;scope=null;m.value=EvidenceUi()}
    fun enter(s:EvidenceScope?){
        leave();val g=gen;scope=s
        if(s==null){m.value=EvidenceUi(false,problem="scope");return}
        val t=SessionManager.token()?:run{m.value=EvidenceUi(false,problem="login");return}
        token=t
        job=viewModelScope.launch {try{
            val h=ServerConfig.resolve(ctx).trimEnd('/');if(g!=gen || t!=SessionManager.token())return@launch;origin=h
            val api=reviewedOwnerWire(h,t){current(g)}.create(OwnerMoneyEvidenceApi::class.java);a=api
            if(s.selected!=null)read(s.selected,s.order,api,s,g) else listPage(null,api,s,g)
        }catch(e:CancellationException){throw e}catch(_:Exception){if(g==gen)m.value=EvidenceUi(false,problem="unavailable")} }
    }
    private fun failure(code:Int)=when(code){401->"login";403->"denied";404->"missing";429->"limited";else->"unavailable"}
    private suspend fun listPage(cursor:String?,api:OwnerMoneyEvidenceApi,s:EvidenceScope,g:Int){
        val old=m.value
        if(s.view=="refund"){
            val r=api.refunds(s.order,s.ret,cursor=cursor);if(!current(g))return
            val p=r.body()?.takeIf { r.isSuccessful && it.success && it.meta.valid(it.data.size) && it.data.all { row->row.valid(orderScope=s.order,returnScope=s.ret) } }
            if(p==null || cursor!=null && cursor==p.meta.nextCursor){m.value=if(r.code()==401||r.code()==403)EvidenceUi(false,problem=failure(r.code())) else old.copy(busy=false,problem=failure(r.code()));return}
            m.value=EvidenceUi(false,true,refunds=((if(cursor!=null)old.refunds else emptyList())+p.data).distinctBy { it.id },total=p.meta.total,next=p.meta.nextCursor)
        }else{
            val r=api.attempts(s.view,s.order,cursor=cursor);if(!current(g))return
            val p=r.body()?.takeIf { r.isSuccessful && it.success && it.meta.valid(it.data.size) && it.data.all { row->row.valid(orderScope=s.order,view=s.view) } }
            if(p==null || cursor!=null && cursor==p.meta.nextCursor){m.value=if(r.code()==401||r.code()==403)EvidenceUi(false,problem=failure(r.code())) else old.copy(busy=false,problem=failure(r.code()));return}
            m.value=EvidenceUi(false,true,attempts=((if(cursor!=null)old.attempts else emptyList())+p.data).distinctBy { it.id },total=p.meta.total,next=p.meta.nextCursor)
        }
    }
    fun list(more:Boolean=false){
        val old=m.value;val api=a?:return;val s=scope?:return
        if(old.busy||!live())return;val cursor=if(more)old.next?:return else null
        val g=gen;m.value=old.copy(busy=true,selected=null,attempt=null,refund=null,problem=null)
        job=viewModelScope.launch {try{listPage(cursor,api,s,g)}catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))m.value=m.value.copy(busy=false,problem="unavailable")} }
    }
    private suspend fun read(id:String,order:String?,api:OwnerMoneyEvidenceApi,s:EvidenceScope,g:Int){
        // Never substitute a different attempt after a status change or a missing scoped detail.
        val old=m.value.copy(selected=id,attempt=null,refund=null)
        if(s.view=="refund"){
            val r=api.refund(id,order,s.ret);if(!current(g))return
            val d=r.body()?.takeIf { r.isSuccessful && it.success && it.data.valid(id,order,s.ret) }?.data
            m.value=old.copy(busy=false,ready=true,refund=d,problem=if(d==null)failure(r.code()) else null)
        }else{
            val r=api.attempt(id,order);if(!current(g))return
            val d=r.body()?.takeIf { r.isSuccessful && it.success && it.data.valid(id,order) }?.data
            m.value=old.copy(busy=false,ready=true,attempt=d,problem=if(d==null)failure(r.code()) else null)
        }
    }
    fun select(id:String){
        val old=m.value;val api=a?:return;val s=scope?:return;if(old.busy||!live())return
        val order=old.attempts.firstOrNull { it.id==id }?.orderId?:old.refunds.firstOrNull { it.id==id }?.orderId?:s.order
        if(s.selected!=id && old.selected!=id && old.attempts.none {it.id==id} && old.refunds.none {it.id==id})return
        val g=gen;m.value=old.copy(busy=true,selected=id,attempt=null,refund=null,problem=null)
        job=viewModelScope.launch{try{read(id,order,api,s,g)}catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))m.value=m.value.copy(busy=false,problem="unavailable")} }
    }
    fun unselect(){if(!m.value.busy)m.value=m.value.copy(selected=null,attempt=null,refund=null,problem=null)}
}
