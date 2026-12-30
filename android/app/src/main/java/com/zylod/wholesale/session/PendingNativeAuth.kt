package com.zylod.wholesale.session

import android.os.SystemClock
import com.zylod.wholesale.data.api.SuspensionDto

/** Short-lived auth evidence is never placed in route arguments, SavedState,
 * prefs, or logs. Server remains authoritative for expiry and one-use. */
internal object PendingNativeAuth {
    class Challenge(val userId:String,val token:String,val origin:String,val expiresElapsed:Long)
    data class Suspension(val status:String?,val details:SuspensionDto)
    @Volatile private var challenge:Challenge?=null
    @Volatile private var suspension:Suspension?=null
    private class Otp(val flow:String,val target:String,val origin:String,val resendElapsed:Long,val expiresElapsed:Long)
    class Reset(val token:String,val origin:String,val expiresElapsed:Long)
    @Volatile private var otp:Otp?=null
    @Volatile private var reset:Reset?=null
    fun begin(userId:String,token:String,origin:String):Boolean {
        if(userId.isBlank()||!token.matches(Regex("[a-f0-9]{64}"))||origin.isBlank())return false
        challenge=Challenge(userId,token,origin.trimEnd('/'),SystemClock.elapsedRealtime()+300_000L)
        return true
    }
    fun forUser(userId:String,origin:String):Challenge?=challenge?.takeIf {
        it.userId==userId&&it.origin==origin.trimEnd('/')&&SystemClock.elapsedRealtime()<it.expiresElapsed
    }
    fun pendingForUser(userId:String):Boolean=challenge?.let{it.userId==userId&&SystemClock.elapsedRealtime()<it.expiresElapsed}==true
    fun clearChallenge(){challenge=null}
    fun recordSuspension(status:String?,details:SuspensionDto){suspension=Suspension(status,details)}
    fun currentSuspension():Suspension?=suspension
    fun clearSuspension(){suspension=null}
    fun recordOtp(flow:String,target:String,origin:String):Boolean {
        if(flow !in setOf("register","login","reset")||target.isBlank()||origin.isBlank())return false
        val now=SystemClock.elapsedRealtime()
        otp=Otp(flow,target,origin.trimEnd('/'),now+60_000L,now+300_000L)
        return true
    }
    fun otpTarget(flow:String,origin:String?=null):String?=otp?.takeIf{it.flow==flow&&(origin==null||it.origin==origin.trimEnd('/'))}?.target
    fun otpIsFresh(flow:String,origin:String):Boolean=otp?.let{it.flow==flow&&it.origin==origin.trimEnd('/')&&SystemClock.elapsedRealtime()<it.expiresElapsed}==true
    fun otpResendSeconds(flow:String):Int=otp?.takeIf{it.flow==flow}?.let{((it.resendElapsed-SystemClock.elapsedRealtime()).coerceAtLeast(0)+999).div(1000).toInt()}?:0
    fun clearOtp(){otp=null}
    fun recordReset(token:String,origin:String,maxAgeMillis:Long=900_000L):Boolean {
        if(!token.matches(Regex("[a-f0-9]{64}"))||origin.isBlank())return false
        reset=Reset(token,origin.trimEnd('/'),SystemClock.elapsedRealtime()+maxAgeMillis.coerceIn(1L,3_600_000L))
        return true
    }
    fun resetToken(origin:String):String?=reset?.takeIf{it.origin==origin.trimEnd('/')&&SystemClock.elapsedRealtime()<it.expiresElapsed}?.token
    fun currentReset():Reset?=reset?.takeIf{SystemClock.elapsedRealtime()<it.expiresElapsed}
    fun challengeUserId():String?=challenge?.takeIf{SystemClock.elapsedRealtime()<it.expiresElapsed}?.userId
    @Synchronized fun clearReset(expected:Reset?=null){if(expected==null||reset===expected)reset=null}
}
