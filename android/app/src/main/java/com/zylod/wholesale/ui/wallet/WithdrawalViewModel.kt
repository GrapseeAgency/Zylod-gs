package com.zylod.wholesale.ui.wallet

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.contactDigest
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import retrofit2.Response

internal data class WithdrawalUi(val busy:Boolean=true,val owner:String?=null,val rail:String?=null,
    val view:WithdrawalBasis?=null,val pending:FrozenWithdrawal?=null,val receipt:WithdrawalOriginal?=null,
    val absent:Boolean=false,val problem:String?=null,val detail:WithdrawalDetail?=null,val filter:String="all",
    val rails:List<String> = emptyList(),val contactVerified:Boolean=false,val records:List<WithdrawalRow> = emptyList(), val next:String?=null,val total:Int?=null)

internal class WithdrawalViewModel(private val ctx:Context):ViewModel(){
    private val mutable=MutableStateFlow(WithdrawalUi()); val state=mutable.asStateFlow()
    private var generation=0; private var job:Job?=null; private var token:String?=null; private var origin=""
    private var storageKey:String?=null; private var api:WithdrawalApi?=null
    fun live()=token!=null && SessionManager.token()==token && origin.isNotBlank() && ServerConfig.cached(ctx)?.trimEnd('/')==origin
    private fun current(g:Int)=g==generation && live()
    fun leave(){generation++;job?.cancel();token=null;origin="";storageKey=null;api=null;mutable.value=WithdrawalUi()}
    private fun retain(f:FrozenWithdrawal?):Boolean{
        val key=storageKey?:return false; if(!live())return false
        return runCatching { val prefs=ZylodApp.instance.securePrefs
            val retained=prefs.getString(key,null)?.let { ApiClient.json.decodeFromString(FrozenWithdrawal.serializer(),it) }
            if(retained!=null && retained.key!=(f?.key ?: mutable.value.pending?.key))return false
            val edit=prefs.edit()
            if(f==null)edit.remove(key) else edit.putString(key,ApiClient.json.encodeToString(FrozenWithdrawal.serializer(),f));edit.commit()
        }.getOrDefault(false)
    }
    fun enter(preferred:String?=null){
        leave(); val g=generation
        val ownerToken=SessionManager.token()?:run { mutable.value=WithdrawalUi(false,problem="login");return }
        token=ownerToken
        job=viewModelScope.launch { try {
            val host=ServerConfig.resolve(ctx).trimEnd('/');if(g!=generation || SessionManager.token()!=ownerToken)return@launch
            origin=host; val wire=reviewedOwnerWire(host,ownerToken){current(g)}
            val profile=wire.create(CurrentProfileApi::class.java).profile()
            if(!current(g))return@launch
            if(profile.code()==401){mutable.value=WithdrawalUi(false,problem="login");return@launch}
            val o=profile.body()?.takeIf { profile.isSuccessful && it.success && it.data.valid() }?.data?:error("profile")
            if(o.userType !in setOf("buyer","supplier")){mutable.value=WithdrawalUi(false,problem="role");return@launch}
            val roles=buildList { if(o.userType=="buyer")add("buyer");if(o.userType=="supplier" || !o.supplierProfile?.id.isNullOrBlank())add("supplier") }; val railChoice="withdrawal_104_rail_"+contactDigest(host,o.id)
            val prefs=ZylodApp.instance.securePrefs
            val role=(preferred ?: prefs.getString(railChoice,null))?.takeIf { it in roles } ?: o.userType
            if(preferred!=null && preferred in roles)require(prefs.edit().putString(railChoice,role).commit()); val a=wire.create(WithdrawalApi::class.java)
            val key="reviewed_withdrawal_104_"+contactDigest(host,o.id+"|"+role)
            val frozen=ZylodApp.instance.securePrefs.getString(key,null)?.let { ApiClient.json.decodeFromString(FrozenWithdrawal.serializer(),it) }
            require(frozen==null || frozen.valid() && frozen.owner==o.id && frozen.rail==role)
            val view=try { val r=a.preflight(railPath(role)+"/preflight");r.body()?.takeIf { r.isSuccessful && it.success && it.data.valid(o.id,role) }?.data }
                catch(e:CancellationException){throw e}catch(_:Exception){null}
            if(!current(g))return@launch
            api=a;storageKey=key;mutable.value=WithdrawalUi(false,o.id,role,view,frozen,rails=roles,contactVerified=o.emailVerified() || o.phoneVerified(),problem=if(view==null)"read" else null)
            if(frozen!=null){mutable.value=mutable.value.copy(busy=true);lookup(a,frozen,g)}
        }catch(e:CancellationException){throw e}catch(_:Exception){if(g==generation)mutable.value=WithdrawalUi(false,problem="read")} }
    }
    private fun <T> code(r:Response<T>)=runCatching { ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content }.getOrNull()
    fun file(raw:String,d:WithdrawalDestination){
        val s=mutable.value;val a=api?:return; val rail=s.rail?:return
        if(s.busy || !live() || !s.contactVerified || s.receipt!=null || s.pending!=null && !s.absent)return
        val f=s.pending ?: s.view?.let { FrozenWithdrawal.freeze(it,raw,d,PrivateMoneyDraft::mark) }
        if(f==null){mutable.value=s.copy(problem="review");return}
        val body=f.reviewed(d,PrivateMoneyDraft::mark)
        if(body==null || tradeAmount(raw)?.movePointRight(2)?.longValueExact()!=f.poisha){mutable.value=s.copy(problem="different");return}
        if(!retain(f)){mutable.value=s.copy(problem="storage");return}
        val g=generation;mutable.value=s.copy(busy=true,pending=f,absent=false,problem=null)
        job=viewModelScope.launch { try {
            val r=a.file(railPath(rail)+"/reviewed-file",f.key,f.owner,f.basis,body);if(!current(g))return@launch
            val ack=r.body()?.takeIf { r.isSuccessful && it.success && it.data.matches(f) }?.data
            if(ack!=null){accept(a,f,ack,g);return@launch}
            val reason=code(r)
            if(r.code()==409 && reason=="withdrawal_review_changed" && retain(null)){
                // This is an authoritative non-filing for this exact key; never silently refresh and submit.
                mutable.value=s.copy(busy=false,pending=null,absent=false,view=null,problem="stale");return@launch
            }
            lookup(a,f,g)
        }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))lookup(a,f,g)} }
    }
    private suspend fun lookup(a:WithdrawalApi,f:FrozenWithdrawal,g:Int){
        try{
            val r=a.original(railPath(f.rail)+"/receipt",f.key);if(!current(g))return
            val ack=r.body()?.takeIf { r.isSuccessful && it.success && it.data.matches(f) }?.data
            if(ack!=null){accept(a,f,ack,g);return}
            mutable.value=mutable.value.copy(busy=false,absent=r.code()==404 && code(r)=="withdrawal_filing_not_found",problem="unknown")
        }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))mutable.value=mutable.value.copy(busy=false,absent=false,problem="unknown")}
    }
    fun recover(){val s=mutable.value;val a=api?:return;val f=s.pending?:return;if(s.busy || !live())return
        val g=generation;mutable.value=s.copy(busy=true);job=viewModelScope.launch { lookup(a,f,g) }}
    private suspend fun accept(a:WithdrawalApi,f:FrozenWithdrawal,ack:WithdrawalOriginal,g:Int){
        if(!current(g))return
        val d=try{val r=a.detail(ack.payoutId,f.rail);r.body()?.takeIf { r.isSuccessful && it.success &&
            it.data.valid(f.rail,ack.payoutId) && walletMinor(it.data.filing.amount)==f.poisha }?.data}
        catch(e:CancellationException){throw e}catch(_:Exception){null}
        if(current(g))mutable.value=mutable.value.copy(busy=false,receipt=ack,detail=d,absent=false,problem=if(d==null)"current" else null)
    }
    fun refresh(){
        val s=mutable.value;val a=api?:return;val o=s.owner?:return;val role=s.rail?:return
        if(s.busy || !live() || s.pending!=null)return
        val g=generation;mutable.value=s.copy(busy=true,view=null,problem=null)
        job=viewModelScope.launch {try {val r=a.preflight(railPath(role)+"/preflight")
            val v=r.body()?.takeIf { r.isSuccessful && it.success && it.data.valid(o,role) }?.data?:error("basis")
            if(current(g))mutable.value=mutable.value.copy(busy=false,view=v)
        }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))mutable.value=mutable.value.copy(busy=false,problem="read")} }
    }
    fun finish(){if(!mutable.value.busy && mutable.value.receipt!=null && retain(null))enter()}
    fun archive(filter:String=mutable.value.filter,more:Boolean=false){
        val s=mutable.value;val a=api?:return;val role=s.rail?:return;val cursor=if(more)s.next?:return else null
        if(s.busy || !live() || s.pending!=null || filter !in withdrawalStatuses)return
        val g=generation;mutable.value=s.copy(busy=true,filter=filter,records=if(more)s.records else emptyList(),
            next=if(more)cursor else null,total=if(more)s.total else null,detail=null,problem=null)
        job=viewModelScope.launch {try{
            val r=a.archive(role,filter,cursor);val p=r.body()?.takeIf { r.isSuccessful && it.success && it.data.valid(role,filter) &&
                (cursor==null || cursor!=it.data.nextCursor) }?.data?:error("archive")
            if(current(g))mutable.value=mutable.value.copy(busy=false,total=p.matching,next=p.nextCursor,
                records=((if(more)s.records else emptyList())+p.items).distinctBy { it.id })
        }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))mutable.value=mutable.value.copy(busy=false,problem="archive")} }
    }
    fun detail(id:String){
        val s=mutable.value;val role=s.rail?:return;val a=api?:return
        if(!live() || s.busy || s.pending!=null || s.records.none { it.id==id })return
        val g=generation;mutable.value=s.copy(busy=true,detail=null,problem=null)
        job=viewModelScope.launch {try {val r=a.detail(id,role); val d=r.body()?.takeIf { r.isSuccessful && it.success && it.data.valid(role,id) }?.data?:error("detail")
            if(current(g))mutable.value=mutable.value.copy(busy=false,detail=d)
        }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))mutable.value=mutable.value.copy(busy=false,problem="detail")} }
    }
}
