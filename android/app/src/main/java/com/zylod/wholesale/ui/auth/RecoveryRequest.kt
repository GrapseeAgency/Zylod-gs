package com.zylod.wholesale.ui.auth

/** A reset-link request is never proof an address exists or a message was delivered. */
internal enum class RecoveryResult { Acknowledged, InvalidAddress, RateLimited, Unavailable, Unconfirmed }

internal fun recoveryResult(status: Int, accepted: Boolean): RecoveryResult = when {
    status in 200..299 && accepted -> RecoveryResult.Acknowledged
    status == 400 || status == 422 -> RecoveryResult.InvalidAddress
    status == 429 -> RecoveryResult.RateLimited
    status == 503 -> RecoveryResult.Unavailable
    else -> RecoveryResult.Unconfirmed
}

internal fun recoveryAddress(raw: String): String? {
    val email = raw.trim()
    if (email.length !in 3..254 || email.any { it.isWhitespace() || it.isISOControl() } || email.count { it == '@' } != 1) return null
    val (name, domain) = email.split('@')
    return email.lowercase(java.util.Locale.ROOT).takeIf { name.isNotBlank() && domain.contains('.') && domain.split('.').all { it.isNotBlank() } }
}

/** No address or credential is written into a route/alert or saved state. */
internal fun maskedRecoveryAddress(value: String): String =
    recoveryAddress(value)?.let { "${it.take(1)}•••@${it.substringAfter('@')}" }.orEmpty()
