package com.zylod.wholesale.ui.pdp

import android.content.Context
import com.zylod.wholesale.data.api.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

/** A verified immutable server action, separate from any later current
 * cart projection. The optional observed item ID came from a real owned GET. */
@Serializable internal data class RecordedCartAction(
    val receipt:PdpCartReceipt,val line:PdpCartLine,val result:PdpCartResult,val replayed:Boolean,
    val observedCartItemId:String?=null,
){
    fun checked():Boolean=PdpCartReply(true,replayed,receipt,listOf(result),
        if(replayed)"not_read_on_replay" else "current_at_read").checkedResult(PdpCartAttempt("recorded",line))!=null
}
/** Last exact receipt per buyer and API origin; no session token in storage. */
internal class CartAddReceiptStore(context:Context){
    private val prefs=context.getSharedPreferences("native_cart_last_receipt",Context.MODE_PRIVATE)
    suspend fun record(scope:PdpCartScope,record:RecordedCartAction):Boolean=withContext(Dispatchers.IO){
        if(!record.checked())return@withContext false
        prefs.edit().putString(scope.storage,ApiClient.json.encodeToString(RecordedCartAction.serializer(),record)).commit()
    }
    suspend fun read(scope:PdpCartScope,id:String?):RecordedCartAction?=withContext(Dispatchers.IO){
        val raw=prefs.getString(scope.storage,null)?:return@withContext null
        ApiClient.json.decodeFromString(RecordedCartAction.serializer(),raw).takeIf{it.checked()&&(id.isNullOrBlank()||it.receipt.id==id)}
    }
}
