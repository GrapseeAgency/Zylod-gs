package com.zylod.wholesale.ui.cart

import android.content.Context
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.pdp.PdpCartScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

internal class CartQuantityJournal(context:Context){
    private val prefs=context.getSharedPreferences("native_cart_quantity_attempt",Context.MODE_PRIVATE)
    private companion object{val gate=Mutex()}
    suspend fun stored(scope:PdpCartScope):CartQuantityAttempt?=withContext(Dispatchers.IO){
        prefs.getString(scope.storage,null)?.let{ApiClient.json.decodeFromString(CartQuantityAttempt.serializer(),it)}
    }
    suspend fun reserve(scope:PdpCartScope,attempt:CartQuantityAttempt):CartQuantityAttempt=gate.withLock{
        stored(scope)?:run{
            check(withContext(Dispatchers.IO){prefs.edit().putString(scope.storage,ApiClient.json.encodeToString(CartQuantityAttempt.serializer(),attempt)).commit()})
            attempt
        }
    }
    suspend fun clear(scope:PdpCartScope,key:String):Boolean=gate.withLock{
        val old=stored(scope)
        when{old==null->true;old.key!=key->false;else->withContext(Dispatchers.IO){prefs.edit().remove(scope.storage).commit()}}
    }
}
