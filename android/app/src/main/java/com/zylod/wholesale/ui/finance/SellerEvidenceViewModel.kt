package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class SellerUi(val busy:Boolean=true,val problem:String?=null,val window:EarningsWindow=EarningsWindow("month"),
    val earnings:SupplierEarnings?=null,val number:String?=null,val rows:List<SettlementRow> = emptyList(),val next:String?=null,
    val total:Int?=null,val shipments:Int?=null,val selected:String?=null,val detail:SettlementRow?=null,val selection:SettlementSelection=SettlementSelection(),val gross:Double?=null)

internal class SellerEvidenceViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(SellerUi()); val state=m.asStateFlow()
 private var gen=0;private var job:Job?=null;private var token:String?=null;private var origin="";private var api:SupplierEarningsApi?=null
 fun live()=token!=null && SessionManager.token()==token && origin.isNotBlank() && ServerConfig.cached(ctx)?.trimEnd('/')==origin
 fun exportCurrent(v:SupplierEarnings)=live() && m.value.earnings===v && !m.value.busy
 private fun valid(g:Int)=g==gen && live()
 private fun reason(code:Int)=when(code){401->"login";403->"role";429->"limited";else->"read"}
 fun leave(){gen++;job?.cancel();token=null;origin="";api=null;m.value=SellerUi()}
 fun enter(isRegister:Boolean,initialOrder:String?=null,badScope:Boolean=false,initialWindow:EarningsWindow=EarningsWindow("month")){
    leave();val g=gen
    if(badScope || !initialWindow.valid()){m.value=SellerUi(false,problem="scope");return}
    val t=SessionManager.token()?:run {m.value=SellerUi(false,problem="login");return};token=t
    job=viewModelScope.launch {try{
       val h=ServerConfig.resolve(ctx).trimEnd('/');if(g!=gen||SessionManager.token()!=t)return@launch;origin=h
       val a=reviewedOwnerWire(h,t){valid(g)}.create(SupplierEarningsApi::class.java);api=a
       if(isRegister)readRows(a,g,order=initialOrder) else readEarnings(a,g,initialWindow)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(g==gen)m.value=SellerUi(false,problem="read")} }
 }
 private suspend fun readEarnings(a:SupplierEarningsApi,g:Int,w:EarningsWindow){
    val r=a.earnings(w.mode,w.from,w.to);if(!valid(g))return
    val v=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(w)}?.data
    m.value=SellerUi(false,if(v==null)reason(r.code()) else null,w,v)
 }
 fun earnings(w:EarningsWindow){
    val a=api?:return;if(m.value.busy||!live()||!w.valid())return
    val g=gen;m.value=SellerUi(true,window=w)
    job=viewModelScope.launch{try{readEarnings(a,g,w)}catch(e:CancellationException){throw e}catch(_:Exception){if(valid(g))m.value=SellerUi(false,"read",w)}}
 }
 private suspend fun readRows(a:SupplierEarningsApi,g:Int,number:String?=null,cursor:String?=null,order:String?=null,sel:SettlementSelection=SettlementSelection()){
    val old=m.value;val r=a.statements(order,number,cursor=cursor,evidence=sel.evidence,period=sel.dates.mode,from=sel.dates.from,to=sel.dates.to);if(!valid(g))return
    val v=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(order,number,sel)&&(cursor==null||it.data.nextCursor!=cursor)}?.data
    if(v==null){m.value=if(r.code()==401||r.code()==403)SellerUi(false,reason(r.code())) else old.copy(busy=false,problem="read");return}
    if(order!=null){
        val x=v.items.singleOrNull()
        m.value=old.copy(busy=false,selected=order,detail=x,problem=if(x==null)"missing" else null)
    }else{
        m.value=SellerUi(false,number=number,selection=sel,gross=v.totalGross,total=v.totalOrderCount,shipments=v.totalShipmentCount,next=v.nextCursor,
            rows=((if(cursor==null)emptyList() else old.rows)+v.items).distinctBy{it.id})
    }
 }
 fun list(number:String?=m.value.number,more:Boolean=false,sel:SettlementSelection=m.value.selection){
    val a=api?:return;val s=m.value;if(!sel.valid() || more && sel!=s.selection || s.busy||!live()||number!=null&&(number.trim().isEmpty()||number.length>190||number.any(Char::isISOControl)))return
    val cursor=if(more)s.next?:return else null
    val g=gen;m.value=if(more)s.copy(busy=true,problem=null) else SellerUi(true,number=number,selection=sel)
    job=viewModelScope.launch{try{readRows(a,g,number?.trim(),cursor,sel=sel)}catch(e:CancellationException){throw e}catch(_:Exception){if(valid(g))m.value=m.value.copy(busy=false,problem="read")}}
 }
 fun select(id:String){
    val a=api?:return;val s=m.value;if(s.busy||!live()||id!=s.selected&&s.rows.none{it.id==id})return
    val g=gen;m.value=s.copy(busy=true,detail=null,selected=id,problem=null)
    job=viewModelScope.launch{try{readRows(a,g,order=id,sel=s.selection)}catch(e:CancellationException){throw e}catch(_:Exception){if(valid(g))m.value=m.value.copy(busy=false,problem="read")}}
 }
 fun closeDetail(){if(!m.value.busy)m.value=m.value.copy(selected=null,detail=null,problem=null)}
}
