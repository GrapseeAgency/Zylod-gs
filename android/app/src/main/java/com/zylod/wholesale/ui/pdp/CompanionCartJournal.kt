package com.zylod.wholesale.ui.pdp

import android.content.Context
import com.zylod.wholesale.data.api.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** One unresolved companion workbook per buyer and origin. No session token
 * enters storage; only the immutable reviewed cart request can be replayed. */
internal class CompanionCartJournal(private val context:Context) {
    private val prefs=context.getSharedPreferences("native_companion_cart_attempt",Context.MODE_PRIVATE)
    suspend fun stored(scope:PdpCartScope):CompanionAttempt?=withContext(Dispatchers.IO){
        prefs.getString(scope.storage,null)?.let{ApiClient.json.decodeFromString(CompanionAttempt.serializer(),it)}
    }
    suspend fun reserve(scope:PdpCartScope,attempt:CompanionAttempt):CompanionAttempt=reviewedCartJournalGate.withLock{
        check(PdpCartJournal(context).stored(scope)==null){"Resolve the original single cart action before starting a companion action."}
        stored(scope) ?: run{
            check(withContext(Dispatchers.IO){prefs.edit().putString(scope.storage,
                ApiClient.json.encodeToString(CompanionAttempt.serializer(),attempt)).commit()})
            attempt
        }
    }
    suspend fun clear(scope:PdpCartScope,key:String):Boolean=reviewedCartJournalGate.withLock{
        val old=stored(scope)
        when{old==null->true;old.key!=key->false;else->withContext(Dispatchers.IO){prefs.edit().remove(scope.storage).commit()}}
    }
}
