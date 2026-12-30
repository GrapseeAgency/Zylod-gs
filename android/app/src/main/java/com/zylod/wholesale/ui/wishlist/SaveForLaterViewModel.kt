package com.zylod.wholesale.ui.wishlist

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.orderdetail.parseBuyerId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch

data class SaveForLaterUiState(
    val loading: Boolean = true,
    val needsAuth: Boolean = false,
    val items: List<SaveForLaterRowDto> = emptyList(),
    val offline: Boolean = false,
    val error: String? = null,
    /** Row id currently being removed or moved (progress on its card). */
    val busyId: String? = null,
    /** Bulk op in flight (Clear all / Move all) — per-row actions disabled. */
    val bulkBusy: Boolean = false,
)

/** Normal list/delete never attempts a move. Moving is exclusively the separate
 * preview + atomic confirmation contract, not two independent network writes. */
class SaveForLaterViewModel(private val appContext: Context):ViewModel() {
    private val _state=MutableStateFlow(SaveForLaterUiState())
    val state:StateFlow<SaveForLaterUiState> = _state.asStateFlow()
    private var read:Job?=null
    private data class Owner(val id:String,val token:String,val origin:String)
    private fun owner():Owner? {
        val id=parseBuyerId(SessionManager.userJson()) ?: return null
        val token=SessionManager.token() ?: return null
        val origin=ServerConfig.cached(appContext)?.trimEnd('/') ?: return null
        return Owner(id,token,origin)
    }
    fun refresh(){
        val who=owner() ?: run {_state.value=SaveForLaterUiState(loading=false,needsAuth=true);return}
        read?.cancel()
        _state.value=SaveForLaterUiState()
        read=viewModelScope.launch{
            try {
                val r=ApiClient.saveForLaterApi(who.origin).list()
                if(owner()!=who){_state.value=SaveForLaterUiState(loading=false,needsAuth=true);return@launch}
                val rows=r.body()?.takeIf{r.isSuccessful && it.success}?.data
                _state.value=when {
                    r.code()==401 -> SaveForLaterUiState(loading=false,needsAuth=true)
                    rows==null || rows.any{it.id.isNullOrBlank()||it.userId!=who.id} -> SaveForLaterUiState(loading=false,error="Could not verify this account's saved items.")
                    else -> SaveForLaterUiState(loading=false,items=rows)
                }
            }catch(c:CancellationException){throw c}catch(_:Exception){_state.value=SaveForLaterUiState(loading=false,error="Reconnect to load your saved items.")}
        }
    }
    fun remove(row:SaveForLaterRowDto)=removeRows(listOf(row),false)
    fun clearAll()=removeRows(_state.value.items,true)
    private fun removeRows(rows:List<SaveForLaterRowDto>,all:Boolean){
        val s=_state.value; val who=owner() ?: return
        if(s.loading || s.busyId!=null || s.bulkBusy || rows.isEmpty() || rows.any {it.id.isNullOrBlank()||it.userId!=who.id||it !in s.items})return
        read?.cancel()
        _state.update{it.copy(busyId=if(all)null else rows.first().id,bulkBusy=all)}
        viewModelScope.launch{
            try{
                val api=ApiClient.saveForLaterApi(who.origin)
                for(row in rows){
                    if(owner()!=who) break
                    val r=api.remove(row.id!!)
                    if(!r.isSuccessful || r.body()?.success!=true) break
                }
            }catch(c:CancellationException){throw c}catch(_:Exception){}finally{if(owner()==who)refresh() else _state.value=SaveForLaterUiState(loading=false,needsAuth=true)}
        }
    }
}
