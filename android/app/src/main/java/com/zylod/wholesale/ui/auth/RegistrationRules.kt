package com.zylod.wholesale.ui.auth

import com.zylod.wholesale.data.api.RegistrationConsentRequest
import com.zylod.wholesale.data.api.RegistrationPolicyDocument
import com.zylod.wholesale.data.api.OtpSendResponse
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

internal fun normalizedBuyerContact(raw: String, phone: Boolean): String? {
    val input = raw.trim()
    if (!phone) return input.lowercase(Locale.ROOT).takeIf {
        it.length <= 254 && Regex("[^\\s@]+@[^\\s@]+\\.[^\\s@]+").matches(it)
    }
    val clean = asciiAuthDigits(input).replace(Regex("[ -]"), "")
    val canonical = when {
        Regex("01[3-9][0-9]{8}").matches(clean) -> "+88$clean"
        else -> clean
    }
    return canonical.takeIf { Regex("\\+[1-9][0-9]{7,14}").matches(it) }
}
internal fun reviewedRegistrationConsent(
    terms: RegistrationPolicyDocument?, privacy: RegistrationPolicyDocument?, accepted: Boolean, uiLanguage: String = "bn-BD",
): RegistrationConsentRequest? {
    if (uiLanguage !in setOf("en", "bn-BD") || !accepted || terms?.usable("terms_of_service") != true || privacy?.usable("privacy_policy") != true) return null
    return RegistrationConsentRequest(true, uiLanguage, terms.revision() ?: return null, privacy.revision() ?: return null)
}
/** Actual server expiry converted to a monotonic deadline; no OTP secret kept. */
internal fun challengeDuration(body: OtpSendResponse?, wallNow: Long): Long? {
    if (body?.success != true) return null
    val iso = body.expiresAt ?: return null
    val millis = runCatching {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            isLenient = false
            timeZone = TimeZone.getTimeZone("UTC")
        }.parse(iso)?.time
    }.getOrNull() ?: return null
    return (millis - wallNow).takeIf { it > 0L && it <= 301_000L }?.coerceAtMost(300_000L)
}
internal fun registrationError(status: Int, code: String? = null): String = when (code) {
    "REGISTRATION_POLICIES_CHANGED" -> "শর্তাবলি পরিবর্তিত হয়েছে। ফিরে গিয়ে আবার পড়ুন ও সম্মতি দিন।"
    "REGISTRATION_POLICIES_UNAVAILABLE" -> "বর্তমান নীতি পাওয়া যায়নি। পরে আবার চেষ্টা করুন।"
    "REGISTRATION_CONSENT_INVALID" -> "সম্মতি নিশ্চিত হয়নি। ফিরে গিয়ে আবার পর্যালোচনা করুন।"
    "WEAK_PASSWORD" -> "আরও শক্তিশালী পাসওয়ার্ড দিন।"
    "INVALID_RECIPIENT" -> "সঠিক মোবাইল নম্বর বা ইমেইল দিন।"
    else -> when (status) {
        409 -> "এই যোগাযোগে অ্যাকাউন্ট থাকতে পারে বা তথ্য বদলেছে। ফিরে যান অথবা লগইন করুন।"
        429 -> "অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ অপেক্ষা করে চেষ্টা করুন।"
        503 -> "যাচাইকরণ সেবা এখন পাওয়া যাচ্ছে না। পরে চেষ্টা করুন।"
        else -> "অনুরোধটি সম্পন্ন হয়নি। আবার চেষ্টা করুন।"
    }
}
internal fun maskRegistrationContact(target: String, bengali: Boolean = true): String = if (target.contains('@')) {
    target.substringBefore('@').take(2) + "•••@" + target.substringAfter('@')
} else (target.take(6) + "•••••" + target.takeLast(3)).let { if (bengali) bnAuthDigits(it) else it }

