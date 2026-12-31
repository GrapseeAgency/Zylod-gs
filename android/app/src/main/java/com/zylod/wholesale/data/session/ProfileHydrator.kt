package com.zylod.wholesale.data.session

import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.ProfileApi
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.CancellationException
import com.zylod.wholesale.data.api.UserProfileSeed
import com.zylod.wholesale.data.api.toUserProfileSeed
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString

/**
 * Post-login profile hydration — port of auth-store.refreshProfile
 * (src/store/auth-store.ts:67-101). Fetches /api/profile/me with the session
 * token and merges the mapped fields into the cached UserProfileSeed JSON so
 * the WebView seed (WebAuthSeeder) carries fullName / businessName / avatar /
 * completion pct exactly like the web store does.
 */
object ProfileHydrator {

    suspend fun refresh(baseUrl: String): UserProfileSeed? {
        val token=SessionManager.token()?:return null
        val same= {SessionManager.token()==token&&ServerConfig.cached(ZylodApp.instance)?.trimEnd('/')==baseUrl.trimEnd('/')}
        if(!same())return null
        val prior=currentProfile()
        return try{
            val r=reviewedOwnerWire(baseUrl,token,same).create(ProfileApi::class.java).me()
            if(!same())return null
            val me=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?:return if(r.code()==401)null else prior
            // The live owner is authoritative. In particular a removed avatar or cleared
            // business name must not be resurrected from a pre-edit or foreign cached row.
            val fresh=me.toUserProfileSeed()
            if(SessionManager.setUserJsonIfCurrent(token,ApiClient.json.encodeToString(UserProfileSeed.serializer(),fresh)))fresh else null
        }catch(e:CancellationException){throw e}catch(_:Exception){if(same())prior else null}
    }

    fun currentProfile(): UserProfileSeed? {
        val raw = SessionManager.userJson() ?: return null
        return runCatching {
            ApiClient.json.decodeFromString(UserProfileSeed.serializer(), raw)
        }.getOrNull()
    }

    fun setForReviewedUser(reviewed:String,profile:UserProfileSeed):Boolean =
        SessionManager.setUserJsonIfCurrent(reviewed,ApiClient.json.encodeToString(UserProfileSeed.serializer(),profile))

    fun setUser(profile: UserProfileSeed) {
        SessionManager.setUserJson(ApiClient.json.encodeToString(UserProfileSeed.serializer(), profile))
    }

    /** Builds the seed profile from a login/register success user. */
    fun fromAuthUser(profile: UserProfileSeed) {
        setUser(profile)
    }
}
