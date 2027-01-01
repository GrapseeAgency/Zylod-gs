package com.zylod.wholesale.ui.wishlist

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.contactDigest
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*

internal data class WorksheetState(val reading:Boolean=false,val problem:String?=null,val owner:String?=null,val source:WorksheetSource?=null,val variant:String?=null,val qty:String="",
 val lines:List<SheetLine> = emptyList(),val frozen:FrozenSheet?=null,val reply:SheetReply?=null,val absent:Boolean=false,val last:Boolean=false)
internal class ShelfWorksheetViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(WorksheetState());val state=m.asStateFlow()
 private var g=0;private var job:Job?=null;private var host="";private var token:String?=null;private var pref="";private var wire:WorksheetApi?=null
 fun live(owner:String?)=owner!=null&&owner==m.value.owner&&token!=null&&token==SessionManager.token()&&host.isNotBlank()&&host==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun active(i:Int)=g==i&&live(m.value.owner)
 fun leave(){g++;job?.cancel();wire=null;token=null;host="";pref="";m.value=WorksheetState()}
 private fun stored(k:String)=ZylodApp.instance.securePrefs.getString(k,null)?.let{ApiClient.json.decodeFromString(FrozenSheet.serializer(),it).also{v->require(v.valid()&&v.owner==m.value.owner)}}
 fun attach(owner:String){leave();val i=g
    host=ServerConfig.cached(ctx)?.trimEnd('/')?:return;token=SessionManager.token()?:return
    m.value=WorksheetState(owner=owner);wire=reviewedOwnerWire(host,token!!){active(i)}.create(WorksheetApi::class.java)
    pref="saved_worksheet_"+contactDigest(host,owner)
    try{val f=stored(pref);m.value=m.value.copy(frozen=f,last=stored(pref+"_last")!=null);if(f!=null)recover()}
    catch(_:Exception){m.value=m.value.copy(problem="storage")}
 }
 fun choose(row:ShelfRow){
    val s=m.value;val a=wire?:return;val owner=s.owner?:return;if(!live(owner)||s.reading||s.frozen!=null||!row.valid("wishlist")||row.product?.publication!="published")return
    val i=g;m.value=s.copy(reading=true,source=null,variant=null,qty="",problem=null)
    job=viewModelScope.launch{try{
        val r=a.source(row.id);if(!active(i))return@launch
        val v=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?.singleOrNull()?.takeIf{it.id==row.id&&it.buyerId==owner&&it.productId==row.product.productId&&it.product.id==it.productId}
        m.value=m.value.copy(reading=false,source=v?.takeIf{it.product.available()},problem=when{v==null->"changed";!v.product.available()->"unavailable";else->null})
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(reading=false,problem="read")}}
 }
 fun option(id:String){val s=m.value;if(s.reading||s.frozen!=null||!live(s.owner)||s.source?.product?.buyingOptions?.none{it.id==id}!=false)return;m.value=s.copy(variant=id,problem=null)}
 fun quantity(raw:String){val s=m.value;if(!s.reading&&s.frozen==null&&live(s.owner)&&raw.length<=36)m.value=s.copy(qty=raw,problem=null)}
 fun cancelSource(){val s=m.value;if(!s.reading&&s.frozen==null)m.value=s.copy(source=null,variant=null,qty="",problem=null)}
 fun reviewLine(){val s=m.value;val owner=s.owner?:return;val src=s.source?:return
    if(!live(owner)||s.frozen!=null||s.reading)return;val row=src.line(owner,s.variant,s.qty)?:return
    val lines=s.lines.filterNot{it.wishlistItemId==row.wishlistItemId}+row;if(lines.size>50){m.value=s.copy(problem="maximum");return}
    m.value=s.copy(lines=lines,source=null,qty="",variant=null,problem=null)
 }
 fun removeLine(id:String){val s=m.value;if(s.frozen==null&&!s.reading&&live(s.owner))m.value=s.copy(lines=s.lines.filterNot{it.wishlistItemId==id},problem=null)}
 fun recover(last:Boolean=false){val s=m.value;val a=wire?:return;if(!live(s.owner)||s.reading)return
    val f=runCatching{s.frozen?:if(last)stored(pref+"_last")else stored(pref)}.getOrNull()?:return
    val i=g;m.value=s.copy(reading=true,frozen=f,reply=null,absent=false,problem=null);job=viewModelScope.launch{readOriginal(a,i,f)}
 }
 private suspend fun readOriginal(a:WorksheetApi,i:Int,f:FrozenSheet){
    try{val r=a.submit(f.key,SheetPayload(f.items,true));if(!active(i))return
        val receipt=r.body()?.takeIf{r.isSuccessful&&it.matches(f,true)}
        val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
        val absent=r.code()==409&&code=="bulk_cart_filing_not_found"&&stored(pref)==f
        m.value=m.value.copy(reading=false,frozen=f,reply=receipt,absent=absent,problem=if(receipt==null&&!absent)"original"else null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(reading=false,problem="original")}}
 fun send(){val s=m.value;val a=wire?:return;val owner=s.owner?:return
    if(!live(owner)||s.reading||s.source!=null||s.frozen!=null&&!s.absent||s.problem=="storage")return
    val f=s.frozen?:FrozenSheet.from(owner,s.lines)?:return
    val storedOK=runCatching{val old=stored(pref);if(s.frozen!=null)old==f else old==null&&ZylodApp.instance.securePrefs.edit().putString(pref,ApiClient.json.encodeToString(FrozenSheet.serializer(),f)).commit()}.getOrDefault(false)
    if(!storedOK){m.value=s.copy(problem="storage");return}
    val i=g;m.value=s.copy(reading=true,frozen=f,absent=false,problem=null)
    job=viewModelScope.launch{try{val r=a.submit(f.key,SheetPayload(f.items,false));if(!active(i))return@launch
        val receipt=r.body()?.takeIf{r.isSuccessful&&it.matches(f,false)}
        if(receipt==null)readOriginal(a,i,f)else m.value=m.value.copy(reading=false,reply=receipt)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))readOriginal(a,i,f)}}
 }
 fun finish(){val s=m.value;val f=s.frozen?:return;if(!live(s.owner)||s.reading||s.reply==null&&!s.absent)return
    val ok=runCatching{val old=stored(pref);require(old==null||old==f);val edit=ZylodApp.instance.securePrefs.edit().remove(pref)
        if(s.reply!=null)edit.putString(pref+"_last",ApiClient.json.encodeToString(FrozenSheet.serializer(),f));edit.commit()}.getOrDefault(false)
    if(ok)m.value=WorksheetState(owner=s.owner,last=ZylodApp.instance.securePrefs.contains(pref+"_last"))else m.value=s.copy(problem="storage")
 }
}
