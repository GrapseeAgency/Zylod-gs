package com.zylod.wholesale.ui.auth

import com.zylod.wholesale.data.api.ProfileMeDto

internal enum class VerificationChannel(val purpose: String) {
    PHONE("verify_phone"), EMAIL("verify_email");
    fun target(profile: ProfileMeDto): String? =
        (if (this == PHONE) profile.phone else profile.email)?.takeIf { it.isNotBlank() }
    fun confirmed(profile: ProfileMeDto): Boolean = if (this == PHONE) profile.isPhoneVerified else profile.isEmailVerified
    fun matches(profile: ProfileMeDto, accountId: String, originalContact: String): Boolean =
        profile.id == accountId && target(profile) == originalContact
}

