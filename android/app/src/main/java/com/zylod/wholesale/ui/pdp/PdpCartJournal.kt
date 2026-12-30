package com.zylod.wholesale.ui.pdp

import android.content.Context
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.security.MessageDigest

internal data class PdpCartScope(val buyer:String,val token:String,val base:String) {
    val storage:String get() = MessageDigest.getInstance("SHA-256")
        .digest((base+"\n"+buyer).toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it.toInt() and 255)}
}
internal fun pdpCartScope(base:String):PdpCartScope? {
    val token=SessionManager.token()?.takeIf(String::isNotBlank) ?:return null
    val raw=SessionManager.userJson() ?:return null
    val user=runCatching{ApiClient.json.decodeFromString(UserProfileSeed.serializer(),raw)}.getOrNull() ?:return null
    if(user.userType!="buyer" || user.id.isBlank())return null
    return PdpCartScope(user.id,token,base.trimEnd('/'))
}
internal fun pdpCartScopeCurrent(context:Context,scope:PdpCartScope):Boolean =
    ServerConfig.cached(context)?.let(::pdpCartScope)==scope

/** Persist before any write, one unresolved PDP action per buyer+origin.
 * Tokens never enter the journal. A later session for that same buyer may
 * explicitly recover the original key. Another account/origin cannot see it. */
internal val reviewedCartJournalGate=Mutex()
internal class PdpCartJournal(private val context:Context) {
    private val prefs=context.getSharedPreferences("native_pdp_cart_attempt",Context.MODE_PRIVATE)
    suspend fun stored(scope:PdpCartScope):PdpCartAttempt?=withContext(Dispatchers.IO){
        prefs.getString(scope.storage,null)?.let{ApiClient.json.decodeFromString(PdpCartAttempt.serializer(),it)}
    }
    suspend fun reserve(scope:PdpCartScope,attempt:PdpCartAttempt):PdpCartAttempt=reviewedCartJournalGate.withLock{
        check(CompanionCartJournal(context).stored(scope)==null){"Resolve the original companion cart action first."}
        stored(scope) ?: run {
            check(withContext(Dispatchers.IO){prefs.edit().putString(scope.storage,
                ApiClient.json.encodeToString(PdpCartAttempt.serializer(),attempt)).commit()})
            attempt
        }
    }
    suspend fun clear(scope:PdpCartScope,key:String):Boolean=reviewedCartJournalGate.withLock {
        val old=stored(scope)
        when{old==null->true;old.key!=key->false;else->withContext(Dispatchers.IO){prefs.edit().remove(scope.storage).commit()}}
    }
}
