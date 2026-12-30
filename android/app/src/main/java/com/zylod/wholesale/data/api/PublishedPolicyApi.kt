package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query

@Serializable
data class PublishedPolicyFaq(
    val id: String, val category: String? = null,
    val questionEn: String? = null, val answerEn: String? = null,
    val questionBn: String? = null, val answerBn: String? = null,
    val isActive: Boolean = true,
) {
    fun hasBengali() = !questionBn.isNullOrBlank() && !answerBn.isNullOrBlank()
    fun hasEnglish() = !questionEn.isNullOrBlank() && !answerEn.isNullOrBlank()
    fun useBengali(prefer: Boolean) = hasBengali() && (prefer || !hasEnglish())
    fun valid(type: String) = id.isNotBlank() && category == type && isActive && (hasBengali() || hasEnglish())
    fun question(prefer: Boolean) = if (useBengali(prefer)) questionBn.orEmpty() else questionEn.orEmpty()
    fun answer(prefer: Boolean) = if (useBengali(prefer)) answerBn.orEmpty() else answerEn.orEmpty()
}

@Serializable
data class PublishedPolicyFaqResponse(val success: Boolean = false, val data: List<PublishedPolicyFaq> = emptyList())
@Serializable
data class RegistrationReceiptPayload(
    val registrationConsent: RegistrationConsentReceipt? = null,
    val document: RegistrationPolicyDocument? = null,
)
@Serializable
data class RegistrationReceiptResponse(val success: Boolean = false, val data: RegistrationReceiptPayload? = null)

interface PublishedPolicyApi {
    @GET("api/legal/faq")
    suspend fun faqs(@Query("docType") type: String): Response<PublishedPolicyFaqResponse>
}
interface RegistrationReceiptApi {
    @GET("api/profile/registration-consent")
    suspend fun receipt(@Query("document") document: String? = null): Response<RegistrationReceiptResponse>
}
