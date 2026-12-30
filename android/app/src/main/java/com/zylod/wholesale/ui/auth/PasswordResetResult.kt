package com.zylod.wholesale.ui.auth

internal enum class PasswordRule { Missing, Short, Mismatch }
internal fun passwordResetRule(password: String, confirm: String) = when {
    password.isBlank() || confirm.isBlank() -> PasswordRule.Missing
    password.length < 8 -> PasswordRule.Short
    confirm != password -> PasswordRule.Mismatch
    else -> null
}
internal enum class ResetOutcome { Ready, Updated, Expired, Limited, Declined, Unknown }
internal fun resetOutcome(status: Int, success: Boolean, error: String?): ResetOutcome = when {
    status in 200..299 && success -> ResetOutcome.Updated
    status == 400 && error == "Invalid or expired reset token" -> ResetOutcome.Expired
    status == 429 -> ResetOutcome.Limited
    status in 400..499 -> ResetOutcome.Declined
    else -> ResetOutcome.Unknown
}
