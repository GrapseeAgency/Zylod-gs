package com.zylod.wholesale.ui.wishlist

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.contactDigest
import com.zylod.wholesale.ui.orderdetail.parseBuyerId
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.*

internal data class SavedMoveState(val visible:Boolean=false,val row:SaveForLaterRowDto?=null,val typed:String="",val review:SavedMoveReview?=null,
    val pending:SavedMoveReview?=null,val receipt:SavedMoveReceipt?=null,val replayed:Boolean=false,val loading:Boolean=false,val sending:Boolean=false,
    val error:String?=null,val absent:Boolean=false,val conflict:Boolean=false,val hasOriginal:Boolean=false)

internal class SavedMoveReviewViewModel(private val app:Context):ViewModel(){
    private val m=MutableStateFlow(SavedMoveState());val state=m.asStateFlow()
    private var read:Job?=null;private var seq=0
    private data class Scope(val owner:String,val origin:String,val token:String)
    private fun scope():Scope?{
        val owner=parseBuyerId(SessionManager.userJson())?.takeIf(String::isNotBlank)?:return null
        val host=ServerConfig.cached(app)?.trimEnd('/')?.takeIf(String::isNotBlank)?:return null
        return Scope(owner,host,SessionManager.token()?:return null)
    }
    private fun api(w:Scope)=reviewedOwnerWire(w.origin,w.token){scope()==w}.create(SavedMoveWire::class.java)
    private val prefs get()=ZylodApp.instance.securePrefs
    private fun key(w:Scope)="saved_move_"+contactDigest(w.origin,w.owner)
    private fun decode(s:String?)=s?.let{ApiClient.json.decodeFromString(SavedMoveReview.serializer(),it).also{v->require(v.authorizable())}}
    private fun encode(v:SavedMoveReview)=ApiClient.json.encodeToString(SavedMoveReview.serializer(),v)
    private fun outstanding(w:Scope):SavedMoveReview?{
        val legacy=app.getSharedPreferences("native_saved_move_v1",Context.MODE_PRIVATE);val old=w.origin.length.toString()+":"+w.origin+w.owner
        val saved=decode(prefs.getString(key(w),null));val migrated=decode(legacy.getString(old,null))?:return saved
        require(saved==null||saved==migrated)
        if(saved==null)check(prefs.edit().putString(key(w),encode(migrated)).commit())
        check(legacy.edit().remove(old).commit());return migrated
    }
    private fun previous(w:Scope)=decode(prefs.getString(key(w)+"_last",null))
    private fun rememberReceipt(w:Scope,v:SavedMoveReview){
        val existing=outstanding(w);require(existing==null||existing==v)
        check(prefs.edit().putString(key(w)+"_last",encode(v)).remove(key(w)).commit())
    }
    private fun code(r:retrofit2.Response<*>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
    fun resume(){val w=scope()?:run{m.value=SavedMoveState();return};++seq;read?.cancel()
        try{val v=outstanding(w);m.value=SavedMoveState(visible=v!=null,pending=v,hasOriginal=previous(w)!=null);if(v!=null)original()}
        catch(_:Exception){m.value=SavedMoveState(visible=true,error="storage")}
    }
    fun openOriginal(){val w=scope()?:return;if(m.value.sending)return
        try{val v=outstanding(w)?:previous(w)?:return;m.value=SavedMoveState(visible=true,pending=v,hasOriginal=true);original()}
        catch(_:Exception){m.value=SavedMoveState(visible=true,error="storage")}
    }
    fun open(row:SaveForLaterRowDto){
        if(m.value.sending)return;val w=scope()?:return
        try{if(outstanding(w)!=null){resume();return}
            if(row.userId!=w.owner||row.id.isNullOrBlank()||row.productId.isNullOrBlank())return
            m.value=SavedMoveState(visible=true,row=row,hasOriginal=previous(w)!=null);review()
        }catch(_:Exception){m.value=SavedMoveState(visible=true,error="storage")}
    }
    fun edit(raw:String){if(m.value.sending||m.value.pending!=null||raw.length>36)return;++seq;read?.cancel()
        m.update{it.copy(typed=raw,review=null,receipt=null,loading=false,error=null)}}
    fun dismiss(){if(m.value.sending)return;++seq;read?.cancel();m.update{it.copy(visible=false,loading=false)}}
    fun forgetAfterCartCheck(){val s=m.value;val v=s.pending?:return;val w=scope()?:return
        if(s.loading||s.sending||!(s.absent||s.conflict))return
        viewModelScope.launch{gate.withLock{if(scope()==w && outstanding(w)==v && prefs.edit().remove(key(w)).commit())m.value=SavedMoveState(hasOriginal=previous(w)!=null)}}
    }
    fun review(){val s=m.value;val row=s.row?:return;val w=scope()?:return
        if(s.sending||s.pending!=null||row.userId!=w.owner)return
        val raw=s.typed.trim();val qty=raw.takeIf{it.isNotEmpty()}?.let(::savedMoveQuantity)
        if(raw.isNotEmpty()&&qty==null){m.update{it.copy(error="quantity",review=null)};return}
        val i=++seq;read?.cancel();m.update{it.copy(loading=true,review=null,error=null,receipt=null)}
        read=viewModelScope.launch{try{val r=api(w).reviewMove(row.id!!,SavedMoveBody("preview",quantity=qty))
            if(i!=seq||scope()!=w)return@launch
            val v=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?.takeIf{it.matches(row,qty)}
            m.update{it.copy(loading=false,review=v,error=if(v==null||v.ready&&!v.authorizable())"terms" else null)}
        }catch(e:CancellationException){throw e}catch(_:Exception){if(i==seq&&scope()==w)m.update{it.copy(loading=false,error="terms")}}}
    }
    fun original(){val s=m.value;val v=s.pending?:return;val w=scope()?:return;if(s.sending)return
        val i=++seq;read?.cancel();m.update{it.copy(visible=true,loading=true,error=null,absent=false,conflict=false)}
        read=viewModelScope.launch{try{val r=api(w).originalMove(v.savedItemId!!,v.reviewKey!!)
            if(seq!=i||scope()!=w)return@launch
            val z=r.body()?.takeIf{r.isSuccessful&&it.verifies(w.owner,v)}
            if(z!=null){gate.withLock{if(seq==i&&scope()==w){rememberReceipt(w,v);m.value=SavedMoveState(visible=true,receipt=z.data,replayed=true,hasOriginal=true)}}}
            else{val c=code(r);val foundNone=r.code()==404&&c=="TRANSFER_RECEIPT_NOT_FOUND"&&outstanding(w)==v
                m.update{it.copy(loading=false,absent=foundNone,conflict=r.code()==409&&c=="ORIGINAL_REVIEW_CHANGED",error=if(foundNone)"absent" else if(c=="ORIGINAL_REVIEW_CHANGED")"conflict" else "read")}}
        }catch(e:CancellationException){throw e}catch(_:Exception){if(seq==i&&scope()==w)m.update{it.copy(loading=false,error="read")}}}
    }
    /** Never retry a writer to read a receipt. After an interrupted response
     * first read the immutable owner/row/key; a verified absence alone permits
     * the buyer to explicitly submit the same reviewed quantities again. */
    fun confirm(){val s=m.value;val w=scope()?:return;val v=s.pending?:s.review?:return
        if(s.sending||s.loading||!v.authorizable()||s.pending!=null&&!s.absent||s.pending==null&&s.row?.userId!=w.owner)return
        m.update{it.copy(sending=true,error=null,absent=false)}
        viewModelScope.launch{try{
            gate.withLock{require(scope()==w);val old=outstanding(w)
                require(if(s.pending!=null)old==v else old==null);if(old==null)check(prefs.edit().putString(key(w),encode(v)).commit())}
            m.update{it.copy(pending=v)}
            val r=api(w).confirmMove(v.savedItemId!!,SavedMoveBody("confirm",quantity=moveDecimal(v.requestedQuantity),reviewKey=v.reviewKey))
            if(scope()!=w)return@launch
            val z=r.body()?.takeIf{r.isSuccessful&&it.success};val receipt=z?.data?.takeIf{it.verifies(v)}
            if(receipt!=null){gate.withLock{if(scope()==w){rememberReceipt(w,v);m.value=SavedMoveState(visible=true,receipt=receipt,replayed=z.replayed,hasOriginal=true)}}}
            else{m.update{it.copy(sending=false)};original()}
        }catch(e:CancellationException){throw e}catch(_:Exception){if(scope()==w){m.update{it.copy(sending=false,error="uncertain")};if(m.value.pending==v)original()}}}}
    private companion object{val gate=Mutex()}
}
