package com.zylod.wholesale.ui.direct

import android.content.Context
import com.zylod.wholesale.data.api.ApiClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*
import java.util.UUID

/** Commit before the first send. No address lines, contact numbers or session tokens
 * are stored. Scope is the verified buyer plus origin; clearing is compare-and-remove. */
internal class DirectJournal(context:Context){
    private val prefs=context.applicationContext.getSharedPreferences("native_original_direct_order_v1",Context.MODE_PRIVATE)
    private fun read(scope:String):DirectFiling? {
        val text=prefs.getString(scope,null)?:return null
        val f=ApiClient.json.decodeFromString(DirectFiling.serializer(),text)
        require(UUID.fromString(f.key).toString()==f.key && f.body.length in 2..32768)
        val body=ApiClient.json.parseToJsonElement(f.body).jsonObject
        require(!body["productId"]?.jsonPrimitive?.contentOrNull.isNullOrBlank() &&
            !body["expectedShippingAddressRevision"]?.jsonPrimitive?.contentOrNull.isNullOrBlank())
        return f
    }
    suspend fun load(scope:String)=withContext(Dispatchers.IO){synchronized(lock){read(scope)}}
    suspend fun reserve(scope:String,f:DirectFiling)=withContext(Dispatchers.IO){synchronized(lock){
        // Never reuse another screen's reservation as permission for a first write.
        read(scope)==null && prefs.edit().putString(scope,ApiClient.json.encodeToString(DirectFiling.serializer(),f)).commit()
    }}
    suspend fun release(scope:String,f:DirectFiling)=withContext(Dispatchers.IO){synchronized(lock){
        read(scope)==f && prefs.edit().remove(scope).commit()
    }}
    private companion object{val lock=Any()}
}
