package com.zylod.wholesale.ui.complaints

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.parseErrorBody
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.*

/** A complaint's narrative, decision, and evidence are read on explicit entry
 * from the authenticated record. Never replay legacy unscoped disk snapshots. */
class ComplaintDetailViewModel(private val appContext: Context, val pageId:String): ViewModel() {
    private val _state=MutableStateFlow(ComplaintDetailUiState())
    val state:StateFlow<ComplaintDetailUiState> = _state.asStateFlow()
    private var activeQuery=""
    private var read:Job?=null
    private var mutation:Job?=null
    private var serial=0L
    private class Scope(val token:String,val origin:String,val owner:String,val role:String)
    private var shown:Scope?=null

    private fun identity():Pair<String,String>? {
        val raw=SessionManager.userJson() ?: return null
        val row=runCatching {ApiClient.json.parseToJsonElement(raw).jsonObject}.getOrNull() ?: return null
        val owner=row["id"]?.jsonPrimitive?.contentOrNull?.takeIf(String::isNotBlank) ?: return null
        val role=row["userType"]?.jsonPrimitive?.contentOrNull ?: return null
        return owner to role
    }
    private fun current(s:Scope)= SessionManager.token()==s.token && identity()==(s.owner to s.role) &&
        ServerConfig.cached(appContext)?.trimEnd('/')==s.origin
    private fun clearChanged(id:String) {
        shown=null
        _state.value=ComplaintDetailUiState(loading=false,hasId=true,complaintId=id,
            needsAuth=SessionManager.token()==null,error=if(SessionManager.token()==null) null else "Account or server changed. Reopen this complaint.")
    }
    init {
        viewModelScope.launch { SessionManager.expiredTick.collect {
            val id=_state.value.complaintId
            if(id.isNotBlank() && SessionManager.token()==null) {serial++;read?.cancel();mutation?.cancel();clearChanged(id)}
        } }
    }

    fun load(entryQuery:String?=null) {
        if(entryQuery!=null) activeQuery=entryQuery
        val id=complaintIdFromQuery(activeQuery)
        val round=++serial
        read?.cancel();mutation?.cancel();shown=null
        if(id==null){_state.value=ComplaintDetailUiState(loading=false,hasId=false);return}
        val token=SessionManager.token();val account=identity()
        if(token==null || account==null){_state.value=ComplaintDetailUiState(loading=false,hasId=true,complaintId=id,needsAuth=true);return}
        _state.value=ComplaintDetailUiState(loading=true,hasId=true,complaintId=id)
        read=viewModelScope.launch {
            try {
                val base=ServerConfig.resolve(appContext).trimEnd('/')
                val scope=Scope(token,base,account.first,account.second)
                if(round!=serial) return@launch
                if(!current(scope)){clearChanged(id);return@launch}
                val response=ApiClient.complaintsApi(base).complaintDetail(id)
                if(round!=serial) return@launch
                if(!current(scope)){clearChanged(id);return@launch}
                val clean=ComplaintDetailUiState(loading=false,hasId=true,complaintId=id)
                val detail=response.body()?.takeIf {response.isSuccessful && it.success}?.data
                _state.value=when {
                    response.code()==401 -> clean.copy(needsAuth=true)
                    response.code()==403 -> clean.copy(forbiddenMessage="This complaint is not available to this account.")
                    response.code()==404 -> clean.copy(notFound=true)
                    !response.isSuccessful -> clean.copy(error="Could not load the complaint (HTTP ${response.code()}). Retry when connected.")
                    detail?.id!=id || detail.buyerId.isNullOrBlank() || (scope.role!="admin" && detail.buyerId!=scope.owner) ->
                        clean.copy(error="The returned record did not match the complaint for this account.")
                    else -> { shown=scope;clean.copy(detail=detail,ownerMayAct=detail.buyerId==scope.owner) }
                }
            } catch(c:CancellationException){throw c} catch(_:Exception){
                if(round==serial) _state.value=ComplaintDetailUiState(loading=false,hasId=true,complaintId=id,error="Cannot verify this complaint while offline. Reconnect and retry.")
            }
        }
    }
    fun retry()=load()
    fun closeWithdraw()=_state.update {it.copy(withdrawError=null)}
    fun consumeWithdrawMessage()=_state.update {it.copy(withdrawMessage=null)}
    fun confirmWithdraw() {
        val s=_state.value;val id=s.complaintId;val scope=shown ?: return
        if(!current(scope)){clearChanged(id);return}
        if(!s.canWithdraw || s.withdrawing || s.detail?.id!=id || s.detail.buyerId!=scope.owner) return
        val round=serial
        _state.update {it.copy(withdrawing=true,withdrawError=null)}
        mutation=viewModelScope.launch {
            try {
                if(!current(scope)){clearChanged(id);return@launch}
                val response=ApiClient.complaintsApi(scope.origin).withdrawComplaint(id)
                if(round!=serial) return@launch
                if(!current(scope)){clearChanged(id);return@launch}
                val payload=response.body()
                val row=payload?.takeIf {response.isSuccessful && it.success}?.data
                if(row?.id!=id || row.status!="withdrawn") {
                    _state.update {it.copy(withdrawing=false,withdrawError=parseErrorBody(response.errorBody()).error ?: "Withdrawal not confirmed. Refresh the complaint before retrying.")}
                } else _state.update {it.copy(withdrawing=false,withdrawMessage=payload.message ?: "Complaint withdrawn.",
                    detail=it.detail?.copy(status=row.status,updatedAt=row.updatedAt ?: it.detail.updatedAt))}
            } catch(c:CancellationException){throw c} catch(_:Exception){
                if(round==serial) _state.update {it.copy(withdrawing=false,withdrawError="Could not confirm withdrawal. Refresh the complaint before retrying.")}
            }
        }
    }
}