internal fun registrationErrorLabel(message: String, english: Boolean): String {
    if (!english) return message
    return when (message) {
        "নিবন্ধনের বর্তমান শর্ত ও গোপনীয়তা নীতি এখন পাওয়া যাচ্ছে না।" -> "The current registration terms and privacy policy are unavailable."
        "নীতিমালা লোড হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।" -> "Could not load policies. Check your connection and retry."
        "পূর্ণ নাম লিখুন।" -> "Enter your full name."
        "সঠিক মোবাইল নম্বর বা ইমেইল দিন।" -> "Enter a valid mobile number or email."
        "ব্যবসার ধরন নির্বাচন করুন।" -> "Choose your business type."
        "পাসওয়ার্ডে কমপক্ষে ৮ অক্ষর থাকতে হবে।" -> "Password must have at least 8 characters."
        "আরও শক্তিশালী পাসওয়ার্ড দিন।" -> "Choose a stronger password."
        "বর্তমান শর্তাবলি ও গোপনীয়তা নীতি পড়ে সম্মতি দিন।" -> "Review and consent to the current terms and privacy policy."
        "যাচাইকরণের মেয়াদ নিশ্চিত হয়নি। আবার চেষ্টা করুন।" -> "Verification expiry could not be confirmed. Retry."
        "কোড পাঠানোর ফল জানা যায়নি। কিছুক্ষণ পরে আবার চেষ্টা করুন।" -> "Could not confirm the send request. Wait and retry."
        "নতুন কোডের মেয়াদ নিশ্চিত হয়নি। আবার শুরু করুন।" -> "The new code expiry could not be confirmed. Start again."
        "নতুন কোড পাঠানোর ফল নিশ্চিত হয়নি। অপেক্ষা করে আবার অনুরোধ করুন।" -> "Could not confirm the new code. Wait and request another."
        "সঠিক ছয় সংখ্যার বর্তমান কোড দিন।" -> "Enter the current six-digit code."
        "কোড ভুল অথবা মেয়াদোত্তীর্ণ। আবার চেষ্টা করুন অথবা নতুন কোড নিন।" -> "Incorrect or expired code. Try again or request another."
        "পরিচয়ের যাচাই নিশ্চিত হয়নি। আবার শুরু করুন।" -> "Identity verification could not be confirmed. Start again."
        "অ্যাকাউন্টের ফল নিশ্চিত নয়। নতুন নিবন্ধন না করে লগইন করে দেখুন।" -> "The account result is uncertain. Try signing in instead of registering again."
        "অ্যাকাউন্ট ও সম্মতির ফল পুরোপুরি নিশ্চিত হয়নি। নতুন নিবন্ধন না করে লগইন করে দেখুন।" -> "Could not confirm the account and consent. Try signing in instead of registering again."
        "কোড যাচাইয়ের ফল জানা যায়নি। অপেক্ষা করে নতুন কোড নিন।" -> "Could not confirm code verification. Wait and request a new code."
        "শর্তাবলি পরিবর্তিত হয়েছে। ফিরে গিয়ে আবার পড়ুন ও সম্মতি দিন।" -> "Policies changed. Review and consent again."
        "বর্তমান নীতি পাওয়া যায়নি। পরে আবার চেষ্টা করুন।" -> "The current policies are unavailable. Try again later."
        "সম্মতি নিশ্চিত হয়নি। ফিরে গিয়ে আবার পর্যালোচনা করুন।" -> "Consent was not confirmed. Return and review again."
        "এই যোগাযোগে অ্যাকাউন্ট থাকতে পারে বা তথ্য বদলেছে। ফিরে যান অথবা লগইন করুন।" -> "An account may exist for this contact or the information changed. Go back or sign in."
        "অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ অপেক্ষা করে চেষ্টা করুন।" -> "Too many attempts. Wait before retrying."
        "যাচাইকরণ সেবা এখন পাওয়া যাচ্ছে না। পরে চেষ্টা করুন।" -> "Verification is unavailable now. Try again later."
        else -> "The request could not be completed. Try again."
    }
}
