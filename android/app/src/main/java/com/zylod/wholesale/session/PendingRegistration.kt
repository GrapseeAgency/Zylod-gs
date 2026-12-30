package com.zylod.wholesale.session

import com.zylod.wholesale.data.api.RegistrationConsentRequest

/** Guest registration: credentials are held only in memory and tied to the
 * reviewed server origin, chosen contact and an acknowledged challenge expiry. */
object PendingRegistration {
    data class Payload(
        val userType: String,
        val fullName: String? = null,
        val businessName: String? = null,
        val email: String? = null,
        val phone: String? = null,
        val password: String? = null,
        val businessType: String? = null,
        val origin: String = "",
        val consent: RegistrationConsentRequest? = null,
        val expiresElapsed: Long = 0,
        val resendElapsed: Long = 0,
        val fixture: Boolean = false,
    ) {
        val target get() = phone ?: email.orEmpty()
    }
    @Volatile private var payload: Payload? = null
    fun set(value: Payload) { payload = value }
    fun get(): Payload? = payload
    fun clear() { payload = null }
}
