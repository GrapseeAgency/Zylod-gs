package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Path

@Serializable
data class RegistrationPolicyRevision(val id: String, val version: String, val revisionId: String) {
    fun isUsable() = id.isNotBlank() && version.isNotBlank() && revisionId.isNotBlank()
}
@Serializable
data class RegistrationConsentRequest(
    val accepted: Boolean,
    val uiLanguage: String,
    val terms: RegistrationPolicyRevision,
    val privacy: RegistrationPolicyRevision,
)
@Serializable
data class RegistrationConsentReceipt(
    val id: String, val acceptedAt: String, val uiLanguage: String,
    val terms: RegistrationPolicyRevision, val privacy: RegistrationPolicyRevision,
) {
    fun matches(review: RegistrationConsentRequest) = review.accepted && id.isNotBlank() &&
        acceptedAt.isNotBlank() && uiLanguage == review.uiLanguage &&
        terms == review.terms && privacy == review.privacy
}
@Serializable
data class RegistrationPolicyDocument(
    val id: String? = null, val docType: String? = null, val version: String? = null,
    val revisionId: String? = null, val effectiveDate: String? = null, val updatedAt: String? = null, val titleBn: String? = null, val contentBn: String? = null,
    val titleEn: String? = null, val contentEn: String? = null,
) {
    fun revision(): RegistrationPolicyRevision? =
        RegistrationPolicyRevision(id.orEmpty(), version.orEmpty(), revisionId.orEmpty()).takeIf { it.isUsable() }
    fun bengaliAvailable() = !titleBn.isNullOrBlank() && !contentBn.isNullOrBlank()
    fun usable(type: String) = docType == type && revision() != null &&
        (bengaliAvailable() || (!titleEn.isNullOrBlank() && !contentEn.isNullOrBlank()))
    fun displayedTitle(preferBengali: Boolean = true) = if (bengaliAvailable() && (preferBengali || titleEn.isNullOrBlank() || contentEn.isNullOrBlank())) titleBn.orEmpty() else titleEn.orEmpty()
    fun displayedContent(preferBengali: Boolean = true) = if (bengaliAvailable() && (preferBengali || titleEn.isNullOrBlank() || contentEn.isNullOrBlank())) contentBn.orEmpty() else contentEn.orEmpty()
}
@Serializable
data class RegistrationPolicyPayload(val document: RegistrationPolicyDocument? = null)
@Serializable
data class RegistrationPolicyResponse(val success: Boolean = false, val data: RegistrationPolicyPayload? = null)

interface RegistrationPoliciesApi {
    @GET("api/legal/{type}")
    suspend fun get(@Path("type") type: String): Response<RegistrationPolicyResponse>
}
