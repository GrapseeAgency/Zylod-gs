package com.zylod.wholesale.ui.auth

import com.zylod.wholesale.data.api.*
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

internal enum class PolicyKind(val docType: String, val receiptKey: String) {
    TERMS("terms_of_service", "terms"), PRIVACY("privacy_policy", "privacy");
    fun reference(receipt: RegistrationConsentReceipt) = when (this) {
        TERMS -> receipt.terms
        PRIVACY -> receipt.privacy
    }
}

internal enum class RecordedRevision { CURRENT, DIFFERENT, NO_CURRENT, UNAVAILABLE }
internal fun recordedRevision(
    kind: PolicyKind, receipt: RegistrationConsentReceipt, published: RegistrationPolicyDocument?,
): RecordedRevision =
    if (published == null) RecordedRevision.NO_CURRENT
    else if (published.docType != kind.docType || published.revision() == null) RecordedRevision.UNAVAILABLE
    else if (kind.reference(receipt) == published.revision()) RecordedRevision.CURRENT else RecordedRevision.DIFFERENT

internal fun recordedDocument(
    kind: PolicyKind, expected: RegistrationConsentReceipt, response: RegistrationReceiptPayload?,
): RegistrationPolicyDocument? {
    val doc = response?.document ?: return null
    return doc.takeIf { response.registrationConsent == expected && it.usable(kind.docType) &&
        it.revision() == kind.reference(expected) }
}

internal fun publishedContentAvailable(kind: PolicyKind, doc: RegistrationPolicyDocument): Boolean =
    doc.docType == kind.docType && !doc.id.isNullOrBlank() && !doc.version.isNullOrBlank() &&
        (doc.bengaliAvailable() || (!doc.titleEn.isNullOrBlank() && !doc.contentEn.isNullOrBlank()))

internal fun dhakaPolicyDate(value: String, includeTime: Boolean, bengali: Boolean): String {
    val parsed = runCatching {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            isLenient = false; timeZone = TimeZone.getTimeZone("UTC")
        }.parse(value)
    }.getOrNull() ?: return value
    val locale = if (bengali) Locale("bn", "BD") else Locale.US
    return SimpleDateFormat(if (includeTime) "dd MMM yyyy, HH:mm z" else "dd MMM yyyy", locale).apply {
        timeZone = TimeZone.getTimeZone("Asia/Dhaka")
    }.format(parsed)
}
