package com.zylod.wholesale.ui.welcome

/** This is explicitly a local onboarding preference, not a supplier/buyer
 * role, verified business profile or server-side catalogue filter. */
internal enum class BusinessHint(val wire: String) {
    Retail("retail"), Wholesale("wholesale");
    companion object {
        fun fromSaved(value: String?) = entries.firstOrNull { it.wire == value }
    }
}

